const { contextBridge, ipcRenderer, webUtils } = require("electron");

const listen = (channel) => (cb) => {
  const handler = (_e, msg) => cb(msg);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld("island", {
  getInitial: () => ipcRenderer.invoke("get-initial"),
  onState: listen("media-state"),
  onArt: listen("media-art"),
  onSys: listen("sys"),
  onSettings: listen("settings"),
  onShelf: listen("shelf"),
  onNotification: listen("notification"),
  onScreenshot: listen("screenshot"),
  command: (cmd) => ipcRenderer.send("media-command", cmd),
  setIslandRect: (r) => ipcRenderer.send("island-rect", r),
  setHover: (v) => ipcRenderer.send("island-hover", v),
  reportClick: (info) => ipcRenderer.send("island-click", info),
  onObs: listen("obs"),
  obsCommand: (cmd) => ipcRenderer.send("obs-command", cmd),
  coverSet: (p) => ipcRenderer.invoke("cover-set", p),
  coversOpen: () => ipcRenderer.send("covers-open"),
  artCacheClear: () => ipcRenderer.invoke("art-cache-clear"),
  getLyrics: (track) => ipcRenderer.invoke("get-lyrics", track),
  getWeather: () => ipcRenderer.invoke("get-weather"),
  setSettings: (patch) => ipcRenderer.invoke("set-settings", patch),
  resetSettings: () => ipcRenderer.invoke("reset-settings"),
  getDisplays: () => ipcRenderer.invoke("get-displays"),
  getStatus: () => ipcRenderer.invoke("get-status"),
  openSettings: () => ipcRenderer.send("open-settings"),
  openLog: () => ipcRenderer.send("open-log"),
  // Tiroir
  pathForFile: (file) => webUtils.getPathForFile(file),
  shelfGet: () => ipcRenderer.invoke("shelf-get"),
  shelfAdd: (paths) => ipcRenderer.invoke("shelf-add", paths),
  shelfRemove: (id) => ipcRenderer.send("shelf-remove", id),
  shelfClear: () => ipcRenderer.send("shelf-clear"),
  shelfOpen: (id) => ipcRenderer.send("shelf-open", id),
  shelfReveal: (id) => ipcRenderer.send("shelf-reveal", id),
  shelfDrag: (id) => ipcRenderer.send("shelf-drag", id),
  // Captures
  shotOpen: (p) => ipcRenderer.send("shot-open", p),
  shotReveal: (p) => ipcRenderer.send("shot-reveal", p),
  shotShelf: (p) => ipcRenderer.invoke("shot-shelf", p),
  shotDrag: (p) => ipcRenderer.send("shot-drag", p),
});
