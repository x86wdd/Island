import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Play, Pause, SkipBack, SkipForward, Music2, Shuffle, Repeat, Repeat1, MicVocal, CloudSun, RotateCcw, Plus,
  Minus, ExternalLink, Archive, X, FolderOpen, FileQuestion, SkipForward as Skip, Folder, ImagePlus, Check,
} from "lucide-react";
import { api, sourceName, fmt, weatherInfo } from "../lib";
import { Bars, Art, Marquee, IconBtn, WeatherIcon } from "../ui";
import { PHASES } from "./useTimer";

const stop = (e) => e.stopPropagation();

// ---------------------------------------------------------------- Musique
// Pochette vide : on peut y glisser une image, elle est rangée dans le dossier de pochettes
function MissingArt({ expectedName }) {
  const [over, setOver] = useState(false);
  const [done, setDone] = useState(false);
  return (
    <div
      className={`art missing-art ${over ? "over" : ""}`}
      title={`Pas de pochette trouvée.\nGlisse une image ici, ou ajoute « ${expectedName}.jpg » dans le dossier des pochettes.`}
      onDragEnter={(e) => (e.preventDefault(), e.stopPropagation(), setOver(true))}
      onDragOver={(e) => (e.preventDefault(), e.stopPropagation())}
      onDragLeave={() => setOver(false)}
      onDrop={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        const f = e.dataTransfer?.files?.[0];
        const p = f && api?.pathForFile?.(f);
        if (p) setDone(await api.coverSet(p));
      }}
      onClick={(e) => (stop(e), api?.coversOpen())}
    >
      {done ? <Check size={20} /> : <ImagePlus size={20} />}
      <span>{done ? "Ajoutée" : "Glisse une image"}</span>
    </div>
  );
}

export function MusicTab({
  track, artSrc, dir, accent, playing, live, position, progress, sessions, multi, toggle, next, prev, send, seekFromEvent,
  artMissing, expectedName,
}) {
  if (!track) {
    return (
      <div className="empty big">
        <Music2 size={22} />
        Rien en lecture
        <small>Lance Spotify, YouTube, Deezer ou Apple Music</small>
      </div>
    );
  }
  return (
    <div className="music">
      <div className="top">
        {artMissing && !artSrc ? (
          <MissingArt key={track.key} expectedName={expectedName} />
        ) : (
          <Art src={artSrc} size={60} radius={13} trackKey={track.key} dir={dir} />
        )}
        <div className="meta">
          <Marquee className="title big" text={track.title || "Sans titre"} />
          <div className="artist ellipsis">{track.artist || " "}</div>
          <button className="source" title="Ouvrir l'appli" onClick={(e) => (stop(e), send(`focus ${track.source}`))}>
            <i style={{ background: accent }} />
            {sourceName(track.source)}
            <ExternalLink size={10} />
          </button>
        </div>
        <Bars playing={playing} live={live} color={accent} height={20} />
      </div>

      {track.duration > 0 ? (
        <div className="progress">
          <span className="time">{fmt(position)}</span>
          <div className={`bar ${track.canSeek ? "seekable" : ""}`} onClick={seekFromEvent}>
            <div className="fill" style={{ width: `${progress * 100}%` }} />
          </div>
          <span className="time">-{fmt(track.duration - position)}</span>
        </div>
      ) : (
        <div className="progress placeholder" />
      )}

      <div className="controls">
        <IconBtn
          small
          onClick={() => send("shuffle")}
          disabled={!track.canShuffle}
          active={track.shuffle}
          label={track.canShuffle ? "Aléatoire" : "Aléatoire (non géré par cette appli)"}
        >
          <Shuffle size={16} />
        </IconBtn>
        <IconBtn onClick={prev} disabled={!track.canPrev} label="Précédent">
          <SkipBack size={22} fill="currentColor" />
        </IconBtn>
        <IconBtn onClick={toggle} big label={playing ? "Pause" : "Lecture"}>
          {playing ? <Pause size={30} fill="currentColor" /> : <Play size={30} fill="currentColor" />}
        </IconBtn>
        <IconBtn onClick={next} disabled={!track.canNext} label="Suivant">
          <SkipForward size={22} fill="currentColor" />
        </IconBtn>
        <IconBtn
          small
          onClick={() => send("repeat")}
          disabled={!track.canRepeat}
          active={track.repeat !== "none"}
          label={
            !track.canRepeat
              ? "Boucle (non gérée par cette appli)"
              : track.repeat === "track"
                ? "Boucle : ce morceau"
                : track.repeat === "list"
                  ? "Boucle : toute la liste"
                  : "Boucle désactivée"
          }
        >
          {track.repeat === "track" ? <Repeat1 size={16} /> : <Repeat size={16} />}
        </IconBtn>
      </div>

      {multi && (
        <div className="sources">
          {sessions.map((x) => (
            <button
              key={x.id}
              className={`chip ${x.id === track.source ? "active" : ""}`}
              title={x.id === track.source ? "Source pilotée" : "Piloter cette source"}
              onClick={(e) => (stop(e), send(`select ${x.id}`))}
            >
              {x.playing ? <Bars playing color={accent} height={9} /> : <Pause size={10} fill="currentColor" />}
              {sourceName(x.id)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Paroles
export function LyricsTab({ track, lyrics, lineIdx }) {
  if (!track) return <div className="empty big"><MicVocal size={22} />Rien en lecture</div>;
  if (lyrics.loading) return <div className="empty big"><MicVocal size={22} />Recherche des paroles…</div>;
  if (lyrics.instrumental) return <div className="empty big"><Music2 size={22} />Morceau instrumental</div>;

  if (lyrics.synced.length) {
    const from = Math.max(0, lineIdx - 1);
    const lines = lyrics.synced.slice(from, from + 4);
    return (
      <div className="lyrics" onClick={stop}>
        <AnimatePresence initial={false} mode="popLayout">
          {lines.map((l, i) => {
            const idx = from + i;
            const cur = idx === lineIdx;
            return (
              <motion.div
                key={idx}
                layout
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: cur ? 1 : idx < lineIdx ? 0.3 : 0.5, y: 0 }}
                exit={{ opacity: 0, y: -16 }}
                transition={{ duration: 0.35 }}
                className={`lyric ${cur ? "current" : ""}`}
              >
                {l.text || "♪"}
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    );
  }
  if (lyrics.plain) {
    return (
      <div className="lyrics plain" onWheel={stop} onClick={stop}>
        {lyrics.plain}
      </div>
    );
  }
  return (
    <div className="empty big">
      <MicVocal size={22} />
      Pas de paroles trouvées
      <small>{track.title}</small>
    </div>
  );
}

// ---------------------------------------------------------------- Tiroir
function prettySize(n) {
  if (n == null) return "Dossier";
  if (n < 1024) return `${n} o`;
  if (n < 1024 ** 2) return `${Math.round(n / 1024)} Ko`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} Mo`;
  return `${(n / 1024 ** 3).toFixed(1)} Go`;
}

export function ShelfTab({ items, dragging }) {
  if (!items.length) {
    return (
      <div className={`empty big drop-hint ${dragging ? "over" : ""}`}>
        <Archive size={22} />
        Le tiroir est vide
        <small>Glisse des fichiers sur l'île pour les garder sous la main</small>
      </div>
    );
  }
  return (
    <div className={`shelf ${dragging ? "over" : ""}`} onClick={stop} onWheel={stop}>
      <div className="shelf-grid">
        {items.map((i) => (
          <div
            key={i.id}
            className={`shelf-item ${i.exists ? "" : "missing"}`}
            title={`${i.path}\nClic : ouvrir · Glisser : déposer ailleurs`}
            draggable={i.exists}
            onDragStart={(e) => {
              e.preventDefault();
              api?.shelfDrag(i.id);
            }}
            onClick={() => i.exists && api?.shelfOpen(i.id)}
          >
            <div className="shelf-thumb">
              {i.thumb ? (
                <img src={i.thumb} alt="" draggable={false} />
              ) : i.icon ? (
                <img className="icon" src={i.icon} alt="" draggable={false} />
              ) : i.dir ? (
                <Folder size={26} />
              ) : (
                <FileQuestion size={26} />
              )}
            </div>
            <span className="shelf-name">{i.name}</span>
            <span className="shelf-size">{i.exists ? prettySize(i.size) : "Introuvable"}</span>
            <div className="shelf-actions">
              <button title="Afficher dans le dossier" onClick={(e) => (stop(e), api?.shelfReveal(i.id))}>
                <FolderOpen size={11} />
              </button>
              <button title="Retirer du tiroir" onClick={(e) => (stop(e), api?.shelfRemove(i.id))}>
                <X size={11} />
              </button>
            </div>
          </div>
        ))}
      </div>
      <button className="shelf-clear" onClick={() => api?.shelfClear()}>
        Vider le tiroir
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- Minuteur / Pomodoro
export function TimerTab({ timer }) {
  const pomo = timer.kind === "pomo";
  const ph = PHASES[timer.phase];
  return (
    <div className="timer" onClick={stop}>
      <div className="segmented mini">
        <button className={!pomo ? "active" : ""} onClick={() => timer.setKind("timer")}>
          Minuteur
        </button>
        <button className={pomo ? "active" : ""} onClick={() => timer.setKind("pomo")}>
          Pomodoro
        </button>
      </div>

      <div className="timer-big" style={{ color: pomo ? ph.color : timer.running ? "#ff9f0a" : undefined }}>
        {fmt(timer.left)}
      </div>

      {pomo ? (
        <div className="pomo-info">
          {ph.label} · {timer.cycle}/{timer.cycles}
          <span className="pomo-dots">
            {Array.from({ length: timer.cycles }, (_, i) => (
              <i key={i} className={i < timer.cycle - (timer.phase === "focus" ? 1 : 0) ? "done" : ""} />
            ))}
          </span>
        </div>
      ) : (
        <div className="presets">
          {[1, 5, 10, 15, 25, 45].map((m) => (
            <button key={m} className="chip" onClick={() => timer.set(m * 60000)}>
              {m} min
            </button>
          ))}
        </div>
      )}

      <div className="controls">
        {pomo ? (
          <IconBtn small onClick={timer.reset} label="Recommencer"><RotateCcw size={16} /></IconBtn>
        ) : (
          <IconBtn small onClick={() => timer.add(-60000)} label="-1 minute"><Minus size={16} /></IconBtn>
        )}
        <IconBtn big onClick={timer.startPause} label={timer.running ? "Pause" : "Démarrer"}>
          {timer.running ? <Pause size={26} fill="currentColor" /> : <Play size={26} fill="currentColor" />}
        </IconBtn>
        {pomo ? (
          <IconBtn small onClick={timer.skip} label="Passer à la suite"><Skip size={16} /></IconBtn>
        ) : (
          <>
            <IconBtn small onClick={() => timer.add(60000)} label="+1 minute"><Plus size={16} /></IconBtn>
            <IconBtn small onClick={timer.reset} label="Remettre à zéro"><RotateCcw size={16} /></IconBtn>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Météo
export function WeatherTab({ weather }) {
  if (!weather) return <div className="empty big"><CloudSun size={22} />Chargement de la météo…</div>;
  if (weather.error === "no-city") {
    return (
      <div className="empty big" onClick={stop}>
        <CloudSun size={22} />
        Choisis ta ville
        <button className="chip" onClick={() => api?.openSettings()}>Ouvrir les réglages</button>
      </div>
    );
  }
  if (weather.error) return <div className="empty big"><CloudSun size={22} />{weather.error}</div>;
  const cur = weather.current || {};
  const info = weatherInfo(cur.weather_code, cur.is_day);
  return (
    <div className="weather">
      <div className="wx-now">
        <WeatherIcon icon={info.icon} size={44} />
        <div>
          <div className="wx-temp">{Math.round(cur.temperature_2m)}°</div>
          <div className="artist">{info.label} · {weather.city}</div>
          <div className="wx-sub">
            Ressenti {Math.round(cur.apparent_temperature)}° · Vent {Math.round(cur.wind_speed_10m)} km/h
          </div>
        </div>
      </div>
      <div className="wx-days">
        {weather.daily.slice(1, 4).map((d) => (
          <div key={d.date} className="wx-day">
            <span>{new Date(d.date).toLocaleDateString("fr-FR", { weekday: "short" })}</span>
            <WeatherIcon icon={weatherInfo(d.code).icon} size={18} />
            <span>
              {Math.round(d.max)}° <em>{Math.round(d.min)}°</em>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
