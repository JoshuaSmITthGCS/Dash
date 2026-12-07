# Earnings timeliness — leg verdicts (Round 12C)

5 of 15 legs have a backtest verdict; 0 hurt, 0 help, 4 inconclusive, 1 regime-dependent.

Backtest: horizon 21 sessions, sampled every 5 (overlap 5); train 2017-09-01→2021-12-23 (218), validation 2022-01-31→2024-03-12 (107); holdout (112 periods) untouched.
Common sample: 232,929 of 264,272 eligible ticker-periods (31,343 dropped). Compared legs carry 25% of nominal weight.

Live: public/data/validation (prospective PIT store); independent periods 3 of 24.

| Leg | Weight | Backtest verdict | Eff. N | Train Δ [CI] | Validation Δ [CI] | Live own IC | Live Δ [CI] | Live periods | Live label | Agreement |
|---|---|---|---|---|---|---|---|---|---|---|
| momentum_12_1 | 8% | INCONCLUSIVE | 124.3 | +0.010 [-0.003, +0.021] | +0.010 [-0.005, +0.023] | -0.253 | -0.084 [-0.165, +0.013] | 3/24 | Too few periods (3 of 24) | point estimates disagree (sample-size) |
| risk_tradability | 5% | INCONCLUSIVE | 99.3 | -0.007 [-0.018, +0.002] | -0.004 [-0.016, +0.008] | +0.064 | +0.000 [-0.020, +0.018] | 3/24 | Too few periods (3 of 24) | point estimates disagree (sample-size) |
| momentum_6_1 | 4% | REGIME_DEPENDENT | 136.0 | +0.003 [-0.004, +0.009] | -0.001 [-0.006, +0.005] | -0.112 | -0.009 [-0.040, +0.026] | 3/24 | Too few periods (3 of 24) | point estimates disagree (sample-size, regime) |
| high_52w_proximity | 4% | INCONCLUSIVE | 118.0 | -0.004 [-0.009, +0.001] | -0.001 [-0.007, +0.005] | +0.007 | +0.011 [-0.028, +0.038] | 3/24 | Too few periods (3 of 24) | point estimates disagree (sample-size) |
| industry_relative_momentum | 4% | INCONCLUSIVE | 110.1 | +0.002 [-0.001, +0.006] | +0.002 [-0.004, +0.006] | -0.176 | -0.025 [-0.042, -0.005] | 3/24 | Too few periods (3 of 24) | point estimates disagree (sample-size) |
| revision_magnitude | 15% | NOT_BACKTESTABLE | – | – – | – – | +0.001 | +0.013 [-0.035, +0.059] | 3/24 | Too few periods (3 of 24) | not_backtestable |
| revision_agreement | 12% | NOT_BACKTESTABLE | – | – – | – – | +0.018 | +0.018 [-0.006, +0.044] | 3/24 | Too few periods (3 of 24) | not_backtestable |
| industry_revision_breadth | 10% | NOT_BACKTESTABLE | – | – – | – – | -0.086 | -0.052 [-0.123, +0.029] | 3/24 | Too few periods (3 of 24) | not_backtestable |
| revision_acceleration | 8% | NOT_BACKTESTABLE | – | – – | – – | – | -0.000 [-0.005, +0.005] | 3/24 | Too few periods (3 of 24) | not_backtestable |
| eps_surprise | 8% | NOT_BACKTESTABLE | – | – – | – – | – | +0.000 [+0.000, +0.000] | 3/24 | Too few periods (3 of 24) | not_backtestable |
| fresh_estimate_delta | 5% | NOT_BACKTESTABLE | – | – – | – – | – | +0.000 [+0.000, +0.000] | 3/24 | Too few periods (3 of 24) | not_backtestable |
| dispersion_trend | 5% | NOT_BACKTESTABLE | – | – – | – – | – | +0.000 [-0.002, +0.003] | 3/24 | Too few periods (3 of 24) | not_backtestable |
| post_earnings_drift | 5% | NOT_BACKTESTABLE | – | – – | – – | – | +0.000 [+0.000, +0.000] | 3/24 | Too few periods (3 of 24) | not_backtestable |
| surprise_consistency | 4% | NOT_BACKTESTABLE | – | – – | – – | – | +0.000 [+0.000, +0.000] | 3/24 | Too few periods (3 of 24) | not_backtestable |
| revenue_surprise | 3% | NOT_BACKTESTABLE | – | – – | – – | – | +0.000 [+0.000, +0.000] | 3/24 | Too few periods (3 of 24) | not_backtestable |

Verdict reasons:

- **momentum_12_1** — INCONCLUSIVE: drop-one interval includes zero in at least one slice
- **risk_tradability** — INCONCLUSIVE: drop-one interval includes zero in at least one slice
- **momentum_6_1** — REGIME_DEPENDENT: helps in one regime only, interaction significant: era_2021_03
- **high_52w_proximity** — INCONCLUSIVE: drop-one interval includes zero in at least one slice
- **industry_relative_momentum** — INCONCLUSIVE: drop-one interval includes zero in at least one slice
- **revision_magnitude** — NOT_BACKTESTABLE: estimate history is not stored: the estimate store collects forward only, so a consensus or revision as of a past date cannot be read
- **revision_agreement** — NOT_BACKTESTABLE: estimate history is not stored: the estimate store collects forward only, so a consensus or revision as of a past date cannot be read
- **industry_revision_breadth** — NOT_BACKTESTABLE: estimate history is not stored: the estimate store collects forward only, so a consensus or revision as of a past date cannot be read
- **revision_acceleration** — NOT_BACKTESTABLE: estimate history is not stored: the estimate store collects forward only, so a consensus or revision as of a past date cannot be read
- **eps_surprise** — NOT_BACKTESTABLE: estimate history is not stored: the estimate store collects forward only, so a consensus or revision as of a past date cannot be read
- **fresh_estimate_delta** — NOT_BACKTESTABLE: estimate history is not stored: the estimate store collects forward only, so a consensus or revision as of a past date cannot be read
- **dispersion_trend** — NOT_BACKTESTABLE: estimate history is not stored: the estimate store collects forward only, so a consensus or revision as of a past date cannot be read
- **post_earnings_drift** — NOT_BACKTESTABLE: estimate history is not stored: the estimate store collects forward only, so a consensus or revision as of a past date cannot be read
- **surprise_consistency** — NOT_BACKTESTABLE: estimate history is not stored: the estimate store collects forward only, so a consensus or revision as of a past date cannot be read
- **revenue_surprise** — NOT_BACKTESTABLE: estimate history is not stored: the estimate store collects forward only, so a consensus or revision as of a past date cannot be read

Pairwise leg correlations (mean cross-sectional Spearman, non-overlapping periods):

- momentum_12_1 / industry_relative_momentum: +0.79
- momentum_12_1 / momentum_6_1: +0.64
- momentum_6_1 / high_52w_proximity: +0.62
- momentum_12_1 / high_52w_proximity: +0.60
- momentum_6_1 / industry_relative_momentum: +0.52
- high_52w_proximity / industry_relative_momentum: +0.47
- high_52w_proximity / risk_tradability: +0.34
- momentum_12_1 / risk_tradability: +0.11
- momentum_6_1 / risk_tradability: +0.09
- industry_relative_momentum / risk_tradability: +0.06

Removing correlated pairs together (|ρ| ≥ 0.5):

- momentum_12_1 + momentum_6_1 (ρ +0.64): train Δ +0.018 [-0.004, +0.038], validation Δ +0.012 [-0.009, +0.032]
- momentum_12_1 + high_52w_proximity (ρ +0.60): train Δ +0.005 [-0.009, +0.019], validation Δ +0.011 [-0.004, +0.025]
- momentum_12_1 + industry_relative_momentum (ρ +0.79): train Δ +0.015 [-0.005, +0.033], validation Δ +0.016 [-0.006, +0.037]
- momentum_6_1 + high_52w_proximity (ρ +0.62): train Δ -0.002 [-0.012, +0.009], validation Δ -0.002 [-0.012, +0.009]
- momentum_6_1 + industry_relative_momentum (ρ +0.52): train Δ +0.006 [-0.004, +0.016], validation Δ +0.001 [-0.007, +0.008]

Coverage-weighted share (nominal weight × coverage, renormalized; R11-P6):

- momentum_12_1: nominal 8%, effective 33%
- risk_tradability: nominal 5%, effective 20%
- momentum_6_1: nominal 4%, effective 16%
- high_52w_proximity: nominal 4%, effective 16%
- industry_relative_momentum: nominal 4%, effective 14%
- revision_magnitude: nominal 15%, effective 0%
- revision_agreement: nominal 12%, effective 0%
- industry_revision_breadth: nominal 10%, effective 0%
- revision_acceleration: nominal 8%, effective 0%
- eps_surprise: nominal 8%, effective 0%
- fresh_estimate_delta: nominal 5%, effective 0%
- dispersion_trend: nominal 5%, effective 0%
- post_earnings_drift: nominal 5%, effective 0%
- surprise_consistency: nominal 4%, effective 0%
- revenue_surprise: nominal 3%, effective 0%
