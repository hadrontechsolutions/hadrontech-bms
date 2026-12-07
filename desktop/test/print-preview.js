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
  const wins = app.windows();
  const pv = wins.find(w => w !== page && w !== pop);
  ok(!!pv, 'pressing Print opens a second window (the preview)');
  if (pv) { const u = pv.url(); ok(/\.pdf$/i.test(u), 'the preview shows a PDF: ' + u.slice(-40));
    const f = decodeURI(u.replace('file:///', '').replace('file://', '')); const real = fs.existsSync(f) ? f : '/' + f; 
    ok(fs.existsSync(real) && fs.statSync(real).size > 1000 && fs.readFileSync(real).slice(0, 4).toString() === '%PDF', 'a real PDF file was made (' + (fs.existsSync(real) ? fs.statSync(real).size : 0) + ' bytes)'); }
  await app.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('ERR', e.message); process.exit(1); });
