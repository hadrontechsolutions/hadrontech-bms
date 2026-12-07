/* preload-bar.js — the print preview toolbar: change the scale, or fit the document to one page. Nothing else. */
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('pvBar', {
  scale: (pct) => ipcRenderer.invoke('pvbar:scale', pct),
  fit: () => ipcRenderer.invoke('pvbar:fit'),
  info: () => ipcRenderer.invoke('pvbar:info')
});
