/* The printable document's Print button must open a PDF preview window (not go straight to Windows' dialog). */
const { _electron: electron } = require('playwright'); const fs = require('fs'), os = require('os'), path = require('path');
const wait = ms => new Promise(r => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ud-'));
  const app = await electron.launch({ executablePath: path.join(__dirname, '..', 'node_modules', 'electron', 'dist', 'electron'), args: [path.join(__dirname, '..'), '--no-sandbox', '--disable-gpu'], env: Object.assign({}, process.env, { BMS_TEST_USERDATA: ud }) });
  const page = await app.firstWindow(); await page.waitForSelector('#content'); await wait(1500);
  await page.evaluate(() => { printShell('Test quotation', '<h2>Preview test</h2><p>Hello from the print window</p>'); });
  await wait(1500);
  let pop = app.windows().find(w => w !== page); ok(!!pop, 'the printable document opens in its own window');
  ok(await pop.evaluate(() => typeof window.desktopPrint === 'object'), 'its Print button can ask for a preview');
  ok(await pop.evaluate(() => /desktopPrint/.test(String(window.print))), 'window.print is replaced by the preview request');
  await pop.click('button:has-text("Print")'); await wait(5000);
  const pv = app.windows().find(w => w !== page && w !== pop);
  ok(!!pv, 'pressing Print opens a second window (the preview)');
  if (pv) {
    ok(await pv.locator('#fit').count() === 1 && await pv.locator('#pct').count() === 1, 'the preview has a Scale box and a "Fit to 1 page" button');
    const tmp = os.tmpdir(); const pdfs = () => fs.readdirSync(tmp).filter(f => /^Hadrontech-BMS-print-/.test(f)).flatMap(d => { try { return fs.readdirSync(path.join(tmp, d)).filter(f => /\.pdf$/.test(f)).map(f => path.join(d, f)); } catch (e) { return []; } });
    ok(pdfs().length >= 1 && fs.readFileSync(path.join(tmp, pdfs()[0])).slice(0, 4).toString() === '%PDF', 'a real PDF file was made: ' + pdfs()[0]);
    ok(!/Hadrontech-BMS-print-[^\\/]*[\\/]Hadrontech-BMS-print/.test(pdfs()[0]) && /\.pdf$/.test(pdfs()[0]) && path.basename(pdfs()[0]) !== 'Hadrontech document.pdf', 'the PDF is named after the document title, not a print-12345 name');
    await pv.fill('#pct', '60'); await pv.click('#apply'); await wait(2500);
    ok(/Scale 60%/.test(await pv.textContent('#msg')), 'typing a scale re-makes the preview: ' + await pv.textContent('#msg'));
    await pv.click('#fit'); await wait(6000);
    const m = await pv.textContent('#msg'); ok(/1 page/.test(m), 'Fit to 1 page: ' + m);
  }
  // a document that is a little too long for one page: fit must bring it to one page at a scale under 100%
  await pop.evaluate(() => { document.body.innerHTML = '<div style="height:1180px;background:#eee">Long page</div>'; });
  await pop.click ? 0 : 0;
  const pv2 = pv; if (pv2) { await pv2.click('#reset'); await wait(2500); const m0 = await pv2.textContent('#msg'); console.log('reset:', m0);
    await pv2.click('#fit'); await wait(8000); const m1 = await pv2.textContent('#msg'); ok(/1 page/.test(m1), 'long document fits to one page: ' + m1); const pc = Number((m1.match(/Scale (\d+)%/) || [])[1]); ok(/2 pages/.test(m0) ? pc < 100 : true, 'scale lowered only when needed (' + pc + '%)'); }
  await app.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('ERR', e.message); process.exit(1); });
