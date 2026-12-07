import { useEffect, useState } from "react";
import { api } from "./lib";
import { useSettings } from "./hooks";
import "./Settings.css";

function Section({ title, children }) {
  return (
    <section className="set-section">
      <h2>{title}</h2>
      <div className="set-card">{children}</div>
    </section>
  );
}

function Row({ label, hint, children }) {
  return (
    <div className="set-row">
      <div className="set-label">
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </div>
      <div className="set-control">{children}</div>
    </div>
  );
}

function Toggle({ value, onChange }) {
  return (
    <button className={`toggle ${value ? "on" : ""}`} onClick={() => onChange(!value)} aria-pressed={value}>
      <span />
    </button>
  );
}

function Segmented({ value, options, onChange }) {
  return (
    <div className="segmented">
      {options.map(([v, label]) => (
        <button key={v} className={value === v ? "active" : ""} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

// Champ qui enregistre une combinaison de touches (ex : Control+Alt+Space)
function ShortcutInput({ value, onChange, error }) {
  const [capturing, setCapturing] = useState(false);
  const onKeyDown = (e) => {
    e.preventDefault();
    if (e.key === "Escape") {
      setCapturing(false);
      e.currentTarget.blur();
      return;
    }
    if (e.key === "Backspace") {
      onChange("");
      setCapturing(false);
      e.currentTarget.blur();
      return;
    }
    if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) return;
    const mods = [];
    if (e.ctrlKey) mods.push("Control");
    if (e.altKey) mods.push("Alt");
    if (e.shiftKey) mods.push("Shift");
    if (e.metaKey) mods.push("Super");
    const named = {
      " ": "Space", ArrowLeft: "Left", ArrowRight: "Right", ArrowUp: "Up", ArrowDown: "Down",
      Enter: "Enter", Tab: "Tab", Delete: "Delete", Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown",
    };
    let key = named[e.key] || (/^F\d{1,2}$/.test(e.key) ? e.key : e.key.length === 1 ? e.key.toUpperCase() : null);
    if (!key || !mods.length) return; // il faut au moins une touche Ctrl / Alt / Maj
    onChange([...mods, key].join("+"));
    setCapturing(false);
    e.currentTarget.blur();
  };
  return (
    <input
      className={`shortcut ${capturing ? "capturing" : ""} ${error ? "error" : ""}`}
      readOnly
      value={capturing ? "Appuie sur les touches…" : value || "Aucun"}
      onFocus={() => setCapturing(true)}
      onBlur={() => setCapturing(false)}
      onKeyDown={onKeyDown}
    />
  );
}

const SHAPES = [
  ["still", "Encoche", "Pochette + ondes"],
  ["compact", "Compacte", "Titre + bouton pause"],
  ["large", "Ouverte", "Lecteur complet"],
  ["hidden", "Invisible", "Apparaît au survol"],
];

export default function Settings() {
  const [settings, setSettings] = useSettings();
  const [displays, setDisplays] = useState([]);
  const [errors, setErrors] = useState([]);
  const [city, setCity] = useState("");
  const [ignore, setIgnore] = useState("");
  const [status, setStatus] = useState(null);

  useEffect(() => {
    api?.getDisplays().then(setDisplays);
  }, []);
  const [obsState, setObsState] = useState(null);
  const [obsPw, setObsPw] = useState("");
  const [coversDir, setCoversDir] = useState("");
  useEffect(() => {
    api?.getStatus?.().then((st) => {
      setObsState(st?.obs || null);
      setCoversDir(st?.coversDir || "");
    });
    return api?.onObs?.(setObsState);
  }, []);
  useEffect(() => {
    api?.getStatus?.().then(setStatus);
  }, [settings?.notifications]);
  useEffect(() => {
    if (settings) setIgnore(settings.notifIgnore || "");
  }, [settings?.notifIgnore]);
  useEffect(() => {
    if (settings) setCity(settings.city || "");
  }, [settings?.city]);

  if (!settings) return <div className="set-page">Chargement…</div>;

  const set = async (patch) => {
    setSettings((s) => ({ ...s, ...patch, shortcuts: { ...s.shortcuts, ...patch.shortcuts } }));
    const res = await api.setSettings(patch);
    setErrors(res?.errors || []);
    if (res?.settings) setSettings(res.settings);
  };
  const setShortcut = (k, v) => set({ shortcuts: { [k]: v } });

  return (
    <div className="set-page">
      <header className="set-header">
        <h1>Réglages</h1>
        <p>Les changements s'appliquent tout de suite.</p>
      </header>

      <Section title="Forme de l'île">
        <div className="shape-grid">
          {SHAPES.map(([v, label, sub]) => (
            <button
              key={v}
              className={`shape ${settings.restMode === v ? "active" : ""}`}
              onClick={() => set({ restMode: v })}
            >
              <div className={`shape-preview ${v}`}>
                <i />
              </div>
              <strong>{label}</strong>
              <small>{sub}</small>
            </button>
          ))}
        </div>
        <Row label="Quand rien ne joue">
          <Segmented
            value={settings.idleDisplay}
            onChange={(v) => set({ idleDisplay: v })}
            options={[["time", "Heure"], ["empty", "Encoche vide"], ["hidden", "Cachée"]]}
          />
        </Row>
        <Row label="S'ouvrir à chaque nouveau morceau" hint="Pendant 3 secondes, comme sur iPhone">
          <Toggle value={settings.peekOnTrackChange} onChange={(v) => set({ peekOnTrackChange: v })} />
        </Row>
        <Row label="Taille" hint={`${Math.round(settings.scale * 100)} %`}>
          <input
            type="range"
            min="0.8"
            max="1.25"
            step="0.05"
            value={settings.scale}
            onChange={(e) => set({ scale: Number(e.target.value) })}
          />
        </Row>
        <Row label="Vitesse des animations">
          <Segmented
            value={settings.animSpeed}
            onChange={(v) => set({ animSpeed: v })}
            options={[["slow", "Douce"], ["normal", "Normale"], ["fast", "Rapide"]]}
          />
        </Row>
      </Section>

      <Section title="Couleurs et effets">
        <Row label="Couleur d'accent">
          <Segmented
            value={settings.accentMode}
            onChange={(v) => set({ accentMode: v })}
            options={[["artwork", "Celle de la pochette"], ["fixed", "Couleur fixe"]]}
          />
        </Row>
        {settings.accentMode === "fixed" && (
          <Row label="Couleur fixe">
            <input type="color" value={settings.fixedAccent} onChange={(e) => set({ fixedAccent: e.target.value })} />
          </Row>
        )}
        <Row label="Fond flou avec la pochette" hint="Dans l'île ouverte">
          <Toggle value={settings.blurBackground} onChange={(v) => set({ blurBackground: v })} />
        </Row>
        <Row label="Ondes qui suivent le vrai son" hint="Capte le son de Windows. Désactive si un cadre jaune apparaît.">
          <Toggle value={settings.realVisualizer} onChange={(v) => set({ realVisualizer: v })} />
        </Row>
      </Section>

      <Section title="Musique et paroles">
        <Row label="Paroles dans l'encoche au repos" hint="La ligne en cours s'affiche sans survoler (l'île s'élargit)">
          <Toggle value={settings.lyricsAtRest} onChange={(v) => set({ lyricsAtRest: v })} />
        </Row>
        <Row label="Taille de l'île avec les paroles" hint="Fixe : l'île ne s'allonge plus selon la phrase">
          <Segmented
            value={settings.lyricsWidth || "fixed"}
            onChange={(v) => set({ lyricsWidth: v })}
            options={[["fixed", "Fixe"], ["fit", "Adaptée à la phrase"]]}
          />
        </Row>
        <Row label="Paroles dans la forme compacte" hint="La ligne en cours remplace le nom de l'artiste">
          <Toggle value={settings.lyricsInCompact} onChange={(v) => set({ lyricsInCompact: v })} />
        </Row>
      </Section>

      <Section title="Pochettes">
        <Row label="Chercher la pochette sur Internet" hint="Si l'appli n'en fournit pas (iTunes, puis Deezer)">
          <Toggle value={settings.onlineArtwork} onChange={(v) => set({ onlineArtwork: v })} />
        </Row>
        <Row
          label="Pochettes en cache (par album)"
          hint={
            status?.cachedCovers
              ? `${status.cachedCovers.images} images · ${status.cachedCovers.albums} albums · ${status.cachedCovers.tracks} titres prêts`
              : "Affichées tout de suite les fois suivantes"
          }
        >
          <button
            className="secondary"
            onClick={async () => {
              await api?.artCacheClear?.();
              api?.getStatus?.().then(setStatus);
            }}
          >
            Vider le cache
          </button>
        </Row>
        <Row
          label="Dossier de pochettes perso"
          hint={`${coversDir || "…"}${status?.missingCovers ? ` · ${status.missingCovers} manquante(s)` : ""}`}
        >
          <button className="secondary" onClick={() => api?.coversOpen?.()}>
            Ouvrir le dossier
          </button>
        </Row>
        <p className="set-note">
          Quand aucune pochette n'est trouvée, le morceau est noté dans « Pochettes manquantes.txt » dans ce dossier.
          Ajoute une image avec le nom indiqué (ex : « Artiste - Titre.jpg »), ou glisse-la sur la pochette vide dans
          l'île ouverte. Une image du dossier passe avant celle de Spotify ou YouTube.
        </p>
        <Row label="Emplacement du dossier" hint="Vide = Images\Island Pochettes">
          <input
            className="text"
            placeholder="Par défaut"
            defaultValue={settings.coversDir}
            onBlur={(e) => {
              set({ coversDir: e.target.value.trim() });
              setTimeout(() => api?.getStatus?.().then((st) => setCoversDir(st?.coversDir || "")), 300);
            }}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          />
        </Row>
      </Section>

      <Section title="Enregistrement d'écran (OBS)">
        <Row
          label="Détecter les enregistrements et directs OBS"
          hint={
            !settings.obsEnabled
              ? "Affiche REC et la durée dans l'encoche, avec pause / arrêt"
              : obsState?.connected
                ? "Connecté à OBS"
                : obsState?.error || "Connexion à OBS…"
          }
        >
          <Toggle value={settings.obsEnabled} onChange={(v) => set({ obsEnabled: v })} />
        </Row>
        {settings.obsEnabled && (
          <>
            <Row label="Port" hint="4455 par défaut">
              <input
                className="text small"
                type="number"
                defaultValue={settings.obsPort}
                onBlur={(e) => set({ obsPort: Number(e.target.value) || 4455 })}
              />
            </Row>
            <Row label="Mot de passe" hint={settings.obsPasswordSet ? "Enregistré (chiffré par Windows)" : "Aucun"}>
              <input
                className="text"
                type="password"
                placeholder={settings.obsPasswordSet ? "••••••••" : "Mot de passe OBS"}
                value={obsPw}
                onChange={(e) => setObsPw(e.target.value)}
                onBlur={() => {
                  if (obsPw) set({ obsPassword: obsPw });
                  setObsPw("");
                }}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              />
            </Row>
            <p className="set-note">
              Dans OBS : Outils → Paramètres du serveur WebSocket → coche « Activer le serveur WebSocket », puis «
              Afficher les infos de connexion » pour copier le mot de passe ici.
            </p>
          </>
        )}
      </Section>

      <Section title="Volume">
        <Row label="Remplacer l'indicateur de volume de Windows" hint="Les touches volume s'affichent dans l'île">
          <Toggle value={settings.volumeOsd} onChange={(v) => set({ volumeOsd: v })} />
        </Row>
        <Row label="Pas du volume" hint={`${settings.volumeStep} % par cran`}>
          <input
            type="range"
            min="1"
            max="10"
            step="1"
            value={settings.volumeStep}
            onChange={(e) => set({ volumeStep: Number(e.target.value) })}
          />
        </Row>
      </Section>

      <Section title="Alertes">
        <Row label="Casque / sortie audio connectée">
          <Toggle value={settings.alertOutput} onChange={(v) => set({ alertOutput: v })} />
        </Row>
        <Row label="Batterie et charge" hint="Seulement sur un portable">
          <Toggle value={settings.alertBattery} onChange={(v) => set({ alertBattery: v })} />
        </Row>
        <Row label="Masquer l'île en plein écran" hint="Jeux, vidéos, présentations">
          <Toggle value={settings.hideInFullscreen} onChange={(v) => set({ hideInFullscreen: v })} />
        </Row>
      </Section>

      <Section title="Notifications">
        <Row label="Afficher les notifications dans l'île" hint={status ? `État : ${status.notifications}` : undefined}>
          <Toggle value={settings.notifications} onChange={(v) => set({ notifications: v })} />
        </Row>
        <Row label="Montrer le contenu des messages" hint="Sinon : « Nouvelle notification » seulement">
          <Toggle value={settings.notifShowContent} onChange={(v) => set({ notifShowContent: v })} />
        </Row>
        <Row label="Durée d'affichage" hint={`${settings.notifDuration} secondes`}>
          <input
            type="range"
            min="2"
            max="12"
            step="1"
            value={settings.notifDuration}
            onChange={(e) => set({ notifDuration: Number(e.target.value) })}
          />
        </Row>
        <Row label="Applis ignorées" hint="Séparées par des virgules (ex : Windows, Steam)">
          <input
            className="text"
            placeholder="Aucune"
            value={ignore}
            onChange={(e) => setIgnore(e.target.value)}
            onBlur={() => set({ notifIgnore: ignore })}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          />
        </Row>
      </Section>

      <Section title="Appels, caméra et micro">
        <Row label="Appel en cours" hint="Discord, Teams, WhatsApp… : durée et bouton pour couper le micro">
          <Toggle value={settings.callActivity} onChange={(v) => set({ callActivity: v })} />
        </Row>
        <Row label="Points caméra / micro" hint="Vert : caméra utilisée · orange : micro utilisé">
          <Toggle value={settings.privacyDots} onChange={(v) => set({ privacyDots: v })} />
        </Row>
      </Section>

      <Section title="Captures d'écran">
        <Row label="Aperçu après une capture" hint="Impr. écran, Win+Maj+S, Win+Impr. écran">
          <Toggle value={settings.screenshotPreview} onChange={(v) => set({ screenshotPreview: v })} />
        </Row>
      </Section>

      <Section title="Pomodoro">
        {[
          ["pomoFocus", "Concentration", 5, 90, 5],
          ["pomoShort", "Petite pause", 1, 30, 1],
          ["pomoLong", "Grande pause", 5, 60, 5],
        ].map(([k, label, min, max, step]) => (
          <Row key={k} label={label} hint={`${settings[k]} min`}>
            <input
              type="range"
              min={min}
              max={max}
              step={step}
              value={settings[k]}
              onChange={(e) => set({ [k]: Number(e.target.value) })}
            />
          </Row>
        ))}
        <Row label="Concentrations avant la grande pause" hint={`${settings.pomoCycles}`}>
          <input
            type="range"
            min="2"
            max="8"
            step="1"
            value={settings.pomoCycles}
            onChange={(e) => set({ pomoCycles: Number(e.target.value) })}
          />
        </Row>
        <Row label="Enchaîner automatiquement">
          <Toggle value={settings.pomoAuto} onChange={(v) => set({ pomoAuto: v })} />
        </Row>
        <Row label="Ne pas déranger pendant la concentration" hint="Les notifications sont comptées et résumées à la pause">
          <Toggle value={settings.focusDnd} onChange={(v) => set({ focusDnd: v })} />
        </Row>
      </Section>

      <Section title="Raccourcis clavier">
        {[
          ["toggle", "Lecture / pause"],
          ["next", "Morceau suivant"],
          ["prev", "Morceau précédent"],
        ].map(([k, label]) => (
          <Row key={k} label={label} hint={errors.includes(k) ? "Déjà utilisé par une autre appli" : undefined}>
            <ShortcutInput value={settings.shortcuts[k]} onChange={(v) => setShortcut(k, v)} error={errors.includes(k)} />
          </Row>
        ))}
        <p className="set-note">Clique sur un champ puis appuie sur ta combinaison. Retour arrière pour l'effacer.</p>
      </Section>

      <Section title="Météo">
        <Row label="Ta ville">
          <input
            className="text"
            placeholder="ex : Lyon"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            onBlur={() => set({ city: city.trim() })}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          />
        </Row>
      </Section>

      <Section title="Général">
        {displays.length > 1 && (
          <Row label="Écran">
            <select
              value={String(settings.displayId ?? displays[0]?.id)}
              onChange={(e) => set({ displayId: Number(e.target.value) })}
            >
              {displays.map((d) => (
                <option key={d.id} value={String(d.id)}>
                  {d.label}
                </option>
              ))}
            </select>
          </Row>
        )}
        <Row label="Lancer au démarrage de Windows" hint="Fonctionne avec la version installée (CREER-EXE.bat)">
          <Toggle value={settings.autoLaunch} onChange={(v) => set({ autoLaunch: v })} />
        </Row>
        <Row label="Journal de diagnostic" hint="À m'envoyer si quelque chose ne marche pas">
          <button className="secondary" onClick={() => api?.openLog?.()}>
            Ouvrir island.log
          </button>
        </Row>
        <Row label="Tout remettre par défaut">
          <button className="danger" onClick={async () => setSettings((await api.resetSettings()).settings)}>
            Réinitialiser
          </button>
        </Row>
      </Section>

      <footer className="set-footer">Island · fork de Ripple (licence MIT)</footer>
    </div>
  );
}
