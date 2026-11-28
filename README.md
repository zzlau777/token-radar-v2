# token-radar-v2

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/zzlau777/token-radar-v2/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/zzlau777/token-radar-v2/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar (model radar-3): every pre-token protocol in the sealed DefiLlama snapshot, ranked by the implied value of its launch — a fitted two-part model, not hand-set multiples — with a six-step costed farm plan for each one, and a net farm verdict on every row: what one wallet expects to keep, per active hour, after the plan's gas.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
```

The snapshot comes from the competition kit (`token-radar-01-kit/input/snapshot.json`). The program needs Node 22.18 or later and nothing else: it reads the snapshot, writes the ranked board to `out/board.json`, the dashboard data to `out/data.js`, copies `dashboard/` and `screenshots/` to `out/`, and writes `out/dossier.json`.

## How the value is priced

```
implied = value-if-token × P(token)
value-if-token = 10^(5.2583 + 0.3578×log10(TVL) − 0.1369×log10(chains) − 0.3379×log10(age))
P(token) = 1 / (1 + e^(−(0.197 + 0.773×z(log age) + 0.288×z(log TVL))))
```

The value curve is an OLS fit in log space over the 92 comparable live tokens (live, not a wrapped product, not a versioned pool). P(token) is a logistic fit over 442 comparable peers. A protocol counts as tokenized when the snapshot records any token field for it (market cap, Gecko id or symbol) — the snapshot's own rule. Terms are tried round by round on two blind tests — leave-one-out and walk-forward: a term enters the model only when it improves both in its round, and the best such term wins the round. Nothing is hand-set except the candidate lists and the keep rule: the coefficients, the kept terms and the validation numbers are all computed from the sealed snapshot at run time.

## Validation (all computed from the snapshot, shown on the dashboard)

| Check | This model | Flat multiple | radar-2 |
| --- | --- | --- | --- |
| Value curve, leave-one-out typical error | ×3.04 | ×4.65 | ×5.52 |
| Value curve, walk-forward typical error | ×2.04 | ×4.52 | ×5.27 |
| P(token), 10-fold CV Brier | 0.2145 | 0.2476 (baseline) | — |
| P(token), walk-forward Brier | 0.2492 | 0.3523 (baseline) | — |

Intervals from leave-one-out residuals: 47.8% of held-out market caps fall inside the printed P25–P75 (nominal 50%), 88.0% inside P10–P90 (nominal 80%), 48.9% within ×3 of the point estimate. Slope β = 0.3578 (200× bootstrap 0.353 ± 0.132).

Dropped on the blind tests, with the numbers on the dashboard: 7-day growth and the category effect (value curve); 7-day growth, category token-share and log chains (P(token)).

The board covers all 40 watchlist protocols plus every other launchable pre-token protocol in the snapshot (198 rows); wrapped, staked, bridged and exchange products are set aside with their reasons, and the 24 biggest live tokens are shown at the market's own value.

## Farm verdicts and the full accounting

Every row is banded FARM, THIN or SKIP from its own numbers, under assumptions the dashboard's method section prints: the launch sets aside 5% of its implied value for early users, split across 10,000 qualifying wallets, so one wallet's expected capture is implied value × 5% ÷ 10,000; the net is that capture minus the plan's gas (capital returns on unwind and is not a cost), spread over the plan's active minutes — FARM at ≥ $20/h, THIN from $0/h, SKIP below. On this snapshot: 27 FARM, 84 THIN, 87 SKIP.

The accounting closes over the whole snapshot: 758 protocols = 198 ranked + 416 already trading + 144 set aside, and the dashboard's cover strip prints the validation numbers (LOO ×3.04, walk-forward ×2.04, CV Brier 0.2145, interval coverage) next to that ledger.

---

<sub>Entered on [make.fun](https://make.fun/?ref=nb2670a0&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
