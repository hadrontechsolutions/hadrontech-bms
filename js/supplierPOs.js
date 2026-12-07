/* ============================================================
   supplierPOs.js — Purchase Orders sent TO suppliers, created from a
   group of Sales Order lines assigned to that supplier.
   ============================================================ */

const SPO_STATUSES = ['Draft', 'Sent', 'Awaiting Confirmation', 'Confirmed', 'In Production', 'Ready for Shipment', 'Shipped', 'Partially Received', 'Received', 'Cancelled'];

/** Clickable link to the product's Supplier Listing URL (http/https only), shown beside the item description. */
function listingLinkHTML(url) {
  const u = String(url || '').trim();
  if (!/^https?:\/\//i.test(u)) return '';
  return ` <a class="spo-listing-link" href="${escapeHtml(u)}" target="_blank" rel="noopener noreferrer" title="Open the supplier's listing for this item">Open listing ↗</a>`;
}
/** itemId -> supplierListingUrl, read live from Products so edits to a product's link show up on old POs too. */
async function listingUrlMap(po) {
  const ids = [...new Set((po.lines || []).map(l => l.itemId).filter(Boolean))];
  const map = {};
  for (const id of ids) {
    const prod = await DB.dbGet('products', id);
    if (prod && prod.supplierListingUrl) map[id] = prod.supplierListingUrl;
  }
  return map;
}
/** Freight to pre-fill on a new PO = the selected lines' total freight from the quotation (same figure as
    "Total Freight for This Line"). Only lines whose cost currency equals the PO currency are added -- no guessing a
    conversion; anything skipped is reported so the person can enter it by hand. */
function suggestedPOFreight(lines, soCurrency, poCurrency) {
  let total = 0, skipped = 0;
  (lines || []).forEach(l => {
    const raw = Number(l.estimatedFreightCost) || 0;
    if (!raw) return;
    if ((l.costCurrency || soCurrency || 'PHP') !== poCurrency) { skipped++; return; }
    total += (l.freightMode === 'total') ? raw : raw * (Number(l.qty) || 0);   // old lines stored freight per unit
  });
  return { amount: r2(total), skipped };
}

/** Creates ONE draft PO in ONE currency (the currency the lines were costed in). Returns the new PO id. */
async function createOnePO(so, supplierId, lines, poCurrency) {
  const settings = await DB.getSettings();
  const supplier = await DB.dbGet('suppliers', supplierId);
  const customerPO = so.customerPOId ? await DB.dbGet('customerPOs', so.customerPOId) : null;
  const now = new Date().toISOString();
  const poLines = lines.map(l => ({
    lineId: l.lineId, itemId: l.itemId || '', compNo: l.compNo || '', description: l.description, brand: l.brand, modelNo: l.modelNo,
    qty: l.qty, uom: l.uom, unitCost: l.unitCost, discountPercent: 0, receivedQty: 0,
    amount: r2((Number(l.qty) || 0) * (Number(l.unitCost) || 0))
  }));
  // The rate is saved ON the PO (PHP per 1 unit of the PO currency) and never follows later changes in Settings.
  // Default: the rate the quotation used for this cost (so the PO matches that month's quote); otherwise the Settings rate today.
  let exchangeRate = 1, exchangeRateSource = '';
  if (poCurrency !== 'PHP') {
    const quote = so.quotationId ? await DB.dbGet('quotations', so.quotationId) : null;
    const hit = quote && (quote.lines || []).find(ql => lines.some(l => l.lineId === ql.lineId) && (ql.costCurrency || 'PHP') === poCurrency && Number(ql.costExchangeRate) > 0);
    if (hit) { exchangeRate = Number(hit.costExchangeRate); exchangeRateSource = 'Quotation ' + quote.quotationNo; }
    else { exchangeRate = Number((settings.referenceRates || {})[poCurrency]) || 1; exchangeRateSource = 'Settings rate on ' + todayISO(); }
  }
  const fr = suggestedPOFreight(lines, so.currency, poCurrency);
  const totalCost = r2(poLines.reduce((s, l) => s + l.amount, 0) + fr.amount);
  const poNo = await DB.nextDocNumber('supplierPO');
  const rec = {
    poNo, supplierId, salesOrderId: so.id, quotationId: so.quotationId || null,
    customerPORef: customerPO ? (customerPO.customerPoNumber || customerPO.poNo) : '',
    poDate: todayISO(), currency: poCurrency, exchangeRate, exchangeRateSource, supplierInvoiceNo: '', supplierInvoiceDate: '', supplierQuoteRef: '',
    paymentTerms: supplier?.paymentTerms || '', incoterms: supplier?.incoterms || '',
    shippingTerms: '', deliveryAddress: so.shippingAddress || '',
    expectedDeliveryDate: '', lineIds: lines.map(l => l.lineId), lines: poLines,
    freight: fr.amount, freightEstimate: fr.amount, freightSkippedLines: fr.skipped, taxes: 0, totalCost, status: 'Draft',
    statusHistory: [{ status: 'Draft', date: now }],
    notes: '', createdAt: now, updatedAt: now, createdBy: settings.userName, modifiedBy: settings.userName
  };
  const newId = await DB.dbAdd('supplierPOs', rec);
  await DB.logActivity(`Created supplier PO ${poNo} (${poCurrency}) for ${supplier?.companyName || 'supplier'} from sales order ${so.soNo}`);
  return newId;
}

/** The PO's currency is the currency the items were costed in (set on the Product / quotation line), not a supplier setting.
    If one supplier's lines were costed in different currencies, one PO is made per currency so amounts are never mixed. */
async function createFromSalesOrder(so, supplierId, lines) {
  const groups = {};
  (lines || []).forEach(l => { const c = l.costCurrency || so.currency || 'PHP'; (groups[c] = groups[c] || []).push(l); });
  const ids = [];
  for (const cur of Object.keys(groups)) ids.push(await createOnePO(so, supplierId, groups[cur], cur));
  toast(ids.length > 1 ? `${ids.length} Supplier POs created — one per cost currency (${Object.keys(groups).join(', ')}).` : 'Supplier PO created.');
  if (so.id && window.SalesOrders && window.SalesOrders.syncStatus) await window.SalesOrders.syncStatus(so.id);
  Router.navigate(ids.length > 1 ? `/sales-orders/${so.id}` : `/supplier-pos/${ids[0]}`);
}

/** Small note comparing the PO's freight with the quotation estimate it was pre-filled from. */
function freightHintHTML(po) {
  const parts = [];
  if (po.freightEstimate > 0 && Math.abs((Number(po.freight) || 0) - po.freightEstimate) > 0.005) parts.push(`Quotation estimate: ${formatMoney(po.freightEstimate, po.currency)}`);
  if (po.freightSkippedLines > 0) parts.push(`${po.freightSkippedLines} line(s) have freight in another currency — not added automatically`);
  return parts.join(' · ');
}

function spoAmountPaid(spo) {
  return r2((spo.payments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0));
}
function spoBalanceDue(spo) {
  return r2((spo.totalCost || 0) - spoAmountPaid(spo));
}
function spoPaymentStatus(spo) {
  const paid = spoAmountPaid(spo);
  const total = spo.totalCost || 0;
  if (paid <= 0) return 'Unpaid';
  if (paid >= total) return 'Paid';
  return 'Partially Paid';
}

Router.route('/supplier-pos', async () => {
  Router.setBreadcrumb([{ label: 'Supplier Purchase Orders' }]);
  const [allRaw, suppliers, salesOrders] = await Promise.all([DB.dbGetAll('supplierPOs'), DB.dbGetAll('suppliers'), DB.dbGetAll('salesOrders')]);
  const all = allRaw.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  const supMap = Object.fromEntries(suppliers.map(s => [s.id, s]));
  const soMap = Object.fromEntries(salesOrders.map(s => [s.id, s]));
  const content = document.getElementById('content');
  content.innerHTML = `
    <div class="page-head"><h1>Supplier Purchase Orders</h1></div>
    <div class="card">
      <table class="data-table">
        <thead><tr><th>PO #</th><th>Supplier</th><th>Sales Order</th><th>PO Date</th><th>Status</th><th>Payment Status</th><th>Total Cost</th></tr></thead>
        <tbody id="spoBody"></tbody>
      </table>
      <div class="empty-inline" id="emptyMsg" style="display:none;">No supplier POs yet. Create one from a Sales Order.</div>
      <div id="pgWrap"></div>
    </div>
  `;

  // One page at a time -- rebuilding hundreds of rows on every visit gets slower as this list
  // grows; a fixed-size page keeps this fast regardless of how many supplier POs pile up.
  let currentPage = 1;
  function draw(rows) {
    const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    if (currentPage > totalPages) currentPage = totalPages;
    const pageRows = rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
    document.getElementById('spoBody').innerHTML = pageRows.map(po => {
      const mismatched = po.status === 'Received' && (po.lines || []).some(l => (l.receivedQty || 0) < l.qty);
      const badgeHTML = mismatched ? `<span class="badge badge-lost">RECEIVED — INCOMPLETE</span>` : statusBadge(po.status);
      return `
      <tr class="clickable-row" data-hash="/supplier-pos/${po.id}">
        <td>${escapeHtml(po.poNo)}</td><td>${escapeHtml(supMap[po.supplierId]?.companyName || '—')}</td>
        <td>${escapeHtml(soMap[po.salesOrderId]?.soNo || '—')}</td>
        <td>${formatDate(po.poDate)}</td><td>${badgeHTML}</td><td>${statusBadge(spoPaymentStatus(po))}</td><td>${formatMoney(po.totalCost, po.currency)}</td>
      </tr>`;
    }).join('');
    document.getElementById('emptyMsg').style.display = rows.length ? 'none' : 'block';
    document.getElementById('pgWrap').innerHTML = rows.length > PAGE_SIZE ? paginationControlsHTML(currentPage, rows.length, PAGE_SIZE) : '';
    wirePaginationControls((newPage) => { currentPage = Math.max(1, Math.min(newPage, totalPages)); draw(rows); }, currentPage);
  }
  draw(all);
});

Router.route('/supplier-pos/:id', (p) => { if (!/^\d+$/.test(String(p.id))) { Router.navigate('/supplier-pos'); return; } return renderSPODetail(p.id); });

let SPO_SETTINGS = null; // Settings, loaded when a Supplier PO page opens (for the single exchange-rate rule)
async function renderSPODetail(id) {
  SPO_SETTINGS = await DB.getSettings();
  const po = await DB.dbGet('supplierPOs', Number(id));
  const content = document.getElementById('content');
  if (!po) { content.innerHTML = `<div class="empty-state"><h3>Supplier PO not found</h3><p><a href="#/supplier-pos">Back to Supplier POs</a></p></div>`; return; }
  const [supplier, salesOrder] = await Promise.all([
    DB.dbGet('suppliers', po.supplierId),
    po.salesOrderId ? DB.dbGet('salesOrders', po.salesOrderId) : null
  ]);
  const customerPO = salesOrder?.customerPOId ? await DB.dbGet('customerPOs', salesOrder.customerPOId) : null;

  Router.setBreadcrumb([{ label: 'Supplier Purchase Orders', hash: '/supplier-pos' }, { label: po.poNo }]);

  const listingUrls = await listingUrlMap(po);
  const unreceivedLines = (po.lines || []).filter(l => (l.receivedQty || 0) < l.qty);
  const showReceiveMismatch = po.status === 'Received' && unreceivedLines.length > 0;
  const allReceivedPO = (po.lines || []).length > 0 && unreceivedLines.length === 0;
  const paidInFullPO = (po.totalCost || 0) > 0 && spoBalanceDue(po) <= 0;
  const headerBadge = showReceiveMismatch ? `<span class="badge badge-lost">RECEIVED — INCOMPLETE</span>` : statusBadge(po.status);

  content.innerHTML = `
    <div class="page-head">
      <div><div class="doc-number-tag">${escapeHtml(po.poNo)}</div><h1>${escapeHtml(supplier?.companyName || '—')} ${headerBadge} ${statusBadge(spoPaymentStatus(po))}</h1></div>
      <div class="page-actions">
        <button class="btn-line" id="btnPrint">Print</button>
        ${allReceivedPO ? `<button class="btn-done" id="btnReceiveStock" disabled title="Every item on this PO has been received">✓ All Received</button>` : `<button class="btn-amber" id="btnReceiveStock" ${po.status === 'Cancelled' ? 'disabled title="This PO is cancelled"' : ''}>Receive Stock</button>`}
        ${paidInFullPO ? `<button class="btn-done" id="btnRecordPaymentSPO" disabled title="Nothing left to pay">✓ Paid in Full</button>` : `<button class="btn-amber" id="btnRecordPaymentSPO">Record Payment</button>`}
        <button class="btn-line" id="btnEditHeader">Edit / Revise PO</button>
        <button class="btn-danger" id="btnDelete">Delete</button>
      </div>
    </div>

    ${showReceiveMismatch ? `<div class="card danger-card">⚠ This PO is marked <b>Received</b>, but ${unreceivedLines.length} line(s) don't actually have their received quantity recorded — the "Received Qty" column below still shows less than what was ordered. This usually means the status was set manually instead of through "Receive Stock," so your inventory was never actually updated. Use <b>Receive Stock</b> above to correct this.</div>` : ''}

    <div class="card"><div class="status-actions">
      ${SPO_STATUSES.filter(s => s !== po.status).map(s => `<button class="btn-line btn-sm status-btn" data-status="${s}">Mark: ${s}</button>`).join('')}
    </div></div>

    <div class="card">
      <div class="detail-grid">
        <div class="detail-item"><div class="detail-label">Supplier</div><div class="detail-value">${supplier ? `<a href="#/suppliers/${supplier.id}">${escapeHtml(supplier.companyName)}</a>` : '—'}</div></div>
        <div class="detail-item"><div class="detail-label">Sales Order</div><div class="detail-value">${salesOrder ? `<a href="#/sales-orders/${salesOrder.id}">${escapeHtml(salesOrder.soNo)}</a>` : '—'}</div></div>
        <div class="detail-item"><div class="detail-label">Customer PO</div><div class="detail-value">${customerPO ? `<a href="#/customer-pos/${customerPO.id}">${escapeHtml(customerPO.customerPoNumber || customerPO.poNo)}</a>` : escapeHtml(po.customerPORef || '—')}</div></div>
        <div class="detail-item"><div class="detail-label">PO Date</div><div class="detail-value">${formatDate(po.poDate)}</div></div>
        <div class="detail-item"><div class="detail-label">Expected Delivery</div><div class="detail-value">${formatDate(po.expectedDeliveryDate) || '—'}</div></div>
        <div class="detail-item"><div class="detail-label">Supplier's Quotation Ref</div><div class="detail-value">${escapeHtml(po.supplierQuoteRef || '—')}</div></div>
        <div class="detail-item"><div class="detail-label">Supplier Invoice / Receipt No.</div><div class="detail-value">${escapeHtml(po.supplierInvoiceNo || '—')}${po.supplierInvoiceDate ? ` <span class="muted-text">· ${formatDate(po.supplierInvoiceDate)}</span>` : ''}</div></div>
        ${po.currency && po.currency !== 'PHP' ? `<div class="detail-item"><div class="detail-label">Exchange Rate (PHP per ${escapeHtml(po.currency)})</div><div class="detail-value">${spoRateDisplayHTML(po)}</div></div>` : ''}
        <div class="detail-item"><div class="detail-label">Payment Terms</div><div class="detail-value">${escapeHtml(po.paymentTerms || '—')}</div></div>
        <div class="detail-item"><div class="detail-label">Incoterms</div><div class="detail-value">${escapeHtml(po.incoterms || '—')}</div></div>
        <div class="detail-item"><div class="detail-label">Shipping Terms</div><div class="detail-value">${escapeHtml(po.shippingTerms || '—')}</div></div>
        <div class="detail-item"><div class="detail-label">Delivery Address</div><div class="detail-value">${escapeHtml(po.deliveryAddress || '—')}</div></div>
        <div class="detail-item"><div class="detail-label">Notes</div><div class="detail-value">${escapeHtml(po.notes || '—')}</div></div>
      </div>
    </div>

    <div class="card">
      <h3 class="section-title">Items</h3>
      <table class="data-table compact">
        <thead><tr><th>Description</th><th>Ordered Qty</th><th>Received Qty</th><th>Unit Cost</th><th>Amount</th></tr></thead>
        <tbody>${po.lines.map(l => {
          const receivedCell = (l.receivedQty || 0) >= l.qty
            ? `<span class="cell-ok">${l.receivedQty || 0} of ${l.qty} ${escapeHtml(l.uom)}</span>`
            : `<span class="cell-needs-input">${l.receivedQty || 0} of ${l.qty} ${escapeHtml(l.uom)}</span>`;
          return `<tr><td class="desc-col">${descClip(l.description, listingLinkHTML(listingUrls[l.itemId]))}</td><td>${l.qty} ${escapeHtml(l.uom)}</td><td>${receivedCell}</td><td>${formatMoney(l.unitCost, po.currency)}</td><td>${formatMoney(l.amount, po.currency)}</td></tr>`;
        }).join('')}</tbody>
      </table>
      <div class="totals">
        <div class="line"><span>Items Total</span><span>${formatMoney(po.lines.reduce((s, l) => s + l.amount, 0), po.currency)}</span></div>
        <div class="line"><span>Freight</span><span>${formatMoney(po.freight, po.currency)}</span></div>
        ${freightHintHTML(po) ? `<div class="line"><span class="muted-text" style="font-size:11px;">${freightHintHTML(po)}</span><span></span></div>` : ''}
        <div class="line"><span>Taxes</span><span>${formatMoney(po.taxes, po.currency)}</span></div>
        <div class="line grand"><span>Total Purchase Cost</span><span>${formatMoney(po.totalCost, po.currency)}</span></div>
        <div class="line"><span>Amount Paid</span><span class="text-ok">${formatMoney(spoAmountPaid(po), po.currency)}</span></div>
        <div class="line grand"><span>Balance Due</span><span>${formatMoney(spoBalanceDue(po), po.currency)}</span></div>
      </div>
    </div>

    <div id="recordPaymentHostSPO"></div>

    <div class="card">
      <h3 class="section-title">Payment History</h3>
      ${(po.payments || []).length === 0 ? `<div class="empty-inline">No payments recorded yet.</div>` : `
      ${spoPaymentHistoryHTML(po)}
      <p class="muted-text" style="margin-top:8px;">Payment history is a permanent record — to correct a mistaken entry, log an offsetting adjustment rather than deleting history. The only thing you can correct on a saved payment is the actual PHP paid (foreign-currency POs); every correction is logged.</p>`}
    </div>

    <div id="receiveStockHost"></div>

    <div class="meta-strip">Created ${formatDate(po.createdAt)} by ${escapeHtml(po.createdBy || '—')} · Last modified ${formatDate(po.updatedAt)} by ${escapeHtml(po.modifiedBy || '—')}</div>
  `;

  document.getElementById('btnPrint').onclick = () => Print.printSupplierPO(po, supplier, salesOrder);
  document.getElementById('btnEditHeader').onclick = () => renderSPOHeaderEdit(po);
  document.getElementById('btnRecordPaymentSPO').onclick = () => renderRecordPaymentFormSPO(po, id);
  wireCorrectPaymentSPO(po, id);
  document.getElementById('btnReceiveStock').onclick = () => {
    if (po.status === 'Cancelled') { toast('This PO is cancelled — nothing to receive against it.', 'err'); return; }
    renderReceiveStockForm(po, id);
  };
  document.getElementById('btnDelete').onclick = async () => {
    if (!confirm(`Delete supplier PO ${po.poNo}? This cannot be undone.`)) return;
    await DB.dbDelete('supplierPOs', po.id);
    await DB.logActivity(`Deleted supplier PO ${po.poNo}`);
    toast('Deleted.'); Router.navigate('/supplier-pos');
  };
  const SPO_TERMINAL = ['Received', 'Cancelled'];
  content.querySelectorAll('.status-btn').forEach(btn => btn.onclick = async () => {
    const newStatus = btn.dataset.status;
    if (newStatus === 'Received') {
      // "Receive Stock" is the correct path — it logs real quantities and moves actual
      // stock into inventory. Manually flipping the status here bypasses both, so if
      // quantities don't actually match, the person needs to know exactly what they're
      // overriding.
      const unreceived = (po.lines || []).filter(l => (l.receivedQty || 0) < l.qty);
      if (unreceived.length > 0) {
        const detail = unreceived.map(l => `• ${l.description}: ${l.receivedQty || 0} of ${l.qty} ${l.uom} recorded`).join('\n');
        if (!confirm(`${unreceived.length} line(s) don't actually have their received quantity recorded yet:\n\n${detail}\n\nThe correct way to mark this PO Received is the "Receive Stock" button above — it logs the real quantities and updates your inventory correctly. Marking it Received here will NOT do either of those things.\n\nOverride and mark it Received anyway?`)) return;
      }
    }
    if (SPO_TERMINAL.includes(newStatus)) {
      if (!confirm(`Mark ${po.poNo} as ${newStatus}? This is a terminal status for this purchase order.`)) return;
    }
    po.status = newStatus;
    po.statusHistory = (po.statusHistory || []).concat([{ status: newStatus, date: new Date().toISOString() }]);
    po.updatedAt = new Date().toISOString();
    await DB.dbPut('supplierPOs', po);
    await DB.logActivity(`Supplier PO ${po.poNo} marked as ${newStatus}`);
    toast('Status updated.'); renderSPODetail(id);
  });
}

/** Exchange-rate line on the Supplier PO page. Red only when no rate exists anywhere AND it would change an amount. */
function spoRateDisplayHTML(po) {
  const info = poRateInfo(po, SPO_SETTINGS);
  if (info.source === 'po') return `${Number(po.exchangeRate).toFixed(4)} <span class="muted-text">· ${escapeHtml(po.exchangeRateSource || 'entered')}</span>`;
  if (info.source === 'settings') return `${info.rate.toFixed(4)} <span class="rate-from-settings" title="No rate is saved on this PO, so the Settings rate is used. Edit / Revise PO to save it on the PO.">from Settings — not saved on this PO</span>`;
  const matters = spoBalanceDue(po) > 0.005 || (po.payments || []).some(p => !(Number(p.phpAmount) > 0));
  return matters ? '<span class="cell-needs-input">Not set — add the currency in Settings or Edit / Revise PO</span>' : '<span class="muted-text">Not needed — fully paid, actual PHP entered</span>';
}

/** One-time clean-up: older foreign-currency POs with no saved rate get the Settings rate saved on them (marked as such). */
async function fillMissingRates() {
  const st = await DB.getSettings(); let n = 0;
  for (const po of await DB.dbGetAll('supplierPOs')) {
    if (!po.currency || po.currency === 'PHP' || Number(po.exchangeRate) > 0) continue;
    const r = Number((st.referenceRates || {})[po.currency]); if (!(r > 0)) continue;
    po.exchangeRate = r; po.exchangeRateSource = `Settings rate on ${todayISO()} (filled in automatically — no rate was saved on this PO)`;
    await DB.dbPut('supplierPOs', po);
    await DB.logActivity(`Supplier PO ${po.poNo}: saved the Settings ${po.currency} rate (${r}) on it — no rate had been saved before`);
    n++;
  }
  return n;
}

/** PHP value of one payment: the actual PHP typed from the bank slip when there is one (confirmed); otherwise amount x the rate
 *  stored with the payment (an estimate for a foreign-currency PO). */
function spoPaymentPHP(po, p, settings) {
  const cur = po.currency || 'PHP';
  if (cur === 'PHP') return { php: r2(p.amount), estimated: false, rate: 1 };
  if (Number(p.phpAmount) > 0) return { php: r2(p.phpAmount), estimated: false, rate: Number(p.phpAmount) / (Number(p.amount) || 1) };
  const rate = Number(p.exchangeRate) > 0 ? Number(p.exchangeRate) : poRateInfo(po, settings || SPO_SETTINGS).rate;
  return { php: r2((Number(p.amount) || 0) * rate), estimated: true, rate };
}

function spoPaymentHistoryHTML(po) {
  const foreign = po.currency && po.currency !== 'PHP';
  const pays = po.payments || [];
  const calc = pays.map(p => spoPaymentPHP(po, p));
  const poRate = poRateInfo(po, SPO_SETTINGS).rate;
  const totalPHP = r2(calc.reduce((t, c) => t + c.php, 0)), totalAmt = r2(pays.reduce((t, p) => t + (Number(p.amount) || 0), 0));
  const computed = r2(totalAmt * poRate), anyEst = calc.some(c => c.estimated);
  return `<table class="data-table compact">
    <thead><tr><th>Date</th><th>Amount</th>${foreign ? '<th>Actually paid (PHP)</th><th>Rate used</th>' : ''}<th>Method</th><th>Reference / Note</th><th>Logged By</th>${foreign ? '<th></th>' : ''}</tr></thead>
    <tbody>${[...pays].map((p, i) => ({ p, c: calc[i] })).reverse().map(({ p, c }) => `<tr>
      <td>${formatDate(p.date)}</td><td class="text-ok">${formatMoney(p.amount, po.currency)}</td>
      ${foreign ? `<td>${formatMoney(c.php, 'PHP')}${c.estimated ? ' <span class="cost-tag" title="No actual PHP amount was entered — this uses the estimated exchange rate">⚠ estimated rate</span>' : ''}</td><td>${c.rate ? c.rate.toFixed(4) : '—'}</td>` : ''}
      <td>${escapeHtml(p.method || '—')}</td><td>${escapeHtml(p.reference || '—')}${p.correctedAt ? `<div class="muted-text" style="font-size:11px;">Corrected ${formatDate(p.correctedAt)} by ${escapeHtml(p.correctedBy || '—')}</div>` : ''}</td><td>${escapeHtml(p.createdBy || '—')}</td>
      ${foreign ? `<td><button class="btn-line btn-sm" data-correct-pay="${escapeHtml(p.id)}">${c.estimated ? 'Enter actual PHP' : 'Correct'}</button></td>` : ''}
    </tr>`).join('')}</tbody>
    ${foreign ? `<tfoot><tr style="font-weight:700; border-top:2px solid var(--ink);"><td>Total</td><td>${formatMoney(totalAmt, po.currency)}</td><td>${formatMoney(totalPHP, 'PHP')}</td><td></td><td colspan="4"></td></tr></tfoot>` : ''}
  </table>
  ${foreign && poRate > 0 ? `<p class="small" style="margin:8px 0 0;">Computed at the PO's estimated rate (${poRate.toFixed(4)}${poRateInfo(po, SPO_SETTINGS).source === 'settings' ? ', from Settings' : ''}): <b>${formatMoney(computed, 'PHP')}</b> · Actually paid: <b>${formatMoney(totalPHP, 'PHP')}</b> · Difference: <b class="${totalPHP - computed > 0.005 ? 'cost-red' : ''}">${totalPHP - computed > 0.005 ? '+' : ''}${formatMoney(r2(totalPHP - computed), 'PHP')}</b>${anyEst ? ' <span class="cost-red">— includes payments still on the estimated rate</span>' : ''}</p>` : ''}
  <div id="correctPaymentHostSPO"></div>`;
}

function wireCorrectPaymentSPO(po, id) {
  document.querySelectorAll('[data-correct-pay]').forEach(btn => btn.onclick = () => {
    const pay = (po.payments || []).find(x => x.id === btn.dataset.correctPay); if (!pay) return;
    const c = spoPaymentPHP(po, pay); const host = document.getElementById('correctPaymentHostSPO');
    host.innerHTML = `<div class="card" style="margin-top:12px;"><h4 style="margin:0 0 6px;">${c.estimated ? 'Enter the actual PHP paid' : 'Correct the actual PHP paid'} — ${formatMoney(pay.amount, po.currency)} paid on ${formatDate(pay.date)}</h4>
      <div class="form-grid"><div class="field"><label>Actual amount paid in PHP (from your bank slip) *</label><input type="number" min="0" step="0.01" id="cp_php" value="${c.estimated ? '' : c.php}"><div class="muted-text" style="font-size:11px; margin-top:4px;" id="cp_hint">Currently ${formatMoney(c.php, 'PHP')} at ${c.rate ? c.rate.toFixed(4) : '—'}${c.estimated ? ' (estimated rate)' : ''}.</div></div></div>
      <div class="btn-row" style="margin-top:10px;"><button class="btn-amber btn-sm" id="cp_save">Save</button><button class="btn-line btn-sm" id="cp_cancel">Cancel</button></div></div>`;
    const inp = document.getElementById('cp_php');
    inp.oninput = () => { const v = Number(inp.value) || 0; document.getElementById('cp_hint').textContent = v > 0 ? `Actual rate: ${(v / pay.amount).toFixed(4)} PHP per ${po.currency}` : ''; };
    document.getElementById('cp_cancel').onclick = () => { host.innerHTML = ''; };
    document.getElementById('cp_save').onclick = async () => {
      const v = r2(Number(inp.value) || 0); if (v <= 0) { toast('Enter the actual amount paid in PHP.', 'err'); return; }
      const settings = await DB.getSettings(); const before = spoPaymentPHP(po, pay);
      pay.history = (pay.history || []).concat([{ phpAmount: before.php, rate: before.rate, estimated: before.estimated, at: new Date().toISOString(), by: settings.userName }]);
      pay.phpAmount = v; pay.exchangeRate = v / pay.amount; pay.correctedAt = new Date().toISOString(); pay.correctedBy = settings.userName;
      po.updatedAt = new Date().toISOString(); await DB.dbPut('supplierPOs', po);
      await DB.logActivity(`Supplier PO ${po.poNo}: actual PHP paid for a ${formatMoney(pay.amount, po.currency)} payment set to ${formatMoney(v, 'PHP')} (was ${formatMoney(before.php, 'PHP')}${before.estimated ? ', estimated rate' : ''})`);
      toast('Actual PHP paid saved.'); renderSPODetail(id);
    };
  });
}

function renderRecordPaymentFormSPO(po, id) {
  const host = document.getElementById('recordPaymentHostSPO');
  const balanceDue = spoBalanceDue(po);
  host.innerHTML = `
    <div class="card">
      <h3 class="section-title">Record Payment</h3>
      <div class="form-grid">
        <div class="field"><label>Date</label><input type="date" id="spo_pay_date" value="${todayISO()}"></div>
        <div class="field"><label>Amount</label><input type="number" min="0" step="0.01" id="spo_pay_amount" value="${balanceDue > 0 ? balanceDue : ''}"></div>
        <div class="field"><label>Method</label>
          <select id="spo_pay_method">
            <option>Bank Transfer</option><option>Cash</option><option>Check</option><option>Wire Transfer</option><option>Other</option>
          </select>
        </div>
        ${po.currency && po.currency !== 'PHP' ? `<div class="field"><label>Actual amount paid in PHP (from your bank slip)</label><input type="number" min="0" step="0.01" id="spo_pay_php" placeholder="e.g. 10776.92"><div class="muted-text" style="font-size:11px; margin-top:4px;" id="spo_pay_rate_hint">Type the pesos that actually left your account. The real exchange rate is worked out for you and used in the reports.</div></div>
        <div class="field"><label>Estimated exchange rate (only used if you leave the PHP amount blank)</label><input type="number" min="0" step="0.0001" id="spo_pay_rate" value="${poRateInfo(po, SPO_SETTINGS).rate > 0 ? poRateInfo(po, SPO_SETTINGS).rate : ''}"><div class="muted-text" style="font-size:11px; margin-top:4px;">A payment saved without the actual PHP amount is marked “estimated rate” in the reports.</div></div>` : ''}
        <div class="field field-wide"><label>Reference / Note</label><input id="spo_pay_reference" placeholder="e.g. Bank reference number, or any note"></div>
      </div>
      <div class="btn-row" style="margin-top:12px;">
        <button class="btn-amber btn-sm" id="btnConfirmPaymentSPO">Save Payment</button>
        <button class="btn-line btn-sm" id="btnCancelPaymentSPO">Cancel</button>
      </div>
    </div>
  `;
  host.scrollIntoView && host.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  document.getElementById('btnCancelPaymentSPO').onclick = () => { host.innerHTML = ''; };
  const phpEl = document.getElementById('spo_pay_php');
  if (phpEl) { const upd = () => { const a = Number(document.getElementById('spo_pay_amount').value) || 0, v = Number(phpEl.value) || 0; const h = document.getElementById('spo_pay_rate_hint'); if (h) h.textContent = (a > 0 && v > 0) ? `Actual rate: ${(v / a).toFixed(4)} PHP per ${po.currency}` + (poRateInfo(po, SPO_SETTINGS).rate > 0 ? ` (the estimate was ${poRateInfo(po, SPO_SETTINGS).rate.toFixed(4)}; ${formatMoney(a * poRateInfo(po, SPO_SETTINGS).rate, 'PHP')} at the estimate)` : '') : 'Type the pesos that actually left your account. The real exchange rate is worked out for you and used in the reports.'; }; phpEl.oninput = upd; document.getElementById('spo_pay_amount').oninput = upd; }
  document.getElementById('btnConfirmPaymentSPO').onclick = async () => {
    const amount = r2(Number(document.getElementById('spo_pay_amount').value) || 0);
    if (amount <= 0) { toast('Enter a payment amount greater than 0.', 'err'); return; }
    const newBalance = r2(balanceDue - amount);
    if (newBalance < 0) {
      if (!confirm(`This payment of ${formatMoney(amount, po.currency)} is more than the remaining balance of ${formatMoney(balanceDue, po.currency)} — it would overpay this PO by ${formatMoney(-newBalance, po.currency)}.\n\nSave anyway? (This can be correct — e.g. a credit applied toward a future order.)`)) return;
    }
    const foreignPay = po.currency && po.currency !== 'PHP';
    const phpEntered = foreignPay ? r2(Number((document.getElementById('spo_pay_php') || {}).value) || 0) : 0;
    const rateEntered = foreignPay ? Number((document.getElementById('spo_pay_rate') || {}).value) : 1;
    // The actual PHP paid is the truth; the rate is derived from it. Without it the payment stays an estimate (rate only).
    const payPHP = !foreignPay ? r2(amount) : (phpEntered > 0 ? phpEntered : undefined);
    const payRate = !foreignPay ? 1 : (phpEntered > 0 ? phpEntered / amount : (rateEntered > 0 ? rateEntered : poRateInfo(po, SPO_SETTINGS).rate));
    const settings = await DB.getSettings();
    po.payments = (po.payments || []).concat([{
      id: 'P' + Math.random().toString(36).slice(2, 9),
      date: document.getElementById('spo_pay_date').value || todayISO(),
      amount, method: document.getElementById('spo_pay_method').value,
      reference: document.getElementById('spo_pay_reference').value,
      exchangeRate: payRate, phpAmount: payPHP,
      createdBy: settings.userName, createdAt: new Date().toISOString()
    }]);
    po.updatedAt = new Date().toISOString();
    await DB.dbPut('supplierPOs', po);
    await DB.logActivity(`Recorded payment of ${formatMoney(amount, po.currency)} against supplier PO ${po.poNo}`);
    toast('Payment recorded.');
    renderSPODetail(id);
  };
}

async function renderSPOHeaderEdit(po) {
  const listingUrls = await listingUrlMap(po);
  const content = document.getElementById('content');
  const alreadySentToSupplier = !['Draft'].includes(po.status);
  content.innerHTML = `
    <div class="page-head"><h1>Edit Supplier PO — ${escapeHtml(po.poNo)}</h1></div>
    ${alreadySentToSupplier ? `<div class="card warning-card">⚠ This PO's status is currently <b>${escapeHtml(po.status)}</b> — it may have already been sent to the supplier. Revising quantities, costs, or items here only updates your own records; remember to notify the supplier of any changes separately.</div>` : ''}
    <form class="card form-card" id="spoForm">
      <div class="form-grid">
        <div class="field"><label>Supplier Quotation Reference</label><input id="f_supplierQuoteRef" value="${escapeHtml(po.supplierQuoteRef || '')}"></div>
        <div class="field"><label>Supplier Invoice / Receipt No.</label><input id="f_supplierInvoiceNo" value="${escapeHtml(po.supplierInvoiceNo || '')}" placeholder="From the supplier's invoice or receipt"></div>
        <div class="field"><label>Supplier Invoice Date</label><input type="date" id="f_supplierInvoiceDate" value="${po.supplierInvoiceDate || ''}"></div>
        ${po.currency && po.currency !== 'PHP' ? `<div class="field"><label>Exchange Rate (PHP per 1 ${escapeHtml(po.currency)})</label><input type="number" step="0.0001" min="0" id="f_exchangeRate" value="${poRateInfo(po, SPO_SETTINGS).rate > 0 ? poRateInfo(po, SPO_SETTINGS).rate : ''}" placeholder="Rate recognised for this PO"><div class="muted-text" style="font-size:11px; margin-top:4px;">Saved on this PO only — later changes in Settings do not affect it.${po.exchangeRateSource ? ' Source: ' + escapeHtml(po.exchangeRateSource) + '.' : ''}</div></div>` : ''}
        <div class="field"><label>Payment Terms</label><input id="f_paymentTerms" value="${escapeHtml(po.paymentTerms || '')}"></div>
        <div class="field"><label>Incoterms</label><input id="f_incoterms" value="${escapeHtml(po.incoterms || '')}"></div>
        <div class="field"><label>Shipping Terms</label><input id="f_shippingTerms" value="${escapeHtml(po.shippingTerms || '')}"></div>
        <div class="field"><label>Expected Delivery Date</label><input type="date" id="f_expectedDeliveryDate" value="${po.expectedDeliveryDate || ''}"></div>
        <div class="field"><label>Freight</label><input type="number" step="0.01" id="f_freight" value="${po.freight || 0}">${freightHintHTML(po) ? `<div class="muted-text" style="font-size:11px; margin-top:3px;">${freightHintHTML(po)}</div>` : ''}</div>
        <div class="field"><label>Taxes</label><input type="number" step="0.01" id="f_taxes" value="${po.taxes || 0}"></div>
        <div class="field field-wide"><label>Delivery Address</label><textarea id="f_deliveryAddress">${escapeHtml(po.deliveryAddress || '')}</textarea></div>
        <div class="field field-wide"><label>Notes</label><textarea id="f_notes">${escapeHtml(po.notes || '')}</textarea></div>
      </div>

      <h3 class="section-title" style="margin-top:16px;">Items</h3>
      <p class="muted-text">Revise quantities, costs, or descriptions if the supplier's actual pricing/availability differs from the original — for example after receiving their formal quotation.</p>
      <div style="overflow-x:auto; max-width:100%;">
      <table class="data-table compact">
        <thead><tr><th>Description</th><th style="width:55px;">Qty</th><th style="width:45px;">UOM</th><th style="width:75px;">Unit Cost</th><th>Amount</th><th></th></tr></thead>
        <tbody id="spoLinesBody"></tbody>
      </table>
      </div>
      <button type="button" class="btn-line btn-sm" id="btnAddSpoLine" style="margin-top:8px;">+ Add Line</button>

      <div class="form-actions">
        <button type="submit" class="btn-amber">Save</button>
        <button type="button" class="btn-line" id="btnCancel">Cancel</button>
      </div>
    </form>
  `;
  content.querySelectorAll('input,textarea').forEach(i => i.addEventListener('input', markDirty));

  let editLines = (po.lines || []).map(l => Object.assign({}, l));
  function drawSpoLines() {
    const body = document.getElementById('spoLinesBody');
    body.innerHTML = editLines.map((l, i) => {
      const amount = r2((Number(l.qty) || 0) * (Number(l.unitCost) || 0));
      l.amount = amount;
      return `<tr data-idx="${i}">
        <td class="line-desc-locked" title="Description is locked to keep it consistent across the Quotation/Customer PO/Sales Order/Supplier PO chain — use a Note for any clarification.">${escapeHtml(l.description || '')}${listingLinkHTML(listingUrls[l.itemId])}</td>
        <td><input class="spo-qty" type="number" min="0" step="any" value="${l.qty || 0}" style="width:55px;"></td>
        <td><input class="spo-uom" value="${escapeHtml(l.uom || 'pc')}" style="width:45px;"></td>
        <td><input class="spo-cost" type="number" min="0" step="0.01" value="${l.unitCost || 0}" style="width:75px;"></td>
        <td class="spo-amount" style="text-align:right; font-family:var(--mono);">${formatMoney(amount, po.currency)}</td>
        <td class="row-del" data-spodel="${i}">✕</td>
      </tr>`;
    }).join('');
    body.querySelectorAll('tr').forEach(tr => {
      const idx = Number(tr.dataset.idx);
      const bind = (sel, field, isNum) => tr.querySelector(sel).addEventListener('input', (e) => {
        editLines[idx][field] = isNum ? (Number(e.target.value) || 0) : e.target.value;
        const amt = r2((Number(editLines[idx].qty) || 0) * (Number(editLines[idx].unitCost) || 0));
        editLines[idx].amount = amt;
        tr.querySelector('.spo-amount').textContent = formatMoney(amt, po.currency);
        markDirty();
      });
      bind('.spo-qty', 'qty', true); bind('.spo-uom', 'uom'); bind('.spo-cost', 'unitCost', true);
    });
    body.querySelectorAll('[data-spodel]').forEach(btn => btn.addEventListener('click', () => {
      if (editLines.length === 1) { toast('A supplier PO needs at least one line item.', 'err'); return; }
      editLines.splice(Number(btn.dataset.spodel), 1);
      drawSpoLines(); markDirty();
    }));
  }
  drawSpoLines();
  document.getElementById('btnAddSpoLine').onclick = () => {
    const description = prompt('Description for this new line item:');
    if (!description || !description.trim()) return;
    editLines.push({ lineId: 'L' + Math.random().toString(36).slice(2, 9), itemId: '', description: description.trim(), brand: '', modelNo: '', qty: 1, uom: 'pc', unitCost: 0, discountPercent: 0, receivedQty: 0, amount: 0 });
    drawSpoLines(); markDirty();
  };

  document.getElementById('btnCancel').onclick = () => { if (!guardNavigation()) return; clearDirty(); renderSPODetail(po.id); };
  document.getElementById('spoForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!editLines.every(l => l.description && Number(l.qty) > 0)) { toast('Every line needs a description and quantity greater than 0.', 'err'); return; }
    const settings = await DB.getSettings();
    const rateEl = document.getElementById('f_exchangeRate');
    if (rateEl) { const nr = Number(rateEl.value); if (!(nr > 0)) { toast('Enter the exchange rate for this PO (PHP per 1 ' + po.currency + ').', 'err'); return; } if (nr !== Number(po.exchangeRate)) { const fromSettings = !(Number(po.exchangeRate) > 0) && nr === poRateInfo(po, SPO_SETTINGS).rate; po.exchangeRate = nr; po.exchangeRateSource = (fromSettings ? 'Settings rate, saved on this PO on ' : 'Entered on ') + todayISO(); } }
    Object.assign(po, {
      supplierQuoteRef: document.getElementById('f_supplierQuoteRef').value,
      supplierInvoiceNo: document.getElementById('f_supplierInvoiceNo').value.trim(),
      supplierInvoiceDate: document.getElementById('f_supplierInvoiceDate').value,
      paymentTerms: document.getElementById('f_paymentTerms').value,
      incoterms: document.getElementById('f_incoterms').value,
      shippingTerms: document.getElementById('f_shippingTerms').value,
      expectedDeliveryDate: document.getElementById('f_expectedDeliveryDate').value,
      freight: Number(document.getElementById('f_freight').value) || 0,
      taxes: Number(document.getElementById('f_taxes').value) || 0,
      deliveryAddress: document.getElementById('f_deliveryAddress').value,
      notes: document.getElementById('f_notes').value,
      lines: editLines, lineIds: editLines.map(l => l.lineId),
      updatedAt: new Date().toISOString(), modifiedBy: settings.userName
    });
    po.totalCost = r2(po.lines.reduce((s, l) => s + l.amount, 0) + po.freight + po.taxes);
    await DB.dbPut('supplierPOs', po);
    await DB.logActivity(`Revised supplier PO ${po.poNo}`);
    toast('Saved.'); clearDirty(); Router.navigate(`/supplier-pos/${po.id}`);
  });
}

/* ---------- RECEIVE STOCK ---------- */

function renderReceiveStockForm(po, id) {
  const host = document.getElementById('receiveStockHost');
  const receivableLines = po.lines.filter(l => (l.receivedQty || 0) < l.qty);
  if (receivableLines.length === 0) {
    host.innerHTML = `<div class="card"><div class="empty-inline">Everything on this PO has already been received. Nothing left to receive.</div></div>`;
    return;
  }
  host.innerHTML = `
    <div class="card">
      <h3 class="section-title">Receive Stock</h3>
      <p class="muted-text">Enter how many units actually arrived for each line. This can be done more than once if the shipment comes in partial batches — only the quantity entered here moves into stock.</p>
      <table class="data-table compact">
        <thead><tr><th>Description</th><th>Ordered</th><th>Received So Far</th><th>Receiving Now</th></tr></thead>
        <tbody>
          ${receivableLines.map((l, i) => {
            const remaining = r2(l.qty - (l.receivedQty || 0));
            return `<tr data-lineid="${l.lineId}">
              <td class="desc-col">${descClip(l.description, l.compNo ? '<span class="muted-text">(project item — not kept in stock)</span>' : (!l.itemId ? '<span class="muted-text">(not linked to a catalog product — won\'t affect stock)</span>' : ''))}</td>
              <td>${l.qty} ${escapeHtml(l.uom)}</td>
              <td>${l.receivedQty || 0} ${escapeHtml(l.uom)}</td>
              <td><input type="number" min="0" max="${remaining}" step="any" class="recv-qty" value="${remaining}" style="width:90px;"></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
      <div class="btn-row" style="margin-top:14px;">
        <button class="btn-amber btn-sm" id="btnConfirmReceive">Confirm Receipt</button>
        <button class="btn-line btn-sm" id="btnCancelReceive">Cancel</button>
      </div>
    </div>
  `;
  host.scrollIntoView && host.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  document.getElementById('btnCancelReceive').onclick = () => { host.innerHTML = ''; };
  document.getElementById('btnConfirmReceive').onclick = async () => {
    const rows = [...host.querySelectorAll('tr[data-lineid]')];
    const settings = await DB.getSettings();
    const now = new Date().toISOString();
    let anyReceived = false;

    for (const row of rows) {
      const lineId = row.dataset.lineid;
      const qtyNow = r2(Number(row.querySelector('.recv-qty').value) || 0);
      if (qtyNow <= 0) continue;
      const line = po.lines.find(l => l.lineId === lineId);
      if (!line) continue;
      const remaining = r2(line.qty - (line.receivedQty || 0));
      if (qtyNow > remaining) { toast(`Cannot receive more than the remaining ${remaining} for "${line.description}".`, 'err'); return; }

      line.receivedQty = r2((line.receivedQty || 0) + qtyNow);
      anyReceived = true;

      // Project Package items (compNo) are bought for that job and go straight through: they are not stock items,
      // so nothing is posted to the package record's stock.
      if (line.itemId && !line.compNo) {
        await DB.dbAdd('stockMovements', {
          productId: Number(line.itemId), type: 'Receipt', qty: qtyNow, date: todayISO(),
          reference: `Supplier PO ${po.poNo}`, referenceId: po.id, referenceLineId: lineId,
          note: '', createdBy: settings.userName, createdAt: now
        });
      }
    }

    if (!anyReceived) { toast('Enter a quantity greater than 0 for at least one line.', 'err'); return; }

    // Auto-reflect the receiving progress in the PO's own status, without overriding a
    // manually-chosen status like Cancelled if that were somehow already set.
    const allReceived = po.lines.every(l => (l.receivedQty || 0) >= l.qty);
    if (po.status !== 'Cancelled') {
      po.status = allReceived ? 'Received' : 'Partially Received';
      po.statusHistory = (po.statusHistory || []).concat([{ status: po.status, date: now }]);
    }
    po.updatedAt = now; po.modifiedBy = settings.userName;
    await DB.dbPut('supplierPOs', po);
    await DB.logActivity(`Received stock against supplier PO ${po.poNo}`);
    if (po.salesOrderId && window.SalesOrders && window.SalesOrders.syncStatus) await window.SalesOrders.syncStatus(po.salesOrderId);
    toast('Stock received.');
    renderSPODetail(id);
  };
}

window.SupplierPOs = { fillMissingRates, spoPaymentPHP, createFromSalesOrder, spoAmountPaid, spoBalanceDue, spoPaymentStatus };
window.SPO_STATUSES = SPO_STATUSES;
