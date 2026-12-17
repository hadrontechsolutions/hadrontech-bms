/* ============================================================
   desktop.js — only does anything inside the Hadrontech BMS desktop app (window.desktopBMS exists there).
   In a normal browser this file does nothing at all.

   The desktop app has no browser, so the "choose a folder / save a file / open a file" calls that the backup code
   already uses (showDirectoryPicker, showSaveFilePicker, showOpenFilePicker) are answered by the desktop app's own
   dialogs and its direct access to the chosen folder. That means: no browser permission pop-up, ever, and the
   remembered backup folder keeps working after the BMS is closed and opened again.
   ============================================================ */
(function () {
  const api = window.desktopBMS;
  if (!api || !api.isDesktop) return;

  const SEP = api.sep || '\\';
  const join = (dir, name) => dir.replace(/[\\/]+$/, '') + SEP + name;
  const domErr = (msg, name) => { try { return new DOMException(msg, name); } catch (e) { const x = new Error(msg); x.name = name; return x; } };

  class FileHandleD {
    constructor(p) { this.kind = 'file'; this.path = p; this.name = p.split(/[\\/]/).pop(); }
    async getFile() {
      let r;
      try { r = await api.readFile(this.path); } catch (e) { throw domErr(String(e.message || e), 'NotFoundError'); }
      return new File([r.bytes], this.name, { lastModified: Math.round(r.mtimeMs) });
    }
    async createWritable() {
      const path = this.path; const parts = [];
      return {
        async write(data) {
          if (data && data.type === 'write') data = data.data;
          parts.push(typeof data === 'string' ? new Blob([data]) : new Blob([data]));
        },
        async close() { const buf = new Uint8Array(await new Blob(parts).arrayBuffer()); await api.writeFile(path, buf); },
        async abort() { parts.length = 0; }
      };
    }
    async isSameEntry(o) { return !!o && o.path === this.path; }
  }

  class DirHandleD {
    constructor(p, name) { this.kind = 'directory'; this.path = p; this.name = name || p.split(/[\\/]/).filter(Boolean).pop() || p; }
    // "granted" means the desktop app can really use this folder right now (it exists and was chosen in a dialog); no pop-up is ever shown
    async queryPermission() { try { const st = await api.stat(this.path); return st.exists && st.isDirectory ? 'granted' : 'denied'; } catch (e) { return 'denied'; } }
    async requestPermission() { return this.queryPermission(); }
    async getFileHandle(name, opts) {
      const p = join(this.path, name);
      const st = await api.stat(p);
      if (!st.exists && !(opts && opts.create)) throw domErr('A file with that name does not exist.', 'NotFoundError');
      if (st.exists && !st.isFile) throw domErr('That name is a folder.', 'TypeMismatchError');
      return new FileHandleD(p);
    }
    async getDirectoryHandle(name, opts) {
      const p = join(this.path, name);
      const st = await api.stat(p);
      if (!st.exists) { if (!(opts && opts.create)) throw domErr('A folder with that name does not exist.', 'NotFoundError'); await api.mkdir(p); }
      else if (!st.isDirectory) throw domErr('That name is a file.', 'TypeMismatchError');
      return new DirHandleD(p, name);
    }
    async *entries() {
      for (const e of await api.list(this.path)) yield [e.name, e.isDirectory ? new DirHandleD(join(this.path, e.name), e.name) : new FileHandleD(join(this.path, e.name))];
    }
    async *keys() { for await (const [n] of this.entries()) yield n; }
    async *values() { for await (const [, h] of this.entries()) yield h; }
    [Symbol.asyncIterator]() { return this.entries(); }
    async removeEntry(name) { await api.removeFile(join(this.path, name)); }
    async isSameEntry(o) { return !!o && o.path === this.path; }
  }

  /** A remembered folder comes back from the database as plain data ({kind, path, name}); this makes it usable again. */
  window.desktopRehydrateHandle = function (h) {
    if (!h || typeof h.path !== 'string') return h;
    if (typeof h.getFileHandle === 'function') return h;
    return h.kind === 'file' ? new FileHandleD(h.path) : new DirHandleD(h.path, h.name);
  };

  window.showDirectoryPicker = async function () {
    const r = await api.chooseFolder({ title: 'Choose the BMS backup folder' });
    if (!r) throw domErr('The user aborted a request.', 'AbortError');
    return new DirHandleD(r.path, r.name);
  };
  window.showSaveFilePicker = async function (opts) {
    const r = await api.saveDialog({ suggestedName: (opts && opts.suggestedName) || 'backup.json' });
    if (!r) throw domErr('The user aborted a request.', 'AbortError');
    return new FileHandleD(r.path);
  };
  window.showOpenFilePicker = async function (opts) {
    const start = opts && opts.startIn && opts.startIn.path;
    const r = await api.openDialog({ startIn: start });
    if (!r) throw domErr('The user aborted a request.', 'AbortError');
    return [new FileHandleD(r.path)];
  };
  window.__bmsDesktop = true;

  /* ---- look and feel inside the desktop app: the BMS top bar doubles as the window's title bar, slim scroll bars ---- */
  document.documentElement.classList.add('desktop-app');
  const st = document.createElement('style');
  st.textContent = `
    .desktop-app .topbar{-webkit-app-region:drag; user-select:none; padding-right:150px;}
    .desktop-app .topbar button, .desktop-app .topbar a, .desktop-app .topbar input{-webkit-app-region:no-drag;}
    .desktop-app ::-webkit-scrollbar{width:10px; height:10px;}
    .desktop-app ::-webkit-scrollbar-button{display:none; width:0; height:0;}
    .desktop-app ::-webkit-scrollbar-track{background:transparent;}
    .desktop-app ::-webkit-scrollbar-thumb{background:#b3bdce; border-radius:8px; border:2px solid transparent; background-clip:content-box;}
    .desktop-app ::-webkit-scrollbar-thumb:hover{background:#8e9bb3; background-clip:content-box; border:2px solid transparent;}
    .desktop-app ::-webkit-scrollbar-corner{background:transparent;}
    .desktop-app .app-sidebar::-webkit-scrollbar{width:8px;}
    .desktop-app .app-sidebar::-webkit-scrollbar-thumb{background:#3a4966; background-clip:content-box; border:2px solid transparent;}
  `;
  document.head.appendChild(st);

  /* ---- Backup & Restore page: where the data lives on this computer ---- */
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  window.DesktopUI = {
    async mountDataFolderCard(el) {
      if (!el || !api.dataInfo) return;
      let info; try { info = await api.dataInfo(); } catch (e) { return; }
      el.innerHTML = `<div class="card">
        <h3 class="section-title">Data Folder (this computer)</h3>
        <p class="muted-text">Your BMS records are stored in this folder. It is separate from the program, so updating or uninstalling the BMS does not delete it.</p>
        <div style="margin:8px 0; font-weight:600; word-break:break-all;">${esc(info.dir)}</div>
        <button class="btn-line" id="btnDataShow">Show Folder</button>
        <button class="btn-amber" id="btnDataChange">Change Folder...</button>
        ${info.oldCopy ? `<hr class="divider"><p class="muted-text">An old copy of the data is still at <b>${esc(info.oldCopy)}</b>. Once you have checked that all your records are in the BMS, you can delete it to free space.</p><button class="btn-danger" id="btnDataDeleteOld">Delete the Old Copy...</button>` : ''}
      </div>`;
      el.querySelector('#btnDataShow').onclick = () => api.dataShow();
      el.querySelector('#btnDataChange').onclick = () => api.dataChange();
      const d = el.querySelector('#btnDataDeleteOld');
      if (d) d.onclick = async () => { const r = await api.dataDeleteOld(); if (r && r.ok) { if (window.toast) toast('Old copy deleted.'); this.mountDataFolderCard(el); } else if (r && r.message && r.message !== 'Kept.' && window.toast) toast(r.message); };
    }
  };
})();

/* Show the installed version under the title (desktop app only). */
(function(){
  if(!window.desktopBMS||!window.desktopBMS.info) return;
  window.desktopBMS.info().then(function(i){
    window.__appVersion=i.version;
    var sub=document.querySelector('#brandText .sub');
    if(sub) sub.textContent='Business Management System · v'+i.version;
  }).catch(function(){});
})();
