// Aperçu des captures d'écran dans l'île.
// Deux signaux : une nouvelle image dans le presse-papiers (Impr. écran, Win+Maj+S)
// et un nouveau fichier dans Images\Captures d'écran (Win+Impr. écran, Outil Capture).
import { app, clipboard, nativeImage } from "electron";
import fs from "node:fs";
import path from "node:path";

export default function setupScreenshots({ log, onShot }) {
  const folder = path.join(app.getPath("pictures"), "Screenshots");
  let recentFile = null;
  let pendingImage = null;
  let timer = null;
  let lastEmit = 0;
  let lastSeq = null;
  let enabled = true;
  const known = new Set(); // chemins des captures montrées (autorisés pour ouvrir / glisser)

  try {
    fs.watch(folder, (_ev, name) => {
      if (!enabled || !name || !/\.(png|jpe?g)$/i.test(name)) return;
      const p = path.join(folder, name);
      setTimeout(() => {
        if (fs.existsSync(p)) {
          recentFile = { p, at: Date.now() };
          schedule();
        }
      }, 400);
    });
  } catch (e) {
    log(`Dossier des captures non surveillé (${folder}) : ${e.message}`);
  }

  // On attend un peu pour regrouper le presse-papiers et le fichier d'une même capture
  function schedule() {
    if (!timer) timer = setTimeout(emit, 1600);
  }

  function emit() {
    timer = null;
    // Une même capture déclenche souvent plusieurs signaux : un seul aperçu toutes les 5 s
    if (Date.now() - lastEmit < 5000) {
      pendingImage = null;
      recentFile = null;
      return;
    }
    let filePath = recentFile && Date.now() - recentFile.at < 5000 ? recentFile.p : null;
    let img = pendingImage;
    if ((!img || img.isEmpty()) && filePath) img = nativeImage.createFromPath(filePath);
    pendingImage = null;
    recentFile = null;
    if (!img || img.isEmpty()) return;

    const fromFolder = Boolean(filePath);
    if (!filePath) {
      // Capture seulement copiée : on l'enregistre dans un dossier temporaire
      // pour pouvoir l'ouvrir, la glisser ou la mettre dans le tiroir.
      try {
        const dir = path.join(app.getPath("temp"), "Island captures");
        fs.mkdirSync(dir, { recursive: true });
        const d = new Date();
        const stamp = `${d.toISOString().slice(0, 10)} ${String(d.getHours()).padStart(2, "0")}-${String(
          d.getMinutes(),
        ).padStart(2, "0")}-${String(d.getSeconds()).padStart(2, "0")}`;
        filePath = path.join(dir, `Capture ${stamp}.png`);
        fs.writeFileSync(filePath, img.toPNG());
      } catch (e) {
        log(`Capture non enregistrée : ${e.message}`);
        filePath = null;
      }
    }
    const size = img.getSize();
    lastEmit = Date.now();
    if (filePath) known.add(filePath);
    onShot({
      path: filePath,
      thumb: img.resize({ height: 140 }).toDataURL(),
      width: size.width,
      height: size.height,
      fromFolder,
    });
  }

  return {
    // Appelé à chaque changement du presse-papiers (numéro envoyé par le script Windows)
    onClipboardSeq(seq) {
      if (lastSeq === null) {
        lastSeq = seq;
        return;
      }
      if (seq === lastSeq) return;
      lastSeq = seq;
      if (!enabled) return;
      const img = clipboard.readImage();
      if (img.isEmpty()) return;
      pendingImage = img;
      schedule();
    },
    setEnabled(v) {
      enabled = Boolean(v);
    },
    isKnown: (p) => known.has(p),
  };
}
