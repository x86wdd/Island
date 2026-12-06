// Enregistrement / direct OBS, via obs-websocket (intégré à OBS 28 et plus).
// Dans OBS : Outils → Paramètres du serveur WebSocket → Activer.
import crypto from "node:crypto";

const sha = (t) => crypto.createHash("sha256").update(t).digest("base64");

export default function setupObs({ getSettings, log, onState }) {
  let ws = null;
  let retry = null;
  let reqId = 0;
  let state = {
    connected: false,
    error: "",
    recording: false,
    paused: false,
    recStart: null,
    pausedAt: null,
    streaming: false,
    streamStart: null,
  };

  const set = (patch) => {
    state = { ...state, ...patch };
    onState(state);
  };

  function schedule() {
    clearTimeout(retry);
    if (getSettings().obsEnabled) retry = setTimeout(connect, 5000);
  }

  function connect() {
    clearTimeout(retry);
    const st = getSettings();
    if (!st.obsEnabled || ws) return;
    if (typeof WebSocket === "undefined") {
      set({ error: "WebSocket indisponible dans cette version d'Electron" });
      return;
    }
    try {
      ws = new WebSocket(`ws://127.0.0.1:${Number(st.obsPort) || 4455}`);
    } catch {
      ws = null;
      schedule();
      return;
    }
    ws.onmessage = (ev) => {
      try {
        handle(JSON.parse(ev.data));
      } catch (e) {
        log(`OBS : message illisible (${e.message})`);
      }
    };
    ws.onerror = () => {};
    ws.onclose = (ev) => {
      const wasConnected = state.connected;
      ws = null;
      let error = "OBS fermé ou serveur WebSocket désactivé";
      if (ev.code === 4009) error = "Mot de passe OBS incorrect";
      if (wasConnected) log("OBS déconnecté");
      set({ connected: false, recording: false, paused: false, streaming: false, error });
      if (ev.code !== 4009) schedule();
    };
  }

  const send = (op, d) => ws?.readyState === 1 && ws.send(JSON.stringify({ op, d }));
  const request = (requestType, requestData) =>
    send(6, { requestType, requestId: String(++reqId), ...(requestData ? { requestData } : {}) });

  function handle(m) {
    if (m.op === 0) {
      // Hello : identification (avec mot de passe si OBS en demande un)
      const d = { rpcVersion: 1, eventSubscriptions: 64 /* sorties : enregistrement, direct */ };
      const auth = m.d?.authentication;
      if (auth) {
        const pw = getSettings().obsPassword || "";
        d.authentication = sha(sha(pw + auth.salt) + auth.challenge);
      }
      send(1, d);
    } else if (m.op === 2) {
      log("Connecté à OBS");
      set({ connected: true, error: "" });
      request("GetRecordStatus");
      request("GetStreamStatus");
    } else if (m.op === 5) {
      const { eventType, eventData } = m.d || {};
      const out = eventData?.outputState || "";
      if (eventType === "RecordStateChanged") {
        if (out.endsWith("_STARTED")) set({ recording: true, paused: false, recStart: Date.now(), pausedAt: null });
        else if (out.endsWith("_STOPPED")) set({ recording: false, paused: false, recStart: null, pausedAt: null });
        else if (out.endsWith("_PAUSED")) set({ paused: true, pausedAt: Date.now() });
        else if (out.endsWith("_RESUMED"))
          set({ paused: false, recStart: state.recStart + (Date.now() - (state.pausedAt || Date.now())), pausedAt: null });
      } else if (eventType === "StreamStateChanged") {
        if (out.endsWith("_STARTED")) set({ streaming: true, streamStart: Date.now() });
        else if (out.endsWith("_STOPPED")) set({ streaming: false, streamStart: null });
      }
    } else if (m.op === 7) {
      const { requestType, responseData: r } = m.d || {};
      if (!r) return;
      if (requestType === "GetRecordStatus") {
        set({
          recording: !!r.outputActive,
          paused: !!r.outputPaused,
          recStart: r.outputActive ? Date.now() - (r.outputDuration || 0) : null,
          pausedAt: r.outputPaused ? Date.now() : null,
        });
      } else if (requestType === "GetStreamStatus") {
        set({ streaming: !!r.outputActive, streamStart: r.outputActive ? Date.now() - (r.outputDuration || 0) : null });
      }
    }
  }

  return {
    restart() {
      clearTimeout(retry);
      try {
        ws?.close();
      } catch {
        /* déjà fermé */
      }
      ws = null;
      set({ connected: false, recording: false, streaming: false, error: getSettings().obsEnabled ? "" : "Désactivé" });
      if (getSettings().obsEnabled) connect();
    },
    command(cmd) {
      const map = { pause: "ToggleRecordPause", stop: "StopRecord", start: "StartRecord" };
      if (map[cmd]) request(map[cmd]);
    },
    state: () => state,
  };
}
