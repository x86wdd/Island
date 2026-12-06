// Tiroir à fichiers : on glisse un fichier sur l'île, il est gardé ici
// (on garde le chemin, le fichier n'est ni copié ni déplacé).
import { app, ipcMain, shell, nativeImage } from "electron";
import fs from "node:fs";
import path from "node:path";

const IMAGE = /\.(png|jpe?g|gif|webp|bmp)$/i;

export default function setupShelf({ getWindows, iconPath, log }) {
  const file = () => path.join(app.getPath("userData"), "shelf.json");
  let items = [];
  try {
    items = JSON.parse(fs.readFileSync(file(), "utf8"));
  } catch {
    items = [];
  }

  const publicItems = () => items.map((i) => ({ ...i, exists: fs.existsSync(i.path) }));
  const broadcast = () => getWindows().forEach((w) => w?.webContents.send("shelf", publicItems()));
  const save = () => {
    try {
      fs.writeFileSync(file(), JSON.stringify(items));
    } catch (e) {
      log(`Tiroir non enregistré : ${e.message}`);
    }
    broadcast();
  };

  async function add(paths) {
    let added = 0;
    for (const p of paths) {
      if (typeof p !== "string" || !p || items.some((i) => i.path === p)) continue;
      let st;
      try {
        st = fs.statSync(p);
      } catch {
        continue;
      }
      let icon = "";
      try {
        icon = (await app.getFileIcon(p, { size: "large" })).toDataURL();
      } catch {
        /* pas d'icône */
      }
      let thumb = "";
      if (IMAGE.test(p) && st.size < 20e6) {
        try {
          const img = nativeImage.createFromPath(p);
          if (!img.isEmpty()) thumb = img.resize({ height: 96 }).toDataURL();
        } catch {
          /* pas d'aperçu */
        }
      }
      items.unshift({
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
        path: p,
        name: path.basename(p),
        size: st.isDirectory() ? null : st.size,
        dir: st.isDirectory(),
        icon,
        thumb,
        addedAt: Date.now(),
      });
      added++;
    }
    items = items.slice(0, 40);
    if (added) save();
    return added;
  }

  const find = (id) => items.find((i) => i.id === id);

  ipcMain.handle("shelf-get", () => publicItems());
  ipcMain.handle("shelf-add", async (_e, paths) => {
    const added = await add(Array.isArray(paths) ? paths : []);
    return { added, items: publicItems() };
  });
  ipcMain.on("shelf-remove", (_e, id) => {
    items = items.filter((i) => i.id !== id);
    save();
  });
  ipcMain.on("shelf-clear", () => {
    items = [];
    save();
  });
  ipcMain.on("shelf-open", (_e, id) => {
    const i = find(id);
    if (i) shell.openPath(i.path);
  });
  ipcMain.on("shelf-reveal", (_e, id) => {
    const i = find(id);
    if (i) shell.showItemInFolder(i.path);
  });
  // Glisser un élément du tiroir vers le bureau, Discord, un mail...
  ipcMain.on("shelf-drag", (e, id) => {
    const i = find(id);
    if (!i || !fs.existsSync(i.path)) return;
    startDrag(e.sender, i.path, i.thumb || i.icon);
  });

  function startDrag(sender, filePath, preview) {
    let icon = preview ? nativeImage.createFromDataURL(preview) : nativeImage.createEmpty();
    if (icon.isEmpty()) icon = nativeImage.createFromPath(iconPath());
    sender.startDrag({ file: filePath, icon: icon.resize({ width: 48 }) });
  }

  return { add, startDrag };
}
