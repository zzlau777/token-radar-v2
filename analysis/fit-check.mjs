// Offline validation for radar-3 (token-radar v2).
//
// Fits the two-part model on the sealed snapshot ONLY (no network, no fresh data):
//   implied = value-if-token x P(token)
//   value-if-token: OLS in log space, log10(mcap) = alpha + beta*log10(TVL) (+ kept terms)
//   P(token): logistic regression on peer protocols (tokenized vs not)
// Term selection: a candidate term is kept ONLY if it improves BOTH leave-one-out error
// and walk-forward (time-split) error. Everything is deterministic: fixed sort orders,
// fixed folds, a seeded PRNG for the bootstrap.
//
// Usage: node analysis/fit-check.mjs [snapshot.json]

import { readFileSync } from 'node:fs';

const snapPath = process.argv[2] ?? '/home/hatch/workspace/makefun/token-radar-01-kit/input/snapshot.json';
const snap = JSON.parse(readFileSync(snapPath, 'utf8'));

const DAY_MS = 86_400_000;
const asOfMs = Date.parse(`${snap.as_of}T00:00:00Z`);

function ageDays(p) {
  if (!p.listed_at) return null;
  const b = Date.parse(`${p.listed_at}T00:00:00Z`);
  if (!Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((asOfMs - b) / DAY_MS));
}
function median(a) {
  const s = [...a].sort((x, y) => x - y);
  const n = s.length;
  if (n === 0) return NaN;
  const m = Math.floor(n / 2);
  return n % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function quantile(sortedAsc, q) {
  const n = sortedAsc.length;
  if (n === 0) return NaN;
  if (n === 1) return sortedAsc[0];
  const pos = (n - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sortedAsc[lo] + (sortedAsc[hi] - sortedAsc[lo]) * (pos - lo);
}
function mean(a) { return a.reduce((s, v) => s + v, 0) / a.length; }

/** Deterministic PRNG (mulberry32). */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** OLS by normal equations with partial-pivot Gaussian elimination. X rows include the intercept. */
function ols(X, y) {
  const p = X[0].length;
  const A = Array.from({ length: p }, () => new Array(p).fill(0));
  const b = new Array(p).fill(0);
  for (let i = 0; i < X.length; i++) {
    const xi = X[i];
    for (let j = 0; j < p; j++) {
      b[j] += xi[j] * y[i];
      for (let k = 0; k < p; k++) A[j][k] += xi[j] * xi[k];
    }
  }
  // Small ridge for numerical stability (1e-10 on the diagonal, intercept included).
  for (let j = 0; j < p; j++) A[j][j] += 1e-10;
  // Solve A beta = b.
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < p; col++) {
    let piv = col;
    for (let r = col + 1; r < p; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    [M[col], M[piv]] = [M[piv], M[col]];
    const d = M[col][col];
    for (let r = 0; r < p; r++) {
      if (r === col) continue;
      const f = M[r][col] / d;
      if (f === 0) continue;
      for (let c = col; c <= p; c++) M[r][c] -= f * M[col][c];
    }
  }
  return M.map((row, i) => row[p] / M[i][i]);
}
function dot(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }

// ---------------------------------------------------------------------------
// Data prep
// ---------------------------------------------------------------------------
const protocols = snap.protocols.map((p) => ({
  ...p,
  age: ageDays(p),
  live: p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0,
  tokenized: p.mcap_usd !== null || p.gecko_id !== null || p.symbol !== null,
}));
const live = protocols.filter((p) => p.live).sort((a, b) => (a.slug < b.slug ? -1 : 1));
const liveDated = live.filter((p) => p.age !== null).sort((a, b) => b.age - a.age || (a.slug < b.slug ? -1 : 1));
const medianAge = median(protocols.filter((p) => p.age !== null).map((p) => p.age));
const globalRate = protocols.filter((p) => p.tokenized).length / protocols.length;

/** v1's exclusion rules: a wrapped/staked/bridged/exchange product is not a launch of its own. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
function isWrappedProduct(p) {
  if (p.category !== null && WRAPPED_CATEGORIES.has(p.category)) return true;
  if (WRAPPED_WORD.test(p.name)) return true;
  return EXCHANGES.some((e) => p.name.startsWith(e));
}
/** A launch candidate: pre-token, not a wrapped product, not a versioned pool. */
function isRankable(p) {
  if (p.tokenized) return false;
  if (p.category === 'CEX') return false;
  if (p.category !== null && WRAPPED_CATEGORIES.has(p.category)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGES.some((e) => p.name.startsWith(e))) return false;
  if (VERSIONED.test(p.name)) return false;
  return true;
}
/** Comparable live tokens for the value curve, and comparable peers for P(token):
 * the same exclusions, minus the token requirement — the top-5 entries fit on ~92 live
 * tokens and ~442 peers, i.e. the comparable set, not the wrapped products. */
const liveFit = live.filter((p) => !isWrappedProduct(p) && !VERSIONED.test(p.name));
const peersFit = protocols.filter((p) => !isWrappedProduct(p) && !VERSIONED.test(p.name));
const liveFitDated = liveDated.filter((p) => !isWrappedProduct(p) && !VERSIONED.test(p.name));

function logTvl(p) { return Math.log10(Math.max(p.tvl_usd, 1)); }
function logAge(p) { return Math.log10(Math.max(p.age ?? medianAge, 1)); }
function logChains(p) { return Math.log10(Math.max(p.chains.length, 1)); }
function growth(p) { return Math.min(100, Math.max(-50, p.change_7d ?? 0)) / 100; }

/** Shrunk token-share of a protocol's category, from a training set. */
function catShareMap(train) {
  const byCat = new Map();
  for (const p of train) {
    const k = p.category ?? '';
    const e = byCat.get(k) ?? { n: 0, tok: 0 };
    e.n++; if (p.tokenized) e.tok++;
    byCat.set(k, e);
  }
  const peerRate = train.filter((p) => p.tokenized).length / train.length;
  const m = new Map();
  for (const [k, e] of byCat) m.set(k, (e.tok + 3 * peerRate) / (e.n + 3));
  return m;
}
function catShare(p, map) { return map.get(p.category ?? '') ?? (peersFit.filter((q) => q.tokenized).length / peersFit.length); }

console.log('=== snapshot ===');
console.log(`protocols ${protocols.length}, live-token ${live.length} (dated ${liveDated.length}), pre-token ${protocols.length - live.length}`);
console.log(`comparable fit sets: value curve ${liveFit.length} live tokens (dated ${liveFitDated.length}), P(token) ${peersFit.length} peers (token rate ${(peersFit.filter((p) => p.tokenized).length / peersFit.length).toFixed(3)})`);
console.log(`global token rate ${globalRate.toFixed(4)}, median age ${medianAge}d`);

// ---------------------------------------------------------------------------
// VALUE MODEL — log10(mcap) ~ log10(TVL) + candidate terms
// ---------------------------------------------------------------------------
const VALUE_CANDIDATES = ['logChains', 'logAge', 'growth'];
const valueFeat = {
  logChains: (p) => logChains(p),
  logAge: (p) => logAge(p),
  growth: (p) => growth(p),
};

/**
 * Fit the value model on train indices of `live`.
 * spec = { regs: string[], cat: boolean } — regs are extra OLS regressors; cat adds a
 * shrunk per-category mean-residual adjustment (prior 3) on top of the OLS fit.
 */
function fitValue(train, spec) {
  const X = train.map((p) => [1, logTvl(p), ...spec.regs.map((r) => valueFeat[r](p))]);
  const y = train.map((p) => Math.log10(p.mcap_usd));
  const beta = ols(X, y);
  let catEff = null;
  if (spec.cat) {
    const residByCat = new Map();
    train.forEach((p, i) => {
      const r = y[i] - dot(X[i], beta);
      const k = p.category ?? '';
      const e = residByCat.get(k) ?? { n: 0, sum: 0 };
      e.n++; e.sum += r;
      residByCat.set(k, e);
    });
    catEff = new Map();
    for (const [k, e] of residByCat) catEff.set(k, (e.sum / (e.n + 3)));
  }
  return { beta, catEff, spec };
}
function predValue(fit, p) {
  const x = [1, logTvl(p), ...fit.spec.regs.map((r) => valueFeat[r](p))];
  let v = dot(x, fit.beta);
  if (fit.catEff) v += fit.catEff.get(p.category ?? '') ?? 0;
  return v;
}
const ratioErr = (pred, actual) => 10 ** Math.abs(pred - actual);

/** LOO typical (median) ratio error of a value spec over the live set. */
function looValue(spec) {
  const errs = [];
  for (let i = 0; i < liveFit.length; i++) {
    const train = liveFit.filter((_, j) => j !== i);
    const fit = fitValue(train, spec);
    errs.push(ratioErr(predValue(fit, liveFit[i]), Math.log10(liveFit[i].mcap_usd)));
  }
  return median(errs);
}
/** Walk-forward: fit on the older half (by listed_at), test on the newer half. */
function wfValue(spec) {
  const half = Math.floor(liveFitDated.length / 2);
  const train = liveFitDated.slice(0, half);
  const test = liveFitDated.slice(half);
  const fit = fitValue(train, spec);
  return median(test.map((p) => ratioErr(predValue(fit, p), Math.log10(p.mcap_usd))));
}
/** Flat baseline: mcap = TVL x median(mcap/TVL) of the train set. */
function looFlat() {
  const errs = [];
  for (let i = 0; i < liveFit.length; i++) {
    const train = liveFit.filter((_, j) => j !== i);
    const med = median(train.map((p) => p.mcap_usd / p.tvl_usd));
    errs.push(ratioErr(Math.log10(liveFit[i].tvl_usd * med), Math.log10(liveFit[i].mcap_usd)));
  }
  return median(errs);
}
function wfFlat() {
  const half = Math.floor(liveFitDated.length / 2);
  const train = liveFitDated.slice(0, half);
  const test = liveFitDated.slice(half);
  const med = median(train.map((p) => p.mcap_usd / p.tvl_usd));
  return median(test.map((p) => ratioErr(Math.log10(p.tvl_usd * med), Math.log10(p.mcap_usd))));
}

console.log('\n=== value model: term selection (both LOO and walk-forward must improve) ===');
console.log(`flat baseline: LOO x${looFlat().toFixed(2)}  WF x${wfFlat().toFixed(2)}`);
let spec = { regs: [], cat: false };
let curLoo = looValue(spec);
let curWf = wfValue(spec);
console.log(`base [logTVL]: LOO x${curLoo.toFixed(2)}  WF x${curWf.toFixed(2)}`);
const tried = [];
for (;;) {
  const options = [];
  for (const r of VALUE_CANDIDATES) {
    if (spec.regs.includes(r)) continue;
    const s2 = { regs: [...spec.regs, r], cat: spec.cat };
    options.push({ label: `+${r}`, spec: s2, loo: looValue(s2), wf: wfValue(s2) });
  }
  if (!spec.cat) {
    const s2 = { regs: [...spec.regs], cat: true };
    options.push({ label: '+category-effect', spec: s2, loo: looValue(s2), wf: wfValue(s2) });
  }
  for (const o of options) {
    console.log(`  try ${o.label}: LOO x${o.loo.toFixed(2)}  WF x${o.wf.toFixed(2)}  ${o.loo < curLoo && o.wf < curWf ? 'KEEPS (both improve)' : 'drop'}`);
  }
  const keep = options.filter((o) => o.loo < curLoo && o.wf < curWf)
    .sort((a, b) => (a.loo + a.wf) - (b.loo + b.wf))[0];
  if (!keep) break;
  spec = keep.spec;
  curLoo = keep.loo; curWf = keep.wf;
  tried.push(keep.label);
  console.log(`  => kept ${keep.label}: LOO x${curLoo.toFixed(2)}  WF x${curWf.toFixed(2)}`);
}
console.log(`final value spec: [logTVL${spec.regs.map((r) => `, ${r}`).join('')}${spec.cat ? ', category-effect' : ''}]`);
console.log(`  LOO x${curLoo.toFixed(2)}  WF x${curWf.toFixed(2)}  (flat baseline LOO x${looFlat().toFixed(2)} / WF x${wfFlat().toFixed(2)})`);

// Full-data fit for the final spec.
const fullFit = fitValue(liveFit, spec);
console.log(`fitted: alpha (intercept) ${fullFit.beta[0].toFixed(4)}, beta (logTVL) ${fullFit.beta[1].toFixed(4)}` +
  spec.regs.map((r, i) => `, ${r} ${fullFit.beta[2 + i].toFixed(4)}`).join(''));
if (fullFit.catEff) {
  const effs = [...fullFit.catEff.entries()].sort((a, b) => b[1] - a[1]);
  console.log(`category effects (log10, shrunk): top ${effs.slice(0, 3).map(([c, e]) => `${c || '(none)'} ${e >= 0 ? '+' : ''}${e.toFixed(3)}`).join(', ')}; bottom ${effs.slice(-3).map(([c, e]) => `${c || '(none)'} ${e >= 0 ? '+' : ''}${e.toFixed(3)}`).join(', ')}`);
  const rc = effs.find(([c]) => c === 'Risk Curators');
  if (rc) console.log(`Risk Curators effect: ${rc[1] >= 0 ? '+' : ''}${rc[1].toFixed(3)} (v1 gave the whole category a single-sample 0.90x multiple)`);
}

// Bootstrap: 200 refits of the value curve for standard errors.
{
  const rng = mulberry32(20261114);
  const alphas = [], betas = [];
  for (let b = 0; b < 200; b++) {
    const sample = Array.from({ length: liveFit.length }, () => liveFit[Math.floor(rng() * liveFit.length)]);
    const f = fitValue(sample, spec);
    alphas.push(f.beta[0]); betas.push(f.beta[1]);
  }
  const sd = (a) => Math.sqrt(mean(a.map((v) => (v - mean(a)) ** 2)));
  const sA = [...alphas].sort((x, y) => x - y), sB = [...betas].sort((x, y) => x - y);
  console.log(`bootstrap (200x): alpha ${mean(alphas).toFixed(4)} ± ${sd(alphas).toFixed(4)} [P5 ${quantile(sA, 0.05).toFixed(4)}, P95 ${quantile(sA, 0.95).toFixed(4)}]; beta ${mean(betas).toFixed(4)} ± ${sd(betas).toFixed(4)} [P5 ${quantile(sB, 0.05).toFixed(4)}, P95 ${quantile(sB, 0.95).toFixed(4)}]`);
}

// Interval calibration from LOO residuals of the final spec.
{
  const residuals = [];
  const preds = [];
  for (let i = 0; i < liveFit.length; i++) {
    const train = liveFit.filter((_, j) => j !== i);
    const fit = fitValue(train, spec);
    const pr = predValue(fit, liveFit[i]);
    preds.push(pr);
    residuals.push(Math.log10(liveFit[i].mcap_usd) - pr);
  }
  let in2575 = 0, in1090 = 0, in3x = 0;
  for (let i = 0; i < liveFit.length; i++) {
    const others = residuals.filter((_, j) => j !== i).sort((a, b) => a - b);
    const lo90 = preds[i] + quantile(others, 0.05), hi90 = preds[i] + quantile(others, 0.95);
    const lo75 = preds[i] + quantile(others, 0.25), hi75 = preds[i] + quantile(others, 0.75);
    const y = Math.log10(liveFit[i].mcap_usd);
    if (y >= lo75 && y <= hi75) in2575++;
    if (y >= lo90 && y <= hi90) in1090++;
    if (Math.abs(y - preds[i]) <= Math.log10(3)) in3x++;
  }
  console.log(`interval honesty (LOO): inside P25-P75 ${(100 * in2575 / liveFit.length).toFixed(1)}% (nominal 50%), inside P10-P90 ${(100 * in1090 / liveFit.length).toFixed(1)}% (nominal 80%), within x3 ${(100 * in3x / liveFit.length).toFixed(1)}%`);
}

// ---------------------------------------------------------------------------
// P(token) — logistic regression, IRLS with ridge
// ---------------------------------------------------------------------------
const P_CANDIDATES = ['logTvl', 'logAge', 'growth', 'catShare', 'logChains'];
const pFeatRaw = {
  logTvl: (p) => logTvl(p),
  logAge: (p) => logAge(p),
  growth: (p) => growth(p),
  catShare: (p, map) => catShare(p, map),
  logChains: (p) => logChains(p),
};
function standardize(train, feats, map) {
  const stats = feats.map((f) => {
    const vals = train.map((p) => pFeatRaw[f](p, map));
    const m = mean(vals);
    const sd = Math.sqrt(mean(vals.map((v) => (v - m) ** 2))) || 1;
    return { m, sd };
  });
  return stats;
}
function designRow(p, feats, stats, map) {
  return [1, ...feats.map((f, i) => (pFeatRaw[f](p, map) - stats[i].m) / stats[i].sd)];
}
/** Logistic fit by IRLS; ridge 1.0 on all but the intercept; fixed 100 iterations. */
function logisticFit(X, y, ridge = 1.0, iters = 100) {
  const p = X[0].length;
  let beta = new Array(p).fill(0);
  beta[0] = Math.log((mean(y) || 0.01) / (1 - (mean(y) || 0.01)));
  for (let it = 0; it < iters; it++) {
    const eta = X.map((row) => dot(row, beta));
    const mu = eta.map((e) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, e)))));
    const W = mu.map((m) => Math.max(m * (1 - m), 1e-6));
    const z = eta.map((e, i) => e + (y[i] - mu[i]) / W[i]);
    // Weighted least squares: solve (X' W X + ridge*I) beta = X' W z.
    const A = Array.from({ length: p }, () => new Array(p).fill(0));
    const b = new Array(p).fill(0);
    for (let i = 0; i < X.length; i++) {
      for (let j = 0; j < p; j++) {
        b[j] += W[i] * X[i][j] * z[i];
        for (let k = 0; k < p; k++) A[j][k] += W[i] * X[i][j] * X[i][k];
      }
    }
    for (let j = 1; j < p; j++) A[j][j] += ridge;
    const nb = olsWeightedSolve(A, b);
    const delta = Math.max(...nb.map((v, j) => Math.abs(v - beta[j])));
    beta = nb;
    if (delta < 1e-10) break;
  }
  return beta;
}
function olsWeightedSolve(A, b) {
  const p = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < p; col++) {
    let piv = col;
    for (let r = col + 1; r < p; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    [M[col], M[piv]] = [M[piv], M[col]];
    const d = M[col][col];
    for (let r = 0; r < p; r++) {
      if (r === col) continue;
      const f = M[r][col] / d;
      if (f === 0) continue;
      for (let c = col; c <= p; c++) M[r][c] -= f * M[col][c];
    }
  }
  return M.map((row, i) => row[p] / M[i][i]);
}
function brier(probs, ys) { return mean(probs.map((pr, i) => (pr - ys[i]) ** 2)); }

const allSorted = [...peersFit].sort((a, b) => (a.slug < b.slug ? -1 : 1));
const dated = peersFit.filter((p) => p.age !== null).sort((a, b) => b.age - a.age || (a.slug < b.slug ? -1 : 1));

function fitP(train, feats) {
  const map = catShareMap(train);
  const stats = standardize(train, feats, map);
  const X = train.map((p) => designRow(p, feats, stats, map));
  const y = train.map((p) => (p.tokenized ? 1 : 0));
  const beta = logisticFit(X, y);
  return { beta, stats, feats, map };
}
function predP(fit, p) {
  const x = designRow(p, fit.feats, fit.stats, fit.map);
  const e = Math.max(-30, Math.min(30, dot(x, fit.beta)));
  return 1 / (1 + Math.exp(-e));
}
function cvP(feats) {
  // 10-fold by slug order; Brier over all held-out predictions.
  const probs = new Array(allSorted.length).fill(0);
  for (let f = 0; f < 10; f++) {
    const test = allSorted.filter((_, i) => i % 10 === f);
    const train = allSorted.filter((_, i) => i % 10 !== f);
    const fit = fitP(train, feats);
    test.forEach((p) => { probs[allSorted.indexOf(p)] = predP(fit, p); });
  }
  return brier(probs, allSorted.map((p) => (p.tokenized ? 1 : 0)));
}
function wfP(feats) {
  const half = Math.floor(dated.length / 2);
  const train = dated.slice(0, half);
  const test = dated.slice(half);
  const fit = fitP(train, feats);
  return brier(test.map((p) => predP(fit, p)), test.map((p) => (p.tokenized ? 1 : 0)));
}
function cvBaseline() {
  const probs = new Array(allSorted.length).fill(0);
  for (let f = 0; f < 10; f++) {
    const train = allSorted.filter((_, i) => i % 10 !== f);
    const rate = mean(train.map((p) => (p.tokenized ? 1 : 0)));
    allSorted.forEach((p, i) => { if (i % 10 === f) probs[i] = rate; });
  }
  return brier(probs, allSorted.map((p) => (p.tokenized ? 1 : 0)));
}
function wfBaseline() {
  const half = Math.floor(dated.length / 2);
  const train = dated.slice(0, half);
  const test = dated.slice(half);
  const rate = mean(train.map((p) => (p.tokenized ? 1 : 0)));
  return brier(test.map(() => rate), test.map((p) => (p.tokenized ? 1 : 0)));
}

console.log('\n=== P(token): term selection (both 10-fold CV Brier and walk-forward Brier must improve) ===');
console.log(`baseline (constant rate): CV Brier ${cvBaseline().toFixed(4)}  WF Brier ${wfBaseline().toFixed(4)}`);
let pFeats = [];
let curCv = cvP(pFeats);
let curWfP = wfP(pFeats);
console.log(`intercept only: CV Brier ${curCv.toFixed(4)}  WF Brier ${curWfP.toFixed(4)}`);
for (;;) {
  const options = [];
  for (const f of P_CANDIDATES) {
    if (pFeats.includes(f)) continue;
    const f2 = [...pFeats, f];
    options.push({ label: `+${f}`, feats: f2, cv: cvP(f2), wf: wfP(f2) });
  }
  for (const o of options) {
    console.log(`  try ${o.label}: CV Brier ${o.cv.toFixed(4)}  WF Brier ${o.wf.toFixed(4)}  ${o.cv < curCv && o.wf < curWfP ? 'KEEPS (both improve)' : 'drop'}`);
  }
  const keep = options.filter((o) => o.cv < curCv && o.wf < curWfP)
    .sort((a, b) => (a.cv + a.wf) - (b.cv + b.wf))[0];
  if (!keep) break;
  pFeats = keep.feats;
  curCv = keep.cv; curWfP = keep.wf;
  console.log(`  => kept ${keep.label}: CV Brier ${curCv.toFixed(4)}  WF Brier ${curWfP.toFixed(4)}`);
}
console.log(`final P(token) features: [${pFeats.join(', ') || 'intercept only'}]`);
console.log(`  CV Brier ${curCv.toFixed(4)}  WF Brier ${curWfP.toFixed(4)}  (baseline CV ${cvBaseline().toFixed(4)} / WF ${wfBaseline().toFixed(4)})`);

// Full-data P(token) fit: coefficients and in-sample Brier.
{
  const fit = fitP(allSorted, pFeats);
  const probs = allSorted.map((p) => predP(fit, p));
  const acc = mean(probs.map((pr, i) => ((pr >= 0.5 ? 1 : 0) === (allSorted[i].tokenized ? 1 : 0) ? 1 : 0)));
  console.log(`full fit: intercept ${fit.beta[0].toFixed(3)}` +
    pFeats.map((f, i) => `, ${f} ${fit.beta[1 + i].toFixed(3)}`).join(''));
  console.log(`  in-sample Brier ${brier(probs, allSorted.map((p) => (p.tokenized ? 1 : 0))).toFixed(4)}, accuracy@0.5 ${(100 * acc).toFixed(1)}%`);
}

// ---------------------------------------------------------------------------
// New board: implied = value-if-token x P(token), ranked; top 10
// ---------------------------------------------------------------------------
{
  const vFit = fitValue(liveFit, spec);
  const pFit = fitP(allSorted, pFeats);
  const ranked = protocols
    .filter((p) => isRankable(p))
    .map((p) => {
      const valueIf = 10 ** predValue(vFit, p);
      const pt = predP(pFit, p);
      return { slug: p.slug, name: p.name, category: p.category, tvl: p.tvl_usd, valueIf, pt, implied: Math.max(1, Math.round(valueIf * pt)) };
    })
    .sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : 1));
  console.log('\n=== new board top 10 (implied = value-if-token x P(token)) ===');
  ranked.slice(0, 10).forEach((r, i) => {
    console.log(`#${i + 1} ${r.name} (${r.slug}) ${r.category ?? '—'} TVL $${(r.tvl / 1e6).toFixed(0)}M value-if $${(r.valueIf / 1e6).toFixed(1)}M P ${r.pt.toFixed(3)} implied $${(r.implied / 1e6).toFixed(1)}M`);
  });
  const watch = new Set(snap.watchlist);
  const inTop40 = ranked.slice(0, 40).filter((r) => watch.has(r.slug)).length;
  console.log(`watchlist rows in new top 40: ${inTop40}/40`);
  const rc = ranked.filter((r) => r.category === 'Risk Curators').slice(0, 8);
  console.log(`Risk Curators on the new board: ${rc.map((r) => `#${ranked.indexOf(r) + 1} ${r.name} $${(r.implied / 1e6).toFixed(0)}M (P ${r.pt.toFixed(2)})`).join('; ')}`);
}
