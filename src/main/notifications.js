// Notifications Windows (Discord, WhatsApp, mails...) affichées dans l'île.
// Windows range toutes les notifications dans une petite base SQLite :
// %LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db
// On la lit en lecture seule toutes les 1,5 s pour repérer les nouvelles.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DB = path.join(process.env.LOCALAPPDATA || "", "Microsoft", "Windows", "Notifications", "wpndatabase.db");

function appName(id = "") {
  const s = id.toLowerCase();
  const known = [
    [/discord/, "Discord"], [/whatsapp/, "WhatsApp"], [/telegram/, "Telegram"], [/signal/, "Signal"],
    [/messenger/, "Messenger"], [/instagram/, "Instagram"], [/teams/, "Teams"], [/slack/, "Slack"],
    [/outlook|olk/, "Outlook"], [/windowscommunicationsapps|mail/, "Courrier"], [/thunderbird/, "Thunderbird"],
    [/spotify/, "Spotify"], [/steam/, "Steam"], [/msedge/, "Edge"], [/chrome/, "Chrome"], [/firefox/, "Firefox"],
    [/phonelink|yourphone/, "Mobile connecté"], [/windows\.systemtoast|microsoft\.windows/, "Windows"],
  ];
  for (const [re, name] of known) if (re.test(s)) return name;
  const last = id.split(/[.!_\\]/).filter(Boolean).pop() || "Notification";
  return last.replace(/\.exe$/i, "");
}

const decode = (t) =>
  t
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, "&");

function readImage(src) {
  try {
    if (!src || /^https?:/i.test(src)) return "";
    const p = src.startsWith("file:") ? fileURLToPath(src) : src;
    const st = fs.statSync(p);
    if (st.size > 2e6) return "";
    const ext = path.extname(p).slice(1).toLowerCase().replace("jpg", "jpeg") || "png";
    return `data:image/${ext};base64,${fs.readFileSync(p).toString("base64")}`;
  } catch {
    return "";
  }
}

function parse(row) {
  const xml = Buffer.from(row.payload || []).toString("utf8");
  if (!xml.includes("<toast")) return null;
  const texts = [...xml.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/gi)]
    .map((m) => decode(m[1]).trim())
    .filter(Boolean);
  if (!texts.length) return null;
  const images = [...xml.matchAll(/<image\b[^>]*>/gi)].map((m) => m[0]);
  const tag = images.find((t) => /appLogoOverride/i.test(t)) || images[0] || "";
  const src = (tag.match(/\bsrc=["']([^"']+)["']/i) || [])[1];
  return {
    id: String(row.id),
    appId: row.app || "",
    app: appName(row.app || ""),
    title: texts[0],
    body: texts.slice(1).join("\n"),
    image: readImage(src),
  };
}

export default function setupNotifications({ log, onNotification }) {
  let db = null;
  let lastId = 0;
  let timer = null;
  let status = "Désactivées";

  function open() {
    let sqlite = null;
    try {
      sqlite = process.getBuiltinModule ? process.getBuiltinModule("node:sqlite") : require("node:sqlite");
    } catch (e) {
      log(`Notifications : module SQLite indisponible (${e.message})`);
    }
    if (!sqlite?.DatabaseSync) {
      status = "Indisponibles : cette version d'Electron n'a pas SQLite";
      return false;
    }
    if (!fs.existsSync(DB)) {
      status = "Indisponibles : base des notifications introuvable";
      return false;
    }
    try {
      db = new sqlite.DatabaseSync(DB, { readOnly: true });
      lastId = Number(db.prepare("SELECT MAX(Id) AS m FROM Notification").get()?.m || 0);
      status = "Actives";
      return true;
    } catch (e) {
      status = `Indisponibles : ${e.message}`;
      log(`Notifications : ${e.message}`);
      db = null;
      return false;
    }
  }

  function poll() {
    if (!db) return;
    try {
      const rows = db
        .prepare(
          `SELECT n.Id AS id, n.Payload AS payload, h.PrimaryId AS app
             FROM Notification n LEFT JOIN NotificationHandler h ON h.RecordId = n.HandlerId
            WHERE n.Id > ? AND n.Type = 'toast' ORDER BY n.Id`,
        )
        .all(lastId);
      for (const r of rows) {
        lastId = Math.max(lastId, Number(r.id));
        const n = parse(r);
        if (n) onNotification(n);
      }
    } catch (e) {
      log(`Notifications (lecture) : ${e.message}`);
    }
  }

  return {
    start() {
      if (timer || process.platform !== "win32") return;
      if (!db && !open()) return;
      timer = setInterval(poll, 1500);
    },
    stop() {
      clearInterval(timer);
      timer = null;
      try {
        db?.close();
      } catch {
        /* déjà fermée */
      }
      db = null;
      status = "Désactivées";
    },
    status: () => status,
  };
}
