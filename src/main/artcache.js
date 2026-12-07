// Cache des pochettes, dans %APPDATA%\Island\Cache pochettes.
//
// Une image par ALBUM, pas par morceau : tous les titres d'un même album
// pointent vers la même image (index.json). Quand l'album est connu, la liste
// de ses titres est récupérée une fois (iTunes) et ils sont tous préchargés :
// ils auront leur pochette instantanément, même joués depuis YouTube.
import { app, nativeImage } from "electron";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { norm } from "./covers";

const MAX_FILES = 800; // ~25 Mo au maximum
const sha = (t) => crypto.createHash("sha1").update(t).digest("hex").slice(0, 20);

export default function setupArtCache({ names, log }) {
  const dir = path.join(app.getPath("userData"), "Cache pochettes");
  const indexFile = path.join(dir, "index.json");
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (e) {
    log(`Cache des pochettes indisponible : ${e.message}`);
  }

  // index : { tracks: { "artiste|titre": "fichier.jpg" }, albums: { "artiste|album": "fichier.jpg" }, preloaded: { "artiste|album": true } }
  let index = { tracks: {}, albums: {}, preloaded: {} };
  try {
    index = { ...index, ...JSON.parse(fs.readFileSync(indexFile, "utf8")) };
  } catch {
    /* premier lancement */
  }
  let saveTimer = null;
  const saveIndex = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        fs.writeFileSync(indexFile, JSON.stringify(index));
      } catch (e) {
        log(`Index du cache non enregistré : ${e.message}`);
      }
    }, 500);
  };

  // Clés normalisées (même morceau = même clé, quelle que soit l'appli)
  const trackKey = (artist, title) => {
    const k = `${norm(artist)}|${norm(title)}`;
    return k === "|" || !norm(title) ? null : k;
  };
  const albumKey = (artist, album) => (norm(artist) && norm(album) ? `${norm(artist)}|${norm(album)}` : null);
  const keysOf = (track) => {
    const { artist, title } = names(track);
    return { t: trackKey(artist, title), a: albumKey(artist, track.album || "") };
  };

  const exists = (file) => file && fs.existsSync(path.join(dir, file));
  const read = (file) => {
    const p = path.join(dir, file);
    const now = new Date();
    try {
      fs.utimesSync(p, now, now); // garde les pochettes récentes lors du nettoyage
    } catch {
      /* pas grave */
    }
    return `data:image/jpeg;base64,${fs.readFileSync(p).toString("base64")}`;
  };

  function prune() {
    try {
      const files = fs
        .readdirSync(dir)
        .filter((f) => f.endsWith(".jpg"))
        .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }));
      if (files.length <= MAX_FILES) return;
      files.sort((a, b) => a.t - b.t);
      const removed = new Set(files.slice(0, files.length - MAX_FILES).map((x) => x.f));
      for (const f of removed) fs.rmSync(path.join(dir, f), { force: true });
      for (const map of [index.tracks, index.albums]) for (const k of Object.keys(map)) if (removed.has(map[k])) delete map[k];
      saveIndex();
    } catch {
      /* pas grave */
    }
  }

  return {
    dir,
    keysOf,

    // Pochette en cache pour ce morceau : d'abord le morceau, puis son album
    get(track) {
      if (!track) return "";
      const { t, a } = keysOf(track);
      try {
        if (t && exists(index.tracks[t])) return read(index.tracks[t]);
        if (a && exists(index.albums[a])) {
          if (t) {
            index.tracks[t] = index.albums[a]; // lien direct pour la prochaine fois
            saveIndex();
          }
          return read(index.albums[a]);
        }
        // Ancien format (une image par morceau, nommée d'après le morceau)
        const legacy = t && `${sha(t)}.jpg`;
        if (legacy && exists(legacy)) return read(legacy);
      } catch {
        /* fichier abîmé */
      }
      return "";
    },

    // Enregistre une pochette : une seule image pour tout l'album s'il est connu
    save(track, dataUrl) {
      if (!track || !dataUrl) return null;
      const { t, a } = keysOf(track);
      if (!t && !a) return null;
      try {
        let img = nativeImage.createFromDataURL(dataUrl);
        if (img.isEmpty()) return null;
        if (img.getSize().width > 400) img = img.resize({ width: 400, quality: "good" });
        const file = `${sha(a ? `album:${a}` : `track:${t}`)}.jpg`;
        fs.writeFileSync(path.join(dir, file), img.toJPEG(88));
        if (t) index.tracks[t] = file;
        if (a) index.albums[a] = file;
        saveIndex();
        prune();
        return file;
      } catch (e) {
        log(`Pochette non mise en cache : ${e.message}`);
        return null;
      }
    },

    // Associe une liste de titres de l'album à son image (préchargement)
    linkAlbumTracks(artist, album, titles) {
      const a = albumKey(artist, album);
      const file = a && index.albums[a];
      if (!file) return 0;
      let n = 0;
      for (const title of titles) {
        const t = trackKey(artist, title);
        if (t && !index.tracks[t]) {
          index.tracks[t] = file;
          n++;
        }
      }
      index.preloaded[a] = true;
      saveIndex();
      return n;
    },
    isPreloaded: (artist, album) => Boolean(index.preloaded[albumKey(artist, album)]),
    hasAlbum: (artist, album) => exists(index.albums[albumKey(artist, album)]),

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
      index = { tracks: {}, albums: {}, preloaded: {} };
      saveIndex();
      return n;
    },
    count() {
      let images = 0;
      try {
        images = fs.readdirSync(dir).filter((f) => f.endsWith(".jpg")).length;
      } catch {
        /* dossier absent */
      }
      return { images, tracks: Object.keys(index.tracks).length, albums: Object.keys(index.albums).length };
    },
  };
}
