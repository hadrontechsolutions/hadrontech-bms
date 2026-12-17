/* main.js — the Hadrontech BMS desktop app (Electron).
   It shows the same BMS you already use (the files in ./app), in its own window, with its own data folder,
   so clearing browser history can never touch the data and no browser permission pop-ups are needed. */
const { app, BrowserWindow, Menu, dialog, ipcMain, shell, WebContentsView, net } = require('electron');
const path = require('path');
const fs = require('fs');
const D = require('./datadir');

app.setName('Hadrontech BMS');
if (process.platform === 'win32') app.setAppUserModelId('com.hadrontech.bms');

/* ---- data folder: decided before anything else touches the database ---- */
const testDir = process.env.BMS_TEST_USERDATA; // used only by the automated tests (keeps the test away from real data)
const CFG_PATH = testDir ? path.join(testDir + '-config', 'Hadrontech BMS Settings.json') : path.join(app.getPath('appData'), 'Hadrontech BMS Settings.json');
const DEFAULT_DATA = testDir || path.join(app.getPath('appData'), 'Hadrontech BMS');
const resolved = D.resolveDataDir(CFG_PATH, DEFAULT_DATA, testDir ? null : { exeDir: path.dirname(process.execPath), systemDrive: process.env.SystemDrive || 'C:' });
app.setPath('userData', resolved.dir);
let startupNotice = resolved.notice;

/* only one copy of the BMS may run at a time (two would fight over the same database) */
if (!testDir && !app.requestSingleInstanceLock()) { app.quit(); }
let win = null;
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

/* ---- folders the BMS may read/write: only ones the person picked in a dialog (backup folder, a saved file) ---- */
let closeWhy = ''; // the page tells us why it is asking before closing
ipcMain.on('close:info', (e, t) => { closeWhy = String(t || '').slice(0, 300); e.returnValue = true; });
const cfgNow = () => D.readConfig(CFG_PATH);
const allowedRoots = () => cfgNow().allowedRoots || [];
const allowedFiles = new Set();
const okPath = (p) => D.isAllowedPath(p, allowedRoots(), [...allowedFiles]);
function rememberRoot(p) {
  const c = cfgNow(); c.allowedRoots = Array.from(new Set([...(c.allowedRoots || []), p])); D.writeConfig(CFG_PATH, c);
}
const deny = () => { throw new Error('The BMS is not allowed to use that location. Choose the folder again in Backup & Restore.'); };

ipcMain.handle('app:info', () => ({ version: app.getVersion(), dataDir: app.getPath('userData'), platform: process.platform }));

/* Market exchange rates (reference rates from central banks via api.frankfurter.dev). This is the only place the BMS goes online:
   it sends nothing but 3-letter currency codes and gets back one number per currency. */
ipcMain.handle('fx:rates', async (e, codes) => {
  const list = [...new Set((Array.isArray(codes) ? codes : []).map(c => String(c).toUpperCase()).filter(c => /^[A-Z]{3}$/.test(c) && c !== 'PHP'))].slice(0, 20);
  if (process.env.BMS_TEST_FX) { try { return JSON.parse(process.env.BMS_TEST_FX); } catch (_) { return { ok: false, error: 'test data unreadable' }; } }
  const rates = {}, failed = []; let date = '';
  await Promise.all(list.map(async (c) => {
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
      const r = await net.fetch('https://api.frankfurter.dev/v1/latest?base=' + c + '&symbols=PHP', { signal: ctl.signal });
      clearTimeout(t);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      const v = j && j.rates && Number(j.rates.PHP);
      if (!(v > 0)) throw new Error('no rate');
      rates[c] = v; if (j.date && j.date > date) date = j.date;
    } catch (_) { failed.push(c); }
  }));
  return { ok: Object.keys(rates).length > 0, date, rates, failed };
});

ipcMain.handle('dlg:chooseFolder', async (e, opts) => {
  const r = await dialog.showOpenDialog(win, { title: (opts && opts.title) || 'Choose a folder', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  rememberRoot(r.filePaths[0]);
  return { path: r.filePaths[0], name: path.basename(r.filePaths[0]) || r.filePaths[0] };
});
ipcMain.handle('dlg:saveFile', async (e, opts) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: (opts && opts.suggestedName) || 'backup.json', filters: [{ name: 'Hadrontech Backup', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return null;
  allowedFiles.add(path.resolve(r.filePath));
  return { path: r.filePath, name: path.basename(r.filePath) };
});
ipcMain.handle('dlg:openFile', async (e, opts) => {
  const r = await dialog.showOpenDialog(win, { defaultPath: opts && opts.startIn && okPath(opts.startIn) ? opts.startIn : undefined, properties: ['openFile'], filters: [{ name: 'Hadrontech Backup', extensions: ['json'] }, { name: 'All files', extensions: ['*'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  allowedFiles.add(path.resolve(r.filePaths[0]));
  return { path: r.filePaths[0], name: path.basename(r.filePaths[0]) };
});

ipcMain.handle('fs:stat', (e, p) => {
  if (!okPath(p)) deny();
  try { const s = fs.statSync(p); return { exists: true, isFile: s.isFile(), isDirectory: s.isDirectory(), mtimeMs: s.mtimeMs, size: s.size }; }
  catch (err) { if (err.code === 'ENOENT') return { exists: false }; throw err; }
});
ipcMain.handle('fs:readFile', (e, p) => { if (!okPath(p)) deny(); const s = fs.statSync(p); return { bytes: fs.readFileSync(p), mtimeMs: s.mtimeMs }; });
ipcMain.handle('fs:writeFile', (e, p, bytes) => {
  if (!okPath(p)) deny();
  const tmp = p + '.part'; // written in full first, so a failed write can never leave a half-written backup behind
  fs.writeFileSync(tmp, Buffer.from(bytes));
  fs.renameSync(tmp, p);
  return true;
});
ipcMain.handle('fs:list', (e, p) => { if (!okPath(p)) deny(); return fs.readdirSync(p, { withFileTypes: true }).map(d => ({ name: d.name, isDirectory: d.isDirectory() })); });
ipcMain.handle('fs:mkdir', (e, p) => { if (!okPath(p)) deny(); fs.mkdirSync(p, { recursive: true }); return true; });
ipcMain.handle('fs:removeFile', (e, p) => { if (!okPath(p)) deny(); const s = fs.statSync(p); if (!s.isFile()) throw new Error('Only files can be removed.'); fs.unlinkSync(p); return true; });

/* ---- print preview: make a PDF of the document and show it in a viewer (zoom, page by page, Print and Save buttons) ---- */
let previewN = 0;
const PV_BAR = 52;
const pvStates = new Map(); // preview window id -> { src, view, file, pct }
const pageCount = (buf) => { const t = buf.toString('latin1'); const m = t.match(/\/Type\s*\/Page[^s]/g); return m ? m.length : 1; };
async function pvRender(st, pct) {
  if (st.src.isDestroyed() || st.view.webContents.isDestroyed()) return null;
  pct = Math.max(30, Math.min(200, Math.round(pct)));
  const pdf = await st.src.printToPDF({ printBackground: true, preferCSSPageSize: true, pageSize: 'A4', margins: { marginType: 'default' }, scale: pct / 100 });
  // The file is named after the document (e.g. the quotation number), so "Download" in the viewer suggests that name.
  const base = String(st.src.getTitle() || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Hadrontech document';
  const dir = path.join(app.getPath('temp'), `Hadrontech-BMS-print-${process.pid}-${++previewN}`);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${base}.pdf`);
  fs.writeFileSync(file, pdf);
  const old = st.file; st.file = file; st.pct = pct;
  st.view.webContents.loadFile(file);
  if (old) setTimeout(() => { try { fs.rmSync(path.dirname(old), { recursive: true, force: true }); } catch (err) { /* ignore */ } }, 1500);
  return { pct, pages: pageCount(pdf) };
}
async function pvPages(st, pct) {
  if (st.src.isDestroyed()) return 1;
  const pdf = await st.src.printToPDF({ printBackground: true, preferCSSPageSize: true, pageSize: 'A4', margins: { marginType: 'default' }, scale: pct / 100 });
  return pageCount(pdf);
}
ipcMain.handle('print:preview', async (e) => {
  const src = e.sender;
  const owner = BrowserWindow.fromWebContents(src) || win;
  const pv = new BrowserWindow({ width: 960, height: 1040, parent: owner || undefined, title: 'Print preview', autoHideMenuBar: true, backgroundColor: '#525659',
    webPreferences: { preload: path.join(__dirname, 'preload-bar.js'), sandbox: true, contextIsolation: true, nodeIntegration: false } });
  pv.setMenuBarVisibility(false);
  const view = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, plugins: true } });
  pv.contentView.addChildView(view);
  const layout = () => { if (pv.isDestroyed()) return; const [w, h] = pv.getContentSize(); view.setBounds({ x: 0, y: PV_BAR, width: w, height: Math.max(0, h - PV_BAR) }); };
  pv.on('resize', layout); layout();
  const st = { src, view, file: null, pct: 100 };
  const pvId = pv.webContents.id;
  pvStates.set(pvId, st);
  pv.on('closed', () => { pvStates.delete(pvId); try { if (st.file) fs.rmSync(path.dirname(st.file), { recursive: true, force: true }); } catch (err) { /* ignore */ } });
  pv.loadFile(path.join(__dirname, 'preview-bar.html'));
  const first = await pvRender(st, 100);
  return { ok: true, file: st.file, pages: first ? first.pages : 1 };
});
ipcMain.handle('pvbar:scale', async (e, pct) => { const st = pvStates.get(e.sender.id); if (!st) return null; return pvRender(st, Number(pct) || 100); });
// "Fit to 1 page": the largest scale (30-100%) at which the document still prints on one page
ipcMain.handle('pvbar:fit', async (e) => {
  const st = pvStates.get(e.sender.id); if (!st) return null;
  if ((await pvPages(st, 100)) <= 1) return pvRender(st, 100);
  let lo = 30, hi = 100; // lo = fits (assumed), hi = does not fit
  while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if ((await pvPages(st, mid)) <= 1) lo = mid; else hi = mid; }
  return pvRender(st, lo);
});
ipcMain.handle('pvbar:info', async (e) => { const st = pvStates.get(e.sender.id); return st ? { pct: st.pct } : null; });

/* ---- window ---- */
function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1000, minHeight: 640, show: false, backgroundColor: '#f4f6fa',
    title: 'Hadrontech BMS', icon: path.join(__dirname, 'build', 'icon.png'),
    ...(process.platform === 'win32' ? { titleBarStyle: 'hidden', titleBarOverlay: { color: '#151d2b', symbolColor: '#c3cee0', height: 53 } } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false }
  });
  win.once('ready-to-show', () => { win.show(); win.maximize(); });
  win.loadFile(path.join(__dirname, 'app', 'index.html'));

  // links to websites (e.g. a supplier's product listing) open in the normal browser, never inside the BMS
  const external = (u) => /^https?:\/\//i.test(u);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (external(url)) { shell.openExternal(url); return { action: 'deny' }; }
    return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload-print.js'), sandbox: true, contextIsolation: true, nodeIntegration: false } } }; // printable documents (about:blank)
  });
  // the printable document's Print button first shows a PDF preview (Windows' own print dialog has none), then prints from there
  win.webContents.on('did-create-window', (child) => {
    const hook = () => { if (!child.isDestroyed()) child.webContents.executeJavaScript("if (window.desktopPrint && !window.__printHooked) { window.__printHooked = true; window.print = () => window.desktopPrint.preview(); }").catch(() => {}); };
    ['dom-ready', 'did-finish-load', 'did-stop-loading'].forEach((ev) => child.webContents.on(ev, hook));
  });
  win.webContents.on('will-navigate', (e, url) => { if (external(url)) { e.preventDefault(); shell.openExternal(url); } });

  // the BMS asks "leave this page?" when there is unsaved work or an overdue backup; Electron needs us to answer it
  win.webContents.on('will-prevent-unload', (e) => {
    const why = closeWhy; closeWhy = '';
    const choice = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Stay', 'Close anyway'], defaultId: 0, cancelId: 0, title: 'Hadrontech BMS',
      message: 'Close the BMS?', detail: (why || 'You have unsaved changes, or your last backup is getting old.') + '\n\nStay to save or back up first, or close anyway.' });
    if (choice === 1) e.preventDefault();
  });
  win.webContents.on('did-fail-load', (e, code, desc) => dialog.showErrorBox('Hadrontech BMS', 'The BMS could not load (' + desc + ').'));
  win.webContents.on('render-process-gone', (e, d) => dialog.showErrorBox('Hadrontech BMS', 'The BMS window stopped working (' + d.reason + '). Close it and open the BMS again; your data is safe.'));
  win.on('closed', () => { win = null; });
  win.webContents.once('did-finish-load', () => { if (startupNotice) { dialog.showMessageBox(win, { type: 'info', title: 'Hadrontech BMS', message: startupNotice }); startupNotice = ''; } });
}

function changeDataFolder() {
  const current = app.getPath('userData');
  const r = dialog.showOpenDialogSync(win, { title: 'Choose an EMPTY folder for the BMS data', properties: ['openDirectory', 'createDirectory'] });
  if (!r || !r[0]) return;
  const bad = D.checkMoveTarget(current, r[0]);
  if (bad) { dialog.showMessageBoxSync(win, { type: 'warning', title: 'Hadrontech BMS', message: 'Cannot use that folder', detail: bad }); return; }
  const go = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Move on restart', 'Cancel'], defaultId: 0, cancelId: 1, title: 'Hadrontech BMS',
    message: 'Move the BMS data to this folder?', detail: `From: ${current}\nTo: ${r[0]}\n\nThe BMS will restart. The data is COPIED; the old copy stays where it is until you delete it yourself.` });
  if (go !== 0) return;
  const c = D.readConfig(CFG_PATH); c.pendingMove = { from: current, to: r[0] }; D.writeConfig(CFG_PATH, c);
  app.relaunch(); app.exit(0);
}

/* data moved by an earlier version did not record the old folder: if the Windows default still holds a BMS database and the data now lives elsewhere, that is the old copy */
function noteLegacyOldCopy() {
  const c = cfgNow(), dir = app.getPath('userData');
  if (!c.oldCopy && c.dataDir && !D.same(DEFAULT_DATA, dir) && D.hasBmsData(DEFAULT_DATA)) { c.oldCopy = DEFAULT_DATA; try { D.writeConfig(CFG_PATH, c); } catch (e) { /* ignore */ } }
}
ipcMain.handle('data:info', () => { noteLegacyOldCopy(); const dir = app.getPath('userData'); return { dir, oldCopy: D.oldCopyToDelete(cfgNow(), dir) }; });
ipcMain.handle('data:show', () => shell.openPath(app.getPath('userData')));
ipcMain.handle('data:change', () => { changeDataFolder(); return true; });
ipcMain.handle('data:deleteOld', () => {
  noteLegacyOldCopy();
  const dir = app.getPath('userData'), old = D.oldCopyToDelete(cfgNow(), dir);
  if (!old) return { ok: false, message: 'There is no old copy to delete.' };
  const go = dialog.showMessageBoxSync(win, { type: 'warning', buttons: ['Delete the old copy', 'Keep it'], defaultId: 1, cancelId: 1, title: 'Hadrontech BMS',
    message: 'Delete the old data folder?', detail: `Old copy: ${old}\nIn use now: ${dir}\n\nOnly do this after you have checked that your records are all in the BMS. This cannot be undone.` });
  if (go !== 0) return { ok: false, message: 'Kept.' };
  try { fs.rmSync(old, { recursive: true, force: true }); const c = cfgNow(); delete c.oldCopy; D.writeConfig(CFG_PATH, c); return { ok: true }; }
  catch (e) { return { ok: false, message: 'Could not delete it: ' + e.message }; }
});

function buildMenu() {
  const t = [
    { label: 'Hadrontech BMS', submenu: [
      { label: 'Show data folder', click: () => shell.openPath(app.getPath('userData')) },
      { label: 'Change data folder…', click: changeDataFolder },
      { type: 'separator' },
      { label: 'About', click: () => dialog.showMessageBox(win, { type: 'info', title: 'Hadrontech BMS', message: 'Hadrontech Business Management System', detail: `Desktop app version ${app.getVersion()}\nData folder: ${app.getPath('userData')}` }) },
      { type: 'separator' }, { role: 'quit', label: 'Quit' } ] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'forceReload' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools', label: 'Developer tools' }] }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(t));
}

app.whenReady().then(() => { buildMenu(); createWindow(); app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); }); });
app.on('window-all-closed', () => app.quit());
