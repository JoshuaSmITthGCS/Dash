# Momentum — leg verdicts (Round 12C)

5 of 5 legs have a backtest verdict; 0 hurt, 0 help, 5 inconclusive.

Backtest: horizon 21 sessions, sampled every 5 (overlap 5); train 2017-09-01→2021-12-23 (218), validation 2022-01-31→2024-03-12 (107); holdout (112 periods) untouched.
Common sample: 231,667 of 262,809 eligible ticker-periods (31,142 dropped). Compared legs carry 100% of nominal weight.

Live: public/data/validation (prospective PIT store); independent periods 3 of 24.

| Leg | Weight | Backtest verdict | Eff. N | Train Δ [CI] | Validation Δ [CI] | Live own IC | Live Δ [CI] | Live periods | Live label | Agreement |
|---|---|---|---|---|---|---|---|---|---|---|
| momentum_12_1 | 40% | INCONCLUSIVE | 124.4 | +0.006 [+0.000, +0.011] | +0.000 [-0.005, +0.006] | -0.125 | -0.033 [-0.055, -0.009] | 3/24 | Too few periods (3 of 24) | point estimates disagree (sample-size) |
| momentum_12_7 | 20% | INCONCLUSIVE | 106.6 | -0.001 [-0.009, +0.008] | +0.005 [-0.003, +0.014] | -0.086 | -0.017 [-0.028, -0.009] | 3/24 | Too few periods (3 of 24) | point estimates disagree (sample-size) |
| momentum_6_1 | 15% | INCONCLUSIVE | 135.8 | +0.001 [-0.005, +0.007] | -0.002 [-0.007, +0.004] | -0.070 | -0.002 [-0.015, +0.013] | 3/24 | Too few periods (3 of 24) | point estimates disagree (sample-size, regime) |
| high_52w_proximity | 15% | INCONCLUSIVE | 118.1 | -0.003 [-0.008, +0.002] | -0.002 [-0.009, +0.005] | +0.053 | +0.016 [+0.006, +0.029] | 3/24 | Too few periods (3 of 24) | point estimates disagree (sample-size) |
| industry_relative_momentum | 10% | INCONCLUSIVE | 110.0 | -0.000 [-0.002, +0.001] | -0.001 [-0.003, +0.002] | -0.076 | -0.003 [-0.006, -0.000] | 3/24 | Too few periods (3 of 24) | no_verdict |

Verdict reasons:

- **momentum_12_1** — INCONCLUSIVE: drop-one interval includes zero in at least one slice
- **momentum_12_7** — INCONCLUSIVE: drop-one interval includes zero in at least one slice
- **momentum_6_1** — INCONCLUSIVE: drop-one interval includes zero in at least one slice
- **high_52w_proximity** — INCONCLUSIVE: drop-one interval includes zero in at least one slice
- **industry_relative_momentum** — INCONCLUSIVE: drop-one interval includes zero in at least one slice

Pairwise leg correlations (mean cross-sectional Spearman, non-overlapping periods):

- momentum_12_1 / industry_relative_momentum: +0.79
- momentum_12_1 / momentum_12_7: +0.65
- momentum_12_1 / momentum_6_1: +0.64
- momentum_6_1 / high_52w_proximity: +0.62
- momentum_12_1 / high_52w_proximity: +0.60
- momentum_12_7 / industry_relative_momentum: +0.52
- momentum_6_1 / industry_relative_momentum: +0.51
- high_52w_proximity / industry_relative_momentum: +0.46
- momentum_12_7 / high_52w_proximity: +0.18
- momentum_12_7 / momentum_6_1: +0.01

Removing correlated pairs together (|ρ| ≥ 0.5):

- momentum_12_1 + momentum_12_7 (ρ +0.65): train Δ +0.008 [-0.013, +0.027], validation Δ +0.014 [-0.008, +0.035]
- momentum_12_1 + momentum_6_1 (ρ +0.64): train Δ +0.008 [-0.006, +0.023], validation Δ -0.004 [-0.017, +0.009]
- momentum_12_1 + high_52w_proximity (ρ +0.60): train Δ +0.000 [-0.009, +0.009], validation Δ -0.005 [-0.019, +0.009]
- momentum_12_1 + industry_relative_momentum (ρ +0.79): train Δ +0.007 [-0.000, +0.015], validation Δ -0.001 [-0.009, +0.007]
- momentum_12_7 + industry_relative_momentum (ρ +0.52): train Δ -0.001 [-0.010, +0.009], validation Δ +0.005 [-0.005, +0.015]
- momentum_6_1 + high_52w_proximity (ρ +0.62): train Δ -0.001 [-0.012, +0.009], validation Δ -0.004 [-0.017, +0.010]
- momentum_6_1 + industry_relative_momentum (ρ +0.51): train Δ +0.001 [-0.006, +0.008], validation Δ -0.003 [-0.008, +0.003]

Coverage-weighted share (nominal weight × coverage, renormalized; R11-P6):

- momentum_12_1: nominal 40%, effective 40%
- momentum_12_7: nominal 20%, effective 20%
- momentum_6_1: nominal 15%, effective 15%
- high_52w_proximity: nominal 15%, effective 15%
- industry_relative_momentum: nominal 10%, effective 9%
