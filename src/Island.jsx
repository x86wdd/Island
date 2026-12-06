import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Square, Circle,
  Play, Pause, Music2, MicVocal, Timer, CloudSun, Settings as Gear, Archive, Phone, Mic, MicOff, Brain, Coffee,
  FolderInput,
} from "lucide-react";
import { api, sourceName, fmt, SPRINGS, beep } from "./lib";
import { useAccent, usePosition, useVisualizer, useLyrics, currentLineIndex, useBattery, useTicker } from "./hooks";
import { Bars, Art, IconBtn } from "./ui";
import { useTimer, PHASES } from "./island/useTimer";
import { useAlerts } from "./island/useAlerts";
import { AlertContent, VolumePill, VolumeIcon } from "./island/Alerts";
import { MusicTab, LyricsTab, ShelfTab, TimerTab, WeatherTab } from "./island/Tabs";

const MAX_W = 600;
const SIZES = {
  idle: { w: 170, h: 30, r: 14 },
  still: { w: 280, h: 34, r: 16 },
  compact: { w: 400, h: 62, r: 24 },
  alert: { w: 340, h: 56, r: 22 },
  notif: { w: 420, h: 78, r: 26 },
  shot: { w: 430, h: 104, r: 28 },
  drop: { w: 400, h: 84, r: 28 },
  large: { w: 470, h: 210, r: 34 },
};
const SOURCES_ROW = 32;

// Applis qui utilisent le micro pour un appel
const CALL_APPS = /discord|teams|zoom|skype|whatsapp|slack|webex|telegram|signal|messenger|chrome|msedge|firefox|opera|brave/i;

const DEFAULT_SETTINGS = {
  restMode: "still", idleDisplay: "time", peekOnTrackChange: true, volumeOsd: true, lyricsInCompact: true,
  lyricsAtRest: true, lyricsWidth: "fixed", realVisualizer: true, blurBackground: true, accentMode: "artwork", fixedAccent: "#ff4f8b",
  scale: 1, animSpeed: "normal", alertOutput: true, alertBattery: true, volumeStep: 2, notifications: true,
  notifShowContent: true, notifDuration: 5, callActivity: true, privacyDots: true, screenshotPreview: true,
  pomoFocus: 25, pomoShort: 5, pomoLong: 15, pomoCycles: 4, pomoAuto: true, focusDnd: true,
};

const fade = {
  initial: { opacity: 0, filter: "blur(6px)", scale: 0.96 },
  animate: { opacity: 1, filter: "blur(0px)", scale: 1 },
  exit: { opacity: 0, filter: "blur(6px)", scale: 0.96 },
  transition: { duration: 0.2 },
};

const stop = (e) => e.stopPropagation();
const clock = (d = new Date()) => d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const dateShort = (d = new Date()) => d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });

// Largeur d'un texte en pixels (pour adapter la taille de l'île aux paroles)
let measureCtx = null;
function textWidth(text, font) {
  if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
  measureCtx.font = font;
  return measureCtx.measureText(text || "").width;
}
const LYRIC_FONT = "700 13px OpenRunde, 'Segoe UI', sans-serif";

function PrivacyDots({ mic, cam }) {
  if (!mic && !cam) return null;
  return (
    <span className="privacy" title={[cam && "Caméra utilisée", mic && "Micro utilisé"].filter(Boolean).join(" · ")}>
      {cam && <i className="cam" />}
      {mic && <i className="mic" />}
    </span>
  );
}

export default function Island() {
  // ---------- Données ----------
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [track, setTrack] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [art, setArt] = useState({ key: null, art: "" });
  const [sys, setSys] = useState(null);
  const [shelf, setShelf] = useState([]);

  // ---------- Interface ----------
  const [hovered, setHovered] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [peek, setPeek] = useState(false);
  const [dir, setDir] = useState(0);
  const [tab, setTab] = useState("music");
  const [volFlash, setVolFlash] = useState(0);
  const [weather, setWeather] = useState(null);
  const [obs, setObs] = useState(null);

  const islandRef = useRef(null);
  const lastKey = useRef(null);
  const peekTimer = useRef(null);
  const prevSys = useRef(null);
  const missed = useRef(0);
  const wheel = useRef({ acc: 0, lock: 0, vol: 0 });
  const s = { ...DEFAULT_SETTINGS, ...settings };

  const alerts = useAlerts(hovered);
  const alert = alerts.current;
  const showAlert = alerts.push;

  // ---------- Minuteur / Pomodoro ----------
  const timer = useTimer(s, (ev) => {
    beep(ev.kind === "pomo" ? 2 : 3);
    if (ev.kind === "pomo") {
      showAlert(ev, 5000);
      if (ev.endedPhase === "focus" && missed.current > 0) {
        showAlert({ kind: "missed", count: missed.current }, 5000);
        missed.current = 0;
      }
    } else showAlert({ kind: "timer" }, 5000);
  });

  // ---------- Réception depuis Electron ----------
  useEffect(() => {
    if (!api) return;
    const applyState = (msg) => {
      setTrack(msg?.track || null);
      setSessions(Array.isArray(msg?.sessions) ? msg.sessions : []);
    };
    api.getInitial().then((init) => {
      if (init?.state) applyState(init.state);
      if (init?.art) setArt(init.art);
      if (init?.sys) {
        setSys(init.sys);
        prevSys.current = init.sys;
      }
      if (init?.settings) setSettings(init.settings);
      if (init?.obs) setObs(init.obs);
    });
    api.shelfGet?.().then(setShelf);
    const offs = [
      api.onState(applyState),
      api.onArt(setArt),
      api.onSys(setSys),
      api.onSettings(setSettings),
      api.onObs?.(setObs),
      api.onShelf?.(setShelf),
    ].filter(Boolean);
    return () => offs.forEach((off) => off());
  }, []);

  // Notifications et captures (dépendent des réglages : on garde un ref à jour)
  const sRef = useRef(s);
  sRef.current = s;
  const focusingRef = useRef(false);
  focusingRef.current = timer.focusing;
  useEffect(() => {
    if (!api?.onNotification) return;
    const offN = api.onNotification((n) => {
      const st = sRef.current;
      if (!st.notifications) return;
      if (st.focusDnd && focusingRef.current) {
        missed.current++;
        return;
      }
      showAlert({ kind: "notif", ...n }, Math.max(2, Number(st.notifDuration) || 5) * 1000);
    });
    const offS = api.onScreenshot((shot) => {
      if (!sRef.current.screenshotPreview) return;
      showAlert(
        {
          kind: "shot",
          replace: true, // une nouvelle capture remplace l'aperçu précédent
          ...shot,
          onShelf: async () => {
            const added = await api.shotShelf(shot.path);
            alerts.dismiss();
            showAlert({ kind: "shelf", count: added ? 1 : 0 }, 2200);
          },
        },
        6000,
      );
    });
    return () => {
      offN();
      offS();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Alertes volume / sortie audio / micro
  useEffect(() => {
    if (!sys) return;
    const prev = prevSys.current;
    prevSys.current = sys;
    if (!prev) return;
    if (s.alertOutput && sys.output && prev.output && sys.output !== prev.output) {
      showAlert({ kind: "output", name: sys.output }, 3000);
    } else if (s.volumeOsd && (sys.volume !== prev.volume || sys.muted !== prev.muted)) {
      if (hovered || expanded) setVolFlash(Date.now());
      else showAlert({ kind: "volume", replace: true }, 1500);
    }
    if (sys.micMuted !== prev.micMuted && (sys.mic?.length || 0) > 0) {
      showAlert({ kind: "mic", muted: sys.micMuted, replace: true }, 1500);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sys]);

  // OBS : alerte au début / à la fin d'un enregistrement ou d'un direct
  const prevObs = useRef(null);
  useEffect(() => {
    const p = prevObs.current;
    prevObs.current = obs;
    if (!obs || !p) return;
    if (obs.recording !== p.recording) showAlert({ kind: "rec", on: obs.recording }, 2500);
    else if (obs.paused !== p.paused && obs.recording) showAlert({ kind: "rec", on: true, paused: obs.paused }, 2000);
    if (obs.streaming !== p.streaming) showAlert({ kind: "live", on: obs.streaming }, 2500);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [obs]);

  // Batterie (portable)
  useBattery((ev) => {
    if (ev.kind === "charging") showAlert({ kind: ev.charging ? "charging" : "unplugged", level: ev.level });
    else showAlert({ kind: "low", level: ev.level }, 4000);
  }, s.alertBattery);

  // Nouveau morceau → l'île s'ouvre 3 s
  useEffect(() => {
    const key = track?.key || null;
    if (key && lastKey.current && key !== lastKey.current && s.peekOnTrackChange) {
      setPeek(true);
      clearTimeout(peekTimer.current);
      peekTimer.current = setTimeout(() => setPeek(false), 3000);
    }
    lastKey.current = key;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.key]);

  // Météo (seulement quand l'onglet est ouvert)
  useEffect(() => {
    if (!api || !expanded || tab !== "weather") return;
    let alive = true;
    const load = () => api.getWeather().then((w) => alive && setWeather(w));
    load();
    const id = setInterval(load, 15 * 60000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [expanded, tab, settings?.city]);

  // Empêche Electron d'ouvrir un fichier lâché à côté de l'île
  useEffect(() => {
    const prevent = (e) => e.preventDefault();
    window.addEventListener("dragover", prevent);
    window.addEventListener("drop", prevent);
    return () => {
      window.removeEventListener("dragover", prevent);
      window.removeEventListener("drop", prevent);
    };
  }, []);

  // ---------- Musique ----------
  const artSrc = track && art.key === track.key ? art.art : "";
  const artAccent = useAccent(artSrc);
  const accent = s.accentMode === "fixed" ? s.fixedAccent : artAccent;
  const playing = !!track?.playing;
  const live = useVisualizer(s.realVisualizer && playing && !document.hidden);

  const wantLyrics = !!track && ((expanded && tab === "lyrics") || s.lyricsInCompact || s.lyricsAtRest);
  const lyrics = useLyrics(track, wantLyrics);
  const hasSynced = lyrics.synced.length > 0;
  const position = usePosition(track, expanded || ((s.lyricsInCompact || s.lyricsAtRest) && hasSynced));
  const lineIdx = hasSynced ? currentLineIndex(lyrics.synced, position) : -1;
  const currentLine = lineIdx >= 0 ? lyrics.synced[lineIdx].text : "";

  // ---------- Appel / caméra / micro ----------
  const micUsers = sys?.mic || [];
  const camUsers = sys?.cam || [];
  const call = s.callActivity ? micUsers.find((u) => CALL_APPS.test(u.app)) : null;
  useTicker(1000, !!call);
  const callTime = call ? fmt(Date.now() - call.since) : "";
  const dots = s.privacyDots ? { mic: micUsers.length > 0, cam: camUsers.length > 0 } : { mic: false, cam: false };

  // ---------- Forme de l'île ----------
  const recording = !!obs?.recording;
  const streaming = !!obs?.streaming;
  useTicker(1000, recording || streaming);
  const recTime = recording ? fmt((obs.paused ? obs.pausedAt : Date.now()) - obs.recStart) : "";
  const liveTime = streaming ? fmt(Date.now() - obs.streamStart) : "";
  const hasContent = !!track || timer.running || !!call || recording || streaming;
  const rest = hasContent ? s.restMode : s.idleDisplay === "hidden" ? "hidden-idle" : "idle";
  const alertMode = alert ? (alert.kind === "notif" ? "notif" : alert.kind === "shot" ? "shot" : "alert") : null;
  const lyricAtRest = s.lyricsAtRest && playing && !!currentLine && !call;

  let mode;
  if (dragging && !expanded) mode = "drop";
  else if (expanded) mode = "large";
  else if (alert && (!hovered || alertMode !== "alert")) mode = alertMode;
  else if (hovered) mode = rest === "large" ? "large" : "compact";
  else if (peek && rest !== "large") mode = "compact";
  else if (rest === "hidden") mode = "still";
  else if (rest === "hidden-idle") mode = "idle";
  else if (rest === "still" && lyricAtRest) mode = "lyric";
  else mode = rest;
  const invisible =
    mode !== "drop" && !hovered && !expanded && !alert && !peek && (rest === "hidden" || rest === "hidden-idle") && !dots.mic && !dots.cam;

  // Tailles adaptées aux paroles
  let size = SIZES[mode] || SIZES.still;
  let lyricTwoLines = false;
  const fixedLyrics = s.lyricsWidth !== "fit";
  if (mode === "lyric" && fixedLyrics) {
    // Taille fixe : l'île ne bouge plus d'une phrase à l'autre
    lyricTwoLines = true;
    size = { w: 470, h: 48, r: 22 };
  } else if (mode === "lyric") {
    const extra = (timer.running ? 56 : 0) + (dots.mic || dots.cam ? 22 : 0);
    const tw = textWidth(currentLine, LYRIC_FONT);
    const fixed = 22 + 30 + 52 + extra; // pochette + ondes + marges
    lyricTwoLines = tw > MAX_W - fixed;
    size = { w: Math.max(300, Math.min(MAX_W, tw + fixed + 6)), h: lyricTwoLines ? 50 : 34, r: lyricTwoLines ? 22 : 16 };
  }
  const compactLyric = mode === "compact" && track && !call && s.lyricsInCompact && currentLine;
  if (compactLyric && fixedLyrics) {
    size = { w: 470, h: 76, r: 26 };
  } else if (compactLyric) {
    const tw = textWidth(currentLine, "600 13px OpenRunde, 'Segoe UI', sans-serif");
    const fixed = 40 + 150 + 40; // pochette + commandes + marges
    const two = tw > MAX_W - fixed;
    size = { w: Math.max(400, Math.min(MAX_W, tw + fixed)), h: two ? 76 : 62, r: 26 };
  }
  const multi = sessions.length > 1;
  const height = mode === "large" && tab === "music" && track && multi ? size.h + SOURCES_ROW : size.h;
  const spring = SPRINGS[s.animSpeed] || SPRINGS.normal;

  // Envoie à Electron la zone occupée par l'île (pour laisser passer les clics ailleurs)
  const lastRect = useRef("");
  const reportRect = useCallback(() => {
    const el = islandRef.current;
    if (!el || !api?.setIslandRect) return;
    const r = el.getBoundingClientRect();
    // pad : marge pour l'ombre (plus grande quand l'île est ouverte)
    const big = el.dataset.mode === "large" || el.dataset.mode === "drop" || el.dataset.mode === "notif" || el.dataset.mode === "shot";
    const rect = {
      x: Math.round(r.left),
      y: Math.round(r.top),
      w: Math.round(r.width),
      h: Math.round(r.height),
      pad: big ? 28 : 10,
    };
    const k = `${rect.x}|${rect.y}|${rect.w}|${rect.h}|${rect.pad}`;
    if (k !== lastRect.current) {
      lastRect.current = k;
      api.setIslandRect(rect);
    }
  }, []);
  useLayoutEffect(reportRect);

  // ---------- Actions ----------
  const send = (cmd) => api?.command(cmd);
  const toggle = () => {
    setTrack((t) => (t ? { ...t, playing: !t.playing } : t));
    send("toggle");
  };
  const next = () => (setDir(1), send("next"));
  const prev = () => (setDir(-1), send("prev"));

  // Molette : verticale = volume, horizontale (ou Maj + molette) = morceau suivant / précédent
  const onWheel = (e) => {
    const now = performance.now();
    const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey;
    if (horizontal) {
      if (!track || now < wheel.current.lock) return;
      wheel.current.acc += e.shiftKey ? e.deltaY : e.deltaX;
      if (Math.abs(wheel.current.acc) > 90) {
        wheel.current.acc > 0 ? next() : prev();
        wheel.current.acc = 0;
        wheel.current.lock = now + 700;
      }
      return;
    }
    if (now - wheel.current.vol < 60 || !e.deltaY) return;
    wheel.current.vol = now;
    const step = Math.max(1, Number(s.volumeStep) || 2);
    send(`volstep ${e.deltaY < 0 ? step : -step}`);
    setVolFlash(Date.now());
  };

  const seekFromEvent = (e) => {
    e.stopPropagation();
    if (!track?.canSeek || !track.duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const ms = Math.round(ratio * track.duration);
    setTrack((t) => (t ? { ...t, position: ms } : t));
    send(`seek ${ms}`);
  };

  // Glisser-déposer de fichiers vers le tiroir
  const onDragEnter = (e) => {
    if (![...(e.dataTransfer?.types || [])].includes("Files")) return;
    e.preventDefault();
    setDragging(true);
    // Sur l'onglet Musique avec une pochette manquante, on laisse déposer l'image sur la pochette
    if (expanded && !(tab === "music" && art.missing)) setTab("shelf");
  };
  const onDragLeave = (e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false);
  };
  const onDrop = async (e) => {
    e.preventDefault();
    setDragging(false);
    const paths = [...(e.dataTransfer?.files || [])].map((f) => api?.pathForFile?.(f)).filter(Boolean);
    if (!paths.length || !api?.shelfAdd) return;
    const res = await api.shelfAdd(paths);
    if (!expanded) showAlert({ kind: "shelf", count: res.added }, 2200);
  };

  useTicker(1000, mode === "idle" || mode === "large" || (!track && mode === "compact"));
  const volumeRecent = Date.now() - volFlash < 1300;
  useTicker(400, volumeRecent);

  const progress = track?.duration ? Math.min(1, position / track.duration) : 0;
  const vol = sys?.volume ?? 0;
  const muted = !!sys?.muted;
  const phase = PHASES[timer.phase];
  const timerColor = timer.kind === "pomo" ? phase.color : "#ff9f0a";
  const TimerGlyph = timer.kind === "pomo" ? (timer.phase === "focus" ? Brain : Coffee) : Timer;

  // Partie droite de l'encoche : appel, minuteur, ondes, points caméra/micro
  const restRight = (
    <div className="still-right">
      {recording && (
        <span className={`rec-mini ${obs.paused ? "paused" : ""}`}>
          <i /> {recTime}
        </span>
      )}
      {streaming && <span className="live-mini">LIVE {liveTime}</span>}
      {call && <span className="call-mini">{callTime}</span>}
      {timer.running && (
        <span className="timer-mini" style={{ color: timerColor }}>
          {fmt(timer.left)}
        </span>
      )}
      {track && <Bars playing={playing} live={live} color={accent} height={14} />}
      <PrivacyDots {...dots} />
    </div>
  );
  const restLeft = call ? (
    <Phone size={16} className="call-ico" fill="currentColor" />
  ) : track ? (
    <Art src={artSrc} size={22} radius={6} trackKey={track.key} dir={dir} />
  ) : !timer.running && (recording || streaming) ? (
    <Circle size={12} className="rec-ico" fill="currentColor" />
  ) : (
    <TimerGlyph size={16} style={{ color: timerColor, flexShrink: 0 }} />
  );

  // Contrôles OBS (pause / arrêt de l'enregistrement)
  const obsButtons = recording && (
    <>
      <IconBtn small onClick={() => api?.obsCommand("pause")} label={obs.paused ? "Reprendre l'enregistrement" : "Mettre en pause"}>
        {obs.paused ? <Play size={14} fill="currentColor" /> : <Pause size={14} fill="currentColor" />}
      </IconBtn>
      <IconBtn small onClick={() => api?.obsCommand("stop")} label="Arrêter l'enregistrement">
        <Square size={13} fill="currentColor" className="red" />
      </IconBtn>
    </>
  );

  // ================================================================ Rendu
  return (
    <div className="stage">
      <div className="zoom" style={{ zoom: s.scale || 1 }}>
        <motion.div
          ref={islandRef}
          className={`island ${dragging ? "dragging" : ""}`}
          data-mode={mode}
          style={{ "--accent": accent }}
          initial={false}
          animate={{
            width: size.w,
            height,
            borderBottomLeftRadius: size.r,
            borderBottomRightRadius: size.r,
            opacity: invisible ? 0 : 1,
            boxShadow:
              mode === "large" || mode === "drop"
                ? `0 10px 40px rgba(0,0,0,.45), 0 0 50px -18px ${accent}`
                : "0 4px 18px rgba(0,0,0,.25)",
          }}
          transition={spring}
          onUpdate={reportRect}
          onAnimationComplete={reportRect}
          onPointerDown={(e) => api?.reportClick?.(`${mode}, bouton ${e.button}`)}
          onMouseEnter={() => {
            setHovered(true);
            api?.setHover?.(true);
          }}
          onMouseLeave={() => {
            api?.setHover?.(false);
            setHovered(false);
            setExpanded(false);
            wheel.current.acc = 0;
          }}
          onClick={() => {
            if (alert && (alertMode === "notif" || alertMode === "shot")) {
              if (alertMode === "notif") send(`focus ${alert.appId || alert.app}`);
              alerts.dismiss();
              return;
            }
            setExpanded((v) => !v);
          }}
          onWheel={onWheel}
          onDragEnter={onDragEnter}
          onDragOver={(e) => e.preventDefault()}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
        >
          <span className="ear left" />
          <span className="ear right" />

          <div className="content">
            {mode === "large" && s.blurBackground && artSrc && (tab === "music" || tab === "lyrics") && (
              <img className="bg-blur" src={artSrc} alt="" />
            )}

            <AnimatePresence mode="popLayout" initial={false}>
              {/* ---------------- Repos, rien en cours ---------------- */}
              {mode === "idle" && (
                <motion.div key="idle" {...fade} className="row idle">
                  {s.idleDisplay === "time" && <span className="idle-time">{clock()}</span>}
                  <PrivacyDots {...dots} />
                </motion.div>
              )}

              {/* ---------------- Encoche ---------------- */}
              {mode === "still" && (
                <motion.div key="still" {...fade} className="row still">
                  {restLeft}
                  {restRight}
                </motion.div>
              )}

              {/* ---------------- Encoche avec paroles ---------------- */}
              {mode === "lyric" && (
                <motion.div key="lyric" {...fade} className="row lyric">
                  {restLeft}
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span
                      key={lineIdx}
                      className={`lyric-rest ${lyricTwoLines ? "two" : ""}`}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.18 }}
                    >
                      {currentLine}
                    </motion.span>
                  </AnimatePresence>
                  {restRight}
                </motion.div>
              )}

              {/* ---------------- Dépôt de fichiers ---------------- */}
              {mode === "drop" && (
                <motion.div key="drop" {...fade} className="row drop">
                  <div className="drop-zone">
                    <FolderInput size={22} />
                    <div>
                      <div className="title">Dépose pour garder dans le tiroir</div>
                      <div className="artist">
                        {shelf.length} élément{shelf.length > 1 ? "s" : ""} déjà dans le tiroir
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}

              {/* ---------------- Alertes ---------------- */}
              {(mode === "alert" || mode === "notif" || mode === "shot") && alert && (
                <motion.div key={`alert-${alert.uid}`} {...fade} className={`row alert ${mode}`}>
                  <AlertContent
                    alert={alert}
                    vol={vol}
                    muted={muted}
                    showContent={s.notifShowContent}
                    onDismiss={alerts.dismiss}
                  />
                </motion.div>
              )}

              {/* ---------------- Compacte (survol) ---------------- */}
              {mode === "compact" && (
                <motion.div key="compact" {...fade} className="row compact">
                  {call ? (
                    <>
                      <span className="call-ico big">
                        <Phone size={18} fill="currentColor" />
                      </span>
                      <div className="meta">
                        <div className="title">Appel · {call.app}</div>
                        <div className="artist call-time">{callTime}</div>
                      </div>
                      <IconBtn
                        onClick={() => send("micmute")}
                        active={sys?.micMuted}
                        label={sys?.micMuted ? "Réactiver le micro" : "Couper le micro"}
                      >
                        {sys?.micMuted ? <MicOff size={18} className="red" /> : <Mic size={18} />}
                      </IconBtn>
                      {track && (
                        <IconBtn onClick={toggle} label={playing ? "Pause" : "Lecture"}>
                          {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
                        </IconBtn>
                      )}
                    </>
                  ) : track ? (
                    <>
                      <Art src={artSrc} size={40} radius={10} trackKey={track.key} dir={dir} />
                      <div className="meta">
                        <div className="title ellipsis">{track.title || "Sans titre"}</div>
                        {compactLyric ? (
                          <div className="lyric-compact">{currentLine}</div>
                        ) : (
                          <div className="artist ellipsis">{track.artist || sourceName(track.source)}</div>
                        )}
                      </div>
                      {volumeRecent ? (
                        <VolumePill vol={vol} muted={muted} />
                      ) : (
                        <>
                          {recording && (
                            <span className={`rec-mini ${obs.paused ? "paused" : ""}`}>
                              <i /> {recTime}
                            </span>
                          )}
                          {timer.running && (
                            <span className="timer-mini" style={{ color: timerColor }}>
                              {fmt(timer.left)}
                            </span>
                          )}
                          <PrivacyDots {...dots} />
                          <Bars playing={playing} live={live} color={accent} height={16} />
                          <IconBtn onClick={toggle} label={playing ? "Pause" : "Lecture"}>
                            {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
                          </IconBtn>
                        </>
                      )}
                    </>
                  ) : recording || streaming ? (
                    <>
                      <span className="rec-ico big">
                        <Circle size={14} fill="currentColor" />
                      </span>
                      <div className="meta">
                        <div className="title">
                          {recording ? (obs.paused ? "Enregistrement en pause" : "Enregistrement OBS") : "En direct sur OBS"}
                        </div>
                        <div className="artist rec-time">{recording ? recTime : liveTime}</div>
                      </div>
                      {obsButtons}
                    </>
                  ) : timer.running ? (
                    <>
                      <TimerGlyph size={20} style={{ color: timerColor }} />
                      <div className="meta">
                        <div className="title">{timer.kind === "pomo" ? phase.label : "Minuteur"}</div>
                        <div className="artist">{fmt(timer.left)}</div>
                      </div>
                      <IconBtn onClick={timer.startPause} label="Pause">
                        <Pause size={18} fill="currentColor" />
                      </IconBtn>
                    </>
                  ) : volumeRecent ? (
                    <div className="empty">
                      <VolumePill vol={vol} muted={muted} wide />
                    </div>
                  ) : (
                    <div className="empty">
                      <span className="idle-clock">{clock()}</span>
                      <span className="dot">·</span>
                      <span>{dateShort()}</span>
                      <span className="dot">·</span>
                      <Music2 size={14} /> Rien en lecture
                      <PrivacyDots {...dots} />
                    </div>
                  )}
                </motion.div>
              )}

              {/* ---------------- Ouverte ---------------- */}
              {mode === "large" && (
                <motion.div key="large" {...fade} className="large">
                  <div className={`header ${recording || streaming || call ? "busy" : ""}`} onClick={stop}>
                    <span className="hdr-time">
                      {clock()} <em>{dateShort()}</em>
                    </span>
                    <span className="hdr-vol" title="Molette sur l'île pour changer le volume">
                      <VolumeIcon volume={vol} muted={muted} size={13} /> {muted ? "Muet" : `${vol} %`}
                    </span>
                    {call && (
                      <button
                        className={`hdr-call ${sys?.micMuted ? "muted" : ""}`}
                        title={sys?.micMuted ? "Réactiver le micro" : "Couper le micro"}
                        onClick={() => send("micmute")}
                      >
                        <Phone size={11} fill="currentColor" /> {callTime}
                        {sys?.micMuted ? <MicOff size={11} /> : <Mic size={11} />}
                      </button>
                    )}
                    {(recording || streaming) && (
                      <span className={`hdr-rec ${obs.paused ? "paused" : ""}`}>
                        <i /> {recording ? `REC ${recTime}` : `LIVE ${liveTime}`}
                        {obsButtons}
                      </span>
                    )}
                    <PrivacyDots {...dots} />
                    <button
                      className={`hdr-lyrics ${s.lyricsAtRest || s.lyricsInCompact ? "on" : ""}`}
                      title={
                        s.lyricsAtRest || s.lyricsInCompact
                          ? "Paroles dans l'encoche : activées (clic pour désactiver)"
                          : "Paroles dans l'encoche : désactivées (clic pour activer)"
                      }
                      onClick={() => {
                        const on = !(s.lyricsAtRest || s.lyricsInCompact);
                        setSettings((x) => ({ ...x, lyricsAtRest: on, lyricsInCompact: on }));
                        api?.setSettings({ lyricsAtRest: on, lyricsInCompact: on });
                      }}
                    >
                      <MicVocal size={11} />
                      <span className="lbl">{s.lyricsAtRest || s.lyricsInCompact ? "Paroles" : "Paroles off"}</span>
                    </button>
                    <div className="tabs">
                      {[
                        ["music", Music2, "Musique"],
                        ["lyrics", MicVocal, "Paroles"],
                        ["shelf", Archive, "Tiroir"],
                        ["timer", Timer, "Minuteur / Pomodoro"],
                        ["weather", CloudSun, "Météo"],
                      ].map(([id, Icon, label]) => (
                        <button
                          key={id}
                          className={`tab ${tab === id ? "active" : ""}`}
                          title={label}
                          onClick={() => setTab(id)}
                        >
                          <Icon size={14} />
                          {id === "shelf" && shelf.length > 0 && <b className="badge">{shelf.length}</b>}
                        </button>
                      ))}
                      <button className="tab" title="Réglages" onClick={() => api?.openSettings()}>
                        <Gear size={14} />
                      </button>
                    </div>
                  </div>

                  <div className="body">
                    {tab === "music" && (
                      <MusicTab
                        {...{ track, artSrc, dir, accent, playing, live, position, progress, sessions, multi }}
                        artMissing={!!art.missing && art.key === track?.key}
                        expectedName={art.expectedName}
                        {...{ toggle, next, prev, send, seekFromEvent }}
                      />
                    )}
                    {tab === "lyrics" && <LyricsTab track={track} lyrics={lyrics} lineIdx={lineIdx} />}
                    {tab === "shelf" && <ShelfTab items={shelf} dragging={dragging} />}
                    {tab === "timer" && <TimerTab timer={timer} />}
                    {tab === "weather" && <WeatherTab weather={weather} />}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
