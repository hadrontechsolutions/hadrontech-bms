/* Weekly exchange-rate pop-up: market rate + 5% (or a currency's own %), asks once each week from Monday, changes nothing until you click, quiet offline. */
const { _electron: electron } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const APPDIR = process.env.BMS_APPDIR || path.join(__dirname, '..');
const EXE = process.env.BMS_EXE || path.join(__dirname, '..', 'node_modules', 'electron', 'dist', 'electron');
const ARGS = process.env.BMS_EXE ? ['--no-sandbox', '--disable-gpu'] : [APPDIR, '--no-sandbox', '--disable-gpu'];
const MARKET = JSON.stringify({ ok: true, date: '2026-12-18', rates: { USD: 64.14, EUR: 68.66, MYR: 15.32, JPY: 0.40, HKD: 8.19 }, failed: [] });
(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'bms-fx-'));
  const launch = (fx) => electron.launch({ executablePath: EXE, args: ARGS, env: Object.assign({}, process.env, { BMS_TEST_USERDATA: userData, BMS_TEST_FX: fx }) });
  const settingsNow = (page) => page.evaluate(() => DB.getSettings());
  const set = (page, patch) => page.evaluate(async (p) => { const s = await DB.getSettings(); Object.assign(s, p); for (const k of Object.keys(p)) if (p[k] === '__del') delete s[k]; await DB.dbPut('settings', s); }, patch);
  const reopen = async (page) => { await page.reload(); await page.waitForSelector('#content'); await wait(6500); };
  const picks = (page) => page.evaluate(() => [...document.querySelectorAll('#fxOverlay .fx-pick')].map(i => i.dataset.code + '=' + i.dataset.rate).join(','));
  const errors = [];

  let app = await launch(MARKET); let page = await app.firstWindow(); page.on('pageerror', e => errors.push(e.message));
  await page.waitForSelector('#content'); await wait(1500);

  // 0. "this week's Monday" works for any day of the week
  const mon = await page.evaluate(() => [new Date(2026, 11, 23, 15), new Date(2026, 11, 21, 8), new Date(2026, 11, 27, 22), new Date(2026, 11, 20, 9)].map(d => FxRates.thisWeekMonday(d).toDateString()));
  ok(mon.join('|') === 'Mon Dec 21 2026|Mon Dec 21 2026|Mon Dec 21 2026|Mon Dec 14 2026', 'week starts Monday (Wed/Mon/Sun of the week → Dec 21, Sun Dec 20 → Dec 14): ' + mon.join(' | '));

  // 1. switched off: no pop-up
  const oldRates = { USD: 67.04, EUR: 71.54, MYR: 18.32, JPY: 3.40, HKD: 11.17 };
  await set(page, { referenceRates: oldRates, fxAutoCheck: false, fxLastAsked: null, fxAddPHP: 3, fxAddPercent: '__del', fxPercentByCcy: '__del' });
  await reopen(page);
  ok(!(await page.$('#fxOverlay')), 'switched off: no pop-up');

  // 2. on, settings from the old version (no % saved yet): uses 5%
  await set(page, { fxAutoCheck: true });
  await reopen(page);
  ok(!!(await page.$('#fxOverlay')), 'switched on: the pop-up appears');
  const r1 = await picks(page);
  ok(r1 === 'USD=67.35,EUR=72.09,MYR=16.09,JPY=0.42,HKD=8.5995', 'new rate = market + 5% (old settings default to 5%): ' + r1);
  ok((await settingsNow(page)).referenceRates.JPY === 3.40, 'nothing changed before a click');

  // 3. Not now: unchanged, and no more asking this week
  await page.click('#fxNotNow'); await wait(500);
  let st = await settingsNow(page);
  ok(st.referenceRates.USD === 67.04 && st.referenceRates.JPY === 3.40, 'Not now: rates unchanged');
  await reopen(page);
  ok(!(await page.$('#fxOverlay')), 'does not ask again in the same week');

  // 4. answered last week (Sunday before this Monday): asks again
  await set(page, { fxLastAsked: await page.evaluate(() => new Date(FxRates.thisWeekMonday().getTime() - 3600000).toISOString()) });
  await reopen(page);
  ok(!!(await page.$('#fxOverlay')), 'answered last week (Sunday night) → asks again on the first open this week');
  // per-currency override: MYR at 10%
  await page.click('#fxNotNow'); await wait(400);
  await set(page, { fxAddPercent: 5, fxPercentByCcy: { MYR: 10 }, fxLastAsked: null });
  await reopen(page);
  const r2 = await picks(page);
  ok(/MYR=16\.85/.test(r2) && /USD=67\.35/.test(r2), 'MYR with its own 10% → 16.85; others stay at 5%: ' + r2);
  await page.uncheck('#fxOverlay .fx-pick[data-code="EUR"]');
  await page.click('#fxApply'); await wait(600);
  st = await settingsNow(page);
  ok(st.referenceRates.USD === 67.35 && st.referenceRates.JPY === 0.42 && st.referenceRates.HKD === 8.5995 && st.referenceRates.MYR === 16.85, 'Update: ticked rates changed (JPY 3.40 → 0.42)');
  ok(st.referenceRates.EUR === 71.54, 'Update: unticked EUR kept its rate');

  // 5. nothing to change on a new week: still shows (so you can see it ran), with only an OK button
  await set(page, { referenceRates: { USD: 67.35, EUR: 72.09, MYR: 16.85, JPY: 0.42, HKD: 8.5995 }, fxLastAsked: null });
  await reopen(page);
  ok(!!(await page.$('#fxOverlay')) && !(await page.$('#fxApply')) && /already match/.test(await page.evaluate(() => document.getElementById('fxOverlay').textContent)), 'all up to date: pop-up says so, with only an OK button');
  await page.click('#fxNotNow'); await wait(400);

  // 6. Settings: % box, own-% column, Check now uses what is typed on screen, Save keeps it
  await set(page, { referenceRates: oldRates, fxPercentByCcy: {} });
  await page.evaluate(() => { location.hash = '#/settings'; }); await wait(1500);
  await page.click('.settings-tab-btn[data-tab="currencies"]');
  ok(await page.inputValue('#s_fxAddPercent') === '5', 'Settings shows 5 %');
  await page.fill('#s_fxAddPercent', '4');
  await page.fill('#currencyTable tr[data-ccy-row="JPY"] .ccy-pct', '6');
  await page.click('#btnFxNow'); await page.waitForSelector('#fxOverlay');
  const r3 = await picks(page);
  ok(/USD=66\.71/.test(r3) && /JPY=0\.424/.test(r3), 'Check now uses the 4% typed on screen and JPY\'s own 6%: ' + r3);
  await page.click('#fxApply'); await wait(600);
  ok(await page.inputValue('#currencyTable tr[data-ccy-row="USD"] .ccy-rate') === '66.71', 'the table on screen shows the new rate');
  await page.click('.form-actions button[type=submit]'); await wait(1000);
  st = await settingsNow(page);
  ok(st.fxAddPercent === 4 && st.fxPercentByCcy.JPY === 6 && !('USD' in st.fxPercentByCcy), 'Save keeps 4% and JPY\'s own 6% (blank rows use the default)');

  await app.evaluate(({ app }) => app.exit(0)); await wait(1000);

  // 7. offline: quiet, tries again next time
  app = await launch(JSON.stringify({ ok: false, error: 'offline' })); page = await app.firstWindow(); page.on('pageerror', e => errors.push(e.message));
  await page.waitForSelector('#content'); await wait(1500);
  await set(page, { fxAutoCheck: true, fxLastAsked: null });
  await reopen(page);
  ok(!(await page.$('#fxOverlay')), 'offline: no pop-up and no error');
  ok((await settingsNow(page)).fxLastAsked === null, 'offline: will try again next time');
  ok(errors.length === 0, 'no script errors' + (errors.length ? ': ' + errors[0] : ''));
  await app.evaluate(({ app }) => app.exit(0));
  console.log(fails ? 'SOME CHECKS FAILED' : 'ALL CHECKS FINE'); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('ERROR', e.message.slice(0, 500)); process.exit(1); });
