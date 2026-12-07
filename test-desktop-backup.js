/* Desktop app: backups go straight into the chosen folder with no browser permission pop-up,
   the folder is remembered after the BMS is closed and opened again, and Restore reads from it.
   The desktop app's bridge (window.desktopBMS) is simulated here with real files in a temp folder. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { JSDOM } = require('jsdom'); require('fake-indexeddb/auto');
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bms-backup-'));
const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'bms-outside-'));
const inRoot = p => { const r = path.relative(root, path.resolve(p)); return !r.startsWith('..') && !path.isAbsolute(r); };
let pickerCalls = 0, saveCalls = 0, openChoice = null;
const bridge = {
  isDesktop: true, sep: path.sep,
  chooseFolder: async () => { pickerCalls++; return { path: root, name: path.basename(root) }; },
  saveDialog: async () => { saveCalls++; return null; },
  openDialog: async () => openChoice ? { path: openChoice, name: path.basename(openChoice) } : null,
  stat: async p => { if (!inRoot(p)) throw new Error('not allowed'); try { const s = fs.statSync(p); return { exists: true, isFile: s.isFile(), isDirectory: s.isDirectory(), mtimeMs: s.mtimeMs, size: s.size }; } catch (e) { return { exists: false }; } },
  readFile: async p => { if (!inRoot(p)) throw new Error('not allowed'); return { bytes: new Uint8Array(fs.readFileSync(p)), mtimeMs: fs.statSync(p).mtimeMs }; },
  writeFile: async (p, b) => { if (!inRoot(p)) throw new Error('not allowed'); fs.writeFileSync(p, Buffer.from(b)); return true; },
  list: async p => { if (!inRoot(p)) throw new Error('not allowed'); return fs.readdirSync(p, { withFileTypes: true }).map(d => ({ name: d.name, isDirectory: d.isDirectory() })); },
  mkdir: async p => { if (!inRoot(p)) throw new Error('not allowed'); fs.mkdirSync(p, { recursive: true }); return true; },
  removeFile: async p => { if (!inRoot(p)) throw new Error('not allowed'); fs.unlinkSync(p); return true; }
};

async function boot(withBridge) {
  const dom = new JSDOM(fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8'), { runScripts: 'outside-only', url: 'http://localhost/', pretendToBeVisual: true });
  const win = dom.window, doc = win.document;
  win.indexedDB = global.indexedDB; win.IDBKeyRange = global.IDBKeyRange; win.confirm = () => true; win.alert = () => {};
  win.URL.createObjectURL = () => 'blob:stub';
  if (withBridge) win.desktopBMS = bridge;
  // jsdom's Blob has no arrayBuffer()/text() in every version; the real app window has both
  if (!win.Blob.prototype.arrayBuffer) win.Blob.prototype.arrayBuffer = function () { return new Promise((res, rej) => { const r = new win.FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsArrayBuffer(this); }); };
  if (!win.Blob.prototype.text) win.Blob.prototype.text = function () { return new Promise((res, rej) => { const r = new win.FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsText(this); }); };
  for (const src of [...doc.querySelectorAll('script[src]')].map(s => s.getAttribute('src')).filter(s => s !== 'js/app.js')) win.eval(fs.readFileSync(path.join(__dirname, src), 'utf8'));
  await win.DB.openDB(); await win.DB.ensureCounters();
  return win;
}

(async () => {
  // ---- first run of the desktop app ----
  let win = await boot(true);
  const doc = win.document;
  ok(win.__bmsDesktop === true, 'desktop mode switches on when the desktop bridge is present');
  await win.DB.getSettings();
  await win.DB.dbAdd('customers', { customerNo: 'C1', companyName: 'Real Co', status: 'Active', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  win.location.hash = '#/settings/backup'; await win.Router.resolveRoute(); await wait(80);
  ok(/No folder chosen yet/.test(doc.getElementById('backupFolderStatus').textContent), 'before choosing: "No folder chosen yet"');
  doc.getElementById('btnChooseFolder').click(); await wait(150);
  ok(pickerCalls === 1, 'Choose Backup Folder opened the desktop folder dialog (no browser pop-up)');
  ok(doc.getElementById('backupFolderStatus').textContent.includes(root), 'the chosen folder path is shown');
  let st = await win.DB.getSettings();
  ok(st.backupFolderHandle && st.backupFolderHandle.path === root, 'the folder is remembered in the settings');

  await win.exportFullBackup(); await wait(100);
  const names = fs.readdirSync(root);
  const file = names.find(n => /^Hadrontech_Backup_\d{4}-\d{2}-\d{2}\.json$/.test(n));
  ok(!!file, 'the backup file was written straight into the folder: ' + file);
  const saved = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  ok(saved.data.customers.length >= 1 && saved.data.customers.some(c => c.companyName === 'Real Co'), 'the file holds the real data (the customer is in it)');
  ok(saveCalls === 0, 'no "Save as" dialog was needed');
  ok(!fs.readdirSync(root).some(n => n.endsWith('.part')), 'no half-written .part file is left behind');

  // a second backup the same day keeps the old file in "Previous backups"
  await win.DB.dbAdd('customers', { customerNo: 'C2', companyName: 'Second Co', status: 'Active', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  await win.exportFullBackup(); await wait(100);
  const saved2 = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  ok(saved2.data.customers.length === saved.data.customers.length + 1, 'a second backup replaces the file with the newer data');
  ok(fs.existsSync(path.join(root, 'Previous backups')) && fs.readdirSync(path.join(root, 'Previous backups')).length >= 1, 'the older backup was kept in the "Previous backups" folder');

  // ---- close and open the desktop app again: the folder must still work, with no dialog ----
  win.close();
  win = await boot(true);
  pickerCalls = 0;
  const h = await win.getVerifiedBackupFolderHandle();
  ok(h && typeof h.getFileHandle === 'function', 'after restarting, the remembered folder is usable again');
  await win.exportFullBackup(); await wait(100);
  ok(pickerCalls === 0 && saveCalls === 0, 'after restarting, backing up asks nothing (no folder dialog, no save dialog)');

  // ---- restore from the folder ----
  const before = (await win.DB.dbGetAll('customers')).length;
  await win.DB.dbAdd('customers', { customerNo: 'C3', companyName: 'Added after backup', status: 'Active', createdAt: 'x', updatedAt: 'x' });
  openChoice = path.join(root, file);
  await win.chooseRestoreFile(); await wait(300);
  const after = await win.DB.dbGetAll('customers');
  ok(after.length === before && !after.some(c => c.companyName === 'Added after backup'), 'Restore from the folder put the backed-up data back');

  // ---- a folder from another computer / the browser version is ignored safely ----
  let s2 = await win.DB.getSettings();
  s2.backupFolderHandle = {}; await win.DB.dbPut('settings', s2);
  ok(!(await win.hasBackupFolder()) && (await win.getVerifiedBackupFolderHandle()) === null, 'an empty folder placeholder (from a browser backup) counts as "no folder chosen"');
  s2.backupFolderHandle = { kind: 'directory', path: path.join(outside, 'nope'), name: 'nope' }; await win.DB.dbPut('settings', s2);
  ok((await win.getVerifiedBackupFolderHandle()) === null, 'a remembered folder that is missing / not allowed is ignored (falls back to the save dialog)');

  // ---- no backup folder chosen yet: Export asks for the FOLDER once (never the "Save as" window), then remembers it ----
  {
    const w2 = await boot(true);
    const stx = await w2.DB.getSettings(); delete stx.backupFolderHandle; await w2.DB.dbPut('settings', stx);
    pickerCalls = 0; saveCalls = 0;
    await w2.exportFullBackup(); await wait(150);
    ok(pickerCalls === 1 && saveCalls === 0, 'Export with no folder chosen asks for the folder once and never opens "Save as" (picker ' + pickerCalls + ', save-as ' + saveCalls + ')');
    const st3 = await w2.DB.getSettings();
    ok(st3.backupFolderHandle && st3.backupFolderHandle.path === root, 'that folder is remembered');
    pickerCalls = 0; await w2.exportFullBackup(); await wait(150);
    ok(pickerCalls === 0 && saveCalls === 0, 'the next export asks nothing');
  }

  // ---- the browser version is untouched ----
  const web = await boot(false);
  ok(!web.__bmsDesktop && !web.desktopRehydrateHandle, 'without the desktop bridge nothing changes (the browser version behaves as before)');

  console.log(fails === 0 ? 'ALL PASSED' : fails + ' FAILED');
  fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true });
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('TEST FAILED:', e.stack || e); process.exit(1); });
