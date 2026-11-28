// Token Radar's dashboard (radar-3). It reads window.RADAR (written beside dashboard/ by main.ts)
// and renders the ranked board, a filterable table, a per-protocol detail drawer with the fitted
// model's own inputs and the protocol's farm plan, plus the live-token and set-aside views. No
// network: every byte it shows is in data.js. The page recomputes each row from the fitted
// coefficients and checks the number board.json carries, so the page's code and the board's data
// are visibly the same arithmetic. Hash links share a view: #detail=<slug>, #tab=live, #cat=<category>.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('app');
  var fit = DATA.fit;
  var state = { q: '', category: 'all', chain: 'all', tab: 'board', sort: 'implied', dir: -1, selected: null };

  var usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd0.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) {
    return n === null || n === undefined || !isFinite(n) ? 'n/a' : n.toFixed(2) + 'x';
  }
  function fmtProb(n) {
    return n === null || n === undefined || !isFinite(n) ? 'n/a' : (n * 100).toFixed(1) + '%';
  }
  function fmtSignedUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n < 0 ? '-' : '') + fmtUsd(Math.abs(n));
  }
  function fmtNetPerHour(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n < 0 ? '-' : '+') + '$' + Math.abs(n).toFixed(2) + '/h';
  }
  function bandCounts() {
    var bands = { FARM: 0, THIN: 0, SKIP: 0 };
    DATA.rows.forEach(function (r) { bands[r.farm_band]++; });
    return bands;
  }
  // The fitted model, in one function: value-if-token is a power curve in TVL fitted on the
  // comparable live tokens, times the odds the protocol ever issues one. The page checks it
  // against the row's own implied value.
  function valueIfOf(row) {
    var v = fit.value;
    return Math.pow(10, v.alpha + v.beta * row.log_tvl + v.coef_log_chains * row.log_chains + v.coef_log_age * row.log_age);
  }
  function pTokenOf(row) {
    var t = fit.token;
    var logit = t.beta[0];
    t.kept_features.forEach(function (f, i) {
      var raw = f === 'logAge' ? row.log_age : f === 'logTvl' ? row.log_tvl : f === 'logChains' ? row.log_chains : f === 'growth' ? Math.min(100, Math.max(-50, row.change_7d || 0)) / 100 : 0;
      var s = t.feat_stats[i];
      logit += t.beta[1 + i] * (raw - s.m) / s.sd;
    });
    return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, logit))));
  }
  function impliedOf(row) {
    // Mirror the model's pricing exactly: P(token) is rounded to 4 decimals before it multiplies.
    var pToken = Math.round(pTokenOf(row) * 1e4) / 1e4;
    return Math.max(1, Math.round(valueIfOf(row) * pToken));
  }

  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else node.setAttribute(k, attrs[k]);
      }
    }
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }
  function parseHash() {
    state.selected = null;
    state.tab = 'board';
    state.category = 'all';
    state.q = '';
    var h = window.location.hash.replace(/^#/, '');
    var parts = h ? h.split('&') : [];
    for (var i = 0; i < parts.length; i++) {
      var kv = parts[i].split('=');
      var k = decodeURIComponent(kv[0] || '');
      var v = decodeURIComponent(kv[1] || '');
      if (k === 'detail') state.selected = v || null;
      else if (k === 'tab' && (v === 'board' || v === 'live' || v === 'excluded')) state.tab = v;
      else if (k === 'cat') state.category = v || 'all';
      else if (k === 'q') state.q = v || '';
    }
  }
  function setHash() {
    var bits = [];
    if (state.selected) bits.push('detail=' + encodeURIComponent(state.selected));
    if (state.tab !== 'board') bits.push('tab=' + encodeURIComponent(state.tab));
    if (state.category !== 'all') bits.push('cat=' + encodeURIComponent(state.category));
    if (state.q) bits.push('q=' + encodeURIComponent(state.q));
    var h = bits.length ? '#' + bits.join('&') : '';
    if (window.location.hash !== h) {
      if (h) history.replaceState(null, '', h);
      else window.location.hash = '';
    }
  }

  function categories() {
    var seen = {};
    DATA.rows.forEach(function (r) { if (r.category) seen[r.category] = true; });
    return Object.keys(seen).sort();
  }
  function chains() {
    var seen = {};
    DATA.rows.forEach(function (r) { r.chains.forEach(function (c) { seen[c] = true; }); });
    return Object.keys(seen).sort();
  }

  function boardRows() {
    var rows = DATA.rows.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (state.q) {
        var q = state.q.toLowerCase();
        if ((r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) < 0) return false;
      }
      return true;
    });
    var key = state.sort;
    rows.sort(function (a, b) {
      var d = 0;
      if (key === 'implied') d = a.implied_value_usd - b.implied_value_usd;
      else if (key === 'tvl') d = a.tvl_usd - b.tvl_usd;
      else if (key === 'growth') d = (a.change_7d || 0) - (b.change_7d || 0);
      else if (key === 'age') d = (a.age_days || 0) - (b.age_days || 0);
      else if (key === 'ptoken') d = a.p_token - b.p_token;
      else if (key === 'net') d = a.farm_net_per_hour - b.farm_net_per_hour;
      else if (key === 'name') d = a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
      if (d === 0) d = a.slug < b.slug ? -1 : 1;
      return d * state.dir;
    });
    return rows;
  }

  function sortTh(label, key, cls) {
    var th = el('th', { class: cls || '' }, label + (state.sort === key ? (state.dir === -1 ? ' ▼' : ' ▲') : ''));
    th.addEventListener('click', function () {
      if (state.sort === key) state.dir = -state.dir;
      else { state.sort = key; state.dir = key === 'name' ? 1 : -1; }
      render();
    });
    return th;
  }

  function renderTable() {
    var wrap = el('div');
    if (state.tab === 'board') {
      var rows = boardRows();
      var maxImplied = DATA.rows.length ? DATA.rows[0].implied_value_usd : 1;
      var table = el('table');
      var thead = el('thead');
      var hr = el('tr');
      hr.appendChild(sortTh('#', 'implied', 'num'));
      hr.appendChild(sortTh('Protocol', 'name'));
      hr.appendChild(el('th', null, 'Chains'));
      hr.appendChild(sortTh('TVL', 'tvl', 'num'));
      hr.appendChild(sortTh('7d', 'growth', 'num'));
      hr.appendChild(sortTh('Age', 'age', 'num'));
      hr.appendChild(sortTh('P(token)', 'ptoken', 'num'));
      hr.appendChild(sortTh('Value if token', 'implied', 'num'));
      hr.appendChild(sortTh('Implied value', 'implied', 'num'));
      hr.appendChild(sortTh('Farm verdict', 'net', 'num'));
      thead.appendChild(hr);
      table.appendChild(thead);
      var tbody = el('tbody');
      rows.forEach(function (r) {
        var tr = el('tr');
        if (state.selected === r.slug) tr.className = 'sel';
        tr.appendChild(el('td', { class: 'num rank' }, String(r.rank)));
        var nameTd = el('td');
        nameTd.appendChild(el('span', { class: 'name' }, r.name));
        nameTd.appendChild(el('span', { class: 'sub' }, r.slug + (r.category ? ' · ' + r.category : '')));
        tr.appendChild(nameTd);
        tr.appendChild(el('td', null, r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '')));
        tr.appendChild(el('td', { class: 'num' }, fmtUsd(r.tvl_usd)));
        var g = el('td', { class: 'num ' + ((r.change_7d || 0) >= 0 ? 'up' : 'down') }, fmtPct(r.change_7d));
        tr.appendChild(g);
        tr.appendChild(el('td', { class: 'num' }, fmtAge(r.age_days)));
        tr.appendChild(el('td', { class: 'num' }, fmtProb(r.p_token)));
        tr.appendChild(el('td', { class: 'num' }, fmtUsd(r.value_if_token_usd)));
        var vTd = el('td', { class: 'num' });
        vTd.appendChild(el('div', { class: 'val' }, fmtUsd(r.implied_value_usd)));
        vTd.appendChild(el('div', { class: 'range' }, fmtUsd(r.interval_low_usd) + ' – ' + fmtUsd(r.interval_high_usd)));
        var bar = el('div', { class: 'bar' });
        bar.appendChild(el('i'));
        bar.firstChild.style.width = Math.max(2, Math.round((r.implied_value_usd / maxImplied) * 100)) + '%';
        vTd.appendChild(bar);
        tr.appendChild(vTd);
        var fTd = el('td', { class: 'num' });
        fTd.appendChild(el('span', { class: 'band band-' + r.farm_band.toLowerCase() }, r.farm_band));
        fTd.appendChild(el('div', { class: 'range' }, fmtNetPerHour(r.farm_net_per_hour)));
        tr.appendChild(fTd);
        tr.addEventListener('click', function () { state.selected = r.slug; setHash(); render(); });
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      if (!rows.length) wrap.appendChild(el('div', { class: 'empty' }, 'No protocols match this filter.'));
      else wrap.appendChild(table);
      var count = el('div', { class: 'count' }, rows.length + ' of ' + DATA.rows.length + ' rows');
      wrap.appendChild(count);
    } else if (state.tab === 'live') {
      var live = DATA.live.slice().sort(function (a, b) { return (b.mcap_usd || 0) - (a.mcap_usd || 0); });
      var lt = el('table');
      var lh = el('thead');
      var lr = el('tr');
      ['Protocol', 'Category', 'Chains', 'TVL', 'Market cap', 'Mcap / TVL', '7d'].forEach(function (h, i) {
        lr.appendChild(el('th', { class: i >= 3 ? 'num' : '' }, h));
      });
      lh.appendChild(lr);
      lt.appendChild(lh);
      var lb = el('tbody');
      live.forEach(function (p) {
        var tr = el('tr');
        tr.appendChild(el('td', null, p.name));
        tr.appendChild(el('td', null, p.category || '—'));
        tr.appendChild(el('td', null, p.chains.slice(0, 3).join(', ')));
        tr.appendChild(el('td', { class: 'num' }, fmtUsd(p.tvl_usd)));
        tr.appendChild(el('td', { class: 'num' }, fmtUsd(p.mcap_usd)));
        tr.appendChild(el('td', { class: 'num' }, p.mcap_usd && p.tvl_usd ? (p.mcap_usd / p.tvl_usd).toFixed(2) + 'x' : 'n/a'));
        tr.appendChild(el('td', { class: 'num ' + ((p.change_7d || 0) >= 0 ? 'up' : 'down') }, fmtPct(p.change_7d)));
        lb.appendChild(tr);
      });
      lt.appendChild(lb);
      wrap.appendChild(lt);
      wrap.appendChild(el('p', { class: 'meta' }, 'These tokens already trade, so the board shows the market\u2019s own value for them — never a model\u2019s. Their market-cap-per-TVL is what the fitted curve is priced from.'));
    } else {
      var ex = DATA.excluded;
      var et = el('table');
      var eh = el('thead');
      var er = el('tr');
      ['Protocol', 'Category', 'TVL', 'Why it is set aside'].forEach(function (h, i) {
        er.appendChild(el('th', { class: i === 2 ? 'num' : '' }, h));
      });
      eh.appendChild(er);
      et.appendChild(eh);
      var eb = el('tbody');
      ex.forEach(function (p) {
        var tr = el('tr');
        tr.appendChild(el('td', null, p.name));
        tr.appendChild(el('td', null, p.category || '—'));
        tr.appendChild(el('td', { class: 'num' }, fmtUsd(p.tvl_usd)));
        tr.appendChild(el('td', null, p.reason));
        eb.appendChild(tr);
      });
      et.appendChild(eb);
      wrap.appendChild(et);
      wrap.appendChild(el('p', { class: 'meta' }, ex.length + ' pre-token protocols are set aside: a wrapped, staked or bridged product of a token that already trades is not a token that does not exist yet.'));
    }
    return wrap;
  }

  function splitStep(s) {
    var ci = s.lastIndexOf(' Cost: ');
    var ti = s.lastIndexOf(' Time: ');
    if (ci < 0 || ti < 0 || ti < ci) return { text: s, cost: '' };
    var text = s.slice(0, ci);
    var cost = s.slice(ci + 7, ti);
    var time = s.slice(ti + 7).replace(/\.$/, '');
    return { text: text, cost: 'Cost: ' + cost + ' · Time: ' + time };
  }

  function renderDrawer() {
    if (!state.selected) return null;
    var row = null;
    DATA.rows.forEach(function (r) { if (r.slug === state.selected) row = r; });
    if (!row) return null;
    var v = fit.value;
    var t = fit.token;
    var d = el('div', { class: 'drawer' });
    var close = el('button', { class: 'close', 'aria-label': 'Close' }, '✕');
    close.addEventListener('click', function () { state.selected = null; setHash(); render(); });
    d.appendChild(close);
    d.appendChild(el('h2', null, row.name));
    d.appendChild(el('p', { class: 'meta' }, 'Rank #' + row.rank + ' · ' + row.slug + (row.category ? ' · ' + row.category : '') + ' · ' + row.chains.join(', ')));
    var kv = el('div', { class: 'kv' });
    var cells = [
      ['Implied value', fmtUsd(row.implied_value_usd)],
      ['Value if it issues one', fmtUsd(row.value_if_token_usd)],
      ['P(token)', fmtProb(row.p_token)],
      ['Implied range (P10–P90)', fmtUsd(row.interval_low_usd) + ' – ' + fmtUsd(row.interval_high_usd)],
      ['TVL', fmtUsd(row.tvl_usd)],
      ['7-day TVL', fmtPct(row.change_7d)],
      ['Tracked since', row.listed_at ? row.listed_at + ' (' + fmtAge(row.age_days) + ')' : 'unknown'],
      ['Token', 'records no token'],
    ];
    cells.forEach(function (c) {
      var cell = el('div');
      cell.appendChild(el('span', null, c[0]));
      cell.appendChild(el('b', null, c[1]));
      kv.appendChild(cell);
    });
    d.appendChild(kv);
    var recomputed = impliedOf(row);
    var box = el('div', { class: 'modelbox' });
    box.appendChild(el('div', null, 'value if token  10^(' + v.alpha.toFixed(4) + ' + ' + v.beta.toFixed(4) + '×log10(TVL) ' + (v.coef_log_chains ? (v.coef_log_chains >= 0 ? '+ ' : '− ') + Math.abs(v.coef_log_chains).toFixed(4) + '×log10(chains) ' : '') + (v.coef_log_age ? (v.coef_log_age >= 0 ? '+ ' : '− ') + Math.abs(v.coef_log_age).toFixed(4) + '×log10(age)' : '') + ')  =  ' + fmtUsd(row.value_if_token_usd)));
    var logitParts = [t.intercept.toFixed(3)];
    t.kept_features.forEach(function (f, i) {
      var c = t.beta[1 + i];
      logitParts.push((c >= 0 ? '+ ' : '− ') + Math.abs(c).toFixed(3) + '×z(' + (f === 'logAge' ? 'log age' : f === 'logTvl' ? 'log TVL' : f === 'logChains' ? 'log chains' : f === 'growth' ? '7d growth' : 'category share') + ')');
    });
    box.appendChild(el('div', null, 'P(token)  1/(1+e^−(' + logitParts.join(' ') + '))  =  ' + fmtProb(row.p_token)));
    box.appendChild(el('div', null, 'range  value-curve P10–P90  ' + fmtUsd(row.interval_low_usd) + ' – ' + fmtUsd(row.interval_high_usd)));
    var res = el('div', { class: 'res' }, '= implied value  ' + fmtUsd(row.implied_value_usd) + (recomputed === row.implied_value_usd ? '  ✓ recomputed in this page' : ''));
    box.appendChild(res);
    d.appendChild(box);
    var fm = DATA.farm_model;
    var nvp = el('p', { class: 'netverdict' });
    nvp.appendChild(el('span', { class: 'band band-' + row.farm_band.toLowerCase() }, row.farm_band));
    nvp.appendChild(document.createTextNode(' net ' + fmtSignedUsd(row.farm_net_usd) + ' ≈ ' + fmtNetPerHour(row.farm_net_per_hour) + ' — one wallet\u2019s expected capture is ' + fmtUsd(row.farm_capture_usd) + ' (the launch sets aside ' + (fm.pool_share * 100) + '% of implied value for early users, split across ' + fm.qualifying_wallets.toLocaleString('en-US') + ' qualifying wallets), minus the plan\u2019s gas; the $' + row.farm_capital + ' of capital is not a cost, it comes back on unwind. The assumptions are stated under \u201cFarm verdicts\u201d in the method below.'));
    d.appendChild(nvp);
    d.appendChild(el('h3', null, 'Farm plan — six steps'));
    var ol = el('ol', { class: 'steps' });
    var steps = row.farm_steps || [];
    steps.forEach(function (s) {
      var p = splitStep(s);
      var li = el('li', null, p.text);
      if (p.cost) li.appendChild(el('span', { class: 'cost' }, p.cost));
      ol.appendChild(li);
    });
    d.appendChild(ol);
    var verdict = el('p', { class: 'verdict' }, 'Farm cost ≈ $' + row.farm_gas_usd.toFixed(2) + ' of gas over ~' + row.farm_minutes + ' active minutes ≈ $' + row.farm_usd_per_hour.toFixed(2) + '/hour · capital $' + row.farm_capital + ' (returned when you unwind).');
    d.appendChild(verdict);
    d.appendChild(el('p', { class: 'meta' }, 'A plan is a starting point, not a promise: a protocol may never issue a token, and farming costs gas whether or not one comes.'));
    return d;
  }

  function trialTable(trials, looLabel) {
    var t = el('table');
    var th = el('thead');
    var tr = el('tr');
    ['Round', 'Term tried', looLabel, 'Walk-forward', 'Kept?'].forEach(function (h, i) { tr.appendChild(el('th', { class: i > 0 ? 'num' : '' }, h)); });
    th.appendChild(tr);
    t.appendChild(th);
    var tb = el('tbody');
    trials.forEach(function (x) {
      var r = el('tr');
      r.appendChild(el('td', { class: 'num' }, String(x.round)));
      r.appendChild(el('td', null, x.term + ' — ' + x.reason));
      r.appendChild(el('td', { class: 'num' }, (looLabel.indexOf('Brier') >= 0 ? x.loo_or_cv.toFixed(4) : '×' + x.loo_or_cv.toFixed(2))));
      r.appendChild(el('td', { class: 'num' }, (looLabel.indexOf('Brier') >= 0 ? x.walk_forward.toFixed(4) : '×' + x.walk_forward.toFixed(2))));
      r.appendChild(el('td', { class: 'num' }, x.kept ? '✓ kept' : '✗ dropped'));
      tb.appendChild(r);
    });
    t.appendChild(tb);
    return t;
  }

  function renderModel() {
    var v = fit.value;
    var t = fit.token;
    var sec = el('section', { class: 'model', id: 'method' });
    sec.appendChild(el('h3', null, 'How the value is priced — model radar-3'));
    var p1 = el('p', null, 'A protocol\u2019s implied value is what its token would be worth if the market priced it the way it prices the live tokens — fitted, not hand-set — times the odds it ever issues one. The value curve is an OLS fit in log space over the ' + v.n_live + ' comparable live tokens (live, not a wrapped product, not a versioned pool); the odds come from a logistic fit over ' + t.n_peers + ' comparable peers. Every candidate term was kept or dropped on two blind tests — leave-one-out and walk-forward — and only terms that improve both survive:');
    sec.appendChild(p1);
    var formula = el('p', null, '');
    formula.appendChild(el('code', null, 'implied = value-if-token × P(token)'));
    sec.appendChild(formula);
    var f2 = el('p', null, '');
    f2.appendChild(el('code', null, 'value-if-token = 10^(' + v.alpha.toFixed(4) + ' + ' + v.beta.toFixed(4) + '×log10(TVL)' + (v.coef_log_chains ? ' − ' + Math.abs(v.coef_log_chains).toFixed(4) + '×log10(chains)' : '') + (v.coef_log_age ? ' − ' + Math.abs(v.coef_log_age).toFixed(4) + '×log10(age)' : '') + ')'));
    sec.appendChild(f2);
    var f3 = el('p', null, '');
    var logitCode = [t.intercept.toFixed(3)];
    t.kept_features.forEach(function (f, i) {
      var c = t.beta[1 + i];
      logitCode.push((c >= 0 ? '+ ' : '− ') + Math.abs(c).toFixed(3) + '×z(' + (f === 'logAge' ? 'log age' : f === 'logTvl' ? 'log TVL' : f === 'logChains' ? 'log chains' : f === 'growth' ? '7d growth' : 'category share') + ')');
    });
    f3.appendChild(el('code', null, 'P(token) = 1 / (1 + e^−(' + logitCode.join(' ') + '))'));
    sec.appendChild(f3);

    sec.appendChild(el('h3', null, 'Validation — the value curve'));
    var vt = el('table');
    var vth = el('thead');
    var vtr = el('tr');
    ['Check', 'This model', 'Flat multiple', 'radar-2'].forEach(function (h, i) { vtr.appendChild(el('th', { class: i > 0 ? 'num' : '' }, h)); });
    vth.appendChild(vtr);
    vt.appendChild(vth);
    var vtb = el('tbody');
    [
      ['Leave-one-out typical error', '×' + v.loo.toFixed(2), '×' + v.loo_flat.toFixed(2), '×' + v.loo_prev.toFixed(2)],
      ['Walk-forward typical error', '×' + v.walk_forward.toFixed(2), '×' + v.walk_forward_flat.toFixed(2), '×' + v.walk_forward_prev.toFixed(2)],
    ].forEach(function (r) {
      var tr = el('tr');
      r.forEach(function (c, i) { tr.appendChild(el('td', { class: i > 0 ? 'num' : '' }, c)); });
      vtb.appendChild(tr);
    });
    vt.appendChild(vtb);
    sec.appendChild(vt);
    sec.appendChild(el('p', null, 'Slope β = ' + v.beta.toFixed(4) + ' (200× bootstrap: ' + v.bootstrap_beta_mean.toFixed(4) + ' ± ' + v.bootstrap_beta_sd.toFixed(4) + ', P5 ' + v.bootstrap_beta_p5.toFixed(4) + ', P95 ' + v.bootstrap_beta_p95.toFixed(4) + '); intercept α = ' + v.alpha.toFixed(4) + ' (bootstrap ' + v.bootstrap_alpha_mean.toFixed(4) + ' ± ' + v.bootstrap_alpha_sd.toFixed(4) + '). Intervals from leave-one-out residuals: ' + (v.calib_p25_p75 * 100).toFixed(1) + '% of held-out market caps fall inside the printed P25–P75 (nominal 50%), ' + (v.calib_p10_p90 * 100).toFixed(1) + '% inside P10–P90 (nominal 80%), ' + (v.calib_within_x3 * 100).toFixed(1) + '% within ×3 of the point estimate.'));
    sec.appendChild(el('h3', null, 'Validation — P(token)'));
    var tt = el('table');
    var tth = el('thead');
    var ttr = el('tr');
    ['Check', 'This model', 'Constant baseline'].forEach(function (h, i) { ttr.appendChild(el('th', { class: i > 0 ? 'num' : '' }, h)); });
    tth.appendChild(ttr);
    tt.appendChild(tth);
    var ttb = el('tbody');
    [
      ['10-fold CV Brier score', t.cv_brier.toFixed(4), t.cv_baseline.toFixed(4)],
      ['Walk-forward Brier score', t.walk_forward_brier.toFixed(4), t.walk_forward_baseline.toFixed(4)],
      ['Accuracy at 0.5', (t.accuracy_at_half * 100).toFixed(1) + '%', '—'],
    ].forEach(function (r) {
      var tr = el('tr');
      r.forEach(function (c, i) { tr.appendChild(el('td', { class: i > 0 ? 'num' : '' }, c)); });
      ttb.appendChild(tr);
    });
    tt.appendChild(ttb);
    sec.appendChild(tt);

    sec.appendChild(el('h3', null, 'Terms tried — kept only when both blind tests improve'));
    sec.appendChild(el('p', null, 'Value curve trials (typical error, lower is better):'));
    sec.appendChild(trialTable(v.trials, 'Leave-one-out'));
    sec.appendChild(el('p', null, 'P(token) trials (Brier score, lower is better):'));
    sec.appendChild(trialTable(t.trials, 'CV Brier'));

    sec.appendChild(el('h3', null, 'Farm verdicts — net of cost, under stated assumptions'));
    var fm2 = DATA.farm_model;
    var bc = bandCounts();
    sec.appendChild(el('p', null, 'Every row carries a verdict on its farm, priced from the row\u2019s own numbers — never a hand-set label. The launch is assumed to set aside ' + (fm2.pool_share * 100) + '% of its implied value for early users, split across ' + fm2.qualifying_wallets.toLocaleString('en-US') + ' qualifying wallets, so one wallet\u2019s expected capture is implied value \u00d7 ' + (fm2.pool_share * 100) + '% \u00f7 ' + fm2.qualifying_wallets.toLocaleString('en-US') + '. The net is that capture minus the plan\u2019s gas, from the same cost model that prices the six steps; the capital is not subtracted, it comes back when the farm unwinds. Spread over the plan\u2019s active minutes: at or above $' + fm2.farm_min_per_hour + '/h the verdict is FARM, from $' + fm2.thin_min_per_hour + '/h up it is THIN, below that SKIP. On this snapshot the board reads ' + bc.FARM + ' FARM, ' + bc.THIN + ' THIN and ' + bc.SKIP + ' SKIP. The verdict moves with the assumptions — halve the qualifying wallets and every capture doubles — so the assumptions are printed here rather than buried, and the board\u2019s last column shows the net $/h each row earns under them.'));
    sec.appendChild(el('p', null, 'The accounting closes: the snapshot holds ' + DATA.total_size + ' protocols, and every one is on this page — ' + DATA.board_size + ' ranked on the board, ' + DATA.live_total + ' already trading (the ' + DATA.live_size + ' biggest are listed under Already trading), and ' + DATA.excluded_size + ' set aside with their reasons under Set aside. ' + DATA.board_size + ' + ' + DATA.live_total + ' + ' + DATA.excluded_size + ' = ' + DATA.total_size + '.'));

    sec.appendChild(el('h3', null, 'Category reference — every category, not a price'));
    sec.appendChild(el('p', null, 'Median market-cap-per-TVL among the comparable live tokens in each category, for reference only. Nothing here prices a row: the fitted curve does. Global median ' + DATA.global_multiple.toFixed(2) + 'x across ' + DATA.multiples.reduce(function (n, m) { return n + m.live_count; }, 0) + ' live protocols.'));
    var ct = el('table');
    var cth = el('thead');
    var ctr = el('tr');
    ['Category', 'Live names', 'Median mcap / TVL'].forEach(function (h, i) { ctr.appendChild(el('th', { class: i > 0 ? 'num' : '' }, h)); });
    cth.appendChild(ctr);
    ct.appendChild(cth);
    var ctb = el('tbody');
    DATA.multiples.forEach(function (m) {
      var r = el('tr');
      r.appendChild(el('td', null, m.category || '(no category)'));
      r.appendChild(el('td', { class: 'num' }, String(m.live_count)));
      r.appendChild(el('td', { class: 'num' }, m.multiple.toFixed(2) + 'x'));
      ctb.appendChild(r);
    });
    ct.appendChild(ctb);
    sec.appendChild(ct);
    sec.appendChild(el('p', { class: 'meta' }, 'No name is special-cased: the same fitted function scores every row. “Records no token” means the snapshot carries no token for it — never that it has none.'));
    return sec;
  }

  function render() {
    app.setAttribute('aria-busy', 'false');
    app.textContent = '';
    var head = el('header');
    head.appendChild(el('h1', { html: 'Token Radar <span class="gold">— the launches that have not happened yet</span>' }));
    head.appendChild(el('p', { class: 'lede' }, 'Every protocol in the snapshot that records no token, ranked by what its launch would be worth if the market priced it like the live tokens — fitted, not hand-set — times the odds it ever issues one, with the steps to farm each one.'));
    head.appendChild(el('p', { class: 'meta' }, 'Snapshot ' + DATA.as_of + ' · ' + DATA.source + ' · floor $' + DATA.floor_usd.toLocaleString('en-US')));
    app.appendChild(head);

    var stats = el('div', { class: 'stats' });
    var top = DATA.rows.length ? DATA.rows[0] : null;
    [
      [String(DATA.watchlist_size), 'protocols on the watchlist'],
      [String(DATA.board_size), 'rows on the board (' + DATA.early_size + ' found below the floor)'],
      [fit.value.beta.toFixed(2), 'fitted slope: mcap scales as TVL^β'],
      [top ? fmtUsd(top.implied_value_usd) : '—', 'top implied value' + (top ? ' — ' + top.name : '')],
    ].forEach(function (s) {
      var d = el('div', { class: 'stat' });
      d.appendChild(el('b', null, s[0]));
      d.appendChild(el('span', null, s[1]));
      stats.appendChild(d);
    });
    app.appendChild(stats);

    var strip = el('div', { class: 'strip' });
    var bands = bandCounts();
    strip.appendChild(el('span', { class: 'strip-label' }, 'Checked, not claimed'));
    strip.appendChild(el('span', null, 'Value curve LOO ×' + fit.value.loo.toFixed(2) + ' · walk-forward ×' + fit.value.walk_forward.toFixed(2) + ' (flat multiple ×' + fit.value.loo_flat.toFixed(2) + ' / ×' + fit.value.walk_forward_flat.toFixed(2) + ')'));
    strip.appendChild(el('span', null, 'P(token) CV Brier ' + fit.token.cv_brier.toFixed(4) + ' vs ' + fit.token.cv_baseline.toFixed(4) + ' baseline'));
    strip.appendChild(el('span', null, 'Intervals cover ' + (fit.value.calib_p25_p75 * 100).toFixed(1) + '% inside P25–P75 (nominal 50%), ' + (fit.value.calib_p10_p90 * 100).toFixed(1) + '% inside P10–P90'));
    strip.appendChild(el('span', null, 'All ' + DATA.total_size + ' protocols accounted for: ' + DATA.board_size + ' ranked + ' + DATA.live_total + ' already trading + ' + DATA.excluded_size + ' set aside'));
    strip.appendChild(el('span', null, 'Farm verdicts: ' + bands.FARM + ' FARM · ' + bands.THIN + ' THIN · ' + bands.SKIP + ' SKIP'));
    app.appendChild(strip);

    var tabs = el('div', { class: 'tabs' });
    [['board', 'Pre-token board (' + DATA.board_size + ')'], ['live', 'Already trading (' + DATA.live_size + ')'], ['excluded', 'Set aside (' + DATA.excluded_size + ')']].forEach(function (t) {
      var b = el('button', { class: 'tab', 'aria-selected': state.tab === t[0] ? 'true' : 'false' }, t[1]);
      b.addEventListener('click', function () { state.tab = t[0]; state.selected = null; setHash(); render(); });
      tabs.appendChild(b);
    });
    app.appendChild(tabs);

    if (state.tab === 'board') {
      var controls = el('div', { class: 'controls' });
      var q = el('input', { type: 'search', placeholder: 'Search name, slug or category…', value: state.q });
      q.addEventListener('input', function () { state.q = q.value; setHash(); render(); });
      controls.appendChild(q);
      var cat = el('select', { 'aria-label': 'Category' });
      cat.appendChild(el('option', { value: 'all' }, 'All categories'));
      categories().forEach(function (c) { cat.appendChild(el('option', { value: c }, c)); });
      cat.value = state.category;
      cat.addEventListener('change', function () { state.category = cat.value; setHash(); render(); });
      controls.appendChild(cat);
      var ch = el('select', { 'aria-label': 'Chain' });
      ch.appendChild(el('option', { value: 'all' }, 'All chains'));
      chains().forEach(function (c) { ch.appendChild(el('option', { value: c }, c)); });
      ch.value = state.chain;
      ch.addEventListener('change', function () { state.chain = ch.value; setHash(); render(); });
      controls.appendChild(ch);
      var sort = el('select', { 'aria-label': 'Sort by' });
      [['implied', 'Sort: implied value'], ['net', 'Sort: farm verdict (net $/h)'], ['tvl', 'Sort: TVL'], ['growth', 'Sort: 7-day growth'], ['age', 'Sort: age'], ['ptoken', 'Sort: P(token)'], ['name', 'Sort: name']].forEach(function (o) {
        sort.appendChild(el('option', { value: o[0] }, o[1]));
      });
      sort.value = state.sort;
      sort.addEventListener('change', function () { state.sort = sort.value; state.dir = sort.value === 'name' ? 1 : -1; render(); });
      controls.appendChild(sort);
      app.appendChild(controls);
    }

    app.appendChild(renderTable());
    var drawer = renderDrawer();
    if (drawer) app.appendChild(drawer);
    if (state.tab === 'board') app.appendChild(renderModel());
    var foot = el('footer', null, 'Built from a sealed DefiLlama snapshot of ' + DATA.as_of + '. Implied values are this radar\u2019s own claim, never a prediction that a token will launch or what it will trade at. Farming costs gas whether or not a token ever comes.');
    app.appendChild(foot);
  }

  parseHash();
  window.addEventListener('hashchange', function () { parseHash(); render(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.selected) { state.selected = null; setHash(); render(); }
  });
  render();
})();
