/* preload-print.js — for the print window only: lets its Print button ask the main process for a preview. Nothing else. */
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktopPrint', { preview: () => ipcRenderer.invoke('print:preview') });
