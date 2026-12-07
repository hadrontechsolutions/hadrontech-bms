/* Alibaba payment processing fee: Supplier note + default rate, fee added to cost before markup on quotation lines,
   freight rules, "already includes the fee", rate per line, profit, and the fee carried to the Sales Order. */
const fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
require('fake-indexeddb/auto');
const APP = __dirname;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const near = (a, b) => Math.abs(a - b) < 0.006;
(async () => {
  const html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://localhost/', pretendToBeVisual: true });
  const win = dom.window; const doc = win.document;
  win.indexedDB = global.indexedDB; win.IDBKeyRange = global.IDBKeyRange; win.confirm = () => true;
  const scripts = [...doc.querySelectorAll('script[src]')].map(s => s.getAttribute('src')).filter(s => s !== 'js/app.js');
  for (const src of scripts) win.eval(fs.readFileSync(path.join(APP, src), 'utf8'));
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const now = new Date().toISOString();
  await win.DB.openDB(); await win.DB.ensureCounters();
  const QC = win.QuoteCalc;

  /* ---- 1. pure maths ---- */
  const base = { qty: 10, unitCost: 100, costCurrency: 'USD', costExchangeRate: 50, freightMode: 'total', estimatedFreightCost: 200, markupPercent: 20, platformFee: true, platformFeeRate: 2.99 };
  // freight paid separately: fee only on the unit cost
  ok(near(QC.lineFeePerUnit(base), 2.99), 'fee on unit cost only (100 x 2.99% = 2.99)');
  // freight in the same Alibaba payment: fee on cost + freight per unit (100 + 20)
  ok(near(QC.lineFeePerUnit({ ...base, platformFeeFreight: true }), 3.588), 'fee on cost + freight when paid in the same payment ((100+20) x 2.99%)');
  ok(QC.lineFeePerUnit({ ...base, platformFeeIncluded: true }) === 0, 'cost already includes the fee -> not added again');
  ok(QC.lineFeePerUnit({ ...base, platformFee: false }) === 0 && QC.lineFeePerUnit({ ...base, platformFeeRate: 0 }) === 0, 'no fee when off or rate 0');
  // price: (cost + freight/unit + fee/unit) x rate x (1 + markup)
  const price = QC.lineCalcPrice(base, 'PHP');
  ok(near(price, (100 + 20 + 2.99) * 50 * 1.2), 'selling price = total cost x (1 + markup): ' + price);
  const c = QC.computeLine({ ...base, unitPrice: price, discountPercent: 0, vatRate: 0 }, 'PHP');
  ok(near(c.costTotal, (100 * 10 + 200 + 29.9) * 50), 'line cost includes the fee for the whole quantity: ' + c.costTotal);
  ok(near(c.platformFee, 29.9 * 50), 'fee shown on its own (in PHP): ' + c.platformFee);
  // a line without the fee behaves exactly as before
  const plain = { ...base, platformFee: undefined, platformFeeRate: undefined };
  ok(near(QC.lineCalcPrice(plain, 'PHP'), (100 + 20) * 50 * 1.2), 'non-Alibaba line unchanged');
  // legacy per-unit freight line also gets the fee in cost and price
  const legacy = { qty: 2, unitCost: 100, costCurrency: 'PHP', estimatedFreightCost: 10, markupPercent: 10, platformFee: true, platformFeeRate: 3 };
  ok(near(QC.computeLine({ ...legacy, unitPrice: 0, discountPercent: 0, vatRate: 0 }, 'PHP').costTotal, 2 * (100 + 10) + 2 * 3), 'legacy line cost includes fee');

  /* ---- 2. Supplier page: note + default rate only for Alibaba ---- */
  win.location.hash = '#/suppliers/new'; await win.Router.resolveRoute(); await wait(80);
  const plat = doc.getElementById('f_platform'), rate = doc.getElementById('f_paymentFeePercent');
  ok(!!plat && !!rate, 'supplier form has the platform and the fee-rate field');
  const note = doc.getElementById('alibabaFeeNote');
  ok(note && note.style.display === 'none', 'the note is hidden for a direct supplier');
  plat.value = 'Alibaba'; plat.dispatchEvent(new win.Event('change')); await wait(20);
  ok(note.style.display !== 'none' && /payment processing fee/i.test(note.textContent) && /2\.99/.test(note.textContent), 'choosing Alibaba shows the note with the 2.99% default');
  ok(rate.value === '2.99', 'default rate 2.99 is filled in: ' + rate.value);

  /* ---- 3. a quotation: Alibaba supplier adds the fee; other suppliers do not ---- */
  const alibaba = await win.DB.dbAdd('suppliers', { supplierNo: 'SUP-A', companyName: 'Alibaba Seller', platform: 'Alibaba', currency: 'USD', paymentFeePercent: 2.99, status: 'Active', createdAt: now });
  const direct = await win.DB.dbAdd('suppliers', { supplierNo: 'SUP-D', companyName: 'Direct Co', platform: 'Direct / Traditional Supplier', currency: 'USD', status: 'Active', createdAt: now });
  await win.DB.dbAdd('customers', { customerNo: 'C1', companyName: 'KEYEC', status: 'Active', createdAt: now });
  win.location.hash = '#/quotations/new'; await win.Router.resolveRoute(); await wait(120);
  const q = () => doc.querySelector('#linesBody tr[data-lid]');
  const set = (sel, v, ev = 'input') => { const el = q().querySelector(sel); el.value = v; el.dispatchEvent(new win.Event(ev)); };
  set('.ln-desc', 'Test'); set('.ln-qty', '10'); set('.ln-costccy', 'USD', 'change'); await wait(30);
  set('.ln-rate', '50'); set('.ln-cost', '100'); set('.ln-freight', '200'); set('.ln-markup', '20'); await wait(30);
  ok(near(Number(q().querySelector('.ln-price').value), (100 + 20) * 50 * 1.2), 'before choosing an Alibaba supplier: no fee (7,200)');
  ok(!doc.querySelector('tr.fee-row'), 'no fee row for a line with no Alibaba supplier');
  set('.ln-supplier', String(alibaba), 'change'); await wait(40);
  ok(!!doc.querySelector('tr.fee-row .fee-rate'), 'choosing an Alibaba supplier shows the fee row');
  ok(near(Number(q().querySelector('.ln-price').value), (100 + 20 + 2.99) * 50 * 1.2), 'price now includes the fee before markup: ' + q().querySelector('.ln-price').value);
  ok(/fee per unit/i.test(doc.querySelector('tr.fee-row .fee-out').textContent) && /freight is paid separately/i.test(doc.querySelector('tr.fee-row .fee-out').textContent), 'the fee row explains the base');
  ok(/Alibaba payment processing fees of/.test(doc.getElementById('totalsBox').textContent), 'the totals box shows the fee inside the internal cost');
  // tick freight in the same payment
  let fr = doc.querySelector('tr.fee-row .fee-freight'); fr.checked = true; fr.dispatchEvent(new win.Event('change')); await wait(40);
  ok(near(Number(q().querySelector('.ln-price').value), (100 + 20 + 3.588) * 50 * 1.2), 'freight in the same payment raises the fee base');
  // rate editable per line
  let re = doc.querySelector('tr.fee-row .fee-rate'); re.value = '3'; re.dispatchEvent(new win.Event('change')); await wait(40);
  ok(near(Number(q().querySelector('.ln-price').value), (100 + 20 + 3.6) * 50 * 1.2), 'the rate can be changed on the line (3%)');
  // already includes
  let inc = doc.querySelector('tr.fee-row .fee-incl'); inc.checked = true; inc.dispatchEvent(new win.Event('change')); await wait(40);
  ok(near(Number(q().querySelector('.ln-price').value), (100 + 20) * 50 * 1.2), 'cost already includes the fee -> fee not added twice');
  ok(!/Alibaba payment processing fees of/.test(doc.getElementById('totalsBox').textContent), 'no fee line in totals when nothing is added');
  // switching to a direct supplier removes the fee
  set('.ln-supplier', String(direct), 'change'); await wait(40);
  ok(!doc.querySelector('tr.fee-row'), 'a non-Alibaba supplier removes the fee row');

  console.log(fail ? `${fail} CHECKS WENT WRONG (and ${pass} were fine)` : `ALL ${pass} CHECKS FINE`); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERR', e); process.exit(1); });
