/* preload.js — the only bridge between the BMS page and the computer. It can do nothing except what is listed here,
   and the main process refuses any folder the person did not pick in a dialog. */
const { contextBridge, ipcRenderer } = require('electron');
const call = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('desktopBMS', {
  isDesktop: true,
  sep: process.platform === 'win32' ? '\\' : '/',
  info: () => call('app:info'),
  fxRates: (codes) => call('fx:rates', codes),
  chooseFolder: (o) => call('dlg:chooseFolder', o),
  saveDialog: (o) => call('dlg:saveFile', o),
  openDialog: (o) => call('dlg:openFile', o),
  stat: (p) => call('fs:stat', p),
  readFile: (p) => call('fs:readFile', p),
  writeFile: (p, bytes) => call('fs:writeFile', p, bytes),
  list: (p) => call('fs:list', p),
  mkdir: (p) => call('fs:mkdir', p),
  removeFile: (p) => call('fs:removeFile', p),
  dataInfo: () => call('data:info'),
  dataShow: () => call('data:show'),
  dataChange: () => call('data:change'),
  dataDeleteOld: () => call('data:deleteOld'),
  closeInfo: (t) => ipcRenderer.sendSync('close:info', String(t || '').slice(0, 300))
});
