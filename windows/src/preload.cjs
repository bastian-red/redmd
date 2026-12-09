// Puente mínimo entre la interfaz (sin acceso a Node) y el proceso principal.
const { contextBridge, ipcRenderer } = require("electron");

const on = channel => cb => ipcRenderer.on(channel, (_, ...args) => cb(...args));

contextBridge.exposeInMainWorld("api", {
  initialFiles: () => ipcRenderer.invoke("initial-files"),
  readFile: p => ipcRenderer.invoke("read-file", p),
  writeFile: (p, text) => ipcRenderer.invoke("write-file", p, text),
  openDialog: () => ipcRenderer.invoke("open-dialog"),
  saveDialog: (kind, defaultName, docPath) => ipcRenderer.invoke("save-dialog", kind, defaultName, docPath),
  confirmDiscard: (message, detail) => ipcRenderer.invoke("confirm-discard", message, detail),
  exportDoc: (file, html, docPath) => ipcRenderer.invoke("export", file, html, docPath),
  baseUrl: docPath => ipcRenderer.invoke("base-url", docPath),
  openExternal: url => ipcRenderer.invoke("open-external", url),
  quit: () => ipcRenderer.send("quit"),
  onMenu: on("menu"),
  onOpenPath: on("open-path"),
  onCloseRequest: on("close-request"),
});
