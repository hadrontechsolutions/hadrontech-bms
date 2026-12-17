/* ------------------------------------------------------------
   statusBar.js — three small status lights in the top bar: Internet, Backup, Cloud copies.
   Green = fine, amber = needs a look, red = failed, grey = off / not set up. Hover for details, click to open Backup & Restore.
   Internet only reflects whether the computer is connected; the BMS sends nothing to check it.
   ------------------------------------------------------------ */
(function () {
  const esc = (t) => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const when = (iso) => { try { return new Date(iso).toLocaleString(); } catch (e) { return ''; } };
  const ago = (days) => days === 0 ? 'today' : (days === 1 ? '1 day ago' : days + ' days ago');

  function compute(settings) {
    const chips = [];
    const online = navigator.onLine !== false;
    chips.push({ id: 'net', icon: '🌐', color: online ? 'green' : 'grey', label: online ? 'Online' : 'Offline',
      tip: online ? 'This computer is connected to the internet. Your records stay on this computer; only the weekly exchange-rate check uses the internet.' : 'No internet connection. The BMS works normally; only the weekly exchange-rate check needs the internet.', go: '' });

    const days = window.BackupReminder ? BackupReminder.daysSinceBackup(settings) : null;
    const limit = settings.backupReminderDays || 7;
    if (days === null) chips.push({ id: 'backup', icon: '💾', color: 'red', label: 'Never backed up', tip: 'No backup has been saved yet. Click to open Backup & Restore.', go: '/settings/backup' });
    else if (days >= limit) chips.push({ id: 'backup', icon: '💾', color: 'amber', label: 'Backup ' + ago(days), tip: 'Last backup: ' + when(settings.lastBackupExport) + '. That is longer than your reminder of ' + limit + ' days. Click to back up.', go: '/settings/backup' });
    else chips.push({ id: 'backup', icon: '💾', color: 'green', label: days === 0 ? 'Backed up today' : 'Backup ' + ago(days), tip: 'Last backup: ' + when(settings.lastBackupExport) + '.', go: '/settings/backup' });

    const folders = settings.extraBackupFolders || [];
    const last = settings.lastExtraBackup;
    if (!folders.length) chips.push({ id: 'cloud', icon: '☁', color: 'grey', label: 'Cloud copies: not set up', tip: 'No Google Drive / Dropbox folders added yet. Click to add them in Backup & Restore.', go: '/settings/backup' });
    else if (!last || !last.date) chips.push({ id: 'cloud', icon: '☁', color: 'amber', label: 'Cloud copies: none yet', tip: 'Folders are added, but no backup has been copied to them yet. Click to back up.', go: '/settings/backup' });
    else {
      const bad = (last.results || []).filter(r => !r.ok);
      const names = folders.map(f => (f && (f.path || f.name)) || 'folder');
      if (bad.length) chips.push({ id: 'cloud', icon: '☁', color: 'red', label: 'Cloud copy failed', tip: 'The last copy failed for: ' + bad.map(b => b.path).join('; ') + '. Check that the folder still exists. Click for details.', go: '/settings/backup' });
      else chips.push({ id: 'cloud', icon: '☁', color: 'green', label: 'Cloud copies OK', tip: 'Last copy saved ' + when(last.date) + ' to: ' + names.join('; ') + '.', go: '/settings/backup' });
    }
    return chips;
  }

  async function refresh() {
    const host = document.getElementById('statusChips');
    if (!host) return;
    try {
      const settings = await DB.getSettings();
      host.innerHTML = compute(settings).map(c =>
        `<span class="status-chip ${c.go ? 'clickable' : ''}" data-go="${esc(c.go)}" title="${esc(c.tip)}"><i class="dot ${c.color}"></i>${c.icon} ${esc(c.label)}</span>`).join('');
    } catch (e) { /* the status lights must never get in the way */ }
  }

  document.addEventListener('click', (e) => {
    const chip = e.target.closest && e.target.closest('.status-chip[data-go]');
    if (chip && chip.dataset.go && window.Router) Router.navigate(chip.dataset.go);
  });
  window.addEventListener('online', refresh);
  window.addEventListener('offline', refresh);
  window.addEventListener('hashchange', refresh);
  window.addEventListener('focus', refresh);

  window.StatusBar = { refresh, compute };
})();
