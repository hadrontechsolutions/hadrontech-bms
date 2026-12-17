/* Weekly exchange-rate pop-up: shows market rate + 3 PHP, changes nothing until you click, asks once a week, stays quiet offline. */
const { _electron: electron } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const APPDIR = process.env.BMS_APPDIR || path.join(__dirname, '..');
const EXE = process.env.BMS_EXE || path.join(__dirname, '..', 'node_modules', 'electron', 'dist', 'electron');
const ARGS = process.env.BMS_EXE ? ['--no-sandbox', '--disable-gpu'] : [APPDIR, '--no-sandbox', '--disable-gpu'];
const MARKET = JSON.stringify({ ok: true, date: '2026-12-17', rates: { USD: 64.01, EUR: 75.3, MYR: 15.35 }, failed: [] });
(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'bms-fx-'));
  const launch = (fx) => electron.launch({ executablePath: EXE, args: ARGS, env: Object.assign({}, process.env, { BMS_TEST_USERDATA: userData, BMS_TEST_FX: fx }) });
  const settingsNow = (page) => page.evaluate(() => DB.getSettings());
  const set = (page, patch) => page.evaluate(async (p) => { const s = await DB.getSettings(); Object.assign(s, p); await DB.dbPut('settings', s); }, patch);
  const reopen = async (page) => { await page.reload(); await page.waitForSelector('#content'); await wait(6500); };
  const errors = [];

  let app = await launch(MARKET); let page = await app.firstWindow(); page.on('pageerror', e => errors.push(e.message));
  await page.waitForSelector('#content'); await wait(1500);

  // 1. switched off: no pop-up
  await set(page, { referenceRates: { USD: 58, EUR: 62, MYR: 12 }, fxAutoCheck: false, fxLastAsked: null, fxAddPHP: 3 });
  await reopen(page);
  ok(!(await page.$('#fxOverlay')), 'switched off: no pop-up');

  // 2. switched on, never asked: pop-up with market + 3
  await set(page, { fxAutoCheck: true });
  await reopen(page);
  ok(!!(await page.$('#fxOverlay')), 'switched on: the weekly pop-up appears');
  const rows = await page.evaluate(() => [...document.querySelectorAll('#fxOverlay .fx-pick')].map(i => i.dataset.code + '=' + i.dataset.rate));
  ok(rows.join(',') === 'USD=67.01,EUR=78.3,MYR=18.35', 'new rate = market + 3 PHP: ' + rows.join(', '));
  ok((await settingsNow(page)).referenceRates.USD === 58, 'nothing changed before a click (USD still 58)');

  // 3. "Not now": nothing changes, and it will not ask again for a week
  await page.click('#fxNotNow'); await wait(500);
  let st = await settingsNow(page);
  ok(st.referenceRates.USD === 58 && st.referenceRates.MYR === 12, 'Not now: rates unchanged');
  ok(!!st.fxLastAsked, 'Not now: the question is marked as answered');
  await reopen(page);
  ok(!(await page.$('#fxOverlay')), 'does not ask again within the week');

  // 4. a week later: asks again; untick one; Update applies only the ticked ones
  await set(page, { fxLastAsked: new Date(Date.now() - 8 * 86400000).toISOString() });
  await reopen(page);
  ok(!!(await page.$('#fxOverlay')), 'a week later it asks again');
  await page.uncheck('#fxOverlay .fx-pick[data-code="EUR"]');
  await page.click('#fxApply'); await wait(600);
  st = await settingsNow(page);
  ok(st.referenceRates.USD === 67.01 && st.referenceRates.MYR === 18.35, 'Update: USD and MYR changed to 67.01 and 18.35');
  ok(st.referenceRates.EUR === 62, 'Update: the unticked EUR kept its rate');

  // 5. rates already equal to market + 3: no pop-up, just marked as checked
  await set(page, { referenceRates: { USD: 67.01, EUR: 78.3, MYR: 18.35 }, fxLastAsked: null });
  await reopen(page);
  ok(!(await page.$('#fxOverlay')), 'nothing to change: no pop-up');

  // 6. "Check rates now" in Settings uses the on-screen add-on and updates the table
  await set(page, { referenceRates: { USD: 58, EUR: 62, MYR: 12 } });
  await page.evaluate(() => { location.hash = '#/settings'; }); await wait(1500);
  await page.click('.settings-tab-btn[data-tab="currencies"]');
  ok(await page.isVisible('#btnFxNow'), 'Settings shows the weekly-check controls');
  await page.fill('#s_fxAddPHP', '2');
  await page.click('#btnFxNow'); await page.waitForSelector('#fxOverlay');
  const r2 = await page.evaluate(() => [...document.querySelectorAll('#fxOverlay .fx-pick')].map(i => i.dataset.code + '=' + i.dataset.rate).join(','));
  ok(r2 === 'USD=66.01,EUR=77.3,MYR=17.35', 'Check now uses the add-on typed on screen (2): ' + r2);
  await page.click('#fxApply'); await wait(600);
  const shown = await page.evaluate(() => [...document.querySelectorAll('#currencyTable .ccy-rate')].map(i => i.value).join(','));
  ok(shown === '66.01,77.3,17.35', 'the table on screen shows the new rates: ' + shown);

  await app.evaluate(({ app }) => app.exit(0)); await wait(1000);

  // 7. offline: stays quiet and tries again next time
  app = await launch(JSON.stringify({ ok: false, error: 'offline' })); page = await app.firstWindow(); page.on('pageerror', e => errors.push(e.message));
  await page.waitForSelector('#content'); await wait(1500);
  await set(page, { fxAutoCheck: true, fxLastAsked: null });
  await reopen(page);
  ok(!(await page.$('#fxOverlay')), 'offline: no pop-up and no error');
  ok((await settingsNow(page)).fxLastAsked === null, 'offline: will try again next time');
  ok(errors.length === 0, 'no script errors' + (errors.length ? ': ' + errors[0] : ''));
  await app.evaluate(({ app }) => app.exit(0));
  console.log(fails ? 'SOME CHECKS FAILED' : 'ALL CHECKS FINE'); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('ERROR', e.message); process.exit(1); });
