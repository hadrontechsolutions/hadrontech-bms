/* ------------------------------------------------------------
   sourceInfo.js — "where do we source this?": supplier contact card on the product page, and the 👁 pop-up on quotation lines.
   Internal only: nothing here is ever printed on a customer document.
   ------------------------------------------------------------ */
(function () {
  const esc = (t) => escapeHtml(t == null ? '' : String(t));
  const row = (label, valueHTML) => valueHTML ? `<div class="src-row"><span>${label}</span><div>${valueHTML}</div></div>` : '';
  const mail = (e) => e ? `<a href="mailto:${esc(e)}">${esc(e)}</a>` : '';
  const link = (u) => { const url = String(u || '').trim(); return /^https?:\/\//i.test(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener">Open Listing</a>` : ''; };

  function supplierRowsHTML(sp) {
    if (!sp) return '<div class="muted-text">No supplier chosen yet.</div>';
    return `
      ${row('Company', `<a href="#/suppliers/${sp.id}" class="src-nav" data-go="/suppliers/${sp.id}"><b>${esc(sp.companyName)}</b></a>${sp.supplierNo ? ' <span class="muted-text">' + esc(sp.supplierNo) + '</span>' : ''}`)}
      ${row('Contact person', esc(sp.contactPerson) || '<span class="muted-text">not entered — add it on the supplier page</span>')}
      ${row('Email', mail(sp.email))}
      ${row('Phone', esc(sp.telephone))}
      ${row('Website', esc(sp.website))}
      ${row('Platform', esc(sp.platform))}
      ${row('Country', esc(sp.country))}`;
  }

  /* card shown on the product page */
  async function productCardHTML(product) {
    const sp = product.defaultSupplierId ? await DB.dbGet('suppliers', Number(product.defaultSupplierId)) : null;
    if (!sp && !product.defaultSupplierId) return '';
    return `<div class="card"><h3 class="section-title">Supplier Contact</h3><div class="src-grid">${supplierRowsHTML(sp)}
      ${row('Supplier part no.', esc(product.supplierPartNo))}${row('Supplier listing', link(product.supplierListingUrl))}</div></div>`;
  }

  /* pop-up for one quotation line (line = the line object; fmt = money formatter for the cost) */
  async function open(line, opts) {
    opts = opts || {};
    if (document.getElementById('srcOverlay') || window.__srcOpening) return;
    window.__srcOpening = true;
    try { await openInner(line, opts); } finally { window.__srcOpening = false; }
  }

  async function openInner(line, opts) {
    const product = line.itemId ? await DB.dbGet('products', Number(line.itemId)) : null;
    const lineSup = line.supplierId ? await DB.dbGet('suppliers', Number(line.supplierId)) : null;
    const defSup = product && product.defaultSupplierId ? await DB.dbGet('suppliers', Number(product.defaultSupplierId)) : null;
    const sp = lineSup || defSup;
    const differs = lineSup && defSup && String(lineSup.id) !== String(defSup.id);
    const cost = Number(line.unitCost) > 0 ? (opts.fmt ? opts.fmt(line.unitCost, line.costCurrency || opts.currency) : line.unitCost + ' ' + (line.costCurrency || '')) : '';
    const ov = document.createElement('div');
    ov.id = 'srcOverlay'; ov.className = 'confirm-modal-overlay';
    ov.innerHTML = `
      <div class="confirm-modal-box" style="width:560px; text-align:left;">
        <h3>Where we source this <span class="muted-text" style="font-size:12px; font-weight:400;">(internal — not printed)</span></h3>
        ${product ? `<div class="src-item"><span class="doc-number-tag">${esc(product.itemNo || '')}</span> ${esc(product.description || '')}</div>` : '<div class="muted-text" style="margin-bottom:8px;">This line is not linked to a product in the catalog, so there is no product page to open.</div>'}
        <div class="src-grid">
          ${supplierRowsHTML(sp)}
          ${differs ? `<div class="src-note">This line uses a different supplier from the product's usual one (${esc(defSup.companyName)}).</div>` : ''}
          ${row('Supplier part no.', esc(product && product.supplierPartNo))}
          ${row('Supplier listing', product ? link(product.supplierListingUrl) : '')}
          ${row('Unit cost on this line', esc(cost))}
          ${row('Lead time', esc(line.leadTime))}
          ${row('Product notes', esc(product && product.notes))}
        </div>
        <div class="confirm-modal-actions" style="margin-top:16px;">
          <button class="btn-line" id="srcClose">Close</button>
          ${product ? `<button class="btn-amber" id="srcOpenProduct">Open product page</button>` : ''}
        </div>
      </div>`;
    document.body.appendChild(ov);
    const close = () => ov.remove();
    ov.querySelector('#srcClose').onclick = close;
    ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
    ov.querySelectorAll('.src-nav').forEach(a => a.addEventListener('click', (e) => { e.preventDefault(); const dirty = isDirty(); close(); Router.navigate(a.dataset.go); }));
    const op = ov.querySelector('#srcOpenProduct');
    if (op) op.onclick = () => { close(); Router.navigate('/products/' + product.id); };
  }

  window.SourceInfo = { open, productCardHTML };
})();
