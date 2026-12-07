import setupShelf from "./main/shelf";
import setupNotifications from "./main/notifications";
import setupScreenshots from "./main/screenshots";
import setupCovers from "./main/covers";
import setupObs from "./main/obs";
import setupArtCache from "./main/artcache";
"use strict";
// Island — île façon MacBook pour Windows.
// Fork allégé de Ripple (https://github.com/TopMyster/Ripple, licence MIT).

const {
  app,
  BrowserWindow,
  screen,
  ipcMain,
  Tray,
  Menu,
  nativeImage,
  globalShortcut,
  shell,
  session,
  desktopCapturer,
  safeStorage,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const readline = require("node:readline");
const { spawn } = require("node:child_process");

// Fenêtre invisible qui contient l'île (assez grande pour l'île ouverte agrandie à 125 %)
const WIN_W = 800;
const WIN_H = 400;

let win = null;
let settingsWin = null;
let tray = null;
let helper = null;
let quitting = false;
let userHidden = false;
let lastState = null;
let lastArt = null;
let lastSys = null;
let shelf = null;
let notifications = null;
let screenshots = null;
let covers = null;
let artCache = null;
let obs = null;
let islandRect = null; // zone occupée par l'île dans la fenêtre (envoyée par l'interface)
let helperReady = false; // les touches volume ne sont interceptées que si le script tourne

// ================================================================ Réglages
const DEFAULTS = {
  restMode: "still", // forme affichée au repos : still | compact | large | hidden
  idleDisplay: "time", // quand rien ne joue : time | empty | hidden
  peekOnTrackChange: true,
  hideInFullscreen: true,
  volumeOsd: true,
  volumeStep: 2,
  lyricsInCompact: true,
  realVisualizer: true,
  blurBackground: true,
  accentMode: "artwork", // artwork | fixed
  fixedAccent: "#ff4f8b",
  scale: 1,
  animSpeed: "normal", // slow | normal | fast
  alertOutput: true,
  alertBattery: true,
  onlineArtwork: true,
  lyricsAtRest: true,
  lyricsWidth: "fixed", // fixed : l'île garde la même taille | fit : elle s'adapte à la phrase
  notifications: true,
  notifShowContent: true,
  notifIgnore: "",
  notifDuration: 5,
  callActivity: true,
  privacyDots: true,
  screenshotPreview: true,
  pomoFocus: 25,
  pomoShort: 5,
  pomoLong: 15,
  pomoCycles: 4,
  pomoAuto: true,
  focusDnd: true,
  city: "",
  shortcuts: { toggle: "Control+Alt+Space", next: "Control+Alt+Right", prev: "Control+Alt+Left" },
  autoLaunch: false,
  displayId: null,
  coversDir: "", // vide = Images\Island Pochettes
  obsEnabled: false,
  obsPort: 4455,
  obsPasswordEnc: "", // mot de passe OBS chiffré par Windows (jamais en clair)
};
let settings = structuredClone(DEFAULTS);
const settingsFile = () => path.join(app.getPath("userData"), "settings.json");

function loadSettings() {
  try {
    const saved = JSON.parse(fs.readFileSync(settingsFile(), "utf8"));
    settings = { ...structuredClone(DEFAULTS), ...saved, shortcuts: { ...DEFAULTS.shortcuts, ...saved.shortcuts } };
  } catch {
    settings = structuredClone(DEFAULTS);
  }
}

function saveSettings() {
  try {
    fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
  } catch (e) {
    console.error("Réglages non enregistrés :", e);
  }
  for (const w of [win, settingsWin]) w?.webContents.send("settings", publicSettings());
  buildTrayMenu();
}

// ================================================================ Journal (island.log)
const logFile = () => path.join(app.getPath("userData"), "island.log");
function log(message) {
  const line = `[${new Date().toLocaleString("fr-FR")}] ${message}\n`;
  console.log(line.trim());
  try {
    fs.appendFileSync(logFile(), line);
  } catch {
    /* pas grave */
  }
}
function trimLog() {
  try {
    if (fs.statSync(logFile()).size > 512 * 1024) fs.writeFileSync(logFile(), "");
  } catch {
    /* pas encore de journal */
  }
}

// ================================================================ Script Windows
const helperPath = () =>
  app.isPackaged
    ? path.join(process.resourcesPath, "helper.ps1")
    : path.join(app.getAppPath(), "src", "helper", "helper.ps1");

function startHelper() {
  if (process.platform !== "win32" || quitting) return;

  helper = spawn(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", helperPath()],
    { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] },
  );

  readline.createInterface({ input: helper.stdout }).on("line", (raw) => {
    const line = raw.replace(/^﻿/, "").trim();
    if (!line.startsWith("{")) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.type === "state") {
      lastState = msg;
      win?.webContents.send("media-state", msg);
      onStateArt(msg.track);
    } else if (msg.type === "art") {
      onHelperArt(msg);
    } else if (msg.type === "log") {
      log(`Script Windows : ${msg.message}`);
    } else if (msg.type === "sys") {
      screenshots?.onClipboardSeq(msg.clip);
      lastSys = msg;
      if (!helperReady) {
        helperReady = true;
        registerShortcuts();
      }
      win?.webContents.send("sys", msg);
      updateVisibility();
    } else if (msg.type === "error") {
      log(`Script Windows (erreur) : ${msg.message}`);
    }
  });

  helper.stderr.on("data", (d) => log(`helper.ps1 : ${d.toString().trim()}`));
  helper.on("exit", (code) => {
    log(`Script Windows arrêté (code ${code}), relance dans 3 s`);
    helper = null;
    helperReady = false;
    if (!quitting) registerShortcuts();
    if (!quitting) setTimeout(startHelper, 3000);
  });

  sendHwnd();
}

function sendHelper(cmd) {
  if (helper?.stdin.writable) helper.stdin.write(cmd + "\n");
}

function sendHwnd() {
  if (!win || !helper) return;
  const buf = win.getNativeWindowHandle();
  const hwnd = buf.length >= 8 ? buf.readBigUInt64LE(0) : BigInt(buf.readUInt32LE(0));
  sendHelper(`hwnd ${hwnd}`);
}

const COMMAND_OK =
  /^(toggle|next|prev|shuffle|repeat|mute|micmute|seek \d{1,10}|vol \d{1,3}|volstep -?\d{1,3}|select [^\r\n]{1,300}|focus [^\r\n]{1,300})$/;

ipcMain.on("media-command", (_e, cmd) => {
  if (typeof cmd === "string" && COMMAND_OK.test(cmd)) sendHelper(cmd);
});

// ================================================================ Plein écran
function updateVisibility() {
  if (!win) return;
  const hide = userHidden || (settings.hideInFullscreen && lastSys?.fullscreen);
  if (hide && win.isVisible()) win.hide();
  if (!hide && !win.isVisible()) {
    lastShape = "";
    applyShape();
    win.showInactive();
    win.setAlwaysOnTop(true, "screen-saver");
  }
}

// ================================================================ Internet (pochettes, paroles, météo)
const UA = "Island/1.0 (fork de Ripple, appli perso)";
const cache = new Map();

async function getJson(url) {
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function toDataUrl(url) {
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get("content-type") || "image/jpeg";
  return `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString("base64")}`;
}

const isBrowser = (id = "") => /chrome|msedge|firefox|308046b0af4a39cb|opera|brave/i.test(id);

// Nettoie les titres YouTube : "Artiste - Titre (Clip Officiel) [HD]" → artiste + titre
function cleanTrack(track) {
  let title = track.title || "";
  let artist = (track.artist || "").replace(/\s*-\s*Topic$/i, "").replace(/VEVO$/i, "").trim();
  title = title
    .replace(/\s*[([][^)\]]*(official|officiel|clip|lyric|paroles|audio|video|vidéo|visuali[sz]er|hd|4k|remaster|live|music)[^)\]]*[)\]]/gi, "")
    .replace(/\s*[|｜].*$/, "")
    .trim();
  if (isBrowser(track.source) && / [-–—] /.test(title)) {
    const [a, ...rest] = title.split(/ [-–—] /);
    artist = a.trim();
    title = rest.join(" - ").trim();
  }
  const titleNoFeat = title.replace(/\s*\(?(ft\.?|feat\.?|featuring)\s[^)]*\)?/i, "").trim();
  const mainArtist = artist.split(/\s*(,|&| x | feat\.?| ft\.?)\s*/i)[0];
  return { title: titleNoFeat || title, artist: mainArtist || artist };
}

// Recherche stricte : on n'accepte un résultat que si l'artiste ET le titre correspondent,
// sinon on préfère ne rien afficher plutôt qu'une mauvaise pochette.
const norm = (t = "") =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const close = (a, b) => {
  a = norm(a);
  b = norm(b);
  return !!a && !!b && (a === b || a.startsWith(b) || b.startsWith(a));
};

// Album connu (Spotify, Deezer, Apple Music...) : on cherche la pochette de l'ALBUM,
// plus fiable qu'une recherche par titre (évite la pochette d'un single ou d'une compil).
async function findAlbumOnline(artist, album) {
  if (!artist || !album) return null;
  const q = encodeURIComponent(`${artist} ${album}`);
  try {
    const it = await getJson(`https://itunes.apple.com/search?term=${q}&entity=album&limit=15&country=FR`);
    const hit = (it.results || []).find((r) => close(r.artistName, artist) && close(r.collectionName, album));
    if (hit?.artworkUrl100) {
      log(`Pochette d'album en ligne (iTunes) : ${hit.artistName} – ${hit.collectionName}`);
      return {
        art: await toDataUrl(hit.artworkUrl100.replace("100x100bb", "600x600bb")),
        itunesId: hit.collectionId,
      };
    }
  } catch (e) {
    log(`iTunes (album) : ${e.message}`);
  }
  try {
    const dq = encodeURIComponent(`artist:"${artist}" album:"${album}"`);
    const dz = await getJson(`https://api.deezer.com/search/album?q=${dq}&limit=15`);
    const hit = (dz.data || []).find((r) => close(r.artist?.name, artist) && close(r.title, album));
    const url = hit?.cover_xl || hit?.cover_big;
    if (url) {
      log(`Pochette d'album en ligne (Deezer) : ${hit.artist.name} – ${hit.title}`);
      return { art: await toDataUrl(url), deezerId: hit.id };
    }
  } catch (e) {
    log(`Deezer (album) : ${e.message}`);
  }
  return null;
}

async function findArtworkOnline(track) {
  const { title, artist } = cleanTrack(track);
  if (!title || !artist) return "";
  if (track.album && norm(track.album) !== norm(title)) {
    const hit = await findAlbumOnline(artist, track.album);
    if (hit?.art) return hit.art;
  }
  const q = encodeURIComponent(`${artist} ${title}`);
  try {
    const it = await getJson(`https://itunes.apple.com/search?term=${q}&entity=song&limit=15&country=FR`);
    const hit = (it.results || []).find((r) => close(r.artistName, artist) && close(r.trackName, title));
    if (hit?.artworkUrl100) {
      log(`Pochette en ligne (iTunes) : ${hit.artistName} – ${hit.trackName}`);
      return toDataUrl(hit.artworkUrl100.replace("100x100bb", "600x600bb"));
    }
  } catch (e) {
    log(`iTunes : ${e.message}`);
  }
  try {
    const dq = encodeURIComponent(`artist:"${artist}" track:"${title}"`);
    const dz = await getJson(`https://api.deezer.com/search?q=${dq}&limit=15`);
    const hit = (dz.data || []).find((r) => close(r.artist?.name, artist) && close(r.title, title));
    const url = hit?.album?.cover_xl || hit?.album?.cover_big;
    if (url) {
      log(`Pochette en ligne (Deezer) : ${hit.artist.name} – ${hit.title}`);
      return toDataUrl(url);
    }
  } catch (e) {
    log(`Deezer : ${e.message}`);
  }
  log(`Pas de pochette sûre trouvée en ligne pour « ${artist} – ${title} »`);
  return "";
}

// Précharge tous les titres de l'album : ils pointeront vers la même pochette.
// Une seule fois par album (titres récupérés sur iTunes, sinon Deezer).
const preloading = new Set();
async function preloadAlbum(track) {
  if (!artCache || !track?.album) return;
  const { artist } = cleanTrack(track);
  const album = track.album;
  const id = `${norm(artist)}|${norm(album)}`;
  if (!artist || preloading.has(id) || artCache.isPreloaded(artist, album) || !artCache.hasAlbum(artist, album)) return;
  preloading.add(id);
  try {
    let titles = [];
    try {
      const q = encodeURIComponent(`${artist} ${album}`);
      const it = await getJson(`https://itunes.apple.com/search?term=${q}&entity=album&limit=15&country=FR`);
      const hit = (it.results || []).find((r) => close(r.artistName, artist) && close(r.collectionName, album));
      if (hit) {
        const list = await getJson(`https://itunes.apple.com/lookup?id=${hit.collectionId}&entity=song&country=FR`);
        titles = (list.results || []).filter((r) => r.wrapperType === "track").map((r) => r.trackName);
      }
    } catch (e) {
      log(`Titres de l'album (iTunes) : ${e.message}`);
    }
    if (!titles.length) {
      try {
        const dq = encodeURIComponent(`artist:"${artist}" album:"${album}"`);
        const dz = await getJson(`https://api.deezer.com/search/album?q=${dq}&limit=15`);
        const hit = (dz.data || []).find((r) => close(r.artist?.name, artist) && close(r.title, album));
        if (hit) {
          const list = await getJson(`https://api.deezer.com/album/${hit.id}/tracks?limit=100`);
          titles = (list.data || []).map((r) => r.title);
        }
      } catch (e) {
        log(`Titres de l'album (Deezer) : ${e.message}`);
      }
    }
    if (titles.length) {
      const n = artCache.linkAlbumTracks(artist, album, titles);
      log(`Album « ${album} » : ${titles.length} titres, ${n} préchargés avec la même pochette`);
    } else {
      artCache.linkAlbumTracks(artist, album, []); // on ne réessaie pas à chaque écoute
      log(`Album « ${album} » : liste des titres introuvable, pochette gardée pour l'album`);
    }
  } finally {
    preloading.delete(id);
  }
}

// Pochette, par ordre de priorité :
//   1. ton dossier de pochettes perso (pour remplacer ou compléter)
//   2. celle fournie par Windows (Spotify, navigateur...)
//   3. celle déjà téléchargée (cache) : affichée tout de suite, sans attendre
//   4. celle trouvée en ligne (iTunes, Deezer), seulement si le résultat est sûr
// Chaque pochette trouvée (2 ou 4) est enregistrée dans le cache pour la prochaine fois.
// Si rien n'est trouvé, le morceau est ajouté à « Pochettes manquantes.txt ».
const artState = { key: null, local: "", win: "", cached: "", online: "", onlineFailed: false, track: null, saved: false };

function cacheArt(art) {
  if (!artCache || !art || artState.saved || !artState.track) return;
  artState.saved = true;
  const track = artState.track;
  artCache.save(track, art);
  // Album connu : on précharge tous ses titres avec cette même pochette
  if (track.album) preloadAlbum(track).catch((e) => log(`Préchargement de l'album : ${e.message}`));
}

function emitArt() {
  const art = artState.local || artState.win || artState.cached || artState.online || "";
  const missing = !art && artState.onlineFailed;
  lastArt = {
    type: "art",
    key: artState.key,
    art,
    missing,
    expectedName: artState.track && covers ? covers.fileBase(artState.track) : "",
  };
  if (missing && artState.track) covers?.markMissing(artState.track);
  win?.webContents.send("media-art", lastArt);
}

function resetArt(track) {
  artState.key = track?.key || null;
  artState.track = track || null;
  artState.local = track && covers ? covers.get(track) : "";
  artState.cached = track && artCache && !artState.local ? artCache.get(track) : "";
  artState.win = "";
  artState.online = "";
  artState.onlineFailed = false;
  artState.saved = false;
  artState.full = Boolean(track && "album" in track); // morceau complet (venant de l'état, avec l'album)
  if (artState.local) log(`Pochette perso utilisée : ${covers.fileBase(track)}`);
}

function onHelperArt(msg) {
  if (msg.key !== artState.key) {
    const t = lastState?.track?.key === msg.key ? lastState.track : { key: msg.key, ...splitKey(msg.key) };
    resetArt(t);
  }
  if (msg.art) {
    if (!artState.win) log(`Pochette fournie par Windows (${msg.key.split("|")[0]})`);
    artState.win = msg.art;
    // On attend d'avoir le morceau complet (avec l'album) pour l'enregistrer
    if (artState.full) cacheArt(msg.art);
  }
  emitArt();
}

// "Spotify.exe|Titre|Artiste" → { source, title, artist }
function splitKey(key) {
  const [source = "", title = "", artist = ""] = key.split("|");
  return { source, title, artist };
}

function onStateArt(track) {
  if (!track?.key) return;
  if (track.key !== artState.key) {
    resetArt(track);
    emitArt();
  } else if (!artState.full) {
    // Le morceau complet (avec l'album) arrive après la pochette : on le garde,
    // et on vérifie le cache de l'album s'il n'y avait rien pour le titre seul
    artState.track = track;
    artState.full = true;
    if (!artState.cached && !artState.local && artCache) {
      artState.cached = artCache.get(track);
      if (artState.cached) emitArt();
    }
    if (artState.win) cacheArt(artState.win);
  }
  // Pochette déjà en cache mais album pas encore préchargé (ancien cache)
  if (artState.cached && track.album && artCache) preloadAlbum(track).catch(() => {});
  // Déjà une pochette (perso, Windows ou cache) : pas besoin de chercher en ligne
  if (artState.local || artState.win || artState.cached || artState.online || artState.onlineFailed) return;
  const key = track.key;
  const ck = `art|${key}`;
  if (!cache.has(ck)) {
    // On laisse 4 s à Windows pour fournir sa pochette avant de chercher en ligne
    cache.set(
      ck,
      new Promise((r) => setTimeout(r, 4000))
        .then(() =>
          artState.key === key && !artState.win && settings.onlineArtwork ? findArtworkOnline(track) : "",
        )
        .catch((e) => {
          log(`Pochette en ligne : ${e.message}`);
          return "";
        }),
    );
  }
  cache.get(ck).then((art) => {
    if (artState.key !== key || artState.win || artState.local || artState.cached) return;
    if (art) {
      if (artState.online !== art) {
        artState.online = art;
        cacheArt(art);
        emitArt();
      }
    } else if (!artState.onlineFailed) {
      artState.onlineFailed = true;
      emitArt();
    }
  });
}

// Le dossier de pochettes a changé (image ajoutée / supprimée)
function onCoversChanged() {
  if (!artState.track) return;
  const local = covers.get(artState.track);
  if (local !== artState.local) {
    artState.local = local;
    if (local) log(`Pochette perso utilisée : ${covers.fileBase(artState.track)}`);
    emitArt();
  }
}

function parseLrc(lrc) {
  const lines = [];
  for (const row of lrc.split(/\r?\n/)) {
    const stamps = [...row.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    const text = row.replace(/\[[^\]]*\]/g, "").trim();
    for (const m of stamps) lines.push({ t: Math.round((+m[1] * 60 + +m[2]) * 1000), text });
  }
  return lines.sort((a, b) => a.t - b.t);
}

async function fetchLyrics(track) {
  const { title, artist } = cleanTrack(track);
  const params = new URLSearchParams({ track_name: title, artist_name: artist });
  let hit = null;
  try {
    const p2 = new URLSearchParams(params);
    if (track.album) p2.set("album_name", track.album);
    if (track.duration > 0) p2.set("duration", String(Math.round(track.duration / 1000)));
    hit = await getJson(`https://lrclib.net/api/get?${p2}`);
  } catch { /* on tente la recherche */ }
  if (!hit?.syncedLyrics && !hit?.plainLyrics) {
    try {
      const list = await getJson(`https://lrclib.net/api/search?${params}`);
      hit = list.find((x) => x.syncedLyrics) || list.find((x) => x.plainLyrics) || null;
    } catch { /* pas de paroles */ }
  }
  if (!hit) return { synced: [], plain: "" };
  return {
    synced: hit.syncedLyrics ? parseLrc(hit.syncedLyrics) : [],
    plain: hit.plainLyrics || "",
    instrumental: Boolean(hit.instrumental),
  };
}

ipcMain.handle("get-lyrics", (_e, track) => {
  if (!track?.key) return { synced: [], plain: "" };
  const ck = `lyr|${track.key}`;
  if (!cache.has(ck)) cache.set(ck, fetchLyrics(track).catch(() => ({ synced: [], plain: "" })));
  return cache.get(ck);
});

async function fetchWeather(city) {
  const geo = await getJson(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=fr`,
  );
  const place = geo.results?.[0];
  if (!place) return { error: `Ville introuvable : ${city}` };
  const w = await getJson(
    `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
      "&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,is_day" +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=4",
  );
  return {
    city: place.name,
    current: w.current,
    daily: (w.daily?.time || []).map((d, i) => ({
      date: d,
      code: w.daily.weather_code[i],
      max: w.daily.temperature_2m_max[i],
      min: w.daily.temperature_2m_min[i],
    })),
  };
}

ipcMain.handle("get-weather", async () => {
  const city = (settings.city || "").trim();
  if (!city) return { error: "no-city" };
  const ck = `wx|${city.toLowerCase()}`;
  const hit = cache.get(ck);
  if (hit && Date.now() - hit.at < 15 * 60 * 1000) return hit.data;
  try {
    const data = await fetchWeather(city);
    cache.set(ck, { at: Date.now(), data });
    return data;
  } catch {
    return { error: "Météo indisponible (pas de connexion ?)" };
  }
});

// ================================================================ IPC divers
ipcMain.handle("get-initial", () => ({
  state: lastState,
  art: lastArt,
  sys: lastSys,
  obs: obs?.state() || null,
  settings: publicSettings(),
}));

// La souris traverse la fenêtre, sauf quand le curseur est sur l'île (ou juste à côté).
// Deux sources : la position du curseur (marche aussi pendant un glisser-déposer)
// et le survol signalé par l'interface (marche même si la zone envoyée est en retard).
// L'état est ré-appliqué toutes les secondes : corrige l'île « survolable mais pas cliquable ».
// Sous Windows, la fenêtre est découpée à la forme de l'île (setShape) :
// en dehors, la souris passe à travers nativement ; sur l'île, tout est cliquable.
// Plus besoin de deviner où est le curseur (cause du bug « survolable mais pas cliquable »).
const USE_SHAPE = process.platform === "win32";
let lastShape = "";
function applyShape() {
  if (!USE_SHAPE || !win || !islandRect) return;
  const r = islandRect;
  const side = Math.max(14, r.pad || 0); // oreilles de l'encoche + ombre
  const x = Math.max(0, Math.floor(r.x - side));
  const w = Math.min(WIN_W - x, Math.ceil(r.w + side * 2));
  const h = Math.min(WIN_H, Math.ceil(r.y + r.h + Math.max(8, r.pad || 0)));
  const k = `${x}|${w}|${h}`;
  if (k === lastShape) return;
  lastShape = k;
  try {
    win.setShape([{ x, y: 0, width: w, height: h }]);
  } catch (e) {
    log(`Forme de la fenêtre : ${e.message}`);
  }
}
ipcMain.on("island-rect", (_e, r) => {
  if (r && [r.x, r.y, r.w, r.h].every(Number.isFinite)) {
    islandRect = r;
    applyShape();
  }
});
let rendererHover = false;
ipcMain.on("island-hover", (_e, v) => {
  rendererHover = Boolean(v);
  applyMouse(true);
});
let ignoringMouse = true;
let lastMouseApply = 0;
function cursorInside() {
  if (!win || !islandRect) return false;
  const c = screen.getCursorScreenPoint();
  const b = win.getBounds();
  const m = 14;
  return (
    c.x >= b.x + islandRect.x - m &&
    c.x <= b.x + islandRect.x + islandRect.w + m &&
    c.y >= b.y - 2 &&
    c.y <= b.y + islandRect.y + islandRect.h + 8
  );
}
function applyMouse(force = false) {
  if (USE_SHAPE || !win || !win.isVisible()) return; // Windows : géré par la forme de la fenêtre
  const ignore = !(cursorInside() || (rendererHover && cursorNear()));
  const now = Date.now();
  if (!force && ignore === ignoringMouse && now - lastMouseApply < 1000) return;
  ignoringMouse = ignore;
  lastMouseApply = now;
  win.setIgnoreMouseEvents(ignore, { forward: true });
}
// Garde-fou : le survol signalé ne compte que si le curseur est encore dans la fenêtre
function cursorNear() {
  const c = screen.getCursorScreenPoint();
  const b = win.getBounds();
  return c.x >= b.x && c.x <= b.x + b.width && c.y >= b.y && c.y <= b.y + b.height;
}
function watchCursor() {
  setInterval(() => applyMouse(), 60);
}

// Ce que l'interface reçoit : tout sauf le mot de passe OBS
const publicSettings = () => {
  const { obsPasswordEnc, ...rest } = settings;
  return { ...rest, obsPasswordSet: Boolean(obsPasswordEnc) };
};
function obsPassword() {
  if (!settings.obsPasswordEnc) return "";
  try {
    return safeStorage.decryptString(Buffer.from(settings.obsPasswordEnc, "base64"));
  } catch {
    return "";
  }
}
const coversDir = () => settings.coversDir || path.join(app.getPath("pictures"), "Island Pochettes");

ipcMain.handle("set-settings", (_e, rawPatch) => {
  if (!rawPatch || typeof rawPatch !== "object") return { settings: publicSettings() };
  const { obsPassword: pw, obsPasswordSet, obsPasswordEnc, ...patch } = rawPatch;
  if (typeof pw === "string") {
    try {
      patch.obsPasswordEnc = pw ? safeStorage.encryptString(pw).toString("base64") : "";
    } catch (e) {
      log(`Mot de passe OBS non chiffré : ${e.message}`);
    }
  }
  const next = { ...settings, ...patch };
  if (patch.shortcuts) next.shortcuts = { ...settings.shortcuts, ...patch.shortcuts };
  const prev = settings;
  settings = next;
  const errors = registerShortcuts();
  if (errors.length && patch.shortcuts) {
    settings = prev; // raccourci refusé : on revient en arrière
    registerShortcuts();
  }
  if ("autoLaunch" in patch) applyAutoLaunch();
  if ("displayId" in patch) placeWindow();
  if ("hideInFullscreen" in patch) updateVisibility();
  applyFeatureSettings();
  if (["obsEnabled", "obsPort", "obsPasswordEnc"].some((k) => k in patch)) obs?.restart();
  if ("coversDir" in patch && covers) {
    covers.rescan();
    onCoversChanged();
  }
  saveSettings();
  return { settings: publicSettings(), errors };
});

ipcMain.handle("reset-settings", () => {
  settings = structuredClone(DEFAULTS);
  registerShortcuts();
  applyFeatureSettings();
  applyAutoLaunch();
  placeWindow();
  obs?.restart();
  saveSettings();
  return { settings: publicSettings() };
});

ipcMain.handle("get-displays", () =>
  screen.getAllDisplays().map((d, i) => ({ id: d.id, label: `Écran ${i + 1} (${d.size.width}×${d.size.height})` })),
);

ipcMain.on("open-settings", () => openSettings());

// Diagnostic : on note dans le journal les premiers clics reçus par l'île
let clicksLogged = 0;
ipcMain.on("island-click", (_e, info) => {
  if (clicksLogged >= 3) return;
  clicksLogged++;
  log(`Clic reçu par l'île (${String(info).slice(0, 40)})`);
});

ipcMain.handle("get-status", () => ({
  notifications: notifications?.status() || "Désactivées",
  logPath: logFile(),
  coversDir: coversDir(),
  missingCovers: covers?.missingCount() || 0,
  cachedCovers: artCache?.count() || 0,
  obs: obs?.state() || null,
}));
ipcMain.on("covers-open", () => shell.openPath(covers ? covers.dir() : coversDir()));
ipcMain.handle("art-cache-clear", () => {
  const n = artCache?.clear() || 0;
  log(`Cache des pochettes vidé (${n} images)`);
  return n;
});
// Image glissée sur la pochette vide → enregistrée comme pochette du morceau en cours
ipcMain.handle("cover-set", (_e, p) => {
  const track = artState.track;
  if (!covers || !track || typeof p !== "string") return false;
  try {
    const ok = covers.save(p, track);
    if (ok) onCoversChanged();
    return ok;
  } catch (e) {
    log(`Pochette non ajoutée : ${e.message}`);
    return false;
  }
});
ipcMain.on("obs-command", (_e, cmd) => obs?.command(String(cmd)));
ipcMain.on("open-log", () => shell.openPath(logFile()));

// Actions sur l'aperçu de capture d'écran
const shotOk = (p) => typeof p === "string" && screenshots?.isKnown(p) && fs.existsSync(p);
function shotAction(name, p, fn) {
  if (!shotOk(p)) {
    log(`Capture (${name}) refusée : fichier inconnu ou introuvable (${p})`);
    return 0;
  }
  return fn();
}
ipcMain.on("shot-open", (_e, p) =>
  shotAction("ouvrir", p, () => shell.openPath(p).then((err) => err && log(`Ouvrir la capture : ${err}`))),
);
ipcMain.on("shot-reveal", (_e, p) => shotAction("dossier", p, () => shell.showItemInFolder(p)));
ipcMain.handle("shot-shelf", async (_e, p) => shotAction("tiroir", p, () => shelf.add([p])));
ipcMain.on("shot-drag", (e, p) => shotOk(p) && shelf.startDrag(e.sender, p, ""));

function applyFeatureSettings() {
  if (settings.notifications) notifications?.start();
  else notifications?.stop();
  screenshots?.setEnabled(settings.screenshotPreview);
}

// ================================================================ Fenêtres
function targetDisplay() {
  return (
    screen.getAllDisplays().find((d) => String(d.id) === String(settings.displayId)) ||
    screen.getPrimaryDisplay()
  );
}

function placeWindow() {
  if (!win) return;
  const { x, y, width } = targetDisplay().bounds;
  win.setBounds({ x: Math.round(x + (width - WIN_W) / 2), y, width: WIN_W, height: WIN_H });
}

function loadRenderer(w, hash = "") {
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    w.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL + (hash ? `#${hash}` : ""));
  } else {
    w.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`), { hash });
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: WIN_W,
    height: WIN_H,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    // Pas de "focusable: false" : sous Windows ça peut bloquer les clics (le survol marche
    // mais les clics n'arrivent pas). La fenêtre s'affiche sans prendre le focus (showInactive).
    acceptFirstMouse: true,
    type: "toolbar",
    icon: iconPath(),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      devTools: !app.isPackaged,
      backgroundThrottling: false,
    },
  });

  placeWindow();
  if (USE_SHAPE) {
    // Forme de départ (petite encoche au centre) avant que l'interface envoie la vraie
    win.setShape([{ x: Math.round(WIN_W / 2 - 110), y: 0, width: 220, height: 44 }]);
  } else {
    win.setIgnoreMouseEvents(true, { forward: true });
  }

  win.once("ready-to-show", () => {
    updateVisibility();
    sendHwnd();
  });
  win.on("closed", () => (win = null));
  loadRenderer(win);
}

function openSettings() {
  if (settingsWin) {
    settingsWin.show();
    settingsWin.focus();
    return;
  }
  settingsWin = new BrowserWindow({
    width: 560,
    height: 720,
    minWidth: 480,
    minHeight: 500,
    title: "Réglages — Island",
    backgroundColor: "#111113",
    autoHideMenuBar: true,
    icon: iconPath(),
    webPreferences: { preload: path.join(__dirname, "preload.js"), devTools: !app.isPackaged },
  });
  settingsWin.on("closed", () => (settingsWin = null));
  loadRenderer(settingsWin, "settings");
}

// ================================================================ Zone de notification
function iconPath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, "icon.png")
    : path.join(app.getAppPath(), "src", "assets", "icons", "icon.png");
}

function buildTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: "Afficher / masquer l'île",
        click: () => {
          userHidden = !userHidden;
          updateVisibility();
        },
      },
      { label: "Réglages…", click: openSettings },
      { label: "Ouvrir le journal (diagnostic)", click: () => shell.openPath(logFile()) },
      { type: "separator" },
      {
        label: "Paroles dans l'encoche",
        type: "checkbox",
        checked: settings.lyricsAtRest || settings.lyricsInCompact,
        click: (item) => {
          settings.lyricsAtRest = item.checked;
          settings.lyricsInCompact = item.checked;
          saveSettings();
        },
      },
      {
        label: "Masquer en plein écran",
        type: "checkbox",
        checked: settings.hideInFullscreen,
        click: (item) => {
          settings.hideInFullscreen = item.checked;
          updateVisibility();
          saveSettings();
        },
      },
      {
        label: "Lancer au démarrage de Windows",
        type: "checkbox",
        checked: settings.autoLaunch,
        click: (item) => {
          settings.autoLaunch = item.checked;
          applyAutoLaunch();
          saveSettings();
        },
      },
      { type: "separator" },
      { label: "Quitter", click: () => app.quit() },
    ]),
  );
}

function createTray() {
  try {
    tray = new Tray(nativeImage.createFromPath(iconPath()).resize({ width: 16, height: 16 }));
    tray.setToolTip("Island");
    tray.on("click", openSettings);
    buildTrayMenu();
  } catch (e) {
    console.error("Icône de notification indisponible :", e);
  }
}

function applyAutoLaunch() {
  if (process.platform !== "win32" || !app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: settings.autoLaunch, path: app.getPath("exe") });
}

// ================================================================ Raccourcis
// Retourne la liste des raccourcis refusés (déjà utilisés ailleurs ou invalides)
function registerShortcuts() {
  globalShortcut.unregisterAll();
  const errors = [];
  const reg = (accel, fn, label) => {
    if (!accel) return;
    try {
      if (!globalShortcut.register(accel, fn)) errors.push(label);
    } catch {
      errors.push(label);
    }
  };
  reg(settings.shortcuts.toggle, () => sendHelper("toggle"), "toggle");
  reg(settings.shortcuts.next, () => sendHelper("next"), "next");
  reg(settings.shortcuts.prev, () => sendHelper("prev"), "prev");

  // Touches volume du clavier : on les intercepte pour afficher le volume dans l'île
  // à la place de l'indicateur de Windows.
  if (settings.volumeOsd && helperReady) {
    const step = Math.max(1, Math.min(10, Number(settings.volumeStep) || 2));
    reg("VolumeUp", () => sendHelper(`volstep ${step}`), "volume");
    reg("VolumeDown", () => sendHelper(`volstep -${step}`), "volume");
    reg("VolumeMute", () => sendHelper("mute"), "volume");
  }
  return errors;
}

// ================================================================ Démarrage
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", openSettings);

  app.whenReady().then(() => {
    loadSettings();
    trimLog();
    log(`Démarrage d'Island ${app.getVersion()} (Electron ${process.versions.electron})`);

    // Capture du son de Windows pour les ondes qui réagissent à la musique
    session.defaultSession.setDisplayMediaRequestHandler(
      (_req, callback) => {
        desktopCapturer
          .getSources({ types: ["screen"] })
          .then((sources) => callback({ video: sources[0], audio: "loopback" }))
          .catch(() => callback({}));
      },
      { useSystemPicker: false },
    );

    createWindow();
    createTray();
    startHelper();
    if (!USE_SHAPE) watchCursor();

    shelf = setupShelf({ getWindows: () => [win], iconPath, log });
    notifications = setupNotifications({
      log,
      onNotification: (n) => {
        const ignored = (settings.notifIgnore || "")
          .split(",")
          .map((x) => x.trim().toLowerCase())
          .filter(Boolean);
        if (ignored.some((x) => n.app.toLowerCase().includes(x))) return;
        win?.webContents.send("notification", n);
      },
    });
    screenshots = setupScreenshots({ log, onShot: (shot) => win?.webContents.send("screenshot", shot) });
    covers = setupCovers({ getDir: coversDir, names: cleanTrack, log, onChange: onCoversChanged });
    artCache = setupArtCache({ names: cleanTrack, log });
    obs = setupObs({
      getSettings: () => ({ ...settings, obsPassword: obsPassword() }),
      log,
      onState: (st) => {
        for (const w of [win, settingsWin]) w?.webContents.send("obs", st);
      },
    });
    obs.restart();
    onCoversChanged(); // pochette perso pour le morceau déjà en cours
    if (artState.track && !artState.local && !artState.cached) {
      artState.cached = artCache.get(artState.track);
      if (artState.cached) emitArt();
    }
    applyFeatureSettings();
    registerShortcuts();
    applyAutoLaunch();

    const refresh = () => {
      placeWindow();
      buildTrayMenu();
    };
    screen.on("display-added", refresh);
    screen.on("display-removed", refresh);
    screen.on("display-metrics-changed", refresh);
  });

  app.on("before-quit", () => {
    quitting = true;
    notifications?.stop();
    globalShortcut.unregisterAll();
    try {
      helper?.stdin.end();
      helper?.kill();
    } catch {
      /* déjà fermé */
    }
  });

  app.on("window-all-closed", () => {
    /* l'appli reste dans la zone de notification */
  });
}

