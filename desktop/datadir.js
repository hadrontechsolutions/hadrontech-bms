/* datadir.js — where the BMS keeps its data on this computer.
   Pure Node (no Electron) so it can be tested on its own.

   The BMS data lives in Chromium's "user data" folder (IndexedDB inside it). By default that is
   %APPDATA%\Hadrontech BMS. The person can move it to another folder (Data folder > Change...); the move is
   done at the NEXT start, before the database is opened, and it only COPIES — the old folder is never deleted. */
const fs = require('fs');
const path = require('path');

const SKIP = new Set(['Cache', 'Code Cache', 'GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'GrShaderCache', 'ShaderCache', 'Crashpad', 'blob_storage', 'lockfile', 'SingletonLock', 'SingletonCookie', 'SingletonSocket']);

function readConfig(cfgPath) {
  try { const c = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); return c && typeof c === 'object' ? c : {}; } catch (e) { return {}; }
}
function writeConfig(cfgPath, cfg) {
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  const tmp = cfgPath + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2));
  fs.renameSync(tmp, cfgPath);
}
const hasBmsData = (dir) => { try { return fs.readdirSync(path.join(dir, 'IndexedDB')).length > 0; } catch (e) { return false; } };
const isEmptyOrMissing = (dir) => { try { return fs.readdirSync(dir).length === 0; } catch (e) { return true; } };
const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const inside = (child, parent) => { const r = path.relative(path.resolve(parent), path.resolve(child)); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };

/** Can the data be moved into `target`? Returns '' when fine, otherwise the reason (shown to the person). */
function checkMoveTarget(current, target) {
  if (!target) return 'No folder chosen.';
  if (same(current, target)) return 'That is the folder the data is already in.';
  if (inside(target, current) || inside(current, target)) return 'Choose a folder that is not inside the current data folder (or the other way round).';
  if (hasBmsData(target)) return 'That folder already contains BMS data. Choose an empty folder so nothing gets mixed up or overwritten.';
  try { fs.mkdirSync(target, { recursive: true }); fs.accessSync(target, fs.constants.W_OK); } catch (e) { return 'The BMS cannot write to that folder (' + e.message + ').'; }
  return '';
}

/** COPIES everything the BMS needs (not caches) from one data folder to another. Never deletes anything in `from`. */
function copyData(from, to) {
  fs.mkdirSync(to, { recursive: true });
  let files = 0;
  for (const name of fs.readdirSync(from)) {
    if (SKIP.has(name)) continue;
    fs.cpSync(path.join(from, name), path.join(to, name), { recursive: true, force: false, errorOnExist: false });
    files++;
  }
  return files;
}

/** True when the program lives on a Windows drive letter other than the system drive (e.g. D: while Windows is on C:). */
function onOtherDrive(exeDir, systemDrive) {
  const m = /^([A-Za-z]):[\\/]/.exec(String(exeDir || ''));
  return !!m && m[1].toUpperCase() !== String(systemDrive || 'C:').slice(0, 1).toUpperCase();
}

/** Called at start-up, before Chromium opens the database. Applies a move the person asked for last time.
    Returns { dir, notice } — dir is the data folder to use; notice (if any) is a message to show after the window opens. */
function resolveDataDir(cfgPath, defaultDir, opts) {
  const cfg = readConfig(cfgPath);
  let dir = cfg.dataDir || defaultDir;
  let notice = '';
  /* First start with no saved choice: if the program was installed on a drive other than Windows' own (say D:),
     keep the data on that drive too (a "Data" folder beside the program) — unless data already exists in the Windows default. */
  if (!cfg.dataDir && opts && opts.exeDir && opts.systemDrive) {
    if (onOtherDrive(opts.exeDir, opts.systemDrive) && !hasBmsData(defaultDir)) {
      dir = path.join(opts.exeDir, 'Data');
      try { fs.mkdirSync(dir, { recursive: true }); cfg.dataDir = dir; writeConfig(cfgPath, cfg); } catch (e) { dir = defaultDir; delete cfg.dataDir; }
    }
  }
  if (cfg.pendingMove && cfg.pendingMove.to) {
    const to = cfg.pendingMove.to, from = cfg.pendingMove.from || dir;
    const bad = checkMoveTarget(from, to);
    if (bad) {
      notice = `The data folder was NOT moved: ${bad}\nYour data is still in ${from}.`;
    } else {
      try {
        copyData(from, to);
        if (!hasBmsData(to) && hasBmsData(from)) throw new Error('the copy did not contain the database');
        cfg.dataDir = to; dir = to; cfg.oldCopy = from;
        notice = `Your data now lives in ${to}.\nThe old copy in ${from} was left untouched — delete it yourself once you have checked that everything is there.`;
      } catch (e) {
        notice = `The data folder was NOT moved (${e.message}).\nYour data is still in ${from}.`;
        dir = from;
      }
    }
    delete cfg.pendingMove;
    try { writeConfig(cfgPath, cfg); } catch (e) { /* ignore */ }
  }
  return { dir, notice };
}

/** Is `p` inside (or equal to) one of the allowed folders? Used to limit what the BMS may read/write on disk. */
function isAllowedPath(p, roots, files) {
  if (typeof p !== 'string' || !p || p.includes('\0')) return false;
  const full = path.resolve(p);
  if ((files || []).some(f => same(f, full))) return true;
  return (roots || []).some(r => inside(full, r));
}

/** The old data folder left behind by a move may be deleted only if it is the one we recorded, still exists, and is clearly separate from the folder in use. */
function oldCopyToDelete(cfg, currentDir) {
  const old = cfg && cfg.oldCopy;
  if (!old || !fs.existsSync(old)) return '';
  if (same(old, currentDir) || inside(currentDir, old) || inside(old, currentDir)) return '';
  if (path.dirname(path.resolve(old)) === path.resolve(old)) return ''; // a drive root
  return old;
}

module.exports = { onOtherDrive, oldCopyToDelete, readConfig, writeConfig, hasBmsData, isEmptyOrMissing, checkMoveTarget, copyData, resolveDataDir, isAllowedPath, same, inside };
