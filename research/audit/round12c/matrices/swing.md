# Swing — leg verdicts (Round 12C)

4 of 5 legs have a backtest verdict; 0 hurt, 0 help, 3 inconclusive, 1 regime-dependent.

Backtest: horizon 10 sessions, sampled every 5 (overlap 2); train 2017-09-01→2022-01-24 (222), validation 2022-02-07→2024-04-17 (111); holdout (112 periods) untouched.
Common sample: 160,768 of 220,390 eligible ticker-periods (59,622 dropped). Compared legs carry 75% of nominal weight.

Live: public/data/validation (prospective PIT store); independent periods 6 of 24.

| Leg | Weight | Backtest verdict | Eff. N | Train Δ [CI] | Validation Δ [CI] | Live own IC | Live Δ [CI] | Live periods | Live label | Agreement |
|---|---|---|---|---|---|---|---|---|---|---|
| pead_drift | 30% | INCONCLUSIVE | 213.3 | +0.009 [-0.002, +0.020] | -0.002 [-0.017, +0.012] | -0.087 | -0.089 [-0.172, -0.005] | 6/24 | Too few periods (6 of 24) | point estimates disagree (sample-size, reconstruction-fidelity) |
| analyst_revision | 25% | NOT_BACKTESTABLE | – | – – | – – | -0.025 | -0.019 [-0.058, +0.015] | 6/24 | Too few periods (6 of 24) | not_backtestable |
| high_volume_premium | 20% | REGIME_DEPENDENT | 225.2 | -0.001 [-0.007, +0.004] | +0.007 [-0.000, +0.015] | +0.038 | +0.027 [+0.004, +0.048] | 6/24 | Too few periods (6 of 24) | no_verdict |
| high_52w_proximity | 15% | INCONCLUSIVE | 228.7 | -0.006 [-0.018, +0.006] | -0.001 [-0.017, +0.016] | -0.010 | -0.001 [-0.031, +0.029] | 6/24 | Too few periods (6 of 24) | no_verdict |
| short_term_reversal | 10% | INCONCLUSIVE | 333.0 | +0.001 [-0.004, +0.007] | +0.004 [-0.003, +0.011] | +0.051 | +0.010 [-0.004, +0.025] | 6/24 | Too few periods (6 of 24) | no_verdict |

Verdict reasons:

- **pead_drift** — INCONCLUSIVE: drop-one interval includes zero in at least one slice
- **analyst_revision** — NOT_BACKTESTABLE: estimate history is not stored: the estimate store collects forward only, so a consensus or revision as of a past date cannot be read
- **high_volume_premium** — REGIME_DEPENDENT: helps in one regime only, interaction significant: era_2021_03
- **high_52w_proximity** — INCONCLUSIVE: drop-one interval includes zero in at least one slice
- **short_term_reversal** — INCONCLUSIVE: drop-one interval includes zero in at least one slice

Pairwise leg correlations (mean cross-sectional Spearman, non-overlapping periods):

- high_52w_proximity / short_term_reversal: -0.31
- pead_drift / high_52w_proximity: +0.15
- high_volume_premium / high_52w_proximity: -0.03
- pead_drift / short_term_reversal: -0.02
- high_volume_premium / short_term_reversal: +0.01
- pead_drift / high_volume_premium: +0.00

Coverage-weighted share (nominal weight × coverage, renormalized; R11-P6):

- pead_drift: nominal 30%, effective 33%
- analyst_revision: nominal 25%, effective 0%
- high_volume_premium: nominal 20%, effective 30%
- high_52w_proximity: nominal 15%, effective 22%
- short_term_reversal: nominal 10%, effective 15%
