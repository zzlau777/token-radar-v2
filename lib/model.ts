// The token radar's model, radar-3: one sealed snapshot in, one ranked board out.
//
// The board ranks every protocol the snapshot's own rule calls pre-token and launchable: the 40 on
// the watchlist plus every pre-token protocol below the floor that is not a wrapped, staked or
// bridged product, not an exchange and not a versioned pool. Protocols whose token already trades
// are kept apart in the Live view and shown at the market's own value, never mixed into the board.
//
// Implied value is a fitted two-part model, built only from the snapshot's own figures:
//
//   implied = value-if-token x P(token)
//   value-if-token = 10 ^ (alpha + beta*log10(TVL) + c_chains*log10(chains) + c_age*log10(age))
//     fitted by OLS on the 92 comparable live tokens (live, not wrapped, not versioned);
//     every candidate term (log chains, log age, 7d growth, category effect) is kept only when
//     it improves BOTH the leave-one-out error and the walk-forward error (fit the older half,
//     test the newer half). The flat category-median multiple is the baseline it is scored against.
//   P(token) = logistic(age): fitted on the 442 comparable peers (tokenized or not); every
//     candidate feature is kept only when it improves BOTH the 10-fold CV Brier score and the
//     walk-forward Brier score.
//
// Nothing is hand-set except the candidate lists and the keep rule: the coefficients, the kept
// terms and the validation numbers are all computed from the sealed snapshot at run time, so the
// same snapshot bytes always write the same output bytes. No clock, no randomness (the bootstrap
// uses a fixed seed), no network anywhere in it.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-3';

/** How many live-token protocols the Live view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes — plus the numbers behind them. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
  gas_usd: number;
  minutes: number;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    value_if_token_usd: number;
    p_token: number;
    interval_low_usd: number;
    interval_high_usd: number;
    log_tvl: number;
    log_chains: number;
    log_age: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with the farm plan it carries. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  value_if_token_usd: number;
  p_token: number;
  interval_low_usd: number;
  interval_high_usd: number;
  log_tvl: number;
  log_chains: number;
  log_age: number;
  farm_gas_usd: number;
  farm_minutes: number;
  farm_usd_per_hour: number;
  farm_capital: number;
  farm_capture_usd: number;
  farm_net_usd: number;
  farm_net_per_hour: number;
  farm_band: 'FARM' | 'THIN' | 'SKIP';
  farm_steps: string[];
}

/** The farm verdict's stated assumptions, carried into data.js so the page prints the numbers it uses. */
export interface FarmModel {
  pool_share: number;
  qualifying_wallets: number;
  farm_min_per_hour: number;
  thin_min_per_hour: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** A pre-token protocol the board sets aside, with the reason it is no launch candidate. */
export interface ExcludedRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  reason: string;
}

/** One category's reference multiple (informational only — pricing comes from the fitted curve). */
export interface CategoryMultiple {
  category: string;
  multiple: number;
  live_count: number;
}

/** One term the blind tests tried, with the numbers that kept it or dropped it.
 * `kept` means selected in this round: a term can pass both tests in a round and still lose
 * the round to a better term, and be tried again (and selected) in a later round. */
export interface TermTrial {
  round: number;
  term: string;
  loo_or_cv: number;
  walk_forward: number;
  kept: boolean;
  reason: string;
}

/** The fitted model and its validation, as the dashboard's methodology section shows it. */
export interface FitStats {
  value: {
    n_live: number;
    n_dated: number;
    alpha: number;
    beta: number;
    coef_log_chains: number;
    coef_log_age: number;
    kept_terms: string[];
    loo: number;
    walk_forward: number;
    loo_flat: number;
    walk_forward_flat: number;
    loo_prev: number;
    walk_forward_prev: number;
    bootstrap_alpha_mean: number;
    bootstrap_alpha_sd: number;
    bootstrap_alpha_p5: number;
    bootstrap_alpha_p95: number;
    bootstrap_beta_mean: number;
    bootstrap_beta_sd: number;
    bootstrap_beta_p5: number;
    bootstrap_beta_p95: number;
    resid_q05: number;
    resid_q25: number;
    resid_q75: number;
    resid_q95: number;
    calib_p25_p75: number;
    calib_p10_p90: number;
    calib_within_x3: number;
    trials: TermTrial[];
  };
  token: {
    n_peers: number;
    peer_rate: number;
    intercept: number;
    coef_log_age: number;
    coef_log_tvl: number;
    kept_features: string[];
    beta: number[];
    feat_stats: { m: number; sd: number }[];
    age_mean: number;
    age_sd: number;
    cv_brier: number;
    walk_forward_brier: number;
    cv_baseline: number;
    walk_forward_baseline: number;
    accuracy_at_half: number;
    trials: TermTrial[];
  };
}

/** Everything the dashboard needs: the board, the live set, the set-aside set, and the fit. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  total_size: number;
  live_total: number;
  farm_model: FarmModel;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  excluded_size: number;
  global_multiple: number;
  multiples: CategoryMultiple[];
  fit: FitStats;
  rows: RadarRow[];
  live: LiveRow[];
  excluded: ExcludedRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a list of numbers. */
function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const n = s.length;
  if (n === 0) return NaN;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** A quantile of a list sorted ascending, by linear interpolation. */
function quantile(sortedAsc: number[], q: number): number {
  const n = sortedAsc.length;
  if (n === 0) return NaN;
  if (n === 1) return sortedAsc[0]!;
  const pos = (n - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sortedAsc[lo]! + (sortedAsc[hi]! - sortedAsc[lo]!) * (pos - lo);
}

function mean(values: number[]): number {
  return values.reduce((s, v) => s + v, 0) / values.length;
}

/** Deterministic PRNG (mulberry32) for the bootstrap: a fixed seed, never Math.random. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Solve A x = b by Gaussian elimination with partial pivoting. */
function solveLinear(A: number[][], b: number[]): number[] {
  const p = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < p; col++) {
    let piv = col;
    for (let r = col + 1; r < p; r++) if (Math.abs(M[r]![col]!) > Math.abs(M[piv]![col]!)) piv = r;
    [M[col], M[piv]] = [M[piv]!, M[col]!];
    const d = M[col]![col]!;
    for (let r = 0; r < p; r++) {
      if (r === col) continue;
      const f = M[r]![col]! / d;
      if (f === 0) continue;
      for (let c = col; c <= p; c++) M[r]![c]! -= f * M[col]![c]!;
    }
  }
  return M.map((row, i) => row[p]! / M[i]![i]!);
}

/** OLS by normal equations (a 1e-10 ridge on the diagonal keeps it solvable). */
function ols(X: number[][], y: number[]): number[] {
  const p = X[0]!.length;
  const A = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const b = new Array<number>(p).fill(0);
  for (let i = 0; i < X.length; i++) {
    const xi = X[i]!;
    for (let j = 0; j < p; j++) {
      b[j]! += xi[j]! * y[i]!;
      for (let k = 0; k < p; k++) A[j]![k]! += xi[j]! * xi[k]!;
    }
  }
  for (let j = 0; j < p; j++) A[j]![j]! += 1e-10;
  return solveLinear(A, b);
}

function dot(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

// ---------------------------------------------------------------------------
// Exclusion rules (unchanged from radar-2): what is not a launch of its own.
// ---------------------------------------------------------------------------

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are a wrapped, staked or bridged product of a token that already trades. */
const WRAPPED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** A whole word that marks a wrapped or staked product. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** Exchange names a launch candidate never begins with. */
const EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol records a token at all — the snapshot's own rule, the complement of isPreToken. */
export function hasToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd !== null || p.gecko_id !== null || p.symbol !== null;
}

/** Whether a protocol is a wrapped, staked, bridged or exchange product, not a launch of its own. */
export function isWrappedProduct(p: SnapshotProtocol): boolean {
  if (p.category !== null && WRAPPED_CATEGORIES.has(p.category)) return true;
  if (WRAPPED_WORD.test(p.name)) return true;
  return EXCHANGES.some((e) => p.name.startsWith(e));
}

/** Why a pre-token protocol is set aside instead of ranked, or null when it is rankable. */
export function exclusionReason(p: SnapshotProtocol): string | null {
  if (!isPreToken(p)) return 'its token already trades';
  if (p.category === 'CEX') return 'an exchange, not a protocol launch';
  if (p.category !== null && WRAPPED_CATEGORIES.has(p.category)) return `a ${p.category.toLowerCase()} product of a token that already trades`;
  if (WRAPPED_WORD.test(p.name)) return 'a wrapped or staked product of a token that already trades';
  if (EXCHANGES.some((e) => p.name.startsWith(e))) return 'an exchange product';
  if (VERSIONED.test(p.name)) return 'a versioned pool of another protocol';
  return null;
}

/** Whether a protocol is one the board may rank: pre-token, launchable, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return exclusionReason(p) === null;
}

/** Whether a protocol belongs to a fit set: comparable, not a wrapped product, not versioned. */
function isComparable(p: SnapshotProtocol): boolean {
  return !isWrappedProduct(p) && !VERSIONED.test(p.name);
}

// ---------------------------------------------------------------------------
// The value curve: OLS in log space over the comparable live tokens.
// ---------------------------------------------------------------------------

/** One value-curve candidate spec: extra regressors plus the optional category effect. */
interface ValueSpec {
  regs: string[];
  cat: boolean;
}

const VALUE_REG_ORDER = ['logChains', 'logAge', 'growth'] as const;

interface Prepared {
  protocols: SnapshotProtocol[];
  asOf: string;
  medianAge: number;
  liveFit: SnapshotProtocol[];
  liveFitDated: SnapshotProtocol[];
  peersFit: SnapshotProtocol[];
}

function prepare(snapshot: Snapshot): Prepared {
  const protocols = snapshot.protocols;
  const ages = protocols.map((p) => ageDays(snapshot.as_of, p.listed_at)).filter((a): a is number => a !== null);
  const medianAge = median(ages);
  const liveFit = protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && isComparable(p))
    .sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const liveFitDated = liveFit
    .filter((p) => ageDays(snapshot.as_of, p.listed_at) !== null)
    .sort((a, b) => {
      const da = ageDays(snapshot.as_of, a.listed_at)!;
      const db = ageDays(snapshot.as_of, b.listed_at)!;
      return db - da || (a.slug < b.slug ? -1 : 1); // oldest first: walk-forward trains on the past
    });
  const peersFit = protocols.filter((p) => isComparable(p)).sort((a, b) => (a.slug < b.slug ? -1 : 1));
  return { protocols, asOf: snapshot.as_of, medianAge, liveFit, liveFitDated, peersFit };
}

function logTvl(p: SnapshotProtocol): number {
  return Math.log10(Math.max(p.tvl_usd, 1));
}
function logChains(p: SnapshotProtocol): number {
  return Math.log10(Math.max(p.chains.length, 1));
}
function logAgeOf(p: SnapshotProtocol, asOf: string, medianAge: number): number {
  const age = ageDays(asOf, p.listed_at);
  return Math.log10(Math.max(age ?? medianAge, 1));
}
function growthOf(p: SnapshotProtocol): number {
  return Math.min(100, Math.max(-50, finite(p.change_7d, 0))) / 100;
}

/** A value-curve regressor's value for one protocol. */
function valueReg(name: string, p: SnapshotProtocol, prep: Prepared): number {
  if (name === 'logChains') return logChains(p);
  if (name === 'logAge') return logAgeOf(p, prep.asOf, prep.medianAge);
  if (name === 'growth') return growthOf(p);
  throw new Error(`unknown value regressor ${name}`);
}

/** Fit the value curve on a training set under a spec. */
function fitValue(train: SnapshotProtocol[], spec: ValueSpec, prep: Prepared): { beta: number[]; catEff: Map<string, number> | null } {
  const X = train.map((p) => [1, logTvl(p), ...spec.regs.map((r) => valueReg(r, p, prep))]);
  const y = train.map((p) => Math.log10(p.mcap_usd!));
  const beta = ols(X, y);
  let catEff: Map<string, number> | null = null;
  if (spec.cat) {
    // A shrunk per-category mean residual (prior 3): a lone live name must not set the price.
    const byCat = new Map<string, { n: number; sum: number }>();
    train.forEach((p, i) => {
      const r = y[i]! - dot(X[i]!, beta);
      const k = p.category ?? '';
      const e = byCat.get(k) ?? { n: 0, sum: 0 };
      e.n++;
      e.sum += r;
      byCat.set(k, e);
    });
    catEff = new Map();
    for (const [k, e] of byCat) catEff.set(k, e.sum / (e.n + 3));
  }
  return { beta, catEff };
}

function predValue(fit: { beta: number[]; catEff: Map<string, number> | null }, spec: ValueSpec, p: SnapshotProtocol, prep: Prepared): number {
  const x = [1, logTvl(p), ...spec.regs.map((r) => valueReg(r, p, prep))];
  let v = dot(x, fit.beta);
  if (fit.catEff) v += fit.catEff.get(p.category ?? '') ?? 0;
  return v;
}

const ratioErr = (pred: number, actualLog: number): number => 10 ** Math.abs(pred - actualLog);

/** Leave-one-out typical (median) ratio error of a value spec over the comparable live set. */
function looValue(spec: ValueSpec, prep: Prepared): number {
  const errs: number[] = [];
  for (let i = 0; i < prep.liveFit.length; i++) {
    const train = prep.liveFit.filter((_, j) => j !== i);
    const fit = fitValue(train, spec, prep);
    errs.push(ratioErr(predValue(fit, spec, prep.liveFit[i]!, prep), Math.log10(prep.liveFit[i]!.mcap_usd!)));
  }
  return median(errs);
}

/** Walk-forward: fit the older half (by listing date), test the newer half. */
function wfValue(spec: ValueSpec, prep: Prepared): number {
  const half = Math.floor(prep.liveFitDated.length / 2);
  const train = prep.liveFitDated.slice(0, half);
  const test = prep.liveFitDated.slice(half);
  const fit = fitValue(train, spec, prep);
  return median(test.map((p) => ratioErr(predValue(fit, spec, p, prep), Math.log10(p.mcap_usd!))));
}

/** The flat baseline: mcap = TVL x the train set's median market-cap-per-TVL. */
function looFlat(prep: Prepared): number {
  const errs: number[] = [];
  for (let i = 0; i < prep.liveFit.length; i++) {
    const train = prep.liveFit.filter((_, j) => j !== i);
    const med = median(train.map((p) => p.mcap_usd! / p.tvl_usd));
    errs.push(ratioErr(Math.log10(prep.liveFit[i]!.tvl_usd * med), Math.log10(prep.liveFit[i]!.mcap_usd!)));
  }
  return median(errs);
}
function wfFlat(prep: Prepared): number {
  const half = Math.floor(prep.liveFitDated.length / 2);
  const train = prep.liveFitDated.slice(0, half);
  const test = prep.liveFitDated.slice(half);
  const med = median(train.map((p) => p.mcap_usd! / p.tvl_usd));
  return median(test.map((p) => ratioErr(Math.log10(p.tvl_usd * med), Math.log10(p.mcap_usd!))));
}

/** radar-2's own pricing, scored the same way: category-median multiples plus adjustments. */
function prevImplied(p: SnapshotProtocol, train: SnapshotProtocol[], prep: Prepared): number {
  const ratios = train.map((q) => q.mcap_usd! / q.tvl_usd);
  const globalRaw = median(ratios);
  const cat = train.filter((q) => (q.category ?? '') === (p.category ?? '')).map((q) => q.mcap_usd! / q.tvl_usd);
  let multiple = globalRaw;
  if (cat.length > 0) multiple = (cat.length * median(cat) + 3 * globalRaw) / (cat.length + 3);
  multiple = Math.min(2.0, Math.max(0.05, multiple));
  const growthPct = Math.min(100, Math.max(-50, finite(p.change_7d, 0)));
  const growthMult = 1 + (growthPct / 100) * 0.6;
  const age = ageDays(prep.asOf, p.listed_at) ?? 365;
  const maturityMult = 0.7 + (Math.min(Math.max(age, 0), 1460) / 1460) * 0.3;
  const breadthMult = 1 + 0.02 * Math.min(Math.max(p.chains.length - 1, 0), 5);
  return Math.max(1, p.tvl_usd * multiple * growthMult * maturityMult * breadthMult);
}
function looPrev(prep: Prepared): number {
  const errs: number[] = [];
  for (let i = 0; i < prep.liveFit.length; i++) {
    const train = prep.liveFit.filter((_, j) => j !== i);
    const pred = prevImplied(prep.liveFit[i]!, train, prep);
    errs.push(Math.max(pred / prep.liveFit[i]!.mcap_usd!, prep.liveFit[i]!.mcap_usd! / pred));
  }
  return median(errs);
}
function wfPrev(prep: Prepared): number {
  const half = Math.floor(prep.liveFitDated.length / 2);
  const train = prep.liveFitDated.slice(0, half);
  const test = prep.liveFitDated.slice(half);
  return median(
    test.map((p) => {
      const pred = prevImplied(p, train, prep);
      return Math.max(pred / p.mcap_usd!, p.mcap_usd! / pred);
    }),
  );
}

/**
 * The value curve's term selection: start from log TVL alone; a candidate term is kept only when
 * it improves BOTH the leave-one-out error and the walk-forward error. Returns the kept spec and
 * the trial table the dashboard shows.
 */
function selectValueSpec(prep: Prepared): { spec: ValueSpec; trials: TermTrial[]; loo: number; wf: number } {
  const trials: TermTrial[] = [];
  let spec: ValueSpec = { regs: [], cat: false };
  let curLoo = looValue(spec, prep);
  let curWf = wfValue(spec, prep);
  let round = 0;
  for (;;) {
    round++;
    const options: { label: string; spec: ValueSpec; loo: number; wf: number }[] = [];
    for (const r of VALUE_REG_ORDER) {
      if (spec.regs.includes(r)) continue;
      const s2: ValueSpec = { regs: [...spec.regs, r], cat: spec.cat };
      options.push({ label: r, spec: s2, loo: looValue(s2, prep), wf: wfValue(s2, prep) });
    }
    if (!spec.cat) {
      const s2: ValueSpec = { regs: [...spec.regs], cat: true };
      options.push({ label: 'category-effect', spec: s2, loo: looValue(s2, prep), wf: wfValue(s2, prep) });
    }
    const keep = options
      .filter((o) => o.loo < curLoo && o.wf < curWf)
      .sort((a, b) => a.loo + a.wf - (b.loo + b.wf) || (a.label < b.label ? -1 : 1))[0];
    for (const o of options) {
      const both = o.loo < curLoo && o.wf < curWf;
      const selected = keep !== undefined && o.label === keep.label;
      trials.push({
        round,
        term: o.label,
        loo_or_cv: round4(o.loo),
        walk_forward: round4(o.wf),
        kept: selected,
        reason: selected
          ? 'selected: best of this round'
          : both
            ? 'passed both tests; another term won this round'
            : o.loo >= curLoo && o.wf >= curWf
              ? 'dropped: neither blind test improves'
              : o.loo >= curLoo
                ? 'dropped: leave-one-out does not improve'
                : 'dropped: walk-forward does not improve',
      });
    }
    if (keep === undefined) break;
    spec = keep.spec;
    curLoo = keep.loo;
    curWf = keep.wf;
  }
  return { spec, trials, loo: curLoo, wf: curWf };
}

/** The full value-curve fit and validation, from the snapshot. */
function fitValueCurve(prep: Prepared): { stats: FitStats['value']; spec: ValueSpec; beta: number[] } {
  const { spec, trials, loo, wf } = selectValueSpec(prep);
  const full = fitValue(prep.liveFit, spec, prep);
  const beta = full.beta;
  // 200 bootstrap refits of the curve, fixed seed.
  const rng = mulberry32(20261114);
  const alphas: number[] = [];
  const betas: number[] = [];
  for (let b = 0; b < 200; b++) {
    const sample = Array.from({ length: prep.liveFit.length }, () => prep.liveFit[Math.floor(rng() * prep.liveFit.length)]!);
    const f = fitValue(sample, spec, prep);
    alphas.push(f.beta[0]!);
    betas.push(f.beta[1]!);
  }
  const sd = (a: number[]): number => Math.sqrt(mean(a.map((v) => (v - mean(a)) ** 2)));
  const sA = [...alphas].sort((x, y) => x - y);
  const sB = [...betas].sort((x, y) => x - y);
  // Interval honesty from leave-one-out residuals (each interval's quantiles exclude its own row).
  const preds: number[] = [];
  const residuals: number[] = [];
  for (let i = 0; i < prep.liveFit.length; i++) {
    const train = prep.liveFit.filter((_, j) => j !== i);
    const fit = fitValue(train, spec, prep);
    const pr = predValue(fit, spec, prep.liveFit[i]!, prep);
    preds.push(pr);
    residuals.push(Math.log10(prep.liveFit[i]!.mcap_usd!) - pr);
  }
  let in2575 = 0;
  let in1090 = 0;
  let in3x = 0;
  for (let i = 0; i < prep.liveFit.length; i++) {
    const others = residuals.filter((_, j) => j !== i).sort((a, b) => a - b);
    const lo90 = preds[i]! + quantile(others, 0.05);
    const hi90 = preds[i]! + quantile(others, 0.95);
    const lo75 = preds[i]! + quantile(others, 0.25);
    const hi75 = preds[i]! + quantile(others, 0.75);
    const y = Math.log10(prep.liveFit[i]!.mcap_usd!);
    if (y >= lo75 && y <= hi75) in2575++;
    if (y >= lo90 && y <= hi90) in1090++;
    if (Math.abs(y - preds[i]!) <= Math.log10(3)) in3x++;
  }
  const allResid = [...residuals].sort((a, b) => a - b);
  const keptTerms = ['logTVL', ...spec.regs, ...(spec.cat ? ['category-effect'] : [])];
  const stats: FitStats['value'] = {
    n_live: prep.liveFit.length,
    n_dated: prep.liveFitDated.length,
    alpha: round4(beta[0]!),
    beta: round4(beta[1]!),
    coef_log_chains: spec.regs.includes('logChains') ? round4(beta[2 + spec.regs.indexOf('logChains')]!) : 0,
    coef_log_age: spec.regs.includes('logAge') ? round4(beta[2 + spec.regs.indexOf('logAge')]!) : 0,
    kept_terms: keptTerms,
    loo: round4(loo),
    walk_forward: round4(wf),
    loo_flat: round4(looFlat(prep)),
    walk_forward_flat: round4(wfFlat(prep)),
    loo_prev: round4(looPrev(prep)),
    walk_forward_prev: round4(wfPrev(prep)),
    bootstrap_alpha_mean: round4(mean(alphas)),
    bootstrap_alpha_sd: round4(sd(alphas)),
    bootstrap_alpha_p5: round4(quantile(sA, 0.05)),
    bootstrap_alpha_p95: round4(quantile(sA, 0.95)),
    bootstrap_beta_mean: round4(mean(betas)),
    bootstrap_beta_sd: round4(sd(betas)),
    bootstrap_beta_p5: round4(quantile(sB, 0.05)),
    bootstrap_beta_p95: round4(quantile(sB, 0.95)),
    resid_q05: round4(quantile(allResid, 0.05)),
    resid_q25: round4(quantile(allResid, 0.25)),
    resid_q75: round4(quantile(allResid, 0.75)),
    resid_q95: round4(quantile(allResid, 0.95)),
    calib_p25_p75: round4(in2575 / prep.liveFit.length),
    calib_p10_p90: round4(in1090 / prep.liveFit.length),
    calib_within_x3: round4(in3x / prep.liveFit.length),
    trials,
  };
  return { stats, spec, beta };
}

// ---------------------------------------------------------------------------
// P(token): logistic regression over the comparable peers.
// ---------------------------------------------------------------------------

const P_FEATURE_ORDER = ['logTvl', 'logAge', 'growth', 'catShare', 'logChains'] as const;

/** One peer feature's raw value for a protocol. */
function pFeatureRaw(name: string, p: SnapshotProtocol, prep: Prepared, shareMap: Map<string, number>, fallbackShare: number): number {
  if (name === 'logTvl') return logTvl(p);
  if (name === 'logAge') return logAgeOf(p, prep.asOf, prep.medianAge);
  if (name === 'growth') return growthOf(p);
  if (name === 'catShare') return shareMap.get(p.category ?? '') ?? fallbackShare;
  if (name === 'logChains') return logChains(p);
  throw new Error(`unknown P(token) feature ${name}`);
}

/** The shrunk token-share of each category, from a training set (prior 3 toward the peer rate). */
function catShareMap(train: SnapshotProtocol[], peerRate: number): Map<string, number> {
  const byCat = new Map<string, { n: number; tok: number }>();
  for (const p of train) {
    const k = p.category ?? '';
    const e = byCat.get(k) ?? { n: 0, tok: 0 };
    e.n++;
    if (hasToken(p)) e.tok++;
    byCat.set(k, e);
  }
  const m = new Map<string, number>();
  for (const [k, e] of byCat) m.set(k, (e.tok + 3 * peerRate) / (e.n + 3));
  return m;
}

/** Logistic fit by IRLS; ridge 1.0 on all but the intercept; fixed 100 iterations. */
function logisticFit(X: number[][], y: number[], ridge = 1.0, iters = 100): number[] {
  const p = X[0]!.length;
  const rate = mean(y);
  const beta = new Array<number>(p).fill(0);
  beta[0] = Math.log(Math.max(rate, 0.01) / (1 - Math.max(rate, 0.01)));
  for (let it = 0; it < iters; it++) {
    const eta = X.map((row) => dot(row, beta));
    const mu = eta.map((e) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, e)))));
    const W = mu.map((m) => Math.max(m * (1 - m), 1e-6));
    const z = eta.map((e, i) => e + (y[i]! - mu[i]!) / W[i]!);
    const A = Array.from({ length: p }, () => new Array<number>(p).fill(0));
    const b = new Array<number>(p).fill(0);
    for (let i = 0; i < X.length; i++) {
      for (let j = 0; j < p; j++) {
        b[j]! += W[i]! * X[i]![j]! * z[i]!;
        for (let k = 0; k < p; k++) A[j]![k]! += W[i]! * X[i]![j]! * X[i]![k]!;
      }
    }
    for (let j = 1; j < p; j++) A[j]![j]! += ridge;
    const next = solveLinear(A, b);
    const delta = Math.max(...next.map((v, j) => Math.abs(v - beta[j]!)));
    for (let j = 0; j < p; j++) beta[j] = next[j]!;
    if (delta < 1e-10) break;
  }
  return beta;
}

interface TokenFit {
  beta: number[];
  feats: string[];
  stats: { m: number; sd: number }[];
  shareMap: Map<string, number>;
  peerRate: number;
}

function fitToken(train: SnapshotProtocol[], feats: string[], prep: Prepared): TokenFit {
  const peerRate = train.filter((p) => hasToken(p)).length / train.length;
  const shareMap = catShareMap(train, peerRate);
  const stats = feats.map((f) => {
    const vals = train.map((p) => pFeatureRaw(f, p, prep, shareMap, peerRate));
    const m = mean(vals);
    const sd = Math.sqrt(mean(vals.map((v) => (v - m) ** 2))) || 1;
    return { m, sd };
  });
  const X = train.map((p) => [1, ...feats.map((f, i) => (pFeatureRaw(f, p, prep, shareMap, peerRate) - stats[i]!.m) / stats[i]!.sd)]);
  const y = train.map((p) => (hasToken(p) ? 1 : 0));
  const beta = logisticFit(X, y);
  return { beta, feats, stats, shareMap, peerRate };
}

function predToken(fit: TokenFit, p: SnapshotProtocol, prep: Prepared): number {
  const x = [1, ...fit.feats.map((f, i) => (pFeatureRaw(f, p, prep, fit.shareMap, fit.peerRate) - fit.stats[i]!.m) / fit.stats[i]!.sd)];
  const e = Math.max(-30, Math.min(30, dot(x, fit.beta)));
  return 1 / (1 + Math.exp(-e));
}

const brier = (probs: number[], ys: number[]): number => mean(probs.map((pr, i) => (pr - ys[i]!) ** 2));

/** 10-fold cross-validated Brier (folds by slug order) of a P(token) feature set. */
function cvToken(feats: string[], prep: Prepared): number {
  const all = prep.peersFit;
  const probs = new Array<number>(all.length).fill(0);
  for (let f = 0; f < 10; f++) {
    const test = all.filter((_, i) => i % 10 === f);
    const train = all.filter((_, i) => i % 10 !== f);
    const fit = fitToken(train, feats, prep);
    test.forEach((p) => {
      probs[all.indexOf(p)] = predToken(fit, p, prep);
    });
  }
  return brier(probs, all.map((p) => (hasToken(p) ? 1 : 0)));
}

/** Walk-forward Brier: fit the older half (by listing date), test the newer half. */
function wfToken(feats: string[], prep: Prepared): number {
  const dated = prep.peersFit
    .filter((p) => ageDays(prep.asOf, p.listed_at) !== null)
    .sort((a, b) => ageDays(prep.asOf, b.listed_at)! - ageDays(prep.asOf, a.listed_at)! || (a.slug < b.slug ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const train = dated.slice(0, half);
  const test = dated.slice(half);
  const fit = fitToken(train, feats, prep);
  return brier(
    test.map((p) => predToken(fit, p, prep)),
    test.map((p) => (hasToken(p) ? 1 : 0)),
  );
}

function cvTokenBaseline(prep: Prepared): number {
  const all = prep.peersFit;
  const probs = new Array<number>(all.length).fill(0);
  for (let f = 0; f < 10; f++) {
    const train = all.filter((_, i) => i % 10 !== f);
    const rate = mean(train.map((p) => (hasToken(p) ? 1 : 0)));
    all.forEach((p, i) => {
      if (i % 10 === f) probs[i] = rate;
    });
  }
  return brier(probs, all.map((p) => (hasToken(p) ? 1 : 0)));
}
function wfTokenBaseline(prep: Prepared): number {
  const dated = prep.peersFit
    .filter((p) => ageDays(prep.asOf, p.listed_at) !== null)
    .sort((a, b) => ageDays(prep.asOf, b.listed_at)! - ageDays(prep.asOf, a.listed_at)! || (a.slug < b.slug ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const train = dated.slice(0, half);
  const test = dated.slice(half);
  const rate = mean(train.map((p) => (hasToken(p) ? 1 : 0)));
  return brier(
    test.map(() => rate),
    test.map((p) => (hasToken(p) ? 1 : 0)),
  );
}

/**
 * P(token)'s feature selection: start from the intercept alone; a feature is kept only when it
 * improves BOTH the 10-fold CV Brier and the walk-forward Brier.
 */
function selectTokenFeatures(prep: Prepared): { feats: string[]; trials: TermTrial[]; cv: number; wf: number } {
  const trials: TermTrial[] = [];
  let feats: string[] = [];
  let curCv = cvToken(feats, prep);
  let curWf = wfToken(feats, prep);
  let round = 0;
  for (;;) {
    round++;
    const options: { label: string; feats: string[]; cv: number; wf: number }[] = [];
    for (const f of P_FEATURE_ORDER) {
      if (feats.includes(f)) continue;
      const f2 = [...feats, f];
      options.push({ label: f, feats: f2, cv: cvToken(f2, prep), wf: wfToken(f2, prep) });
    }
    const keep = options
      .filter((o) => o.cv < curCv && o.wf < curWf)
      .sort((a, b) => a.cv + a.wf - (b.cv + b.wf) || (a.label < b.label ? -1 : 1))[0];
    for (const o of options) {
      const both = o.cv < curCv && o.wf < curWf;
      const selected = keep !== undefined && o.label === keep.label;
      trials.push({
        round,
        term: o.label,
        loo_or_cv: round4(o.cv),
        walk_forward: round4(o.wf),
        kept: selected,
        reason: selected
          ? 'selected: best of this round'
          : both
            ? 'passed both tests; another term won this round'
            : o.cv >= curCv && o.wf >= curWf
              ? 'dropped: neither blind test improves'
              : o.cv >= curCv
                ? 'dropped: cross-validation does not improve'
                : 'dropped: walk-forward does not improve',
      });
    }
    if (keep === undefined) break;
    feats = keep.feats;
    curCv = keep.cv;
    curWf = keep.wf;
  }
  return { feats, trials, cv: curCv, wf: curWf };
}

/** The full P(token) fit and validation, from the snapshot. */
function fitTokenOdds(prep: Prepared): FitStats['token'] {
  const { feats, trials, cv, wf } = selectTokenFeatures(prep);
  const full = fitToken(prep.peersFit, feats, prep);
  const probs = prep.peersFit.map((p) => predToken(full, p, prep));
  const ys = prep.peersFit.map((p) => (hasToken(p) ? 1 : 0));
  const acc = mean(probs.map((pr, i) => ((pr >= 0.5 ? 1 : 0) === ys[i] ? 1 : 0)));
  const ageStat = feats.includes('logAge') ? full.stats[feats.indexOf('logAge')]! : { m: 0, sd: 1 };
  return {
    n_peers: prep.peersFit.length,
    peer_rate: round4(full.peerRate),
    intercept: round4(full.beta[0]!),
    coef_log_age: feats.includes('logAge') ? round4(full.beta[1 + feats.indexOf('logAge')]!) : 0,
    coef_log_tvl: feats.includes('logTvl') ? round4(full.beta[1 + feats.indexOf('logTvl')]!) : 0,
    kept_features: feats,
    beta: full.beta.map((b) => round4(b)),
    feat_stats: full.stats.map((s) => ({ m: round4(s.m), sd: round4(s.sd) })),
    age_mean: round4(ageStat.m),
    age_sd: round4(ageStat.sd),
    cv_brier: round4(cv),
    walk_forward_brier: round4(wf),
    cv_baseline: round4(cvTokenBaseline(prep)),
    walk_forward_baseline: round4(wfTokenBaseline(prep)),
    accuracy_at_half: round4(acc),
    trials,
  };
}

// ---------------------------------------------------------------------------
// The board: implied = value-if-token x P(token), ranked.
// ---------------------------------------------------------------------------

/** The fitted models, ready to price one protocol. */
export interface FittedModels {
  valueSpec: ValueSpec;
  valueBeta: number[];
  tokenFit: TokenFit;
  residQ05: number;
  residQ95: number;
  prep: Prepared;
}

/** Price one protocol under the fitted models. */
export function impliedValue(
  p: SnapshotProtocol,
  models: FittedModels,
): { implied: number; valueIf: number; pToken: number; low: number; high: number; logTvl: number; logChains: number; logAge: number; age: number | null } {
  const { prep } = models;
  const x = [1, round4(logTvl(p)), ...models.valueSpec.regs.map((r) => round4(valueReg(r, p, prep)))];
  const logValueIf = dot(x, models.valueBeta);
  const valueIf = 10 ** logValueIf;
  const pToken = round4(predToken(models.tokenFit, p, prep));
  const implied = Math.max(1, Math.round(valueIf * pToken));
  const low = Math.max(1, Math.round(implied * 10 ** models.residQ05));
  const high = Math.max(1, Math.round(implied * 10 ** models.residQ95));
  const age = ageDays(prep.asOf, p.listed_at);
  return {
    implied,
    valueIf: Math.max(1, Math.round(valueIf)),
    pToken: round4(pToken),
    low,
    high,
    logTvl: round4(logTvl(p)),
    logChains: round4(logChains(p)),
    logAge: round4(logAgeOf(p, prep.asOf, prep.medianAge)),
    age,
  };
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, models: FittedModels): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug it names, ranked on the same model as the rest.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every rankable pre-token protocol below the floor, not just the biggest.
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, models);
    return { p, ...v };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      value_if_token_usd: s.valueIf,
      p_token: s.pToken,
      interval_low_usd: s.low,
      interval_high_usd: s.high,
      log_tvl: s.logTvl,
      log_chains: s.logChains,
      log_age: s.logAge,
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

// ---------------------------------------------------------------------------
// Farm plans: six steps, each with a cost and a time — and the numbers behind them.
// ---------------------------------------------------------------------------

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Keep the position open and check the protocol's own page before you move it.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** What one transaction costs on the protocol's chains, in dollars: L2s and Solana are near free. */
function gasUsdFor(p: SnapshotProtocol): number {
  const chains = p.chains.map((c) => c.toLowerCase());
  if (chains.length === 0) return 3;
  if (chains.every((c) => c === 'solana')) return 0.1;
  if (chains.every((c) => ['base', 'arbitrum', 'optimism', 'polygon', 'blast', 'mode', 'scroll', 'linea', 'zksync'].includes(c))) return 1;
  if (chains.includes('ethereum') && chains.length === 1) return 9;
  return 3;
}

function gasText(gas: number): string {
  if (gas < 1) return 'under $0.10';
  if (gas <= 1) return 'about $1';
  return `about $${gas}`;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Lend $${capital} of USDC to ${name} on ${chain} and leave the deposit earning.`;
  if (c.includes('dex') || c.includes('amm')) return `Add $${capital} of liquidity to ${name}'s deepest pool on ${chain} and keep the LP position.`;
  if (c.includes('yield') || c.includes('vault') || c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} of USDC into a ${name} vault on ${chain} and hold the vault shares.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name}, then put the bridged funds to work in its app.`;
  if (c.includes('stak') || c.includes('restak')) return `Stake $${capital} of the chain's native asset through ${name} and keep the staking receipt.`;
  if (c.includes('perp') || c.includes('deriv') || c.includes('option')) return `Post $${capital} of USDC as margin on ${name} and open one small hedged trade.`;
  if (c.includes('rwa')) return `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it.`;
  if (c.includes('stable')) return `Mint or hold $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('prediction')) return `Fund your account with $${capital} and take one small position in a ${name} market.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
  return `Put $${capital} of USDC to work in ${name} on ${chain} and keep the position open.`;
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list.
 * gas_usd and minutes are the numbers behind the words, so the dashboard can price the farm.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const gas = gasUsdFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.ceil(hold / 7);
  const action = actionFor(p, capital, chain);
  return [
    {
      text: `Open a fresh wallet for this farm alone and store its seed phrase offline, never in a screenshot or a chat.`,
      cost: 'nothing to open; under $2 of gas for the first transaction',
      time: '5 minutes',
      gas_usd: 2,
      minutes: 5,
    },
    {
      text: action,
      cost: `$${capital} of capital and ${gasText(gas)} of gas`,
      time: '15 minutes to set up',
      gas_usd: gas,
      minutes: 15,
    },
    {
      text: `Return once a week and make one real on-chain action: a deposit, a borrow, a swap or a vote.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
      gas_usd: 2 * weeks,
      minutes: 10 * weeks,
    },
    {
      text: `Keep the position open for at least ${hold} days so the activity spans more than one snapshot window.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
      gas_usd: 0,
      minutes: 0,
    },
    {
      text: `Check the protocol's own points or rewards page, and claim only through the link that page publishes, never pay anyone to claim for you.`,
      cost: 'free to check; a claim costs gas only',
      time: '10 minutes',
      gas_usd: gas,
      minutes: 10,
    },
    {
      text: `Log the wallet, the dates and every transaction hash, so you can repeat the farm or unwind it in one session.`,
      cost: 'nothing but the log',
      time: '5 minutes',
      gas_usd: 0,
      minutes: 5,
    },
  ];
}

/** A farm's costed verdict: total gas, active minutes, and dollars per active hour. */
export function farmVerdict(p: SnapshotProtocol, age: number | null): { gas_usd: number; minutes: number; usd_per_hour: number; capital: number } {
  const steps = farmSteps(p, age);
  const gas = steps.reduce((s, st) => s + st.gas_usd, 0);
  const minutes = steps.reduce((s, st) => s + st.minutes, 0);
  return { gas_usd: Math.round(gas * 100) / 100, minutes, usd_per_hour: Math.round((gas / Math.max(minutes / 60, 1 / 60)) * 100) / 100, capital: capitalFor(p) };
}

// ---------------------------------------------------------------------------
// The net farm verdict: what one wallet expects to keep, per active hour.
// ---------------------------------------------------------------------------

/** The launch is assumed to set aside this share of its implied value for early users. */
export const AIRDROP_POOL_SHARE = 0.05;
/** That pool is assumed to be split across this many qualifying wallets; one wallet is yours. */
export const QUALIFYING_WALLETS = 10_000;
/** Net dollars per active hour at or above which a farm earns a FARM. */
export const FARM_MIN_PER_HOUR = 20;
/** Net dollars per active hour at or above which a farm is a THIN; below it, a SKIP. */
export const THIN_MIN_PER_HOUR = 0;

/**
 * A farm's net verdict, from the row's own numbers: the expected capture for one wallet
 * (implied value x the pool share one wallet takes home) minus the plan's gas, spread over
 * the plan's active hours. The capital is not a cost — it comes back when the farm unwinds.
 * The band is read off the same rounded per-hour figure the dashboard prints.
 */
export function netFarmVerdict(implied: number, gas: number, minutes: number): { capture_usd: number; net_usd: number; net_per_hour: number; band: 'FARM' | 'THIN' | 'SKIP' } {
  const capture = implied * (AIRDROP_POOL_SHARE / QUALIFYING_WALLETS);
  const net = capture - gas;
  const perHour = Math.round((net / Math.max(minutes / 60, 1 / 60)) * 100) / 100;
  const band = perHour >= FARM_MIN_PER_HOUR ? 'FARM' : perHour >= THIN_MIN_PER_HOUR ? 'THIN' : 'SKIP';
  return { capture_usd: Math.round(capture * 100) / 100, net_usd: Math.round(net * 100) / 100, net_per_hour: perHour, band };
}

// ---------------------------------------------------------------------------
// Live view, set-aside view, reference multiples, and the dashboard payload.
// ---------------------------------------------------------------------------

/** The live-token protocols, by market cap, for the dashboard's Live view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** The pre-token protocols the board sets aside, with the reason each is no launch candidate. */
export function excludedRows(snapshot: Snapshot): ExcludedRow[] {
  return snapshot.protocols
    .filter((p) => isPreToken(p) && exclusionReason(p) !== null)
    .sort((a, b) => b.tvl_usd - a.tvl_usd)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      reason: exclusionReason(p)!,
    }));
}

/** Reference multiples by category (informational only — pricing comes from the fitted curve). */
export function referenceMultiples(snapshot: Snapshot, prep: Prepared): { global: number; table: CategoryMultiple[] } {
  const byCat = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of prep.liveFit) {
    const r = p.mcap_usd! / p.tvl_usd;
    all.push(r);
    const k = p.category ?? '';
    const list = byCat.get(k) ?? [];
    list.push(r);
    byCat.set(k, list);
  }
  const global = median(all);
  const table: CategoryMultiple[] = [...byCat.entries()]
    .map(([category, list]) => ({ category, multiple: round4(median(list)), live_count: list.length }))
    .sort((a, b) => b.live_count - a.live_count || (a.category < b.category ? -1 : 1));
  return { global: round4(global), table };
}

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow): RadarRow {
  const verdict = farmVerdict(
    { slug: row.slug, name: row.name, category: row.category, chains: row.chains, tvl_usd: row.tvl_usd, change_7d: row.change_7d, mcap_usd: row.mcap_usd, listed_at: row.listed_at, gecko_id: row.gecko_id, symbol: row.symbol },
    row.age_days,
  );
  const net = netFarmVerdict(row.implied_value_usd, verdict.gas_usd, verdict.minutes);
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    value_if_token_usd: row.model.value_if_token_usd,
    p_token: row.model.p_token,
    interval_low_usd: row.model.interval_low_usd,
    interval_high_usd: row.model.interval_high_usd,
    log_tvl: row.model.log_tvl,
    log_chains: row.model.log_chains,
    log_age: row.model.log_age,
    farm_gas_usd: verdict.gas_usd,
    farm_minutes: verdict.minutes,
    farm_usd_per_hour: verdict.usd_per_hour,
    farm_capital: verdict.capital,
    farm_capture_usd: net.capture_usd,
    farm_net_usd: net.net_usd,
    farm_net_per_hour: net.net_per_hour,
    farm_band: net.band,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const prep = prepare(snapshot);
  const { stats: valueFit, spec, beta } = fitValueCurve(prep);
  const tokenFit = fitTokenOdds(prep);
  const fullToken = fitToken(prep.peersFit, tokenFit.kept_features, prep);
  // Pricing uses the coefficients rounded to 4 decimals — the same numbers the dashboard
  // stores and recomputes from, so the page's check lands on the exact dollar.
  const models: FittedModels = {
    valueSpec: spec,
    valueBeta: beta.map((b) => round4(b)),
    tokenFit: { beta: tokenFit.beta, feats: tokenFit.kept_features, stats: tokenFit.feat_stats, shareMap: fullToken.shareMap, peerRate: fullToken.peerRate },
    residQ05: valueFit.resid_q05,
    residQ95: valueFit.resid_q95,
    prep,
  };
  const board = buildBoard(snapshot, models);
  const live = liveRows(snapshot);
  const excluded = excludedRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const ref = referenceMultiples(snapshot, prep);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    total_size: snapshot.protocols.length,
    live_total: snapshot.protocols.filter((p) => hasToken(p)).length,
    farm_model: { pool_share: AIRDROP_POOL_SHARE, qualifying_wallets: QUALIFYING_WALLETS, farm_min_per_hour: FARM_MIN_PER_HOUR, thin_min_per_hour: THIN_MIN_PER_HOUR },
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    excluded_size: excluded.length,
    global_multiple: ref.global,
    multiples: ref.table,
    fit: { value: valueFit, token: tokenFit },
    rows: board.map(radarRow),
    live,
    excluded,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
