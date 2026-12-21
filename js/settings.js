/* ============================================================
   settings.js — Company Settings: profile, defaults, document numbering
   ============================================================ */

const COUNTER_NAMES = [
  { name: 'customer', label: 'Customer' }, { name: 'supplier', label: 'Supplier' },
  { name: 'product', label: 'Product/Item' }, { name: 'quotation', label: 'Quotation' },
  { name: 'customerPO', label: 'Customer PO Record' }, { name: 'salesOrder', label: 'Sales Order' },
  { name: 'supplierPO', label: 'Supplier PO' }
];

Router.route('/settings', async () => {
  Router.setBreadcrumb([{ label: 'Company Settings' }]);
  const settings = await DB.getSettings();
  const ic = importChargeSettings(settings);
  const counters = await Promise.all(COUNTER_NAMES.map(c => DB.dbGet('counters', c.name)));

  const content = document.getElementById('content');
  content.innerHTML = `
    <div class="page-head"><h1>Company Settings</h1>
      <div class="page-actions"><button class="btn-line" id="btnGoBackup">Backup &amp; Restore →</button></div>
    </div>

    <form class="card form-card" id="settingsForm">
      <div class="settings-tabs">
        <button type="button" class="settings-tab-btn active" data-tab="profile">Company Profile</button>
        <button type="button" class="settings-tab-btn" data-tab="bank">Bank Details</button>
        <button type="button" class="settings-tab-btn" data-tab="defaults">Defaults &amp; Terms</button>
        <button type="button" class="settings-tab-btn" data-tab="currencies">Currencies &amp; Rates</button>
        <button type="button" class="settings-tab-btn" data-tab="imports">Import Charges</button>
        <button type="button" class="settings-tab-btn" data-tab="numbering">Numbering</button>
      </div>

      <div class="settings-tab-panel active" data-tab="profile">
      <div class="form-grid">
        <div class="field"><label>Company Name</label><input id="s_companyName" value="${escapeHtml(settings.companyName)}"></div>
        <div class="field"><label>Logo Text</label><input id="s_logoText" value="${escapeHtml(settings.logoText)}"><div class="hint">Shown when there is no logo image.</div></div>
        <div class="field field-wide">
          <label>Company Logo</label>
          <div class="logo-upload-row">
            <div class="logo-preview" id="logoPreview">
              ${settings.logoDataUrl ? `<img src="${settings.logoDataUrl}" alt="Company logo">` : `<span class="logo-preview-empty">No logo uploaded</span>`}
            </div>
            <div class="logo-upload-controls">
              <input type="file" id="s_logoFile" accept="image/png,image/jpeg,image/svg+xml,image/webp" style="display:none;">
              <button type="button" class="btn-line btn-sm" id="btnChooseLogo">Choose Image...</button>
              <button type="button" class="btn-danger btn-sm" id="btnRemoveLogo" ${settings.logoDataUrl ? '' : 'style="display:none;"'}>Remove Logo</button>
              <div class="hint">PNG, JPG, SVG or WEBP, ideally under 500 KB. Printed on Quotations, Sales Orders and Supplier POs.</div>
            </div>
          </div>
        </div>
        <div class="field field-wide"><label>Address</label><textarea id="s_address">${escapeHtml(settings.address)}</textarea></div>
        <div class="field"><label>Email</label><input id="s_email" value="${escapeHtml(settings.email)}"></div>
        <div class="field"><label>Telephone</label><input id="s_telephone" value="${escapeHtml(settings.telephone)}"></div>
        <div class="field"><label>Website</label><input id="s_website" value="${escapeHtml(settings.website)}"></div>
        <div class="field"><label>Tax Identification Number</label><input id="s_tin" value="${escapeHtml(settings.tin)}"></div>
        <div class="field"><label>Business tax registration</label><select id="s_taxType">${Object.keys(BUSINESS_TAX_TYPES).map(k => `<option value="${k}" ${businessTaxType(settings) === k ? 'selected' : ''}>${BUSINESS_TAX_TYPES[k].label}</option>`).join('')}</select>
          <div class="hint">Sets the TIN label on printed documents and the default VAT mode of new quotations.</div></div>
        <div class="field"><label>Authorized Signatory</label><input id="s_authorizedSignatory" value="${escapeHtml(settings.authorizedSignatory)}"></div>
        <div class="field field-wide"><label class="check-row"><input type="checkbox" id="s_showSignature" ${settings.showSignatureOnPrints !== false ? 'checked' : ''}> Show signature on printed documents</label>
          <div class="hint check-note">Untick to print without the signature image. The name and "Prepared by" line still print.</div></div>
        <div class="field field-wide">
          <label>Signature Image</label>
          <div class="logo-upload-row">
            <div class="logo-preview" id="signaturePreview">
              ${settings.signatureDataUrl ? `<img src="${settings.signatureDataUrl}" alt="Authorized signature">` : `<span class="logo-preview-empty">No signature uploaded</span>`}
            </div>
            <div class="logo-upload-controls">
              <input type="file" id="s_signatureFile" accept="image/png,image/jpeg,image/webp" style="display:none;">
              <button type="button" class="btn-line btn-sm" id="btnChooseSignature">Choose Image...</button>
              <button type="button" class="btn-danger btn-sm" id="btnRemoveSignature" ${settings.signatureDataUrl ? '' : 'style="display:none;"'}>Remove Signature</button>
              <div class="hint">A transparent PNG works best. It prints above the "${escapeHtml(settings.authorizedSignatory) || 'Authorized Signatory'}" line.</div>
            </div>
          </div>
        </div>
        <div class="field"><label>Your Name (for audit trail)</label><input id="s_userName" value="${escapeHtml(settings.userName)}"></div>
      </div>
      </div>

      <div class="settings-tab-panel" data-tab="bank">
      <p class="muted-text">Printed on Sales Orders and Proforma Invoices. Printed on Quotations only when ticked below. Never printed on Supplier POs.</p>
      <div class="form-grid">
        <div class="field field-wide"><label class="check-row"><input type="checkbox" id="s_showBankOnQuotation" ${settings.showBankOnQuotation ? 'checked' : ''}> Show bank details on Quotations</label>
          <div class="hint check-note">${(settings.bankName || settings.bankAccountNumber) ? 'Prints the details below at the bottom of each Quotation.' : 'The bank details below are empty, so nothing will print until you fill them in.'}</div></div>
        <div class="field"><label>Bank Name</label><input id="s_bankName" value="${escapeHtml(settings.bankName || '')}"></div>
        <div class="field"><label>Account Name</label><input id="s_bankAccountName" value="${escapeHtml(settings.bankAccountName || '')}"></div>
        <div class="field"><label>Account Number</label><input id="s_bankAccountNumber" value="${escapeHtml(settings.bankAccountNumber || '')}"></div>
        <div class="field"><label>SWIFT Code</label><input id="s_bankSwiftCode" value="${escapeHtml(settings.bankSwiftCode || '')}"></div>
        <div class="field field-wide"><label>Bank Address</label><textarea id="s_bankAddress">${escapeHtml(settings.bankAddress || '')}</textarea></div>
      </div>
      </div>

      <div class="settings-tab-panel" data-tab="defaults">
      <div class="form-grid">
        <div class="field"><label>Default Currency</label><select id="s_defaultCurrency"></select></div>
        <div class="field"><label>Default VAT Rate (%)</label><input type="number" id="s_defaultVatRate" value="${settings.defaultVatRate}"></div>
        <div class="field"><label>Default Payment Terms</label><input id="s_defaultPaymentTerms" value="${escapeHtml(settings.defaultPaymentTerms)}"></div>
        <div class="field"><label>Default Quotation Validity (days)</label><input type="number" id="s_defaultQuotationValidityDays" value="${settings.defaultQuotationValidityDays}"></div>
        <div class="field"><label>Default Warranty</label><input id="s_defaultWarranty" value="${escapeHtml(settings.defaultWarranty)}"></div>
        <div class="field"><label>Default Incoterms</label><input id="s_defaultIncoterms" value="${escapeHtml(settings.defaultIncoterms)}"></div>
        <div class="field field-wide"><label>Quotation Footer / Terms &amp; Conditions</label><textarea id="s_footerTerms" rows="5">${escapeHtml(settings.footerTerms)}</textarea></div>
      </div>
      </div>

      <div class="settings-tab-panel" data-tab="currencies">
      <p class="muted-text">Add each currency your suppliers quote in (3-letter code) and its rate to PHP. PHP is always 1.</p>
      ${window.desktopBMS && window.desktopBMS.fxRates ? `
      <div class="fx-box">
        <label class="check-row"><input type="checkbox" id="s_fxAutoCheck" ${settings.fxAutoCheck ? 'checked' : ''}> Every Monday, show me the market exchange rates and ask before changing mine</label>
        <div class="fx-line">Add <input type="number" id="s_fxAddPercent" min="0" max="50" step="0.1" value="${settings.fxAddPercent ?? 5}" style="width:70px;"> % on top of the market rate. A currency with its own % in the table below uses that instead.
          <button type="button" class="btn-line btn-sm" id="btnFxNow">Check rates now</button></div>
        <div class="hint">${settings.fxLastAsked ? 'Last weekly check answered: ' + escapeHtml(new Date(settings.fxLastAsked).toLocaleDateString()) + '.' : 'Not checked yet.'} It asks the first time you open the BMS each week, from Monday. Needs internet; nothing changes unless you click Update. Existing quotations and POs keep the rate they were made with.</div>
      </div>` : ''}
      <table class="data-table compact" id="currencyTable">
        <thead><tr><th style="width:140px;">Currency</th><th style="width:220px;">Rate to PHP</th><th>Own % (blank = default)</th></tr></thead>
        <tbody>
          <tr><td><b>PHP</b></td><td>1 (fixed)</td><td></td></tr>
          ${Object.entries(settings.referenceRates || {}).map(([code, rate]) => `
            <tr data-ccy-row="${escapeHtml(code)}">
              <td><input class="ccy-code" value="${escapeHtml(code)}" maxlength="6" style="width:90px; text-transform:uppercase;"></td>
              <td><input class="ccy-rate" type="number" min="0" step="0.0001" value="${rate}" style="width:130px;"><span class="row-del" data-delcurrency="${escapeHtml(code)}" title="Remove">✕</span></td>
              <td><input class="ccy-pct" type="number" min="0" max="50" step="0.1" placeholder="default" value="${(settings.fxPercentByCcy || {})[code] ?? ''}" style="width:80px;"> %</td>
            </tr>`).join('')}
        </tbody>
      </table>
      <div class="add-row-inline" style="margin-top:10px; display:flex; gap:8px; align-items:center;">
        <input type="text" id="newCcyCode" placeholder="e.g. SGD" maxlength="6" style="width:100px; text-transform:uppercase;">
        <input type="number" id="newCcyRate" placeholder="Rate to PHP" min="0" step="0.0001" style="width:130px;">
        <button type="button" class="btn-line btn-sm" id="btnAddCurrency">+ Add Currency</button>
      </div>
      </div>

      <div class="settings-tab-panel" data-tab="imports">
      <p class="muted-text">Estimated import charges on Quotations. Internal only, never shown to the customer. Counted only on lines whose cost currency is not PHP. Based on the UPS bill for HT-SO-2026-0005 (₱482.95 on about ₱8,700 of goods).</p>
      <h4 class="set-sub">Small shipments (goods within the limit)</h4>
      <div class="form-grid">
        <div class="field"><label>Duty-free limit (₱)</label><input type="number" min="0" step="1" id="s_ic_deMinimis" value="${ic.deMinimis}"><div class="hint">Goods up to this value have no duty or import VAT.</div></div>
        <div class="field"><label>Processing charge (%)</label><input type="number" min="0" step="0.01" id="s_ic_smallPct" value="${ic.smallPct}"><div class="hint">Percent of goods within the limit.</div></div>
        <div class="field"><label>Minimum processing charge (₱)</label><input type="number" min="0" step="0.01" id="s_ic_smallMin" value="${ic.smallMin}"></div>
      </div>
      <h4 class="set-sub">Fees per shipment</h4>
      <div class="form-grid">
        <div class="field"><label>Government fees (₱)</label><input type="number" min="0" step="0.01" id="s_ic_govFees" value="${ic.govFees}"><div class="hint">Stamps and legal research fund.</div></div>
        <div class="field"><label>Courier brokerage (₱)</label><input type="number" min="0" step="0.01" id="s_ic_brokerage" value="${ic.brokerage}"></div>
        <div class="field"><label>VAT on brokerage (%)</label><input type="number" min="0" step="0.01" id="s_ic_brokerageVatPct" value="${ic.brokerageVatPct}"></div>
      </div>
      <h4 class="set-sub">Above the limit</h4>
      <div class="form-grid">
        <div class="field"><label>Customs duty (%) <span class="warn-tag">Unverified estimate</span></label><input type="number" min="0" step="0.01" id="s_ic_dutyPct" value="${ic.dutyPct}"><div class="hint">A budgeting figure, not the official rate (it depends on the HS code and country). Applies to goods + freight above the limit.</div>
          <label class="check-row"><input type="checkbox" id="s_ic_dutyVerified" ${ic.dutyVerified ? 'checked' : ''}> Rate confirmed by my broker</label></div>
        <div class="field"><label>Import VAT (%)</label><input type="number" min="0" step="0.01" id="s_ic_importVatPct" value="${ic.importVatPct}"></div>
      </div>
      </div>

      <div class="settings-tab-panel" data-tab="numbering">
      <table class="data-table compact">
        <thead><tr><th>Document</th><th>Prefix</th><th>Next Number</th></tr></thead>
        <tbody>
          ${COUNTER_NAMES.map((c, i) => `
            <tr>
              <td>${c.label}</td>
              <td><input class="cnt-prefix" data-name="${c.name}" value="${escapeHtml(counters[i]?.prefix || '')}" style="width:100px;"></td>
              <td><input class="cnt-next" type="number" min="1" data-name="${c.name}" value="${counters[i]?.next || 1}" style="width:90px;"></td>
            </tr>`).join('')}
        </tbody>
      </table>
      </div>

      <div class="form-actions"><button type="submit" class="btn-amber">Save Settings</button></div>
    </form>
  `;

  document.getElementById('btnGoBackup').onclick = () => Router.navigate('/settings/backup');
  content.querySelectorAll('input,textarea,select').forEach(i => i.addEventListener('input', markDirty));

  // ---- Tabs — purely visual grouping; everything still lives in one form, one Save button ----
  content.querySelectorAll('.settings-tab-btn').forEach(btn => btn.addEventListener('click', () => {
    content.querySelectorAll('.settings-tab-btn').forEach(b => b.classList.remove('active'));
    content.querySelectorAll('.settings-tab-panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    content.querySelector(`.settings-tab-panel[data-tab="${btn.dataset.tab}"]`).classList.add('active');
  }));

  // ---- Default Currency dropdown, built from the currency table below (kept in sync live) ----
  function refreshDefaultCurrencyOptions() {
    const codes = ['PHP', ...[...content.querySelectorAll('#currencyTable [data-ccy-row]')].map(tr => tr.querySelector('.ccy-code').value.trim().toUpperCase()).filter(Boolean)];
    const sel = document.getElementById('s_defaultCurrency');
    const current = sel.value || settings.defaultCurrency;
    sel.innerHTML = codes.map(c => `<option ${c === current ? 'selected' : ''}>${c}</option>`).join('');
  }
  refreshDefaultCurrencyOptions();

  // ---- Currencies & Exchange Rates table ----
  const currencyBody = document.querySelector('#currencyTable tbody');
  function currencyRowHTML(code, rate) {
    return `<tr data-ccy-row="${escapeHtml(code)}">
      <td><input class="ccy-code" value="${escapeHtml(code)}" maxlength="6" style="width:90px; text-transform:uppercase;"></td>
      <td><input class="ccy-rate" type="number" min="0" step="0.0001" value="${rate}" style="width:130px;"><span class="row-del" data-delcurrency="1" title="Remove">✕</span></td>
      <td><input class="ccy-pct" type="number" min="0" max="50" step="0.1" placeholder="default" value="" style="width:80px;"> %</td>
    </tr>`;
  }
  currencyBody.addEventListener('click', (e) => {
    if (e.target.dataset.delcurrency) {
      e.target.closest('tr').remove();
      refreshDefaultCurrencyOptions();
      markDirty();
    }
  });
  currencyBody.addEventListener('input', (e) => {
    if (e.target.classList.contains('ccy-code')) { e.target.value = e.target.value.toUpperCase(); refreshDefaultCurrencyOptions(); }
  });
  document.getElementById('btnAddCurrency').addEventListener('click', async () => {
    const code = document.getElementById('newCcyCode').value.trim().toUpperCase();
    const rate = Number(document.getElementById('newCcyRate').value);
    if (!code) { toast('Enter a currency code, e.g. SGD.', 'err'); return; }
    if (code === 'PHP') { toast('PHP is already included by default.', 'err'); return; }
    const existing = [...currencyBody.querySelectorAll('.ccy-code')].some(i => i.value.trim().toUpperCase() === code);
    if (existing) { toast(code + ' is already in the list.', 'err'); return; }
    if (!rate || rate <= 0) { toast('Enter a valid exchange rate to PHP.', 'err'); return; }
    currencyBody.insertAdjacentHTML('beforeend', currencyRowHTML(code, rate));
    document.getElementById('newCcyCode').value = '';
    document.getElementById('newCcyRate').value = '';
    refreshDefaultCurrencyOptions();
    // A new currency is saved the moment it is added (Products, Suppliers and Quotations can use it right away),
    // so it can never be lost by leaving this page without pressing "Save Settings".
    try {
      const st = await DB.getSettings();
      st.referenceRates = Object.assign({}, st.referenceRates || {}, { [code]: rate });
      await DB.dbPut('settings', st);
      toast(`${code} added and saved (1 ${code} = ₱${rate}). You can pick it on Products and Suppliers now.`);
    } catch (err) {
      markDirty(); // could not save it now: keep the "unsaved changes" warning so it is not lost silently
      toast(`${code} was added to the list but could not be saved yet — press Save Settings.`, 'err');
    }
  });

  const btnFxNow = document.getElementById('btnFxNow');
  if (btnFxNow) btnFxNow.onclick = async () => {
    // use the % typed on screen and the rates as currently listed, without needing Save first
    const pctIn = Number(document.getElementById('s_fxAddPercent').value);
    const rates = {}, overrides = {};
    content.querySelectorAll('#currencyTable [data-ccy-row]').forEach(tr => { const c = tr.querySelector('.ccy-code').value.trim().toUpperCase(); const r = Number(tr.querySelector('.ccy-rate').value); const o = tr.querySelector('.ccy-pct').value; if (c && r > 0) { rates[c] = r; if (o !== '' && Number(o) >= 0) overrides[c] = Number(o); } });
    await FxRates.prompt({ force: true, pct: pctIn >= 0 ? pctIn : 5, overrides, rates, onApplied: (map) => { content.querySelectorAll('#currencyTable [data-ccy-row]').forEach(tr => { const c = tr.querySelector('.ccy-code').value.trim().toUpperCase(); if (map[c]) tr.querySelector('.ccy-rate').value = map[c]; }); } });
  };

  // ---- Logo upload ----
  let pendingLogoDataUrl = settings.logoDataUrl || '';
  const MAX_LOGO_BYTES = 1.5 * 1024 * 1024; // 1.5MB safety cap so backups don't bloat
  document.getElementById('btnChooseLogo').onclick = () => document.getElementById('s_logoFile').click();
  document.getElementById('s_logoFile').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > MAX_LOGO_BYTES) {
      toast('That image is too large (max 1.5 MB). Please use a smaller file.', 'err');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      pendingLogoDataUrl = ev.target.result;
      document.getElementById('logoPreview').innerHTML = `<img src="${pendingLogoDataUrl}" alt="Company logo">`;
      document.getElementById('btnRemoveLogo').style.display = '';
      markDirty();
    };
    reader.onerror = () => toast('Could not read that image file.', 'err');
    reader.readAsDataURL(file);
    e.target.value = '';
  });
  document.getElementById('btnRemoveLogo').onclick = () => {
    pendingLogoDataUrl = '';
    document.getElementById('logoPreview').innerHTML = `<span class="logo-preview-empty">No logo uploaded</span>`;
    document.getElementById('btnRemoveLogo').style.display = 'none';
    markDirty();
  };

  // ---- Signature upload (same pattern as logo upload above) ----
  let pendingSignatureDataUrl = settings.signatureDataUrl || '';
  const MAX_SIGNATURE_BYTES = 1.5 * 1024 * 1024;
  document.getElementById('btnChooseSignature').onclick = () => document.getElementById('s_signatureFile').click();
  document.getElementById('s_signatureFile').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > MAX_SIGNATURE_BYTES) {
      toast('That image is too large (max 1.5 MB). Please use a smaller file.', 'err');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      pendingSignatureDataUrl = ev.target.result;
      document.getElementById('signaturePreview').innerHTML = `<img src="${pendingSignatureDataUrl}" alt="Authorized signature">`;
      document.getElementById('btnRemoveSignature').style.display = '';
      markDirty();
    };
    reader.onerror = () => toast('Could not read that image file.', 'err');
    reader.readAsDataURL(file);
    e.target.value = '';
  });
  document.getElementById('btnRemoveSignature').onclick = () => {
    pendingSignatureDataUrl = '';
    document.getElementById('signaturePreview').innerHTML = `<span class="logo-preview-empty">No signature uploaded</span>`;
    document.getElementById('btnRemoveSignature').style.display = 'none';
    markDirty();
  };

  document.getElementById('settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const updated = Object.assign({}, settings, {
      companyName: document.getElementById('s_companyName').value,
      logoText: document.getElementById('s_logoText').value,
      logoDataUrl: pendingLogoDataUrl,
      address: document.getElementById('s_address').value,
      email: document.getElementById('s_email').value,
      telephone: document.getElementById('s_telephone').value,
      website: document.getElementById('s_website').value,
      tin: document.getElementById('s_tin').value,
      taxType: document.getElementById('s_taxType').value,
      authorizedSignatory: document.getElementById('s_authorizedSignatory').value,
      bankName: document.getElementById('s_bankName').value,
      bankAccountName: document.getElementById('s_bankAccountName').value,
      bankAccountNumber: document.getElementById('s_bankAccountNumber').value,
      bankSwiftCode: document.getElementById('s_bankSwiftCode').value,
      bankAddress: document.getElementById('s_bankAddress').value,
      signatureDataUrl: pendingSignatureDataUrl,
      showSignatureOnPrints: document.getElementById('s_showSignature').checked,
      showBankOnQuotation: document.getElementById('s_showBankOnQuotation').checked,
      userName: document.getElementById('s_userName').value,
      defaultCurrency: document.getElementById('s_defaultCurrency').value,
      defaultVatRate: Number(document.getElementById('s_defaultVatRate').value) || 12,
      fxAutoCheck: document.getElementById('s_fxAutoCheck') ? document.getElementById('s_fxAutoCheck').checked : !!settings.fxAutoCheck,
      fxAddPercent: document.getElementById('s_fxAddPercent') ? (Number(document.getElementById('s_fxAddPercent').value) >= 0 ? Number(document.getElementById('s_fxAddPercent').value) : 5) : (settings.fxAddPercent ?? 5),
      fxPercentByCcy: Object.fromEntries([...content.querySelectorAll('#currencyTable [data-ccy-row]')].map(tr => [tr.querySelector('.ccy-code').value.trim().toUpperCase(), tr.querySelector('.ccy-pct') ? tr.querySelector('.ccy-pct').value : '']).filter(([c, v]) => c && v !== '' && Number(v) >= 0).map(([c, v]) => [c, Number(v)])),
      referenceRates: Object.fromEntries(
        [...content.querySelectorAll('#currencyTable [data-ccy-row]')]
          .map(tr => [tr.querySelector('.ccy-code').value.trim().toUpperCase(), Number(tr.querySelector('.ccy-rate').value) || 0])
          .filter(([code, rate]) => code && code !== 'PHP' && rate > 0)
      ),
      defaultPaymentTerms: document.getElementById('s_defaultPaymentTerms').value,
      defaultQuotationValidityDays: Number(document.getElementById('s_defaultQuotationValidityDays').value) || 30,
      defaultWarranty: document.getElementById('s_defaultWarranty').value,
      defaultIncoterms: document.getElementById('s_defaultIncoterms').value,
      footerTerms: document.getElementById('s_footerTerms').value,
      importCharges: Object.fromEntries(['deMinimis', 'smallPct', 'smallMin', 'govFees', 'brokerage', 'brokerageVatPct', 'dutyPct', 'importVatPct']
        .map(k => { const v = Number(document.getElementById('s_ic_' + k).value); return [k, v >= 0 ? v : IMPORT_CHARGE_DEFAULTS[k]]; }).concat([['dutyVerified', document.getElementById('s_ic_dutyVerified').checked]]))
    });
    await DB.dbPut('settings', updated);
    setBusinessTax(updated);

    for (const row of content.querySelectorAll('.cnt-prefix')) {
      const name = row.dataset.name;
      const c = await DB.dbGet('counters', name);
      c.prefix = row.value;
      c.next = Number(content.querySelector(`.cnt-next[data-name="${name}"]`).value) || c.next;
      await DB.dbPut('counters', c);
    }

    toast('Settings saved.');
    clearDirty();
    if (window.applyBrandHeader) applyBrandHeader(updated);
  });
});
