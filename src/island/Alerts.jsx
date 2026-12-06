import {
  Volume, Volume1, Volume2, VolumeX, Headphones, Speaker, BatteryCharging, BatteryLow, BatteryFull, AlarmClock,
  Brain, Coffee, Bell, FolderInput, ExternalLink, FolderOpen, Archive, Mic, MicOff, X, Image as ImageIcon,
  Circle, Square, Radio,
} from "lucide-react";
import { api, isHeadphones } from "../lib";
import { PHASES } from "./useTimer";

export function VolumeIcon({ volume, muted, size = 18 }) {
  if (muted || volume === 0) return <VolumeX size={size} />;
  if (volume < 34) return <Volume size={size} />;
  if (volume < 67) return <Volume1 size={size} />;
  return <Volume2 size={size} />;
}

export function VolumePill({ vol, muted, wide }) {
  return (
    <div className={`vol-pill ${wide ? "wide" : ""}`}>
      <VolumeIcon volume={vol} muted={muted} size={16} />
      <div className="vol-track">
        <div className="vol-fill" style={{ width: `${muted ? 0 : vol}%` }} />
      </div>
      <span>{muted ? "Muet" : vol}</span>
    </div>
  );
}

const stop = (e) => e.stopPropagation();

function Simple({ icon, color, title, sub, right }) {
  return (
    <>
      <span className={`alert-ico ${color || ""}`}>{icon}</span>
      <div className="meta">
        <div className="title ellipsis">{title}</div>
        {sub && <div className="artist ellipsis">{sub}</div>}
      </div>
      {right && <span className={`alert-pct ${color || ""}`}>{right}</span>}
    </>
  );
}

export function AlertContent({ alert, vol, muted, showContent, onDismiss }) {
  const pct = alert.level != null ? `${Math.round(alert.level * 100)} %` : null;
  switch (alert.kind) {
    case "volume":
      return <VolumePill vol={vol} muted={muted} wide />;
    case "output": {
      const hp = isHeadphones(alert.name);
      return (
        <Simple
          icon={hp ? <Headphones size={20} /> : <Speaker size={20} />}
          title={hp ? "Casque connecté" : "Sortie audio"}
          sub={alert.name}
        />
      );
    }
    case "charging":
      return <Simple icon={<BatteryCharging size={22} />} color="green" title="En charge" right={pct} />;
    case "unplugged":
      return <Simple icon={<BatteryFull size={22} />} title="Sur batterie" right={pct} />;
    case "low":
      return <Simple icon={<BatteryLow size={22} />} color="red" title="Batterie faible" right={pct} />;
    case "timer":
      return <Simple icon={<AlarmClock size={22} />} color="orange" title="Minuteur terminé" />;
    case "pomo": {
      const ph = PHASES[alert.phase];
      return (
        <>
          <span className="alert-ico" style={{ color: ph.color }}>
            {alert.phase === "focus" ? <Brain size={22} /> : <Coffee size={22} />}
          </span>
          <div className="meta">
            <div className="title">{alert.phase === "focus" ? "On s'y remet !" : "C'est la pause !"}</div>
            <div className="artist">
              {ph.label} · {alert.minutes} min
            </div>
          </div>
        </>
      );
    }
    case "missed":
      return (
        <Simple
          icon={<Bell size={20} />}
          title="Fin de la concentration"
          sub={`${alert.count} notification${alert.count > 1 ? "s" : ""} pendant ce temps`}
        />
      );
    case "rec":
      return alert.on ? (
        <Simple
          icon={<span className="rec-ico big"><Circle size={14} fill="currentColor" /></span>}
          color="red"
          title={alert.paused ? "Enregistrement en pause" : alert.paused === false ? "Enregistrement repris" : "Enregistrement démarré"}
          sub="OBS"
        />
      ) : (
        <Simple icon={<Square size={18} />} title="Enregistrement terminé" sub="OBS" />
      );
    case "live":
      return alert.on ? (
        <Simple icon={<Radio size={20} />} color="red" title="Tu es en direct" sub="OBS" />
      ) : (
        <Simple icon={<Radio size={20} />} title="Direct terminé" sub="OBS" />
      );
    case "mic":
      return alert.muted ? (
        <Simple icon={<MicOff size={20} />} color="red" title="Micro coupé" />
      ) : (
        <Simple icon={<Mic size={20} />} color="green" title="Micro activé" />
      );
    case "shelf":
      return (
        <Simple
          icon={<FolderInput size={20} />}
          color="accent"
          title={alert.count ? `${alert.count} élément${alert.count > 1 ? "s" : ""} dans le tiroir` : "Déjà dans le tiroir"}
          sub="Clique sur l'île puis sur l'onglet Tiroir"
        />
      );
    case "notif":
      return (
        <div className="notif">
          <div className="notif-img">
            {alert.image ? <img src={alert.image} alt="" /> : <Bell size={20} />}
          </div>
          <div className="meta">
            <div className="notif-app">{alert.app}</div>
            {showContent ? (
              <>
                <div className="title ellipsis">{alert.title}</div>
                {alert.body && <div className="notif-body">{alert.body}</div>}
              </>
            ) : (
              <div className="title ellipsis">Nouvelle notification</div>
            )}
          </div>
          <button className="notif-x" title="Fermer" onClick={(e) => (stop(e), onDismiss())}>
            <X size={14} />
          </button>
        </div>
      );
    case "shot":
      return (
        <div className="shot">
          <img
            className="shot-thumb"
            src={alert.thumb}
            alt=""
            draggable
            title="Glisse-la où tu veux"
            onDragStart={(e) => {
              e.preventDefault();
              api?.shotDrag(alert.path);
            }}
            onClick={(e) => (stop(e), api?.shotOpen(alert.path), onDismiss())}
          />
          <div className="meta">
            <div className="title">
              <ImageIcon size={13} /> {alert.fromFolder ? "Capture d'écran" : "Image copiée"}
            </div>
            <div className="artist">
              {alert.width}×{alert.height} · glisse l'aperçu pour la partager
            </div>
            <div className="shot-actions" onClick={stop}>
              <button className="chip" onClick={() => (api?.shotOpen(alert.path), onDismiss())}>
                <ExternalLink size={11} /> Ouvrir
              </button>
              <button className="chip" onClick={() => alert.onShelf?.()}>
                <Archive size={11} /> Tiroir
              </button>
              <button className="chip" onClick={() => (api?.shotReveal(alert.path), onDismiss())}>
                <FolderOpen size={11} /> Dossier
              </button>
            </div>
          </div>
          <button className="notif-x" title="Fermer" onClick={(e) => (stop(e), onDismiss())}>
            <X size={14} />
          </button>
        </div>
      );
    default:
      return null;
  }
}
