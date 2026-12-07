/* Reported bug: a newly added currency (e.g. MYR) did not save.
   Cause: "+ Add Currency" only added a row on the Settings screen; it was kept only if "Save Settings" was pressed.
   Now it is saved the moment it is added, so Products, Suppliers and Quotations can use it straight away. */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom'); require('fake-indexeddb/auto');
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };
(async () => {
  const dom = new JSDOM(fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8'), { runScripts: 'outside-only', url: 'http://localhost/', pretendToBeVisual: true });
  const win = dom.window, doc = win.document;
  win.indexedDB = global.indexedDB; win.IDBKeyRange = global.IDBKeyRange; win.confirm = () => true; win.alert = () => {};
  for (const src of [...doc.querySelectorAll('script[src]')].map(s => s.getAttribute('src')).filter(s => s !== 'js/app.js')) win.eval(fs.readFileSync(path.join(__dirname, src), 'utf8'));
  const wait = ms => new Promise(r => setTimeout(r, ms));
  await win.DB.openDB(); await win.DB.ensureCounters();
  await win.DB.getSettings();

  win.location.hash = '#/settings'; await win.Router.resolveRoute(); await wait(60);
  doc.querySelector('.settings-tab-btn[data-tab="currencies"]').click();
  doc.getElementById('newCcyCode').value = 'myr';
  doc.getElementById('newCcyRate').value = '13.5';
  doc.getElementById('btnAddCurrency').click(); await wait(80);

  // 1. saved to the database right away, WITHOUT pressing Save Settings
  let st = await win.DB.dbGet('settings', 'company');
  ok(st.referenceRates && st.referenceRates.MYR === 13.5, 'MYR (13.5) is in the saved settings right after "+ Add Currency", no Save press needed');
  ok(st.referenceRates.USD === 58 || st.referenceRates.USD > 0, 'the existing currencies are still there');
  ok([...doc.querySelectorAll('#currencyTable .ccy-code')].some(i => i.value === 'MYR'), 'MYR shows in the currency table');
  ok(!win.__dirty && !(typeof win.isDirty === 'function' && win.isDirty()), 'no false "unsaved changes" warning after a successful save');

  // 2. leave the page without pressing Save: MYR must still be available on Products and Suppliers
  win.location.hash = '#/products/new'; await win.Router.resolveRoute(); await wait(80);
  const opts = [...doc.querySelectorAll('#f_currency option')].map(o => o.value);
  ok(opts.includes('MYR'), 'Product form offers MYR');
  win.location.hash = '#/suppliers/new'; await win.Router.resolveRoute(); await wait(80);
  const sopts = [...doc.querySelectorAll('#f_currency option')].map(o => o.value);
  ok(sopts.includes('MYR'), 'Supplier form offers MYR');

  // 3. adding the same one again is refused and nothing is doubled
  win.location.hash = '#/settings'; await win.Router.resolveRoute(); await wait(60);
  doc.querySelector('.settings-tab-btn[data-tab="currencies"]').click();
  doc.getElementById('newCcyCode').value = 'MYR'; doc.getElementById('newCcyRate').value = '99';
  doc.getElementById('btnAddCurrency').click(); await wait(60);
  st = await win.DB.dbGet('settings', 'company');
  ok(st.referenceRates.MYR === 13.5, 'adding MYR a second time does not change the saved rate');

  // 4. a later normal Save keeps it too
  doc.getElementById('settingsForm').requestSubmit ? doc.getElementById('settingsForm').requestSubmit() : doc.getElementById('settingsForm').dispatchEvent(new win.Event('submit', { cancelable: true }));
  await wait(150);
  st = await win.DB.dbGet('settings', 'company');
  ok(st.referenceRates.MYR === 13.5, 'MYR is still saved after pressing Save Settings');

  // 5. invalid input saves nothing
  doc.getElementById('newCcyCode').value = 'SGD'; doc.getElementById('newCcyRate').value = '0';
  doc.getElementById('btnAddCurrency').click(); await wait(60);
  st = await win.DB.dbGet('settings', 'company');
  ok(!st.referenceRates.SGD, 'a currency with no valid rate is not saved');

  console.log(fails === 0 ? 'ALL PASSED' : fails + ' FAILED');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('TEST FAILED:', e.stack || e); process.exit(1); });
