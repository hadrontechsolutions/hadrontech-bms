/* Office duplicate check (the "Update ITEM-xxxxx (recommended)" warning).
   Reported bug: a NEW product from the same supplier with a similar function was treated as a duplicate of
   an existing item, so "Update" overwrote that item and no new item number was taken (00150 again, not 00151).
   Rule now: both have a model -> same model = duplicate, different model = never; otherwise the
   descriptions must be almost identical. Same supplier / similar function alone is NOT a duplicate. */
const fs = require('fs');
const path = require('path');
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails++; };

const html = fs.readFileSync(path.join(__dirname, 'office', 'office.html'), 'utf8');
const a = html.indexOf('const nk = s =>');
const b0 = html.indexOf('const supNorm =');
const b = html.indexOf('function checkSupplier(');
if (a < 0 || b0 < 0 || b < 0) { console.log('FAIL could not find the duplicate-check code in office.html'); process.exit(1); }
const nkLine = html.slice(a, html.indexOf('\n', a) + 1);
const code = html.slice(b0, b);

function makeChecker(products) {
  const CAT = {
    suppliers: [Object.assign(['Chongqing Xinanda Shelf Manufacturing Co., Ltd.', 'USD', 'SUP-00020'], { id: 20 })],
    products, categories: ['Material Handling – Push Carts & Trolleys']
  };
  const REF_RATES = { USD: 58, PHP: 1 };
  return new Function('CAT', 'REF_RATES', nkLine + code + '\nreturn checkProduct;')(CAT, REF_RATES);
}
const S = 'Chongqing Xinanda Shelf Manufacturing Co., Ltd.';
const existing = {
  id: 150, itemNo: 'ITEM-00150', modelNo: 'XD-400', supplier: S, currency: 'USD', standardCost: 53, estimatedFreightCost: 182, freightCoversQty: 2, leadTime: '4 - 5 Weeks', uom: 'unit',
  description: 'Fenced warehouse platform push cart. Supplier-quoted load capacity: 400 kg. Dimensions: 70 × 50 × 88 cm'
};
const base = { supplier: S, currency: 'USD', uom: 'unit', standardCost: 61, category: 'Material Handling – Push Carts & Trolleys' };
const dupOf = (o, prods) => makeChecker(prods || [existing])(Object.assign({}, base, o)).dup;

// 1. THE REPORTED BUG: different model, same supplier, similar function -> NOT a duplicate (would take the next number)
ok(dupOf({ modelNo: 'XD-600', description: 'Fenced warehouse platform push cart. Supplier-quoted load capacity: 600 kg. Dimensions: 90 × 60 × 88 cm' }) === null,
  'different model from the same supplier with a similar description is NOT a duplicate');
// 2. different model even with a word-for-word description -> still different (models decide)
ok(dupOf({ modelNo: 'XD-600', description: existing.description }) === null, 'a different model is never a duplicate, even with the same description');
// 3. same model -> duplicate
const d3 = dupOf({ modelNo: 'xd 400', description: 'Push cart' });
ok(d3 && d3.itemNo === 'ITEM-00150', 'the same model number (any spacing/case) IS a duplicate of ITEM-00150');
// 4. no model on either side: almost identical description -> duplicate
const noModel = Object.assign({}, existing, { modelNo: '' });
const d4 = dupOf({ modelNo: '', description: existing.description }, [noModel]);
ok(d4 && d4.itemNo === 'ITEM-00150', 'no model given: an identical description IS a duplicate');
// 5. no model: similar function but different size/capacity wording -> not a duplicate
ok(dupOf({ modelNo: '', description: 'Fenced warehouse platform push cart. Supplier-quoted load capacity: 600 kg. Dimensions: 90 × 60 × 88 cm' }, [noModel]) === null,
  'no model given: a similar description (different capacity / size) is NOT a duplicate');
// 6. same supplier alone adds nothing
ok(dupOf({ modelNo: '', description: 'Stainless steel hand pallet truck with a lifting capacity of two tonnes' }, [noModel]) === null, 'same supplier but a different product is NOT a duplicate');
// 7. nothing in the catalogue -> no duplicate, no crash
ok(dupOf({ modelNo: 'A1', description: 'Anything at all for this test' }, []) === null, 'empty catalogue: no duplicate');
// 8. the warning still says so when it IS a duplicate
const r = makeChecker([existing])(Object.assign({}, base, { modelNo: 'XD-400', description: 'Push cart' }));
ok(r.checks.some(c => /Looks like ITEM-00150 already exists/.test(c.title)), 'a real duplicate still shows the "Looks like ITEM-00150 already exists" warning');
const r2 = makeChecker([existing])(Object.assign({}, base, { modelNo: 'XD-600', description: existing.description }));
ok(r2.checks.some(c => /No duplicate found/.test(c.title)), 'a different model shows "No duplicate found" and the button creates a NEW product');

console.log(fails === 0 ? 'ALL PASSED' : fails + ' FAILED');
process.exit(fails ? 1 : 0);
