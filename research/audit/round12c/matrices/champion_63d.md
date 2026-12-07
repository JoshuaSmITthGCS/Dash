# Champion (63d) — leg verdicts (Round 12C)

6 of 8 legs have a backtest verdict; 0 hurt, 0 help, 6 inconclusive.

Backtest: horizon 63 sessions, sampled every 21 (overlap 3); train 2021-09-01→2023-10-02 (26), validation 2024-01-02→2024-12-02 (12); holdout (15 periods) untouched.
Common sample: 0 of 32,470 eligible ticker-periods (32,470 dropped). Compared legs carry 0% of nominal weight.

Live: Round 11 champion panel (backtest_signal_panel.json), not a prospective store; independent periods 19 of 24.

| Leg | Weight | Backtest verdict | Eff. N | Train Δ [CI] | Validation Δ [CI] | Live own IC | Live Δ [CI] | Live periods | Live label | Agreement |
|---|---|---|---|---|---|---|---|---|---|---|
| valuation | 22% | INCONCLUSIVE | – | – – | – – | +0.117 | +0.012 [+0.002, +0.026] | 19/24 | Too few periods (19 of 24) | no_verdict |
| profitability | 20% | INCONCLUSIVE | – | – – | – – | -0.061 | +0.000 [-0.001, +0.001] | 19/24 | Too few periods (19 of 24) | no_verdict |
| market_behavior | 18% | INCONCLUSIVE | 31.0 | – – | – – | +0.023 | -0.068 [-0.088, +0.043] | 19/24 | Too few periods (19 of 24) | no_verdict |
| financial_health | 12% | INCONCLUSIVE | – | – – | – – | +0.055 | +0.002 [-0.001, +0.005] | 19/24 | Too few periods (19 of 24) | no_verdict |
| growth | 9% | NOT_BACKTESTABLE | – | – – | – – | – | +0.000 [+0.000, +0.000] | 19/24 | Too few periods (19 of 24) | not_backtestable |
| capital_allocation | 8% | INCONCLUSIVE | – | – – | – – | -0.131 | -0.000 [-0.001, +0.000] | 19/24 | Too few periods (19 of 24) | no_verdict |
| accounting_quality | 8% | INCONCLUSIVE | – | – – | – – | -0.002 | +0.000 [-0.000, +0.001] | 19/24 | Too few periods (19 of 24) | no_verdict |
| news_sentiment | 4% | NOT_BACKTESTABLE | – | – – | – – | – | +0.000 [+0.000, +0.000] | 19/24 | Too few periods (19 of 24) | not_backtestable |

Verdict reasons:

- **valuation** — INCONCLUSIVE: 0 independent periods, below the floor of 24
- **profitability** — INCONCLUSIVE: 0 independent periods, below the floor of 24
- **market_behavior** — INCONCLUSIVE: 13 independent periods, below the floor of 24
- **financial_health** — INCONCLUSIVE: 0 independent periods, below the floor of 24
- **growth** — NOT_BACKTESTABLE: no growth-leg values in the committed panel (0 of 51,600 ticker-periods)
- **capital_allocation** — INCONCLUSIVE: 0 independent periods, below the floor of 24
- **accounting_quality** — INCONCLUSIVE: 0 independent periods, below the floor of 24
- **news_sentiment** — NOT_BACKTESTABLE: no historical news-sentiment archive before the live store began

Coverage-weighted share (nominal weight × coverage, renormalized; R11-P6):

- valuation: nominal 22%, effective 0%
- profitability: nominal 20%, effective 0%
- market_behavior: nominal 18%, effective 100%
- financial_health: nominal 12%, effective 0%
- growth: nominal 9%, effective 0%
- capital_allocation: nominal 8%, effective 0%
- accounting_quality: nominal 8%, effective 0%
- news_sentiment: nominal 4%, effective 0%
