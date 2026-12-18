const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("qlApp", {
  openFile: (key, rel) => ipcRenderer.invoke("open-file", key, rel),
  openFolder: (key) => ipcRenderer.invoke("open-folder", key),
  downloadZip: (key) => ipcRenderer.invoke("download-zip", key),
  openExternal: (url) => ipcRenderer.invoke("open-external", url),
});
