const { _electron: electron } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path');
const wait = ms => new Promise(r => setTimeout(r, ms));
const EXE = path.join(__dirname, '..', 'node_modules', 'electron', 'dist', 'electron');
(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'bms-ud-'));
  const app = await electron.launch({ executablePath: EXE, args: [path.join(__dirname, '..'), '--no-sandbox', '--disable-gpu'], env: Object.assign({}, process.env, { BMS_TEST_USERDATA: userData }) });
  const page = await app.firstWindow(); const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.waitForSelector('#content', { timeout: 30000 }); await wait(1500);
  await page.evaluate(() => { location.hash = '#/dashboard'; }); await wait(4000);
  const f = page.frames().find(x => x.url().includes('office.html'));
  console.log('office frame', !!f);
  await page.screenshot({ path: '/tmp/shot-full.png' });
  if (f) {
    console.log('sprite', JSON.stringify(await f.evaluate(() => Object.keys(window).length && (typeof TEAM !== 'undefined' ? TEAM.mgr.stand.map(s => [s.width, s.height]) : 'no TEAM'))));
    await f.click('#lookLight', {force:true}); await wait(1500);
    await page.evaluate(() => window.scrollTo(0,0)); await page.screenshot({ path: '/tmp/shot-light.png' });
    await f.evaluate(() => { const i = document.getElementById('reqInput'); i.value = 'Which quotes need a follow-up today?'; document.getElementById('reqForm').dispatchEvent(new Event('submit', {cancelable:true, bubbles:true})); });
    let seen = 0; for (let i = 0; i < 40 && !seen; i++) { await wait(1000); if (seen) break; seen = await f.evaluate(() => document.querySelectorAll('.lg-p.on').length); }
    console.log('active workers seen', seen, await f.evaluate(() => [...document.querySelectorAll('.lg-tag:not([hidden])')].map(t => t.textContent)));
    await page.screenshot({ path: '/tmp/shot-light-active.png' });
    console.log('look', await f.evaluate(() => document.body.dataset.look), 'heads', await f.evaluate(() => document.querySelectorAll('.lg-p').length));
  }
  console.log('errors', JSON.stringify(errs.slice(0, 5)));
  await app.close();
})().catch(e => { console.log('ERR', e.message); process.exit(1); });
