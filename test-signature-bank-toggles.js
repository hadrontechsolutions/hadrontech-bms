const fs = require('fs'); const path = require('path'); const { JSDOM } = require('jsdom'); require('fake-indexeddb/auto');
const APP = __dirname;
async function main() {
  const dom = new JSDOM(fs.readFileSync(path.join(APP, 'index.html'), 'utf8'), { runScripts: 'outside-only', url: 'http://localhost/', pretendToBeVisual: true });
  const win = dom.window; win.indexedDB = global.indexedDB; win.IDBKeyRange = global.IDBKeyRange;
  for (const src of [...win.document.querySelectorAll('script[src]')].map(s => s.getAttribute('src')).filter(s => s !== 'js/app.js')) win.eval(fs.readFileSync(path.join(APP, src), 'utf8'));
  await win.DB.openDB(); await win.DB.ensureCounters();
  let printed = ''; win.open = () => ({ document: { write: (h) => { printed = h; }, close: () => {} } });
  let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) bad++; };
  const q = { quotationNo: 'HT-Q-TEST', currency: 'PHP', vatMode: 'NonVat', status: 'Draft', lines: [{ description: 'Pump', uom: 'pc', qty: 1, unitPrice: 1000, discountPercent: 0, unitCost: 0, vatApplicable: false }], subtotal: 1000, vatTotal: 0, grandTotal: 1000 };
  const base = { companyName: 'X', authorizedSignatory: 'Gian S.', signatureDataUrl: 'data:image/png;base64,AAAA', bankName: 'BDO', bankAccountName: 'Hadrontech', bankAccountNumber: '123-456' };
  const put = async (extra) => { const cur = await win.DB.getSettings(); await win.DB.dbPut('settings', Object.assign(cur, base, { showSignatureOnPrints: true, showBankOnQuotation: false }, extra)); };
  await put({}); await win.Print.printQuotation(q, {});
  ok(/<img class="p-sign-img"/.test(printed) && !/Bank Details for Payment/.test(printed), 'default: signature prints, bank details do not print on a quotation');
  await put({ showSignatureOnPrints: false }); await win.Print.printQuotation(q, {});
  ok(!/<img class="p-sign-img"/.test(printed) && /Gian S\./.test(printed) && /Prepared by/.test(printed), 'signature off: no image, but the name and Prepared by line stay');
  await put({ showBankOnQuotation: true }); await win.Print.printQuotation(q, {});
  ok(/Bank Details for Payment/.test(printed) && /123-456/.test(printed), 'bank option on: bank details print on the quotation');
  await put({ showBankOnQuotation: true, bankName: '', bankAccountNumber: '' }); await win.Print.printQuotation(q, {});
  ok(!/Bank Details for Payment/.test(printed), 'bank option on but details empty: nothing prints');
  await put({ showSignatureOnPrints: undefined, showBankOnQuotation: undefined });
  // settings screen
  win.location.hash = '#/settings'; await win.Router.resolveRoute(); await new Promise(r => setTimeout(r, 30));
  const d = win.document; ok(!!d.getElementById('s_showSignature') && d.getElementById('s_showSignature').checked, 'Settings has the signature checkmark, ticked by default');
  ok(!!d.getElementById('s_showBankOnQuotation') && !d.getElementById('s_showBankOnQuotation').checked, 'Settings has the bank-on-quotation checkmark, unticked by default');
  d.getElementById('s_showSignature').checked = false; d.getElementById('s_showBankOnQuotation').checked = true;
  const save = [...d.querySelectorAll('button')].find(b => /Save Settings/i.test(b.textContent)); save.click(); await new Promise(r => setTimeout(r, 100));
  const st = await win.DB.getSettings(); ok(st.showSignatureOnPrints === false && st.showBankOnQuotation === true, 'both checkmarks are saved');
  console.log(bad ? bad + ' CHECKS WENT WRONG' : 'ALL 7 CHECKS FINE'); process.exit(bad ? 1 : 0);
}
main().catch(e => { console.log('TEST FAILED', e); process.exit(1); });
