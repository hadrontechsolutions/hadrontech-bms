/* Copies the BMS (the files you already use) into ./app, leaving out tests and notes. */
const fs = require('fs'), path = require('path');
const SRC = process.env.BMS_SRC || path.join(__dirname, '..', '..', 'app');
const DST = path.join(__dirname, '..', 'app');
fs.rmSync(DST, { recursive: true, force: true });
fs.mkdirSync(DST, { recursive: true });
fs.copyFileSync(path.join(SRC, 'index.html'), path.join(DST, 'index.html'));
for (const d of ['js', 'css', 'office']) fs.cpSync(path.join(SRC, d), path.join(DST, d), { recursive: true });
const count = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((a, e) => a + (e.isDirectory() ? count(path.join(d, e.name)) : 1), 0);
console.log('BMS files copied into the app:', 1 + count(path.join(DST, 'js')) + count(path.join(DST, 'css')) + count(path.join(DST, 'office')));
