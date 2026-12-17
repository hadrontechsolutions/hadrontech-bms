/* The "close anyway?" box must say exactly why it is asking. */
const { _electron: electron } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const EXE = process.env.BMS_EXE || path.join(__dirname, '..', 'node_modules', 'electron', 'dist', 'electron');
const ARGS = process.env.BMS_EXE ? ['--no-sandbox', '--disable-gpu'] : [path.join(__dirname, '..'), '--no-sandbox', '--disable-gpu'];
(async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-ud-'));
  const app = await electron.launch({ executablePath: EXE, args: ARGS, env: Object.assign({}, process.env, { BMS_TEST_USERDATA: ud }) });
  const page = await app.firstWindow(); await page.waitForSelector('#content', { timeout: 30000 }); await wait(1500);
  const tryClose = async (setup) => {
    await page.evaluate(setup);
    await page.evaluate(() => { window.dispatchEvent(new Event('beforeunload', { cancelable: true })); }); // the page's own close guard runs and tells the app why
    await app.evaluate(({ dialog, BrowserWindow }) => { global.__box = null; dialog.showMessageBoxSync = (w, o) => { global.__box = o; return 0; }; BrowserWindow.getAllWindows()[0].webContents.emit('will-prevent-unload', { preventDefault() {} }); });
    await wait(800);
    return app.evaluate(() => global.__box);
  };
  let b = await tryClose(() => { markDirty(); window.__backupOverdueHard = false; });
  ok(b && /not saved yet/.test(b.detail) && !/backup was/.test(b.detail), 'unsaved changes only: ' + (b && b.detail.split('\n')[0]));
  b = await tryClose(() => { clearDirty(); window.__backupOverdueHard = true; window.__backupOverdueDays = 12; });
  ok(b && /last backup was 12 days ago/.test(b.detail) && !/not saved yet/.test(b.detail), 'old backup only: ' + (b && b.detail.split('\n')[0]));
  b = await tryClose(() => { markDirty(); window.__backupOverdueHard = true; window.__backupOverdueDays = 9; });
  ok(b && /not saved yet/.test(b.detail) && /9 days ago/.test(b.detail), 'both reasons are listed');
  ok(b && b.buttons.join() === 'Stay,Close anyway' && b.defaultId === 0, 'the safe choice (Stay) is the default');
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
  console.log(fails ? fails + ' FAILED' : 'ALL CHECKS FINE'); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('TEST FAILED', e.message); process.exit(1); });
