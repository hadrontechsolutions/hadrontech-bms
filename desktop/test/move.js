/* "Change data folder": the data is copied to the new folder on the next start and the app keeps working from there. */
const { _electron: electron } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const EXE = process.env.BMS_EXE || path.join(__dirname, '..', 'node_modules', 'electron', 'dist', 'electron');
const ARGS = process.env.BMS_EXE ? ['--no-sandbox', '--disable-gpu'] : [path.join(__dirname, '..'), '--no-sandbox', '--disable-gpu'];
(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'bms-mv-'));
  const ud1 = path.join(base, 'old'), ud2 = path.join(base, 'newplace', 'BMS-Data');
  const cfg = path.join(ud1 + '-config', 'Hadrontech BMS Settings.json');
  const launch = () => electron.launch({ executablePath: EXE, args: ARGS, env: Object.assign({}, process.env, { BMS_TEST_USERDATA: ud1 }) });
  let app = await launch(); let page = await app.firstWindow();
  await page.waitForSelector('#content', { timeout: 30000 }); await wait(1500);
  await page.evaluate(async () => { await DB.dbAdd('customers', { customerNo: 'CUST-MOVE', companyName: 'Moved Co.', status: 'Active', createdAt: 'x', updatedAt: 'x' }); });
  await app.close(); await wait(1000);
  // what "Change data folder..." writes before restarting
  const D = require('../datadir');
  D.writeConfig(cfg, { pendingMove: { from: ud1, to: ud2 } });
  app = await launch(); page = await app.firstWindow();
  await page.waitForSelector('#content', { timeout: 30000 }); await wait(2500);
  const info = await page.evaluate(() => window.desktopBMS.info());
  ok(info.dataDir === ud2, 'after the restart the app uses the new data folder: ' + info.dataDir);
  ok(await page.evaluate(async () => (await DB.dbGetAll('customers')).some(c => c.companyName === 'Moved Co.')), 'the customer is there in the new folder');
  ok(D.hasBmsData(ud1) && D.hasBmsData(ud2), 'the old copy was left untouched and the new one has the database');
  await page.evaluate(async () => { await DB.dbAdd('customers', { customerNo: 'CUST-AFTER', companyName: 'After Move Co.', status: 'Active', createdAt: 'x', updatedAt: 'x' }); });
  await app.close(); await wait(1000);
  app = await launch(); page = await app.firstWindow();
  await page.waitForSelector('#content', { timeout: 30000 }); await wait(2000);
  ok((await page.evaluate(() => window.desktopBMS.info())).dataDir === ud2, 'the next start keeps using the new folder');
  ok(await page.evaluate(async () => (await DB.dbGetAll('customers')).some(c => c.companyName === 'After Move Co.')), 'data saved after the move is kept');
  await app.close();
  fs.rmSync(base, { recursive: true, force: true }); fs.rmSync(ud1 + '-config', { recursive: true, force: true });
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('MOVE TEST FAILED:', e.stack || e); process.exit(1); });
