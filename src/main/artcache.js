// Cache des pochettes : chaque pochette trouvée (Windows ou Internet) est enregistrée
// dans %APPDATA%\Island\Cache pochettes. La fois suivante, elle s'affiche tout de suite,
// sans attendre Spotify, le navigateur ou une recherche en ligne.
import { app, nativeImage } from "electron";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { norm } from "./covers";

const MAX_FILES = 800; // ~25 Mo au maximum

export default function setupArtCache({ names, log }) {
  const dir = path.join(app.getPath("userData"), "Cache pochettes");
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (e) {
    log(`Cache des pochettes indisponible : ${e.message}`);
  }

  // Même morceau = même pochette, qu'il vienne de Spotify, Deezer ou du navigateur
  const fileFor = (track) => {
    const { artist, title } = names(track);
    const id = `${norm(artist)}|${norm(title)}`;
    if (id === "|") return null;
    return path.join(dir, crypto.createHash("sha1").update(id).digest("hex").slice(0, 20) + ".jpg");
  };

  function prune() {
    try {
      const files = fs
        .readdirSync(dir)
        .filter((f) => f.endsWith(".jpg"))
        .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }));
      if (files.length <= MAX_FILES) return;
      files.sort((a, b) => a.t - b.t);
      for (const { f } of files.slice(0, files.length - MAX_FILES)) fs.rmSync(path.join(dir, f), { force: true });
    } catch {
      /* pas grave */
    }
  }

  return {
    dir,
    // Pochette en cache (data URL) ou ""
    get(track) {
      const p = track && fileFor(track);
      if (!p || !fs.existsSync(p)) return "";
      try {
        const now = new Date();
        fs.utimesSync(p, now, now); // garde les pochettes récentes lors du nettoyage
        return `data:image/jpeg;base64,${fs.readFileSync(p).toString("base64")}`;
      } catch {
        return "";
      }
    },
    // Enregistre une pochette (data URL), réduite à 400 px pour rester léger
    save(track, dataUrl) {
      const p = track && fileFor(track);
      if (!p || !dataUrl) return;
      try {
        let img = nativeImage.createFromDataURL(dataUrl);
        if (img.isEmpty()) return;
        if (img.getSize().width > 400) img = img.resize({ width: 400, quality: "good" });
        fs.writeFileSync(p, img.toJPEG(88));
        prune();
      } catch (e) {
        log(`Pochette non mise en cache : ${e.message}`);
      }
    },
    remove(track) {
      const p = track && fileFor(track);
      if (p) fs.rmSync(p, { force: true });
    },
    clear() {
      let n = 0;
      try {
        for (const f of fs.readdirSync(dir)) {
          if (f.endsWith(".jpg")) {
            fs.rmSync(path.join(dir, f), { force: true });
            n++;
          }
        }
      } catch {
        /* rien à vider */
      }
      return n;
    },
    count() {
      try {
        return fs.readdirSync(dir).filter((f) => f.endsWith(".jpg")).length;
      } catch {
        return 0;
      }
    },
  };
}
