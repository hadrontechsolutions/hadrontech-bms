/* data folder logic: moving the BMS data to another folder, and which folders the BMS may touch */
const fs = require('fs'), os = require('os'), path = require('path');
const D = require('../datadir');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bms-dd-'));
const mk = (...p) => { const f = path.join(tmp, ...p); fs.mkdirSync(path.dirname(f), { recursive: true }); return f; };
const cfg = mk('cfg', 'settings.json');
const def = path.join(tmp, 'default'); const dest = path.join(tmp, 'D-drive', 'BMS-Data');
// a data folder with a database, a cache that must not be copied, and a lock file
fs.mkdirSync(path.join(def, 'IndexedDB', 'file__0.indexeddb.leveldb'), { recursive: true });
fs.writeFileSync(path.join(def, 'IndexedDB', 'file__0.indexeddb.leveldb', '000003.log'), 'REAL DATA 123');
fs.mkdirSync(path.join(def, 'Cache')); fs.writeFileSync(path.join(def, 'Cache', 'x'), 'cache');
fs.writeFileSync(path.join(def, 'Preferences'), '{}');

let r = D.resolveDataDir(cfg, def);
ok(r.dir === def && !r.notice, 'no settings file: the default data folder is used');
ok(D.hasBmsData(def) && !D.hasBmsData(dest), 'hasBmsData sees the database');

ok(D.checkMoveTarget(def, def) !== '', 'moving to the same folder is refused');
ok(D.checkMoveTarget(def, path.join(def, 'inner')) !== '', 'moving into a folder inside the data folder is refused');
ok(D.checkMoveTarget(def, tmp) !== '', 'moving to a folder that contains the data folder is refused');
ok(D.checkMoveTarget(def, '') !== '', 'no folder chosen is refused');
ok(D.checkMoveTarget(def, dest) === '', 'an empty / new folder is accepted');
fs.mkdirSync(path.join(tmp, 'has-data', 'IndexedDB', 'x'), { recursive: true }); fs.writeFileSync(path.join(tmp, 'has-data', 'IndexedDB', 'x', 'f'), '1');
ok(D.checkMoveTarget(def, path.join(tmp, 'has-data')) !== '', 'a folder that already holds BMS data is refused (nothing gets mixed up or overwritten)');

// schedule the move, then "restart"
D.writeConfig(cfg, { allowedRoots: ['E:\\backups'], pendingMove: { from: def, to: dest } });
r = D.resolveDataDir(cfg, def);
ok(r.dir === dest, 'after the restart the new folder is the data folder');
ok(fs.readFileSync(path.join(dest, 'IndexedDB', 'file__0.indexeddb.leveldb', '000003.log'), 'utf8') === 'REAL DATA 123', 'the database was copied byte-for-byte');
ok(!fs.existsSync(path.join(dest, 'Cache')), 'caches are not copied');
ok(fs.readFileSync(path.join(def, 'IndexedDB', 'file__0.indexeddb.leveldb', '000003.log'), 'utf8') === 'REAL DATA 123', 'the OLD copy is untouched (never deleted)');
ok(/old copy/.test(r.notice) && r.notice.includes(dest), 'the person is told where the data is and that the old copy was left');
const c2 = D.readConfig(cfg);
ok(c2.dataDir === dest && !c2.pendingMove && c2.allowedRoots[0] === 'E:\\backups', 'the setting is saved, the pending move is cleared, other settings are kept');
r = D.resolveDataDir(cfg, def);
ok(r.dir === dest && !r.notice, 'the next start just uses the new folder');

// a move whose target became unusable: data stays where it was
D.writeConfig(cfg, { dataDir: def, pendingMove: { from: def, to: path.join(tmp, 'has-data') } });
r = D.resolveDataDir(cfg, def);
ok(r.dir === def && /NOT moved/.test(r.notice), 'a refused move keeps the data where it was and says so');
// corrupt settings file
fs.writeFileSync(cfg, '{not json');
ok(D.resolveDataDir(cfg, def).dir === def, 'a damaged settings file falls back to the default folder');

// which folders the BMS may touch
const roots = [path.join(tmp, 'Backup')]; const files = [path.join(tmp, 'x', 'pick.json')];
ok(D.isAllowedPath(path.join(tmp, 'Backup', 'a.json'), roots, files), 'a file in the chosen backup folder is allowed');
ok(D.isAllowedPath(path.join(tmp, 'Backup', 'Previous backups', 'a.json'), roots, files), 'a file in a sub-folder of it is allowed');
ok(D.isAllowedPath(files[0], roots, files), 'a single file picked in a Save/Open dialog is allowed');
ok(!D.isAllowedPath(path.join(tmp, 'Backup', '..', 'secret.txt'), roots, files), 'a "../" escape out of the folder is refused');
ok(!D.isAllowedPath(path.join(tmp, 'BackupEvil', 'a.json'), roots, files), 'a folder that merely starts with the same letters is refused');
ok(!D.isAllowedPath(path.join(tmp, 'x', 'other.json'), roots, files), 'another file next to a picked file is refused');
ok(!D.isAllowedPath('', roots, files) && !D.isAllowedPath(null, roots, files) && !D.isAllowedPath('a\0b', roots, files), 'empty / null / NUL paths are refused');
ok(!D.isAllowedPath(path.join(tmp, 'Backup', 'a.json'), [], []), 'with no folder chosen nothing is allowed');

fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exit(fails ? 1 : 0);
