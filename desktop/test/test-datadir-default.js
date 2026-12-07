/* New in 1.0.1: data goes beside the program when it is installed on a non-Windows drive; old-copy rules. */
const fs = require('fs'), os = require('os'), path = require('path');
const D = require('../datadir');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-'));
const cfg = path.join(tmp, 'cfg', 'S.json'), def = path.join(tmp, 'AppData', 'Hadrontech BMS');
const exe = (letter) => letter + ':\\Programs\\Hadrontech BMS';
// win32 path semantics are not available on Linux, so drive letters are simulated through path.parse only when running on Windows;
// here we test the decision with POSIX-style roots by faking the drive() input through opts.
const r1 = D.resolveDataDir(cfg, def, null);
ok(r1.dir === def, 'no options -> default');
// same drive as system: default
ok(D.onOtherDrive('D:\\Programs\\Hadrontech BMS', 'C:') === true, 'D: program with Windows on C: -> other drive');
ok(D.onOtherDrive('C:\\Users\\x\\AppData\\Local\\Programs\\Hadrontech BMS', 'C:') === false, 'C: program -> same drive');
ok(D.onOtherDrive('d:/x', 'C:') === true && D.onOtherDrive('/opt/app', 'C:') === false, 'lower-case and non-drive paths');
const target = path.join(tmp, 'prog'); // simulate: the decision is made by onOtherDrive; mimic its result by a drive-less exeDir check

// existing data in default must win
fs.mkdirSync(path.join(def, 'IndexedDB', 'x'), { recursive: true });
const keep = D.resolveDataDir(path.join(tmp, 'c2', 'S.json'), def, { exeDir: 'D:\\Programs\\X', systemDrive: 'C:' });
ok(keep.dir === def, 'existing data on the Windows default is kept');
// oldCopyToDelete safety
const cur = path.join(tmp, 'new'), old = path.join(tmp, 'old'); fs.mkdirSync(cur); fs.mkdirSync(old);
ok(D.oldCopyToDelete({ oldCopy: old }, cur) === old, 'separate old copy can be deleted');
ok(D.oldCopyToDelete({ oldCopy: cur }, cur) === '', 'never the folder in use');
ok(D.oldCopyToDelete({ oldCopy: tmp }, cur) === '', 'never a parent of the folder in use');
ok(D.oldCopyToDelete({ oldCopy: path.join(tmp, 'gone') }, cur) === '', 'missing folder -> nothing');
ok(D.oldCopyToDelete({}, cur) === '', 'nothing recorded -> nothing');
console.log(`passed=${pass} failed=${fail}`); process.exit(fail ? 1 : 0);
