export const api = window.island;

export function sourceName(id = "") {
  const s = id.toLowerCase();
  if (s.includes("spotify")) return "Spotify";
  if (s.includes("deezer")) return "Deezer";
  if (s.includes("applemusic") || s.includes("itunes")) return "Apple Music";
  if (s.includes("zunemusic") || s.includes("mediaplayer")) return "Lecteur multimédia";
  if (s.includes("msedge")) return "Edge";
  if (s.includes("chrome")) return "Chrome";
  if (s.includes("firefox") || s.includes("308046b0af4a39cb")) return "Firefox";
  if (s.includes("opera")) return "Opera";
  if (s.includes("brave")) return "Brave";
  if (s.includes("vlc")) return "VLC";
  if (s.includes("discord")) return "Discord";
  if (s.includes("tidal")) return "Tidal";
  if (s.includes("soundcloud")) return "SoundCloud";
  if (s.includes("amazon")) return "Amazon Music";
  if (s.includes("youtube")) return "YouTube Music";
  const base = id.split(/[\\!_]/)[0].replace(/\.exe$/i, "");
  return base && !/^[0-9A-F]{8,}$/i.test(base) ? base : "Média";
}

export function fmt(ms) {
  if (!Number.isFinite(ms) || ms < 0) ms = 0;
  const t = Math.floor(ms / 1000);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

export const SPRINGS = {
  slow: { type: "spring", stiffness: 220, damping: 30, mass: 1.2 },
  normal: { type: "spring", stiffness: 420, damping: 36, mass: 1.1 },
  fast: { type: "spring", stiffness: 700, damping: 44, mass: 0.9 },
};

// Codes météo WMO (Open-Meteo) → libellé + icône
export function weatherInfo(code, isDay = 1) {
  const c = Number(code);
  if (c === 0) return { label: isDay ? "Ensoleillé" : "Nuit claire", icon: isDay ? "sun" : "moon" };
  if (c <= 2) return { label: "Éclaircies", icon: isDay ? "sun-cloud" : "moon-cloud" };
  if (c === 3) return { label: "Couvert", icon: "cloud" };
  if (c === 45 || c === 48) return { label: "Brouillard", icon: "fog" };
  if (c >= 51 && c <= 57) return { label: "Bruine", icon: "drizzle" };
  if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) return { label: "Pluie", icon: "rain" };
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return { label: "Neige", icon: "snow" };
  if (c >= 95) return { label: "Orage", icon: "storm" };
  return { label: "—", icon: "cloud" };
}

export const isHeadphones = (name = "") =>
  /casque|headphone|headset|écouteur|ecouteur|airpods|buds|earbud|bose|sony wh|jbl|beats|bluetooth/i.test(name);

// Petit "ding" pour la fin du minuteur
export function beep(times = 3) {
  try {
    const ctx = new AudioContext();
    for (let i = 0; i < times; i++) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = 880;
      const t = ctx.currentTime + i * 0.35;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.3);
    }
    setTimeout(() => ctx.close(), times * 400 + 200);
  } catch {
    /* pas de son */
  }
}
