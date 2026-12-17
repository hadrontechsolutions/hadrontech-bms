/* Starts the real desktop app (headless), uses it like a person would, and checks the results. */
const { _electron: electron } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const APPDIR = process.env.BMS_APPDIR || path.join(__dirname, '..');
const EXE = process.env.BMS_EXE || path.join(__dirname, '..', 'node_modules', 'electron', 'dist', 'electron');
const ARGS = process.env.BMS_EXE ? ['--no-sandbox', '--disable-gpu'] : [APPDIR, '--no-sandbox', '--disable-gpu'];
(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'bms-ud-'));
  const bk = fs.mkdtempSync(path.join(os.tmpdir(), 'bms-bk-'));
  const outsideFile = path.join(os.tmpdir(), 'bms-not-allowed.txt');
  const launch = () => electron.launch({ executablePath: EXE, args: ARGS, env: Object.assign({}, process.env, { BMS_TEST_USERDATA: userData }) });
  let app = await launch();
  let page = await app.firstWindow();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.waitForSelector('#content', { timeout: 30000 }); await wait(1500);
  ok((await page.title()).includes('Hadrontech'), 'the BMS window opens: "' + await page.title() + '"');
  ok(await page.evaluate(() => !!window.desktopBMS && window.__bmsDesktop === true), 'the desktop bridge is present in the BMS page');
  ok(await page.evaluate(() => typeof require === 'undefined' && typeof process === 'undefined'), 'the page itself has no direct access to the computer (no require / process)');
  const info = await page.evaluate(() => window.desktopBMS.info());
  ok(info.dataDir === userData, 'the data folder is the one chosen: ' + info.dataDir);
  ok((await page.evaluate(() => document.querySelectorAll('.nav-link').length)) >= 10, 'the sidebar menu is there');
  ok(await page.evaluate((v) => document.querySelector('#brandText').textContent.includes('v' + v), info.version), 'the version is shown under the title: v' + info.version);

  // use the app: add a customer through the BMS's own database layer, then open the pages
  await page.evaluate(async () => {
    const now = new Date().toISOString();
    await DB.dbAdd('customers', { customerNo: 'CUST-DESKTOP', companyName: 'Desktop Test Co.', status: 'Active', createdAt: now, updatedAt: now });
  });
  for (const h of ['#/dashboard', '#/customers', '#/products', '#/quotations', '#/settings', '#/settings/backup', '#/reports']) {
    await page.evaluate(x => { location.hash = x; }, h); await wait(500);
    const txt = await page.evaluate(() => document.getElementById('content').innerText);
    ok(txt.length > 20 && !/Something went wrong|Could not open the local database/i.test(txt), 'page opens: ' + h);
  }
  await page.evaluate(() => { location.hash = '#/customers'; }); await wait(500);
  ok((await page.evaluate(() => document.getElementById('content').innerText)).includes('Desktop Test Co.'), 'the customer I added shows in the Customers list');
  await page.evaluate(() => { location.hash = '#/dashboard'; }); await wait(1500);
  ok(await page.evaluate(() => { const f = document.getElementById('officeFrame'); return !!f && !!f.contentWindow; }), 'the Office is on the Dashboard');

  // backups straight into a folder (the native folder dialog is answered by the test)
  await app.evaluate(({ dialog }, folder) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] }); }, bk);
  await page.evaluate(() => { location.hash = '#/settings/backup'; }); await wait(800);
  await page.click('#btnChooseFolder'); await wait(1200);
  ok((await page.evaluate(() => document.getElementById('backupFolderStatus').innerText)).includes(bk), 'Choose Backup Folder: the chosen folder is shown');
  await page.evaluate(() => exportFullBackup()); await wait(1500);
  const f = fs.readdirSync(bk).find(n => /^Hadrontech_Backup_.*\.json$/.test(n));
  ok(!!f, 'a backup file appeared in the folder: ' + f);
  const j = f ? JSON.parse(fs.readFileSync(path.join(bk, f), 'utf8')) : null;
  ok(j && j.data.customers.some(c => c.companyName === 'Desktop Test Co.'), 'the backup contains the customer');
  // the bridge refuses anything outside the chosen folder
  const w = await page.evaluate(`(async () => { try { await window.desktopBMS.writeFile(${JSON.stringify(outsideFile)}, new Uint8Array([1])); return 'written'; } catch (e) { return 'refused'; } })()`);
  ok(w === 'refused' && !fs.existsSync(outsideFile), 'writing outside the chosen folder is refused');
  const r = await page.evaluate(`(async () => { try { await window.desktopBMS.readFile(${JSON.stringify(path.join(bk, '..', 'x'))}); return 'read'; } catch (e) { return 'refused'; } })()`);
  ok(r === 'refused', 'reading outside the chosen folder is refused');

  // close and open again: the data must still be there (this is what browsers lose when history is cleared)
  await app.close(); await wait(800);
  app = await launch(); page = await app.firstWindow();
  await page.waitForSelector('#content', { timeout: 30000 }); await wait(2000);
  ok(await page.evaluate(async () => (await DB.dbGetAll('customers')).some(c => c.companyName === 'Desktop Test Co.')), 'after closing and opening the app again the data is still there');
  await page.evaluate(() => { location.hash = '#/settings/backup'; }); await wait(900);
  ok((await page.evaluate(() => document.getElementById('backupFolderStatus').innerText)).includes(bk), 'after reopening, the backup folder is still remembered');
  ok(!(await page.evaluate(() => !!document.getElementById('backupPromptOverlay'))), 'no backup pop-up is stuck on the screen');
  await page.evaluate(() => exportFullBackup()); await wait(1500);
  ok(fs.readdirSync(bk).some(n => /^Hadrontech_Backup_.*\.json$/.test(n)) && !fs.readdirSync(bk).some(n => n.endsWith('.part')), 'backing up after reopening works with no dialog');
  ok(errors.filter(e => !/ResizeObserver/.test(e)).length === 0, 'no script errors in the BMS page' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  await app.close();
  fs.rmSync(userData, { recursive: true, force: true }); fs.rmSync(userData + '-config', { recursive: true, force: true }); fs.rmSync(bk, { recursive: true, force: true });
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('SMOKE FAILED:', e.stack || e); process.exit(1); });
