/* ------------------------------------------------------------
   fxRates.js — weekly "market exchange rates" pop-up (desktop app only).
   Your rate = market rate + a percentage (default 5%, or the currency's own %).
   It asks the first time the BMS is opened each week, from Monday, and never changes a rate without a click.
   ------------------------------------------------------------ */
(function () {
  // rates of 10 and up keep 2 decimals; smaller ones (HKD, JPY...) keep 4 so the % is not lost to rounding
  const roundRate = (n) => n >= 10 ? Math.round(n * 100) / 100 : Math.round(n * 10000) / 10000;
  const fmtRate = (n) => Number(n).toFixed(Number(n) >= 10 ? 2 : 4);
  function available() { return !!(window.desktopBMS && window.desktopBMS.fxRates); }

  /* local midnight of the most recent Monday (today, if today is Monday) */
  function thisWeekMonday(now) {
    const d = new Date(now || Date.now());
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d;
  }
  function askedThisWeek(iso, now) { return !!iso && new Date(iso).getTime() >= thisWeekMonday(now).getTime(); }

  function pctFor(code, pct, overrides) { const o = overrides && overrides[code]; return (o != null && o !== '' && Number(o) >= 0) ? Number(o) : pct; }

  function buildRows(rates, market, pct, overrides) {
    const rows = [];
    for (const code of Object.keys(rates)) {
      const m = market.rates && market.rates[code];
      const p = pctFor(code, pct, overrides);
      if (!(m > 0)) { rows.push({ code, current: rates[code], pct: p, missing: true }); continue; }
      const next = roundRate(m * (1 + p / 100));
      const tol = next >= 10 ? 0.005 : 0.00005;
      rows.push({ code, current: rates[code], market: m, pct: p, next, changed: Math.abs(next - rates[code]) >= tol });
    }
    return rows;
  }

  async function prompt(opts) {
    opts = opts || {};
    if (!available()) return false;
    if (document.getElementById('fxOverlay')) return false;
    const settings = await DB.getSettings();
    const rates = opts.rates || settings.referenceRates || {};
    const pct = opts.pct != null ? opts.pct : (settings.fxAddPercent ?? 5);
    const overrides = opts.overrides || settings.fxPercentByCcy || {};
    const codes = Object.keys(rates);
    if (!codes.length) { if (opts.force && window.toast) toast('Add a currency first, then check the rates.', 'err'); return false; }
    let market;
    try { market = await window.desktopBMS.fxRates(codes); } catch (e) { market = null; }
    if (!market || !market.ok) {
      if (opts.force && window.toast) toast('Could not get the market rates — check the internet connection and try again.', 'err');
      return false; // weekly check: stay quiet and try again next time the BMS opens
    }
    const rows = buildRows(rates, market, pct, overrides);
    const changed = rows.filter(r => r.changed);
    const pctTxt = (p) => (Math.round(p * 100) / 100) + '%';

    const overlay = document.createElement('div');
    overlay.id = 'fxOverlay'; overlay.className = 'confirm-modal-overlay';
    overlay.innerHTML = `
      <div class="confirm-modal-box" style="width:620px;">
        <h3>Exchange rates — market rate ${market.date ? 'as of ' + escapeHtml(market.date) : 'today'}</h3>
        <p>Your rate = market rate + ${pctTxt(pct)}${Object.keys(overrides).length ? ' (or the own % set for a currency)' : ''}. ${changed.length ? 'Tick the ones to update; nothing changes until you press Update.' : 'All your rates already match — nothing to update this week.'}</p>
        <table class="data-table compact">
          <thead><tr><th></th><th>Currency</th><th>Your rate now</th><th>Market</th><th>+ %</th><th>New rate</th></tr></thead>
          <tbody>${rows.map(r => r.missing
            ? `<tr><td></td><td><b>${escapeHtml(r.code)}</b></td><td>${fmtRate(r.current)}</td><td colspan="3" class="muted-text">no market rate available — keep typing this one yourself</td></tr>`
            : `<tr><td><input type="checkbox" class="fx-pick" data-code="${escapeHtml(r.code)}" data-rate="${r.next}" ${r.changed ? 'checked' : 'disabled'}></td><td><b>${escapeHtml(r.code)}</b></td><td>${fmtRate(r.current)}</td><td>${fmtRate(r.market)}</td><td>${pctTxt(r.pct)}</td><td><b>${fmtRate(r.next)}</b>${r.changed ? '' : ' <span class="muted-text">(same)</span>'}</td></tr>`).join('')}</tbody>
        </table>
        <div class="confirm-modal-actions" style="margin-top:16px;">
          <button class="btn-line" id="fxNotNow">${changed.length ? 'Not now' : 'OK'}</button>
          ${changed.length ? `<button class="btn-amber" id="fxApply">Update selected rates</button>` : ''}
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
    const ap = overlay.querySelector('#fxApply'); if (ap) ap.onclick = () => done(true);
    return true;
  }

  /* called a few seconds after the BMS opens */
  async function maybePrompt(tries) {
    tries = tries || 0;
    try {
      if (!available()) return;
      const s = await DB.getSettings();
      if (!s.fxAutoCheck) return;
      if (askedThisWeek(s.fxLastAsked)) return;
      if (document.querySelector('.confirm-modal-overlay')) { if (tries < 4) setTimeout(() => maybePrompt(tries + 1), 20000); return; }
      await prompt({});
    } catch (e) { /* never get in the way of using the BMS */ }
  }

  window.FxRates = { prompt, maybePrompt, buildRows, thisWeekMonday, askedThisWeek };
})();
