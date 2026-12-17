/* Extra backup folders: every backup is also written to up to 2 more folders; a missing folder is reported and never blocks the main backup. */
const { _electron: electron } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const EXE = process.env.BMS_EXE || path.join(__dirname, '..', 'node_modules', 'electron', 'dist', 'electron');
const ARGS = process.env.BMS_EXE ? ['--no-sandbox', '--disable-gpu'] : [path.join(__dirname, '..'), '--no-sandbox', '--disable-gpu'];
(async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'xb-ud-'));
  const main = fs.mkdtempSync(path.join(os.tmpdir(), 'xb-main-')), g = fs.mkdtempSync(path.join(os.tmpdir(), 'xb-gd-')), d = fs.mkdtempSync(path.join(os.tmpdir(), 'xb-db-')), extra3 = fs.mkdtempSync(path.join(os.tmpdir(), 'xb-3-'));
  fs.mkdirSync(ud + '-config', { recursive: true });
  fs.writeFileSync(path.join(ud + '-config', 'Hadrontech BMS Settings.json'), JSON.stringify({ allowedRoots: [main, g, d, extra3] }));
  const app = await electron.launch({ executablePath: EXE, args: ARGS, env: Object.assign({}, process.env, { BMS_TEST_USERDATA: ud }) });
  const page = await app.firstWindow(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.waitForSelector('#content', { timeout: 30000 }); await wait(1500);
  await page.evaluate(async (main) => {
    await DB.dbAdd('customers', { customerNo: 'CUST-X1', companyName: 'Real Test Co', status: 'Active' });
    const s = await DB.getSettings(); s.backupFolderHandle = window.desktopRehydrateHandle({ kind: 'directory', path: main, name: 'main' }); delete s.extraBackupFolders; await DB.dbPut('settings', s);
  }, main);
  // add two extra folders through the page's own button (picker answers with the folders)
  await page.evaluate(() => { location.hash = '#/settings/backup'; }); await wait(900);
  const addVia = async (dir) => { await page.evaluate((p) => { window.showDirectoryPicker = async () => window.desktopRehydrateHandle({ kind: 'directory', path: p, name: p.split(/[\\/]/).pop() }); }, dir); await page.click('#btnAddExtraFolder'); await wait(600); };
  await addVia(g); await addVia(d);
  ok((await page.locator('[data-remove-extra]').count()) === 2, 'two extra folders are listed on the Backup page');
  ok(await page.locator('#btnAddExtraFolder').isDisabled(), 'the Add Folder button is disabled once 2 folders are added');
  await page.evaluate(async (p) => { window.showDirectoryPicker = async () => window.desktopRehydrateHandle({ kind: 'directory', path: p, name: 'x' }); await addExtraFolder(); }, extra3); await wait(500); // even if called directly, a third folder is refused
  ok((await page.evaluate(async () => ((await DB.getSettings()).extraBackupFolders || []).length)) === 2, 'a third extra folder is not accepted');
  // same folder as the main one is refused
  await page.click('[data-remove-extra="1"]'); await wait(500);
  await addVia(main); ok((await page.evaluate(async () => ((await DB.getSettings()).extraBackupFolders || []).length)) === 1, 'the main Backup Folder cannot be added again as an extra folder');
  await addVia(d);
  // run a backup
  await page.evaluate(() => exportFullBackup()); await wait(2500);
  const fm = fs.readdirSync(main).filter(f => f.endsWith('.json')), fg = fs.readdirSync(g).filter(f => f.endsWith('.json')), fd = fs.readdirSync(d).filter(f => f.endsWith('.json'));
  ok(fm.length === 1 && fg.length === 1 && fd.length === 1, 'the backup file is in the main folder and in both extra folders: ' + [fm, fg, fd].join(' | '));
  ok(fs.readFileSync(path.join(g, fg[0]), 'utf8') === fs.readFileSync(path.join(main, fm[0]), 'utf8') && fs.readFileSync(path.join(d, fd[0]), 'utf8') === fs.readFileSync(path.join(main, fm[0]), 'utf8'), 'the copies are identical to the main backup');
  ok(/Real Test Co/.test(fs.readFileSync(path.join(g, fg[0]), 'utf8')), 'the copy holds the real data');
  const st1 = await page.evaluate(async () => (await DB.getSettings()).lastExtraBackup);
  ok(st1 && st1.results.length === 2 && st1.results.every(r => r.ok), 'the last copy is recorded as OK for both folders');
  ok(/Last copy saved/.test(await page.locator('#extraFoldersList').innerText()), 'the Backup page shows "Last copy saved" for the extra folders');
  // one extra folder disappears: main still saves, the failure is shown
  fs.rmSync(d, { recursive: true, force: true });
  await page.evaluate(() => { window.__bmsDirty = 1; }); fs.writeFileSync(path.join(main, 'marker.txt'), 'x');
  await page.evaluate(() => exportFullBackup()); await wait(2500);
  const st2 = await page.evaluate(async () => (await DB.getSettings()).lastExtraBackup);
  ok(st2.results.filter(r => r.ok).length === 1 && st2.results.filter(r => !r.ok).length === 1, 'a missing extra folder is reported as failed while the other still works');
  ok(/failed/.test(await page.locator('#extraFoldersList').innerText()), 'the Backup page shows the failed folder in red text');
  ok(fs.existsSync(path.join(main, fm[0])) && (Date.now() - fs.statSync(path.join(main, fm[0])).mtimeMs) < 15000, 'the main backup was still saved');
  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors[0] : ''));
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
  console.log(fails ? fails + ' FAILED' : 'ALL CHECKS FINE'); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('TEST FAILED', e.message); process.exit(1); });
