/* ============================================================
   utils.js — shared helpers used across all modules
   ============================================================ */

/** Round to 2 decimal places safely (mitigates float drift for money math). */
function r2(n) { return Math.round((Number(n) || 0) * 100) / 100; }

/** The full list of currencies in use — PHP is always first/implicit at rate 1,
    plus whatever currencies have been added in Settings → Currencies & Rates.
    This is the single source of truth used by Products, Customers, Suppliers, and
    Quotation line items, so adding a currency once in Settings makes it available everywhere. */
function currencyList(settings) {
  const extra = Object.keys((settings && settings.referenceRates) || {});
  return ['PHP', ...extra];
}

/** THE rule for a Supplier PO's exchange rate (PHP per 1 unit of the PO's currency), used by every screen and report:
 *  1) the rate saved on the PO  2) otherwise the Settings rate for that currency  3) otherwise none (a warning is shown).
 *  Returns { rate, source: 'po' | 'settings' | 'none' }. PHP is always 1. */
/** 'no-vat-cols' when the document is not charging VAT (Non-VAT, Zero-Rated, Exempt): the "Amount w/ VAT" column would only repeat Amount.
 *  Older records with no VAT mode keep the column when any line carries VAT. */
function vatColsClass(rec) {
  const m = rec && rec.vatMode;
  if (m === 'Standard12') return '';
  if (!m && ((rec && rec.lines) || []).some(l => Number(l.vatRate) > 0)) return '';
  return 'no-vat-cols';
}
/* ---- One set of VAT wording for the whole system, driven by the VAT Mode chosen on the Quotation ---- */
/* Business tax registration, chosen once in Settings (taxType): 'NonVat3' = Non-VAT with 3% percentage tax (default), 'NonVat8' = Non-VAT with the 8% income-tax option, 'Vat12' = VAT-registered. */
var BUSINESS_TAX_TYPES = {
  NonVat3: { label: 'Non-VAT — 3% percentage tax', tinLabel: 'NON-VAT Reg. TIN', mode: 'Non-VAT (3% Percentage Tax)', registration: 'Non-VAT registered (3% percentage tax)' },
  NonVat8: { label: 'Non-VAT — 8% income tax option', tinLabel: 'NON-VAT Reg. TIN', mode: 'Non-VAT (8% Income Tax Option)', registration: 'Non-VAT registered (8% income tax option)' },
  Vat12: { label: 'VAT-registered', tinLabel: 'VAT Reg. TIN', mode: 'Non-VAT', registration: 'VAT registered' }
};
var BUSINESS_TAX = { type: 'NonVat3' };
function businessTaxType(settings) { const t = settings && settings.taxType; return BUSINESS_TAX_TYPES[t] ? t : 'NonVat3'; }
function setBusinessTax(settings) { BUSINESS_TAX.type = businessTaxType(settings); }
/** "NON-VAT Reg. TIN: 243-…" or "VAT Reg. TIN: …" depending on the business's registration; '' when no TIN is set. */
function companyTinText(settings) { return settings && settings.tin ? `${BUSINESS_TAX_TYPES[businessTaxType(settings)].tinLabel}: ${settings.tin}` : ''; }
var VAT_MODE_NAMES = { NonVat: 'Non-VAT (3% Percentage Tax)', Standard12: 'Standard 12%', ZeroRated: 'Zero-Rated', Exempt: 'VAT Exempt' };
function vatModeName(mode) { if (mode === 'NonVat') return BUSINESS_TAX_TYPES[BUSINESS_TAX.type].mode; return VAT_MODE_NAMES[mode] || (mode ? String(mode) : '—'); }
/** Label for the VAT line in a totals block. */
function vatLineLabel(mode) {
  return { NonVat: 'VAT (Non-VAT — not charged)', ZeroRated: 'VAT (Zero-Rated, 0%)', Exempt: 'VAT (VAT Exempt — not charged)' }[mode] || 'VAT';
}
/** Printed statement under the totals; Standard 12% needs none. Returns '' or plain text. */
function vatStatement(mode) {
  return {
    NonVat: 'This business is not VAT-registered. Prices quoted are not subject to VAT.',
    ZeroRated: 'This sale is Zero-Rated: VAT is charged at 0%.',
    Exempt: 'This sale is VAT Exempt: no VAT is charged.'
  }[mode] || '';
}
/** "Sales (…)" style label that says what the figure is for the order's VAT mode. `modes` is one mode or a list of modes (a mixed list gets the general wording). */
function vatSalesLabel(modes, prefix) {
  const p = prefix || 'Sales';
  const list = [...new Set((Array.isArray(modes) ? modes : [modes]).map(m => m || ''))];
  if (list.length !== 1) return `${p} (excluding VAT, if any)`;
  return { NonVat: `${p} (Non-VAT)`, Standard12: `${p} (before VAT)`, ZeroRated: `${p} (Zero-Rated)`, Exempt: `${p} (VAT Exempt)` }[list[0]] || `${p} (before VAT, if any)`;
}
function poRateInfo(po, settings) {
  const cur = (po && po.currency) || 'PHP';
  if (cur === 'PHP') return { rate: 1, source: 'po' };
  if (Number(po.exchangeRate) > 0) return { rate: Number(po.exchangeRate), source: 'po' };
  const s = Number(((settings && settings.referenceRates) || {})[cur]);
  if (s > 0) return { rate: s, source: 'settings' };
  return { rate: 0, source: 'none' };
}

function formatMoney(n, currency) {
  const cur = currency || 'PHP';
  const symbol = cur === 'PHP' ? '₱' : (cur === 'USD' ? '$' : (cur === 'EUR' ? '€' : cur + ' '));
  return symbol + r2(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(iso + (iso.length === 10 ? 'T00:00:00' : ''));
  if (isNaN(d)) return iso;
  return d.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
}

/** Formats a Date object as YYYY-MM-DD using its LOCAL date components — never round-trips
    through UTC (unlike toISOString), which is what caused todayISO()/addDaysISO() to be
    capable of returning "yesterday" during the early hours of each local day in any
    timezone ahead of UTC (e.g. the Philippines, UTC+8). This matters most for anything
    that compares dates for validity/expiry, where being off by a day is a real problem. */
function formatLocalISO(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function todayISO() { return formatLocalISO(new Date()); }

function addDaysISO(baseISO, days) {
  const d = baseISO ? new Date(baseISO + 'T00:00:00') : new Date();
  d.setDate(d.getDate() + Number(days || 0));
  return formatLocalISO(d);
}

/** Whole-day difference (b - a), both as YYYY-MM-DD, parsed as local dates so it can never
    be thrown off by timezone/DST — used for quotation validity/expiry calculations. */
function daysBetweenISO(a, b) {
  const da = new Date(a + 'T00:00:00');
  const db = new Date(b + 'T00:00:00');
  return Math.round((db - da) / 86400000);
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

/* Clipped description with a "…" button that expands/collapses the full text. Pair with the delegated
   click handler below (one listener for the whole app, so it works on every page). `suffixHtml` is
   trusted markup shown after the text (e.g. an "Open listing" link or a note). */
function descClip(text, suffixHtml, opts) {
  const t = escapeHtml(text || '');
  opts = opts || {}; // opts.href: makes the text a link; opts.afterHtml: trusted markup (e.g. a button) placed after the "…" button
  const body = opts.href ? `<a href="${escapeHtml(opts.href)}" class="src-desc-link" title="${escapeHtml(opts.hrefTitle || '')}">${t}</a>` : t;
  return `<div class="desc-clip" title="${t}"><span class="desc-text">${body}</span><button type="button" class="desc-more" title="Show full description" aria-label="Show full description" aria-expanded="false">…</button>${opts.afterHtml || ''}</div>${suffixHtml ? `<div class="desc-extra">${suffixHtml}</div>` : ''}`;
}
if (typeof document !== 'undefined' && !window.__descMoreBound) {
  window.__descMoreBound = true;
  document.addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('.desc-more'); if (!btn) return;
    e.preventDefault();
    const box = btn.closest('.desc-clip'); const open = box.classList.toggle('open');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false'); btn.title = open ? 'Show less' : 'Show full description';
  });
}

/* ---------- Toast notifications ---------- */
function toast(msg, type) {
  let host = document.getElementById('toastHost');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toastHost';
    host.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:9999;display:flex;flex-direction:column;gap:8px;';
    document.body.appendChild(host);
  }
  const el = document.createElement('div');
  el.className = 'toast toast-' + (type || 'ok');
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => { el.classList.add('toast-out'); setTimeout(() => el.remove(), 250); }, 2600);
}

/* ---------- Dirty-form guard ---------- */
// Any form calls markDirty() on input; navigation checks isDirty() and confirms.
let _dirty = false;
function markDirty() { _dirty = true; }
function clearDirty() { _dirty = false; }
function isDirty() { return _dirty; }
function guardNavigation() {
  if (_dirty) return confirm('You have unsaved changes. Leave this page without saving?');
  return true;
}
window.addEventListener('beforeunload', (e) => {
  // Native browsers no longer allow a custom message here — they show their own generic
  // "leave site?" text — but the prompt itself is still a useful last-chance nag.
  if (_dirty || window.__backupOverdueHard) {
    // desktop app: tell its "close anyway?" box exactly why it is asking
    try {
      if (window.desktopBMS && window.desktopBMS.closeInfo) {
        const lines = [];
        if (_dirty) lines.push('This page has changes that are not saved yet.');
        if (window.__backupOverdueHard) lines.push(window.__backupOverdueDays > 0 ? `Your last backup was ${window.__backupOverdueDays} days ago.` : 'Your last backup is overdue.');
        window.desktopBMS.closeInfo(lines.join('\n'));
      }
    } catch (err) { /* the generic box still works */ }
    e.preventDefault(); e.returnValue = '';
  }
});

/* ---------- Small DOM helpers ---------- */
function el(tag, attrs, children) {
  const node = document.createElement(tag);
  Object.entries(attrs || {}).forEach(([k, v]) => {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  });
  (children || []).forEach(c => node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c));
  return node;
}

function statusBadge(status) {
  const cls = 'badge badge-' + String(status || '').toLowerCase().replace(/\s+/g, '-');
  return `<span class="${cls}">${escapeHtml(status || '—')}</span>`;
}

/** A searchable, scrollable item picker — used anywhere a person needs to choose from a
    catalog that could grow large, instead of a plain <select> that gets unwieldy once there
    are many items. items: array of records. options.getLabel/getSubLabel/getSearchText are
    functions given a record; onSelect(record) fires once, after which the picker closes itself. */
function openItemPicker(items, options, onSelect) {
  const overlay = document.createElement('div');
  overlay.className = 'item-picker-overlay';
  overlay.innerHTML = `
    <div class="item-picker-box">
      <div class="item-picker-header">
        <h3>${escapeHtml(options.title || 'Select Item')}</h3>
        <input type="text" class="item-picker-search" placeholder="Type to search...">
      </div>
      <div class="item-picker-list"></div>
      <div class="item-picker-footer"><button type="button" class="btn-line btn-sm" data-cancel>Cancel</button></div>
    </div>`;
  document.body.appendChild(overlay);
  const searchInput = overlay.querySelector('.item-picker-search');
  const listEl = overlay.querySelector('.item-picker-list');
  const close = () => { if (overlay.parentNode) document.body.removeChild(overlay); };

  function renderList(filter) {
    const f = (filter || '').trim().toLowerCase();
    const filtered = !f ? items : items.filter(it => (options.getSearchText ? options.getSearchText(it) : String(it.description || '')).toLowerCase().includes(f));
    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="item-picker-empty">No matches found.</div>`;
      return;
    }
    listEl.innerHTML = filtered.map((it, i) => `
      <div class="item-picker-row" data-idx="${i}">
        <div class="ipr-title">${escapeHtml(options.getLabel ? options.getLabel(it) : String(it.description || ''))}</div>
        ${options.getSubLabel ? `<div class="ipr-sub">${escapeHtml(options.getSubLabel(it))}</div>` : ''}
      </div>`).join('');
    listEl.querySelectorAll('.item-picker-row').forEach(row => {
      row.addEventListener('click', () => { const item = filtered[Number(row.dataset.idx)]; close(); onSelect(item); });
    });
  }
  renderList('');
  searchInput.addEventListener('input', () => renderList(searchInput.value));
  overlay.querySelector('[data-cancel]').addEventListener('click', close);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  document.addEventListener('keydown', function escHandler(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', escHandler); } });
  setTimeout(() => searchInput.focus(), 0);
}

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms || 250); };
}

window.PAGE_SIZE = 50;

/** Renders the "Showing X–Y of Z" + Prev/Next controls shared by every paginated list.
    Deliberately simple (no jump-to-page, no page-size picker) -- this app's scale doesn't
    need more, and a plain Prev/Next pair is the least that could confuse anyone. */
function paginationControlsHTML(currentPage, totalItems, pageSize) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const startItem = totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endItem = Math.min(currentPage * pageSize, totalItems);
  return `
    <div class="pagination-controls" style="display:flex; align-items:center; gap:10px; justify-content:flex-end; margin-top:10px; font-size:13px;">
      <span class="muted-text">${totalItems === 0 ? 'No results' : `Showing ${startItem}–${endItem} of ${totalItems}`}</span>
      <button type="button" class="btn-line btn-sm" id="pgPrev" ${currentPage <= 1 ? 'disabled' : ''}>← Prev</button>
      <span class="muted-text">Page ${currentPage} of ${totalPages}</span>
      <button type="button" class="btn-line btn-sm" id="pgNext" ${currentPage >= totalPages ? 'disabled' : ''}>Next →</button>
    </div>
  `;
}

/** Wires the Prev/Next buttons rendered by paginationControlsHTML(). onPageChange receives the
    new page number; the caller is responsible for clamping it to a valid range and re-drawing.
    Call this again every time the controls are re-rendered, since the buttons are fresh DOM
    nodes each time (built via innerHTML) and lose any previously-attached listeners. */
function wirePaginationControls(onPageChange, currentPage) {
  const prevBtn = document.getElementById('pgPrev');
  const nextBtn = document.getElementById('pgNext');
  if (prevBtn) prevBtn.onclick = () => onPageChange(currentPage - 1);
  if (nextBtn) nextBtn.onclick = () => onPageChange(currentPage + 1);
}

function csvEscape(v) {
  const s = String(v == null ? '' : v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime || 'application/octet-stream' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function arrayToCSV(rows, columns) {
  const header = columns.map(c => csvEscape(c.label)).join(',');
  const lines = rows.map(row => columns.map(c => csvEscape(typeof c.value === 'function' ? c.value(row) : row[c.value])).join(','));
  return [header, ...lines].join('\r\n');
}

window.Util = {
  r2, formatMoney, formatDate, todayISO, addDaysISO, formatLocalISO, daysBetweenISO, escapeHtml, toast,
  markDirty, clearDirty, isDirty, guardNavigation, el, statusBadge, debounce,
  csvEscape, downloadFile, arrayToCSV, currencyList, openItemPicker
};
