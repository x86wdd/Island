import { useEffect, useRef, useState } from "react";
import { api } from "./lib";

// Couleur dominante de la pochette
export function useAccent(art, fallback = "rgb(255,255,255)") {
  const [accent, setAccent] = useState(fallback);
  useEffect(() => {
    if (!art) {
      setAccent(fallback);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const c = document.createElement("canvas");
      c.width = c.height = 24;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, 24, 24);
      const d = ctx.getImageData(0, 0, 24, 24).data;
      let r = 0, g = 0, b = 0, wsum = 0;
      for (let i = 0; i < d.length; i += 4) {
        const R = d[i], G = d[i + 1], B = d[i + 2];
        const max = Math.max(R, G, B), min = Math.min(R, G, B);
        const sat = max === 0 ? 0 : (max - min) / max;
        const w = sat * sat * (max / 255) + 0.01;
        r += R * w; g += G * w; b += B * w; wsum += w;
      }
      r /= wsum; g /= wsum; b /= wsum;
      const boost = Math.max(1, 200 / Math.max(r, g, b, 1));
      const k = (v) => Math.min(255, Math.round(v * boost));
      setAccent(`rgb(${k(r)},${k(g)},${k(b)})`);
    };
    img.onerror = () => !cancelled && setAccent(fallback);
    img.src = art;
    return () => {
      cancelled = true;
    };
  }, [art, fallback]);
  return accent;
}

// Re-rendu régulier (horloge, minuteur, progression)
export function useTicker(ms, active = true) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setN((n) => n + 1), ms);
    return () => clearInterval(id);
  }, [ms, active]);
}

// Position du morceau interpolée entre deux mises à jour de Windows
export function usePosition(track, active) {
  const base = useRef({ pos: 0, at: 0 });
  useEffect(() => {
    if (track) base.current = { pos: track.position, at: performance.now() };
  }, [track?.position, track?.key, track?.playing]);
  useTicker(250, active && !!track?.playing);
  if (!track) return 0;
  const elapsed = track.playing ? Math.max(0, performance.now() - base.current.at) : 0;
  return Math.min(base.current.pos + elapsed, track.duration || Infinity);
}

// Ondes qui réagissent au vrai son de Windows (capture "loopback").
// Écrit 4 niveaux (0 → 1) dans les variables CSS --v0..--v3.
export function useVisualizer(enabled) {
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (!enabled) {
      setLive(false);
      return;
    }
    let stop = false;
    let raf = 0;
    let ctx = null;
    let stream = null;

    (async () => {
      try {
        try {
          stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: { mandatory: { chromeMediaSource: "desktop" } },
            video: { mandatory: { chromeMediaSource: "desktop" } },
          });
        }
        stream.getVideoTracks().forEach((t) => t.stop()); // on ne garde que le son
        const audio = stream.getAudioTracks();
        if (!audio.length || stop) throw new Error("pas de son");

        ctx = new AudioContext();
        const src = ctx.createMediaStreamSource(new MediaStream(audio));
        const an = ctx.createAnalyser();
        an.fftSize = 256;
        an.smoothingTimeConstant = 0.7;
        src.connect(an);
        const data = new Uint8Array(an.frequencyBinCount);
        const bands = [[1, 3], [4, 9], [10, 24], [25, 60]];
        const root = document.documentElement.style;
        setLive(true);

        // ~30 images par seconde suffisent pour des ondes fluides (moitié moins de calcul)
        let last = 0;
        const loop = (now = 0) => {
          if (stop) return;
          raf = requestAnimationFrame(loop);
          if (now - last < 32) return;
          last = now;
          an.getByteFrequencyData(data);
          bands.forEach(([a, b], i) => {
            let sum = 0;
            for (let j = a; j <= b; j++) sum += data[j];
            const v = Math.min(1, Math.pow(sum / (b - a + 1) / 255, 1.4) * 1.5);
            root.setProperty(`--v${i}`, v.toFixed(2));
          });
        };
        loop();
      } catch {
        setLive(false); // on garde l'animation simple
      }
    })();

    return () => {
      stop = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      ctx?.close();
      setLive(false);
    };
  }, [enabled]);
  return live;
}

// Paroles (LRCLIB) du morceau en cours
export function useLyrics(track, enabled) {
  const [lyrics, setLyrics] = useState({ key: null, synced: [], plain: "", loading: false });
  useEffect(() => {
    if (!enabled || !track?.key || !api) return;
    let cancelled = false;
    setLyrics({ key: track.key, synced: [], plain: "", loading: true });
    api.getLyrics(track).then((l) => {
      if (!cancelled) setLyrics({ key: track.key, ...l, loading: false });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.key, enabled]);
  return lyrics.key === track?.key ? lyrics : { synced: [], plain: "", loading: !!enabled && !!track };
}

export function currentLineIndex(synced, pos) {
  let lo = 0, hi = synced.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (synced[mid].t <= pos + 250) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

// Batterie (portables) : appelle onEvent lors d'un branchement ou d'une batterie faible
export function useBattery(onEvent, enabled) {
  const cb = useRef(onEvent);
  cb.current = onEvent;
  useEffect(() => {
    if (!enabled || !navigator.getBattery) return;
    let bat;
    let warned = new Set();
    const onCharging = () => cb.current({ kind: "charging", charging: bat.charging, level: bat.level });
    const onLevel = () => {
      const pct = Math.round(bat.level * 100);
      if (bat.charging) {
        warned = new Set();
        return;
      }
      for (const limit of [20, 10, 5]) {
        if (pct <= limit && !warned.has(limit)) {
          warned.add(limit);
          cb.current({ kind: "low", level: bat.level });
          break;
        }
      }
    };
    navigator.getBattery().then((b) => {
      bat = b;
      // Un PC fixe n'envoie jamais d'événement : rien ne s'affichera
      b.addEventListener("chargingchange", onCharging);
      b.addEventListener("levelchange", onLevel);
    });
    return () => {
      bat?.removeEventListener("chargingchange", onCharging);
      bat?.removeEventListener("levelchange", onLevel);
    };
  }, [enabled]);
}

export function useSettings() {
  const [settings, setSettings] = useState(null);
  useEffect(() => {
    if (!api) return;
    api.getInitial().then((i) => setSettings(i.settings));
    return api.onSettings(setSettings);
  }, []);
  return [settings, setSettings];
}
