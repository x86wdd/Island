// Dossier de pochettes perso : quand aucune pochette n'est trouvée, tu poses une image
// nommée « Artiste - Titre.jpg » dans ce dossier et l'île l'utilise.
// La liste des morceaux sans pochette est tenue dans « Pochettes manquantes.txt ».
import { nativeImage } from "electron";
import fs from "node:fs";
import path from "node:path";

const IMAGE = /\.(jpe?g|png|webp|gif|bmp)$/i;
const MISSING_FILE = "Pochettes manquantes.txt";

export const norm = (t = "") =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// Nom de fichier sans caractères interdits par Windows
const safeName = (t) =>
  t
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 150) || "Sans titre";

export default function setupCovers({ getDir, names, log, onChange }) {
  const index = new Map(); // nom normalisé → chemin
  let watcher = null;
  let watchedDir = null;
  let debounce = null;
  const missing = new Map(); // nom de fichier attendu → source

  const dir = () => {
    const d = getDir();
    try {
      fs.mkdirSync(d, { recursive: true });
    } catch (e) {
      log(`Dossier de pochettes inaccessible (${d}) : ${e.message}`);
    }
    return d;
  };

  function loadMissing() {
    missing.clear();
    try {
      for (const line of fs.readFileSync(path.join(dir(), MISSING_FILE), "utf8").split(/\r?\n/)) {
        const t = line.trim();
        if (t && !t.startsWith("#")) missing.set(t, "");
      }
    } catch {
      /* pas encore de liste */
    }
  }

  function writeMissing() {
    const lines = [
      "# Morceaux sans pochette trouvée.",
      "# Pour en ajouter une : mets une image dans ce dossier avec exactement ce nom",
      "# (ex : « Artiste - Titre.jpg »), ou glisse l'image sur la pochette vide dans l'île ouverte.",
      "# Les lignes disparaissent toutes seules quand l'image est ajoutée.",
      "",
      ...[...missing.keys()].sort((a, b) => a.localeCompare(b, "fr")),
      "",
    ];
    try {
      fs.writeFileSync(path.join(dir(), MISSING_FILE), lines.join("\r\n"));
    } catch (e) {
      log(`Liste des pochettes manquantes non écrite : ${e.message}`);
    }
  }

  function scan() {
    index.clear();
    const d = dir();
    let files = [];
    try {
      files = fs.readdirSync(d);
    } catch {
      files = [];
    }
    for (const f of files) if (IMAGE.test(f)) index.set(norm(path.parse(f).name), path.join(d, f));
    // Les morceaux qui ont maintenant une image sortent de la liste
    let changed = false;
    for (const name of [...missing.keys()]) {
      if (index.has(norm(name))) {
        missing.delete(name);
        changed = true;
      }
    }
    if (changed) writeMissing();
    if (watchedDir !== d) {
      watcher?.close();
      try {
        watcher = fs.watch(d, (_ev, file) => {
          if (file === MISSING_FILE) return;
          clearTimeout(debounce);
          debounce = setTimeout(() => {
            scan();
            onChange();
          }, 500);
        });
        watchedDir = d;
      } catch (e) {
        log(`Dossier de pochettes non surveillé : ${e.message}`);
      }
    }
  }

  const fileBase = (track) => {
    const { artist, title } = names(track);
    return safeName(artist ? `${artist} - ${title}` : title);
  };

  function find(track) {
    const { artist, title } = names(track);
    const tries = [
      `${artist} - ${title}`,
      `${title} - ${artist}`,
      `${track.artist} - ${track.title}`,
      title,
      track.title,
      track.album,
    ];
    for (const t of tries) {
      const p = t && index.get(norm(t));
      if (p && fs.existsSync(p)) return p;
    }
    return null;
  }

  function load(p) {
    try {
      let img = nativeImage.createFromPath(p);
      if (img.isEmpty()) return "";
      const { width } = img.getSize();
      if (width > 600) img = img.resize({ width: 600, quality: "good" });
      return img.toDataURL();
    } catch {
      return "";
    }
  }

  loadMissing();
  scan();

  return {
    dir,
    rescan: scan,
    fileBase,
    // Pochette perso du morceau (data URL) ou ""
    get(track) {
      const p = find(track);
      return p ? load(p) : "";
    },
    // Copie une image glissée sur l'île dans le dossier, avec le bon nom
    save(src, track) {
      if (!IMAGE.test(src) || !fs.existsSync(src)) return false;
      const dest = path.join(dir(), fileBase(track) + path.extname(src).toLowerCase());
      const old = index.get(norm(fileBase(track)));
      if (old && old !== dest) {
        try {
          fs.rmSync(old, { force: true }); // remplace l'ancienne image de ce morceau
        } catch {
          /* ancienne image gardée */
        }
      }
      fs.copyFileSync(src, dest);
      log(`Pochette ajoutée : ${path.basename(dest)}`);
      scan();
      return true;
    },
    markMissing(track) {
      const name = fileBase(track);
      if (missing.has(name) || index.has(norm(name))) return;
      missing.set(name, track.source);
      writeMissing();
    },
    missingCount: () => missing.size,
  };
}
