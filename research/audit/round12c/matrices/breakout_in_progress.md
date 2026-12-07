# Breakout in progress — leg verdicts (Round 12C)

4 of 4 legs have a backtest verdict; 0 hurt, 0 help, 4 inconclusive.

Backtest: horizon 21 sessions, sampled every 5 (overlap 5); train 2017-09-01→2021-12-23 (218), validation 2022-01-31→2024-03-12 (107); holdout (112 periods) untouched.
Common sample: 57,638 of 57,638 eligible ticker-periods (0 dropped). Compared legs carry 100% of nominal weight.

Live: public/data/validation (prospective PIT store); independent periods 3 of 24.

| Leg | Weight | Backtest verdict | Eff. N | Train Δ [CI] | Validation Δ [CI] | Live own IC | Live Δ [CI] | Live periods | Live label | Agreement |
|---|---|---|---|---|---|---|---|---|---|---|
| burst | 40% | INCONCLUSIVE | 158.8 | +0.002 [-0.005, +0.009] | +0.005 [-0.007, +0.017] | -0.059 | -0.003 [-0.051, +0.039] | 3/24 | Too few periods (3 of 24) | point estimates disagree (sample-size) |
| accel_score | 30% | INCONCLUSIVE | 193.9 | +0.006 [+0.001, +0.012] | -0.000 [-0.008, +0.009] | -0.017 | +0.003 [-0.013, +0.023] | 3/24 | Too few periods (3 of 24) | no_verdict |
| trend | 20% | INCONCLUSIVE | 181.8 | -0.006 [-0.011, -0.002] | +0.001 [-0.005, +0.008] | -0.085 | -0.021 [-0.052, +0.009] | 3/24 | Too few periods (3 of 24) | no_verdict |
| volume | 10% | INCONCLUSIVE | 175.2 | +0.002 [-0.007, +0.011] | -0.006 [-0.015, +0.002] | +0.002 | -0.002 [-0.040, +0.040] | 3/24 | Too few periods (3 of 24) | no_verdict |

Verdict reasons:

- **burst** — INCONCLUSIVE: drop-one interval includes zero in at least one slice
- **accel_score** — INCONCLUSIVE: drop-one interval includes zero in at least one slice
- **trend** — INCONCLUSIVE: drop-one interval includes zero in at least one slice
- **volume** — INCONCLUSIVE: drop-one interval includes zero in at least one slice

Pairwise leg correlations (mean cross-sectional Spearman, non-overlapping periods):

- burst / accel_score: +0.78
- burst / trend: +0.45
- trend / volume: +0.25
- burst / volume: +0.08
- accel_score / trend: -0.08
- accel_score / volume: -0.06

Removing correlated pairs together (|ρ| ≥ 0.5):

- burst + accel_score (ρ +0.78): train Δ +0.018 [-0.001, +0.042], validation Δ +0.010 [-0.030, +0.053]

Coverage-weighted share (nominal weight × coverage, renormalized; R11-P6):

- burst: nominal 40%, effective 40%
- accel_score: nominal 30%, effective 30%
- trend: nominal 20%, effective 20%
- volume: nominal 10%, effective 10%
