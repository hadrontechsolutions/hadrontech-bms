/* ------------------------------------------------------------
   fxRates.js — weekly "today's exchange rates" pop-up (desktop app only).
   It never changes a rate by itself: it shows market rate + your add-on and you choose what to apply.
   ------------------------------------------------------------ */
(function () {
  const r2 = (n) => Math.round(n * 100) / 100;
  function available() { return !!(window.desktopBMS && window.desktopBMS.fxRates); }
  function daysSince(iso) { return iso ? (Date.now() - new Date(iso).getTime()) / 86400000 : Infinity; }

  /* rows to show: one per currency in the list, with the market rate from the lookup */
  function buildRows(rates, market, add) {
    const rows = [];
    for (const code of Object.keys(rates)) {
      const m = market.rates && market.rates[code];
      if (!(m > 0)) { rows.push({ code, current: rates[code], missing: true }); continue; }
      const next = r2(m + add);
      rows.push({ code, current: rates[code], market: m, next, changed: Math.abs(next - rates[code]) >= 0.005 });
    }
    return rows;
  }

  async function prompt(opts) {
    opts = opts || {};
    if (!available()) return false;
    if (document.getElementById('fxOverlay')) return false;
    const settings = await DB.getSettings();
    const rates = opts.rates || settings.referenceRates || {};
    const add = opts.add != null ? opts.add : (settings.fxAddPHP ?? 3);
    const codes = Object.keys(rates);
    if (!codes.length) { if (opts.force && window.toast) toast('Add a currency first, then check the rates.', 'err'); return false; }
    let market;
    try { market = await window.desktopBMS.fxRates(codes); } catch (e) { market = null; }
    if (!market || !market.ok) {
      if (opts.force && window.toast) toast('Could not get the market rates — check the internet connection and try again.', 'err');
      return false; // weekly check: stay quiet and try again next time the BMS opens
    }
    const rows = buildRows(rates, market, add);
    const changed = rows.filter(r => r.changed);
    if (!changed.length && !opts.force) { settings.fxLastAsked = new Date().toISOString(); await DB.dbPut('settings', settings); return false; }

    const overlay = document.createElement('div');
    overlay.id = 'fxOverlay'; overlay.className = 'confirm-modal-overlay';
    const fmt = (n) => Number(n).toFixed(2);
    overlay.innerHTML = `
      <div class="confirm-modal-box" style="width:560px;">
        <h3>Exchange rates — market rate ${market.date ? 'as of ' + escapeHtml(market.date) : 'today'}</h3>
        <p>Your rate = market rate + ₱${fmt(add)}. Tick the ones to update; nothing changes until you press Update.</p>
        <table class="data-table compact">
          <thead><tr><th></th><th>Currency</th><th>Your rate now</th><th>Market</th><th>New rate (+₱${fmt(add)})</th></tr></thead>
          <tbody>${rows.map(r => r.missing
            ? `<tr><td></td><td><b>${escapeHtml(r.code)}</b></td><td>${fmt(r.current)}</td><td colspan="2" class="muted-text">no market rate available — keep typing this one yourself</td></tr>`
            : `<tr><td><input type="checkbox" class="fx-pick" data-code="${escapeHtml(r.code)}" data-rate="${r.next}" ${r.changed ? 'checked' : 'disabled'}></td><td><b>${escapeHtml(r.code)}</b></td><td>${fmt(r.current)}</td><td>${fmt(r.market)}</td><td><b>${fmt(r.next)}</b>${r.changed ? '' : ' <span class="muted-text">(same)</span>'}</td></tr>`).join('')}</tbody>
        </table>
        <div class="confirm-modal-actions" style="margin-top:16px;">
          <button class="btn-line" id="fxNotNow">Not now</button>
          <button class="btn-amber" id="fxApply" ${changed.length ? '' : 'disabled'}>Update selected rates</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const done = async (apply) => {
      const st = await DB.getSettings();
      if (apply) {
        const picks = [...overlay.querySelectorAll('.fx-pick:checked')];
        st.referenceRates = Object.assign({}, st.referenceRates || {});
        const applied = {};
        picks.forEach(i => { st.referenceRates[i.dataset.code] = Number(i.dataset.rate); applied[i.dataset.code] = Number(i.dataset.rate); });
        if (opts.onApplied) opts.onApplied(applied);
        if (window.toast) toast(picks.length ? `Updated ${picks.length} exchange rate${picks.length === 1 ? '' : 's'}.` : 'No rates were ticked, so nothing changed.');
      }
      if (!opts.force || apply) st.fxLastAsked = new Date().toISOString();
      await DB.dbPut('settings', st);
      overlay.remove();
    };
    overlay.querySelector('#fxNotNow').onclick = () => done(false);
    overlay.querySelector('#fxApply').onclick = () => done(true);
    return true;
  }

  /* called a few seconds after the BMS opens */
  async function maybePrompt(tries) {
    tries = tries || 0;
    try {
      if (!available()) return;
      const s = await DB.getSettings();
      if (!s.fxAutoCheck) return;
      if (daysSince(s.fxLastAsked) < 7) return;
      if (document.querySelector('.confirm-modal-overlay')) { if (tries < 4) setTimeout(() => maybePrompt(tries + 1), 20000); return; }
      await prompt({});
    } catch (e) { /* never get in the way of using the BMS */ }
  }

  window.FxRates = { prompt, maybePrompt, buildRows };
})();
