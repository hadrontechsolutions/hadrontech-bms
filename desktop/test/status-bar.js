/* Top-bar status lights: Internet, Backup, Cloud copies. */
const { _electron: electron } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const APPDIR = process.env.BMS_APPDIR || path.join(__dirname, '..');
const EXE = process.env.BMS_EXE || path.join(__dirname, '..', 'node_modules', 'electron', 'dist', 'electron');
const ARGS = process.env.BMS_EXE ? ['--no-sandbox', '--disable-gpu'] : [APPDIR, '--no-sandbox', '--disable-gpu'];
(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'bms-sb-'));
  const app = await electron.launch({ executablePath: EXE, args: ARGS, env: Object.assign({}, process.env, { BMS_TEST_USERDATA: userData }) });
  const page = await app.firstWindow(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.waitForSelector('#content'); await wait(2000);
  const chips = () => page.evaluate(() => [...document.querySelectorAll('#statusChips .status-chip')].map(c => c.querySelector('.dot').className.replace('dot ', '') + '|' + c.textContent.trim()));
  const set = async (patch) => { await page.evaluate(async (p) => { const s = await DB.getSettings(); Object.assign(s, p); await DB.dbPut('settings', s); await StatusBar.refresh(); }, patch); };

  let c = await chips();
  ok(c.length === 3, 'three status lights are shown: ' + c.join(' ; '));
  ok(c[1].startsWith('red|') && /Never backed up/.test(c[1]), 'no backup yet: red "Never backed up"');
  ok(c[2].startsWith('grey|') && /not set up/.test(c[2]), 'no cloud folders: grey "not set up"');

  const now = new Date().toISOString();
  await set({ lastBackupExport: now, extraBackupFolders: [{ kind: 'directory', path: 'D:\\x\\Dropbox', name: 'Dropbox' }, { kind: 'directory', path: 'D:\\x\\Drive', name: 'Drive' }], lastExtraBackup: { date: now, results: [{ path: 'D:\\x\\Dropbox', ok: true }, { path: 'D:\\x\\Drive', ok: true }] } });
  c = await chips();
  ok(c[1].startsWith('green|') && /Backed up today/.test(c[1]), 'backed up today: green');
  ok(c[2].startsWith('green|') && /Cloud copies OK/.test(c[2]), 'both cloud copies saved: green');
  const tip = await page.evaluate(() => document.querySelectorAll('#statusChips .status-chip')[2].title);
  ok(/Dropbox/.test(tip) && /Drive/.test(tip), 'hover text names both folders');

  await set({ lastExtraBackup: { date: now, results: [{ path: 'D:\\x\\Dropbox', ok: true }, { path: 'D:\\x\\Drive', ok: false }] } });
  c = await chips(); ok(c[2].startsWith('red|') && /failed/.test(c[2]), 'one copy failed: red');

  await set({ lastBackupExport: new Date(Date.now() - 10 * 86400000).toISOString(), backupReminderDays: 7 });
  c = await chips(); ok(c[1].startsWith('amber|') && /10 days ago/.test(c[1]), 'backup older than reminder: amber "10 days ago"');

  c = await chips(); ok(c[0].startsWith('green|') && /Online/.test(c[0]), 'connected: green "Online"');
  await page.evaluate(() => { Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }); window.dispatchEvent(new Event('offline')); });
  await wait(500); c = await chips();
  ok(c[0].startsWith('grey|') && /Offline/.test(c[0]), 'no connection: grey "Offline"');

  await page.evaluate(() => { location.hash = '#/dashboard'; }); await wait(800);
  await page.click('#statusChips .status-chip:nth-child(2)'); await wait(800);
  ok(await page.evaluate(() => location.hash) === '#/settings/backup', 'clicking the Backup light opens Backup & Restore');
  await page.locator('.topbar').screenshot({ path: '/tmp/topbar.png' });
  ok(errors.length === 0, 'no script errors' + (errors[0] ? ': ' + errors[0] : ''));
  await app.evaluate(({ app }) => app.exit(0));
  console.log(fails ? 'SOME CHECKS FAILED' : 'ALL CHECKS FINE'); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('ERROR', e.message); process.exit(1); });
