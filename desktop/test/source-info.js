/* Supplier contact card on the product page, and the eye pop-up / product link on quotation lines. */
const { _electron: electron } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const APPDIR = process.env.BMS_APPDIR || path.join(__dirname, '..');
const EXE = process.env.BMS_EXE || path.join(__dirname, '..', 'node_modules', 'electron', 'dist', 'electron');
const ARGS = process.env.BMS_EXE ? ['--no-sandbox', '--disable-gpu'] : [APPDIR, '--no-sandbox', '--disable-gpu'];
(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'bms-src-'));
  const app = await electron.launch({ executablePath: EXE, args: ARGS, env: Object.assign({}, process.env, { BMS_TEST_USERDATA: userData }) });
  const page = await app.firstWindow(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.waitForSelector('#content'); await wait(1500);
  const ids = await page.evaluate(async () => {
    const sp = await DB.dbAdd('suppliers', { supplierNo: 'SUP-T1', companyName: 'Hebei Chengfa Technology Co., Ltd.', contactPerson: 'Li Wei', email: 'liwei@chengfa.test', telephone: '+86 555 0100', platform: 'Alibaba', country: 'China', currency: 'USD', status: 'Active' });
    const sp2 = await DB.dbAdd('suppliers', { supplierNo: 'SUP-T2', companyName: 'Other Supplier', contactPerson: 'Ana Cruz', email: 'ana@other.test', currency: 'USD', status: 'Active' });
    const pr = await DB.dbAdd('products', { itemNo: 'ITEM-T0001', type: 'Product', description: 'DN50 ball valve', defaultSupplierId: sp, supplierListingUrl: 'https://example.com/listing', supplierPartNo: 'BV-50', notes: 'Quote Reference: DPC26714', unitCost: 48.28, currency: 'USD', status: 'Active' });
    const cu = await DB.dbAdd('customers', { customerNo: 'CUS-T1', companyName: 'Test Customer', status: 'Active' });
    const longDesc = 'Tuthill 1LE-7 L Series internal gear lubrication pump, 2.86 US GPM at 50 psi, mechanical seal with Viton elastomers and O-ring, three-bolt mounting flange, suitable for liquids with 500 SSU viscosity. Direct-coupled to a 0.5 HP, 440 V, 3-phase, 60 Hz, 4-pole electric motor with direct-on-line starting.';
    const q = await DB.dbAdd('quotations', { quotationNo: 'HT-Q-T1', revision: 0, isLatest: true, status: 'Draft', customerId: cu, currency: 'PHP', vatMode: 'NonVAT', date: '2026-12-20', lines: [
      { lineId: 'LA', itemId: pr, description: longDesc, qty: 1, uom: 'pc', unitCost: 48.28, costCurrency: 'USD', costExchangeRate: 58, supplierId: sp2, leadTime: '3-4 weeks', unitPrice: 4000, vatRate: 0, discountPercent: 0, markupPercent: 35 },
      { lineId: 'LB', itemId: '', description: 'Typed line', qty: 1, uom: 'pc', unitCost: 100, supplierId: '', unitPrice: 200, vatRate: 0, discountPercent: 0, markupPercent: 0 }] });
    return { sp, sp2, pr, q };
  });
  // 1. product page supplier card
  await page.evaluate((id) => { location.hash = '#/products/' + id; }, ids.pr); await wait(1500);
  const card = await page.evaluate(() => { const c = [...document.querySelectorAll('.card')].find(x => /Supplier Contact/.test(x.textContent)); return c ? c.textContent : ''; });
  ok(/Li Wei/.test(card) && /liwei@chengfa\.test/.test(card) && /Hebei Chengfa/.test(card), 'product page shows the supplier company, contact person and email');
  ok(/\+86 555 0100/.test(card) && /Open Listing/.test(card) && /BV-50/.test(card), 'product page shows phone, listing link and supplier part number');
  // 2. quotation view page
  await page.evaluate((id) => { location.hash = '#/quotations/' + id; }, ids.q); await wait(1800);
  ok(await page.evaluate(() => document.querySelectorAll('.src-eye').length) === 2, 'quotation page: an eye icon on each line');
  ok(await page.evaluate(() => document.querySelectorAll('.src-desc-link').length) === 1, 'only the catalog line has a product link (typed line has none)');
  const lay = await page.evaluate(() => { const td = document.querySelector('td.desc-col'); const r = td.getBoundingClientRect(); const next = td.nextElementSibling.getBoundingClientRect(); const txt = td.querySelector('.desc-text'); const eye = td.querySelector('.src-eye').getBoundingClientRect(); return { w: r.width, right: r.right, nextLeft: next.left, eyeRight: eye.right, clipped: txt.scrollWidth > txt.clientWidth }; });
  ok(lay.w <= 340 && lay.eyeRight <= lay.nextLeft + 1, 'long description stays inside its column (width ' + Math.round(lay.w) + 'px) and the eye does not overlap the next column');
  ok(lay.clipped, 'long description is clipped with the "…" button, as before');
  await page.click('.src-eye[data-lineid="LA"]'); await page.waitForSelector('#srcOverlay');
  const pop = await page.evaluate(() => document.getElementById('srcOverlay').textContent);
  ok(/Ana Cruz/.test(pop) && /ana@other\.test/.test(pop), 'pop-up shows the supplier chosen on the line (Ana Cruz)');
  ok(/different supplier/.test(pop) && /Hebei Chengfa/.test(pop), 'pop-up notes the product\'s usual supplier when it differs');
  ok(/DPC26714/.test(pop) && /3-4 weeks/.test(pop) && /48\.28/.test(pop), 'pop-up shows quote reference, lead time and unit cost');
  await page.click('#srcOpenProduct'); await wait(1200);
  ok(await page.evaluate((id) => location.hash === '#/products/' + id, ids.pr), 'Open product page goes to the product');
  await page.evaluate((id) => { location.hash = '#/quotations/' + id; }, ids.q); await wait(1500);
  await page.click('.src-eye[data-lineid="LB"]'); await page.waitForSelector('#srcOverlay');
  ok(/not linked to a product/.test(await page.evaluate(() => document.getElementById('srcOverlay').textContent)) && !(await page.$('#srcOpenProduct')), 'typed line: says not linked, no product button');
  await page.click('#srcClose');
  await page.click('.src-desc-link', { position: { x: 20, y: 8 } }); await wait(1200);
  ok(await page.evaluate((id) => location.hash === '#/products/' + id, ids.pr), 'clicking the description opens the product page');
  // 3. edit page: eye works; opening the product with unsaved changes asks first
  await page.evaluate((id) => { location.hash = '#/quotations/' + id + '/edit'; }, ids.q); await wait(1800);
  ok(await page.evaluate(() => document.querySelectorAll('#linesBody .src-eye').length) === 2, 'edit page: eye icon on each line');
  await page.click('#linesBody .src-eye[data-lineid="LA"]'); await page.waitForSelector('#srcOverlay');
  ok(/Ana Cruz/.test(await page.evaluate(() => document.getElementById('srcOverlay').textContent)), 'edit page pop-up shows the line supplier');
  await page.evaluate(() => { window.__asked = 0; window.confirm = () => { window.__asked++; return false; }; markDirty(); });
  await page.click('#srcOpenProduct', { timeout: 5000 }); await wait(800);
  ok(await page.evaluate(() => window.__asked) === 1 && await page.evaluate(() => location.hash.endsWith('/edit')), 'unsaved changes: it asks first and stays on the quotation when you say no');
  // 4. printed quotation never contains the eye or sourcing info
  const printSrc = fs.readFileSync(path.join(APPDIR, 'app', 'js', 'print.js'), 'utf8') + (fs.existsSync(path.join(APPDIR, 'js', 'print.js')) ? fs.readFileSync(path.join(APPDIR, 'js', 'print.js'), 'utf8') : '');
  ok(printSrc.length > 1000 && !/src-eye|SourceInfo|contactPerson.*supplier|supplier.*contactPerson/.test(printSrc), 'the print code has no eye icon or supplier contact (customer documents stay clean)');
  ok(errors.length === 0, 'no script errors' + (errors[0] ? ': ' + errors[0] : ''));
  await app.evaluate(({ app }) => app.exit(0));
  console.log(fails ? 'SOME CHECKS FAILED' : 'ALL CHECKS FINE'); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('ERROR', e.message.slice(0, 700)); process.exit(1); });
