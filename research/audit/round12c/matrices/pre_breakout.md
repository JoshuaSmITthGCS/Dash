# Pre-breakout — leg verdicts (Round 12C)

10 of 14 legs have a backtest verdict; 0 hurt, 0 help, 8 inconclusive, 2 regime-dependent.

Backtest: horizon 63 sessions, sampled every 5 (overlap 13); train 2017-09-01→2021-09-29 (206), validation 2021-12-31→2023-11-29 (97); holdout (110 periods) untouched.
Common sample: 146,775 of 234,075 eligible ticker-periods (87,300 dropped). Compared legs carry 55% of nominal weight.

Live: public/data/validation (prospective PIT store); independent periods 1 of 24.

| Leg | Weight | Backtest verdict | Eff. N | Train Δ [CI] | Validation Δ [CI] | Live own IC | Live Δ [CI] | Live periods | Live label | Agreement |
|---|---|---|---|---|---|---|---|---|---|---|
| insider_cluster_score | 20% | NOT_BACKTESTABLE | – | – – | – – | – | – – | 1/24 | Too few periods (1 of 24) | not_backtestable |
| short_interest_change | 13% | NOT_BACKTESTABLE | – | – – | – – | – | – – | 1/24 | Too few periods (1 of 24) | not_backtestable |
| earnings_acceleration | 10% | INCONCLUSIVE | 46.6 | -0.003 [-0.014, +0.008] | +0.003 [-0.005, +0.009] | – | – – | 1/24 | Too few periods (1 of 24) | no_verdict |
| high_52w_drawdown_sigmas | 8% | INCONCLUSIVE | 53.4 | -0.003 [-0.014, +0.011] | -0.001 [-0.014, +0.013] | – | – – | 1/24 | Too few periods (1 of 24) | no_verdict |
| momentum_12_1 | 8% | INCONCLUSIVE | 43.0 | +0.003 [-0.011, +0.016] | -0.000 [-0.012, +0.013] | – | – – | 1/24 | Too few periods (1 of 24) | no_verdict |
| revenue_acceleration | 7% | REGIME_DEPENDENT | 37.4 | +0.002 [-0.004, +0.008] | -0.001 [-0.007, +0.005] | – | – – | 1/24 | Too few periods (1 of 24) | no_verdict |
| roa_delta | 7% | NOT_BACKTESTABLE | – | – – | – – | – | – – | 1/24 | Too few periods (1 of 24) | not_backtestable |
| margin_turn | 5% | NOT_BACKTESTABLE | – | – – | – – | – | – – | 1/24 | Too few periods (1 of 24) | not_backtestable |
| standardized_unexpected_earnings | 5% | INCONCLUSIVE | 50.1 | -0.002 [-0.005, +0.000] | +0.000 [-0.005, +0.005] | – | – – | 1/24 | Too few periods (1 of 24) | no_verdict |
| industry_relative_momentum | 5% | INCONCLUSIVE | 41.0 | +0.001 [-0.003, +0.005] | +0.001 [-0.003, +0.004] | – | – – | 1/24 | Too few periods (1 of 24) | no_verdict |
| trailing_month_extension | 5% | REGIME_DEPENDENT | 130.2 | +0.000 [-0.006, +0.006] | +0.004 [-0.003, +0.010] | – | – – | 1/24 | Too few periods (1 of 24) | no_verdict |
| volume_ratio_5d_50d | 3% | INCONCLUSIVE | 119.0 | -0.001 [-0.002, +0.000] | +0.000 [-0.002, +0.004] | – | – – | 1/24 | Too few periods (1 of 24) | no_verdict |
| path_smoothness | 2% | INCONCLUSIVE | 40.3 | +0.001 [-0.002, +0.004] | -0.000 [-0.003, +0.002] | – | – – | 1/24 | Too few periods (1 of 24) | no_verdict |
| volatility_contraction | 1% | INCONCLUSIVE | 124.0 | +0.000 [-0.001, +0.001] | +0.000 [-0.001, +0.001] | – | – – | 1/24 | Too few periods (1 of 24) | no_verdict |

Verdict reasons:

- **insider_cluster_score** — NOT_BACKTESTABLE: no historical insider-cluster or short-interest snapshots are stored offline
- **short_interest_change** — NOT_BACKTESTABLE: no historical insider-cluster or short-interest snapshots are stored offline
- **earnings_acceleration** — INCONCLUSIVE: drop-one interval includes zero in at least one slice
- **high_52w_drawdown_sigmas** — INCONCLUSIVE: drop-one interval includes zero in at least one slice
- **momentum_12_1** — INCONCLUSIVE: drop-one interval includes zero in at least one slice
- **revenue_acceleration** — REGIME_DEPENDENT: helps in one regime only, interaction significant: rates
- **roa_delta** — NOT_BACKTESTABLE: PIT EDGAR data exists but no point-in-time adapter feeds this leg; the cached statements are current-as-reported and would leak restated numbers
- **margin_turn** — NOT_BACKTESTABLE: PIT EDGAR data exists but no point-in-time adapter feeds this leg; the cached statements are current-as-reported and would leak restated numbers
- **standardized_unexpected_earnings** — INCONCLUSIVE: drop-one interval includes zero in at least one slice
- **industry_relative_momentum** — INCONCLUSIVE: drop-one interval includes zero in at least one slice
- **trailing_month_extension** — REGIME_DEPENDENT: helps in one regime only, interaction significant: trend
- **volume_ratio_5d_50d** — INCONCLUSIVE: drop-one interval includes zero in at least one slice
- **path_smoothness** — INCONCLUSIVE: 23 independent periods, below the floor of 24
- **volatility_contraction** — INCONCLUSIVE: drop-one interval includes zero in at least one slice

Pairwise leg correlations (mean cross-sectional Spearman, non-overlapping periods):

- momentum_12_1 / industry_relative_momentum: +0.78
- momentum_12_1 / path_smoothness: +0.70
- high_52w_drawdown_sigmas / momentum_12_1: +0.63
- earnings_acceleration / standardized_unexpected_earnings: +0.63
- industry_relative_momentum / path_smoothness: +0.53
- high_52w_drawdown_sigmas / trailing_month_extension: -0.51
- high_52w_drawdown_sigmas / industry_relative_momentum: +0.49
- high_52w_drawdown_sigmas / path_smoothness: +0.48
- volume_ratio_5d_50d / volatility_contraction: -0.26
- earnings_acceleration / revenue_acceleration: +0.25
- standardized_unexpected_earnings / momentum_12_1: +0.20
- revenue_acceleration / standardized_unexpected_earnings: +0.18
- standardized_unexpected_earnings / industry_relative_momentum: +0.17
- trailing_month_extension / volatility_contraction: +0.15
- standardized_unexpected_earnings / high_52w_drawdown_sigmas: +0.14
- standardized_unexpected_earnings / path_smoothness: +0.13
- revenue_acceleration / momentum_12_1: +0.13
- momentum_12_1 / trailing_month_extension: -0.13
- revenue_acceleration / high_52w_drawdown_sigmas: +0.12
- revenue_acceleration / industry_relative_momentum: +0.10
- industry_relative_momentum / trailing_month_extension: -0.10
- revenue_acceleration / path_smoothness: +0.09
- trailing_month_extension / path_smoothness: -0.07
- earnings_acceleration / high_52w_drawdown_sigmas: +0.07
- earnings_acceleration / momentum_12_1: +0.07
- high_52w_drawdown_sigmas / volatility_contraction: -0.06
- trailing_month_extension / volume_ratio_5d_50d: +0.05
- earnings_acceleration / industry_relative_momentum: +0.05
- standardized_unexpected_earnings / trailing_month_extension: -0.05
- earnings_acceleration / path_smoothness: +0.03
- revenue_acceleration / trailing_month_extension: -0.03
- volume_ratio_5d_50d / path_smoothness: +0.03
- momentum_12_1 / volume_ratio_5d_50d: +0.02
- earnings_acceleration / trailing_month_extension: -0.02
- industry_relative_momentum / volume_ratio_5d_50d: +0.02
- standardized_unexpected_earnings / volume_ratio_5d_50d: +0.01
- standardized_unexpected_earnings / volatility_contraction: -0.01
- momentum_12_1 / volatility_contraction: -0.01
- earnings_acceleration / volatility_contraction: +0.01
- earnings_acceleration / volume_ratio_5d_50d: +0.01
- revenue_acceleration / volume_ratio_5d_50d: +0.00
- revenue_acceleration / volatility_contraction: -0.00
- high_52w_drawdown_sigmas / volume_ratio_5d_50d: -0.00
- industry_relative_momentum / volatility_contraction: -0.00
- path_smoothness / volatility_contraction: -0.00

Removing correlated pairs together (|ρ| ≥ 0.5):

- earnings_acceleration + standardized_unexpected_earnings (ρ +0.63): train Δ -0.006 [-0.018, +0.008], validation Δ +0.004 [-0.007, +0.014]
- high_52w_drawdown_sigmas + momentum_12_1 (ρ +0.63): train Δ -0.002 [-0.029, +0.024], validation Δ -0.002 [-0.033, +0.032]
- high_52w_drawdown_sigmas + trailing_month_extension (ρ -0.51): train Δ -0.002 [-0.011, +0.007], validation Δ +0.003 [-0.005, +0.012]
- momentum_12_1 + industry_relative_momentum (ρ +0.78): train Δ +0.005 [-0.017, +0.024], validation Δ +0.001 [-0.015, +0.019]
- momentum_12_1 + path_smoothness (ρ +0.70): train Δ +0.004 [-0.014, +0.019], validation Δ -0.001 [-0.017, +0.017]
- industry_relative_momentum + path_smoothness (ρ +0.53): train Δ +0.002 [-0.005, +0.009], validation Δ +0.001 [-0.004, +0.006]

Coverage-weighted share (nominal weight × coverage, renormalized; R11-P6):

- insider_cluster_score: nominal 20%, effective 0%
- short_interest_change: nominal 13%, effective 0%
- earnings_acceleration: nominal 10%, effective 19%
- high_52w_drawdown_sigmas: nominal 8%, effective 16%
- momentum_12_1: nominal 8%, effective 16%
- revenue_acceleration: nominal 7%, effective 12%
- roa_delta: nominal 7%, effective 0%
- margin_turn: nominal 5%, effective 0%
- standardized_unexpected_earnings: nominal 5%, effective 7%
- industry_relative_momentum: nominal 5%, effective 8%
- trailing_month_extension: nominal 5%, effective 10%
- volume_ratio_5d_50d: nominal 3%, effective 6%
- path_smoothness: nominal 2%, effective 4%
- volatility_contraction: nominal 1%, effective 2%
