# Round 12C verdict rule (frozen 2026-12-07, before any result)

Code: `pipeline/leg_verdicts.py`. This file and that module were committed before any Round 12C
statistic was computed. A later change to a threshold counts as a new trial and must be
recorded in `pipeline/experiment_registry.py`.

## Definitions

- **delta** = composite rank IC with the leg − composite rank IC with the leg removed and the
  remaining weights renormalized, on the same tickers and periods. Positive means the leg adds
  predictive power.
- **Common sample**: only ticker-periods where every leg being compared resolved. Drops are
  counted and reported (fixes the R7 §4.3 sample-composition artifact).
- **Intervals**: 95% circular block bootstrap, block ≥ ceil(horizon / sampling step), paired
  by period for deltas.
- **Slices**: chronological train 50% / validation 25% / holdout 25% (`optimization_harness.Panel`).
  Verdicts read train and validation only. The holdout is read once, in Step 7, after every
  choice is frozen.
- **Independent periods**: start dates spaced at least one horizon apart.
- **Family size** for Bonferroni: 80 leg tests. Floor |t| = 3.42 (two-sided α = 0.05). BH q-values
  are reported next to every t.

## Rule (evaluated in this order)

1. **NOT_BACKTESTABLE** — the leg cannot be rebuilt point-in-time offline (Step 1 map). No
   statistic is computed or shown.
2. **INCONCLUSIVE (thin)** — fewer than 24 independent periods across train + validation, or a
   drop-one interval is missing in either slice.
3. **REGIME_DEPENDENT** — for at least one regime split (pre/post 2021-03, SPY bull/bear,
   falling/rising rates), the delta interval is entirely above 0 on exactly one side, and the
   interval on the difference between sides excludes 0.
4. **HURTS** — delta interval entirely below 0 in train **and** in validation, and the
   standalone IC interval does not lie entirely above 0. (If standalone IC is significantly
   positive, the leg is redundant, not harmful, so the result is INCONCLUSIVE.)
5. **HELPS** — delta interval entirely above 0 in train **and** in validation, and the standalone
   Newey-West t is above the Bonferroni floor.
6. **INCONCLUSIVE** — everything else, including a sign disagreement between train and
   validation. This is the default.

## Live labels

The live attribution panel no longer prints "Earns its weight" or "Hurts composite" from a
point estimate. It prints:

- "Too few periods (n of 24)" when live effective periods are below 24.
- Otherwise "Hurts" / "Helps" only when the bootstrap interval on the live delta excludes 0.
- "Inconclusive" in all other cases.

Live data alone never produces HURTS or HELPS below 24 effective periods.

## Agreement

- **agree** — backtest HELPS or HURTS matches the live interval label.
- **disagree** — the two point opposite ways.
- **no_verdict** — either side is inconclusive or has too few periods.
- **not_backtestable** — the leg has no backtest.

Each disagreement is tagged **sample-size**, **regime**, or **reconstruction-fidelity**.
