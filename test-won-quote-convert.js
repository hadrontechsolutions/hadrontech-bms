const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
require('fake-indexeddb/auto');
const APP = __dirname;

async function main() {
  const html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://localhost/', pretendToBeVisual: true });
  const { window } = dom;
  window.indexedDB = global.indexedDB; window.IDBKeyRange = global.IDBKeyRange; window.confirm = () => true;
  const scripts = [...dom.window.document.querySelectorAll('script[src]')].map(s => s.getAttribute('src')).filter(s => s !== 'js/app.js');
  for (const src of scripts) dom.window.eval(fs.readFileSync(path.join(APP, src), 'utf8'));
  const win = dom.window; const doc = win.document;
  const wait = (ms) => new Promise(r => setTimeout(r, ms));

  await win.DB.openDB(); await win.DB.ensureCounters();
  const now = new Date().toISOString();
  const custId = await win.DB.dbAdd('customers', { customerNo: 'CUST-00001', companyName: 'Test Co.', status: 'Active', createdAt: now, updatedAt: now });
  const mk = (no, status, extra) => win.DB.dbAdd('quotations', Object.assign({ quotationNo: no, revision: 0, isLatest: true, status, customerId: custId, customerSnapshot: { companyName: 'Test Co.' }, lines: [], currency: 'PHP', createdAt: now, updatedAt: now }, extra || {}));
  const draft = await mk('HT-Q-1', 'Draft', { rfqRef: 'Draft subject' });
  const lost = await mk('HT-Q-2', 'Lost');
  const won = await mk('HT-Q-3', 'Won', { rfqRef: 'RE: Pump quotation for KEYEC plant' });
  const done = await mk('HT-Q-4', 'Won', { rfqRef: 'Already processed' });
  await win.DB.dbAdd('salesOrders', { soNo: 'SO-1', quotationId: done, customerId: custId, status: 'Open', lines: [], createdAt: now, updatedAt: now });
  win.location.hash = '#/customer-pos/new'; await win.Router.resolveRoute(); await wait(20);
  const sel = doc.getElementById('f_quotationId'); const vals = [...sel.options].map(o => o.value);
  let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) bad++; };
  ok(vals.includes(String(won)), 'a Won quotation that is not yet a Sales Order is offered');
  ok(!vals.includes(String(draft)) && !vals.includes(String(lost)), 'Draft and Lost quotations are not offered');
  ok(!vals.includes(String(done)), 'a Won quotation that already has a Sales Order is not offered');
  const opt = [...sel.options].find(o => o.value === String(won));
  ok(/HT-Q-3/.test(opt.textContent) && /Pump quotation/.test(opt.textContent) && !/Test Co/.test(opt.textContent), 'the row shows the quotation number and its email subject (no repeated customer name)');
  sel.value = String(won); sel.dispatchEvent(new win.Event('change')); await wait(20);
  ok(/Test Co\./.test(doc.getElementById('quoteInfoLine').textContent) && /Pump quotation/.test(doc.getElementById('quoteInfoLine').textContent), 'after choosing, the customer and subject show under the box');
  win.location.hash = '#/quotations/' + won; await win.Router.resolveRoute(); await wait(30);
  ok(!!doc.getElementById('btnRecordPO') && /Convert to Sales Order/.test(doc.getElementById('btnRecordPO').textContent), 'a Won quotation shows the Convert to Sales Order button');
  console.log(bad ? bad + ' CHECKS WENT WRONG' : 'ALL CHECKS FINE'); process.exit(bad ? 1 : 0);
}
main().catch(err => { console.error('TEST FAILED:', err); process.exit(1); });
