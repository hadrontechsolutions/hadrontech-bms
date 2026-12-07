/* ============================================================
   suppliers.js — Supplier master records
   ============================================================ */

/** Alibaba's payment processing fee, used when a supplier on Alibaba has no rate of its own (editable per supplier and per quotation line). */
window.ALIBABA_DEFAULT_FEE_PERCENT = 2.99;
const ALIBABA_DEFAULT_FEE_PERCENT = window.ALIBABA_DEFAULT_FEE_PERCENT;

Entities.defineEntity({
  key: 'suppliers',
  label: 'Supplier',
  labelPlural: 'Suppliers',
  numberField: 'supplierNo',
  counterName: 'supplier',
  titleField: 'companyName',
  defaultStatus: 'Active',
  searchFields: ['companyName', 'contactPerson', 'email', 'supplierNo', 'brandsSupplied'],
  listColumns: [
    { key: 'supplierNo', label: 'Supplier #' },
    { key: 'companyName', label: 'Company Name' },
    { key: 'platform', label: 'Platform', render: r => r.platform && r.platform !== 'Direct / Traditional Supplier' ? `<span class="badge badge-info">${escapeHtml(r.platform)}</span>` : 'Direct' },
    { key: 'brandsSupplied', label: 'Brands' },
    { key: 'country', label: 'Country' },
    { key: 'status', label: 'Status', render: r => statusBadge(r.status) }
  ],
  fields: [
    { name: 'companyName', label: 'Company Name', type: 'text', required: true },
    { name: 'platform', label: 'Sourcing Platform', type: 'select', default: 'Direct / Traditional Supplier', options: ['Direct / Traditional Supplier', 'Alibaba', 'Shopee', 'Lazada', 'Other Marketplace'] },
    { name: 'contactPerson', label: 'Contact Person', type: 'text' },
    { name: 'email', label: 'Email', type: 'email' },
    { name: 'telephone', label: 'Telephone', type: 'text' },
    { name: 'website', label: 'Website', type: 'text' },
    { name: 'tin', label: 'Tax Identification Number (TIN)', type: 'text' },
    { name: 'address', label: 'Address', type: 'textarea' },
    { name: 'country', label: 'Country', type: 'text' },
    { name: 'currency', label: 'Currency We Pay This Supplier In', type: 'currency-select', required: true, blankOption: true },
    { name: 'brandsSupplied', label: 'Brands Supplied', type: 'text' },
    { name: 'productCategories', label: 'Product Categories', type: 'text' },
    { name: 'paymentFeePercent', label: 'Alibaba Payment Processing Fee % (default for quotations)', type: 'number', allowBlank: true },
    { name: 'paymentTerms', label: 'Payment Terms', type: 'text' },
    { name: 'incoterms', label: 'Incoterms', type: 'text' },
    { name: 'status', label: 'Status', type: 'select', options: ['Active', 'Inactive'] },
    { name: 'notes', label: 'Notes', type: 'textarea' }
  ],
  /** The processing fee only means something for Alibaba suppliers, so it is not shown on the detail page for the others. */
  detailHiddenFields: (r) => r.platform === 'Alibaba' ? [] : ['paymentFeePercent'],
  /** Alibaba note on the form: what the fee is and how the quotation uses it. The rate field and the note appear only when the platform is Alibaba. */
  afterFormRender: (form) => {
    const plat = form.querySelector('#f_platform'), rate = form.querySelector('#f_paymentFeePercent');
    if (!plat || !rate) return;
    const wrap = rate.closest('.field');
    const note = document.createElement('div');
    note.className = 'card-note'; note.id = 'alibabaFeeNote';
    note.style.cssText = 'grid-column:1/-1; background:#fff3e2; border:1px solid #e8c48a; border-radius:8px; padding:10px 12px; font-size:13px; line-height:1.5;';
    note.innerHTML = `<b>Alibaba payment processing fee (allowance)</b><br>Alibaba charges a processing fee of about <b>${ALIBABA_DEFAULT_FEE_PERCENT}%</b> (e.g. on Maya payments) on what is paid <b>through Alibaba</b>, including shipping when it is paid in the same payment. Shipping or other charges paid separately are not included.<br>On a quotation, every line from an Alibaba supplier adds this fee to the cost <b>before</b> the markup, shown separately in the internal cost details. The rate can be changed per line, and a line can be marked "purchase cost already includes the fee" so it is never added twice.`;
    (wrap || rate.parentElement).insertAdjacentElement('beforebegin', note);
    const sync = () => {
      const on = plat.value === 'Alibaba';
      note.style.display = on ? '' : 'none';
      if (wrap) wrap.style.display = on ? '' : 'none';
      if (on && rate.value === '') rate.value = ALIBABA_DEFAULT_FEE_PERCENT;
    };
    plat.addEventListener('change', sync); sync();
  },
  /** Safety: if the supplier's currency is changed, products that name this supplier but use another currency would no longer match. */
  beforeSave: async (obj, form, orig) => {
    if (!orig || !obj.currency || obj.currency === orig.currency) return null;
    const mismatched = (await DB.dbGetAll('products')).filter(p => !p.archived && p.type !== 'Project Package' && String(p.defaultSupplierId) === String(orig.id) && p.currency && p.currency !== obj.currency);
    if (!mismatched.length) return null;
    const names = mismatched.slice(0, 5).map(p => `• ${p.itemNo} (${p.currency})`).join('\n') + (mismatched.length > 5 ? `\n…and ${mismatched.length - 5} more` : '');
    return confirm(`${mismatched.length} product(s) supplied by ${obj.companyName} are priced in a different currency than ${obj.currency}:\n\n${names}\n\nThey will not be changed, but they will not match this supplier until you update them (the product will be blocked from saving until it matches). Save the new currency anyway?`) ? null : 'Not saved — the supplier currency was left as it was.';
  },
  checkRelatedBeforeDelete: async (record) => {
    const po = await DB.dbQueryIndex('supplierPOs', 'supplierId', record.id);
    return po.length;
  },
  relatedPanels: async (record) => {
    const pos = await DB.dbQueryIndex('supplierPOs', 'supplierId', record.id);
    return relatedTable('Supplier Purchase Orders', pos, ['poNo', 'poDate', 'status', 'totalCost'], '/supplier-pos');
  }
});
