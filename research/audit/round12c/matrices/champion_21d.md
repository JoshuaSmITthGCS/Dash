# Champion (21d) — leg verdicts (Round 12C)

6 of 8 legs have a backtest verdict; 0 hurt, 0 help, 6 inconclusive.

Backtest: horizon 21 sessions, sampled every 21 (overlap 1); train 2021-09-01→2024-01-02 (29), validation 2024-02-01→2025-04-01 (15); holdout (15 periods) untouched.
Common sample: 37,609 of 37,624 eligible ticker-periods (15 dropped). Compared legs carry 18% of nominal weight.

Live: Round 11 champion panel (backtest_signal_panel.json), not a prospective store; independent periods 59 of 24.

| Leg | Weight | Backtest verdict | Eff. N | Train Δ [CI] | Validation Δ [CI] | Live own IC | Live Δ [CI] | Live periods | Live label | Agreement |
|---|---|---|---|---|---|---|---|---|---|---|
| valuation | 22% | INCONCLUSIVE | – | – – | – – | +0.086 | +0.009 [-0.003, +0.022] | 59/24 | Inconclusive (interval spans 0) | no_verdict |
| profitability | 20% | INCONCLUSIVE | – | – – | – – | -0.017 | -0.001 [-0.002, +0.000] | 59/24 | Inconclusive (interval spans 0) | no_verdict |
| market_behavior | 18% | INCONCLUSIVE | 44.0 | – – | – – | +0.021 | -0.040 [-0.128, +0.033] | 59/24 | Inconclusive (interval spans 0) | no_verdict |
| financial_health | 12% | INCONCLUSIVE | – | – – | – – | +0.031 | +0.001 [-0.003, +0.006] | 59/24 | Inconclusive (interval spans 0) | no_verdict |
| growth | 9% | NOT_BACKTESTABLE | – | – – | – – | – | +0.000 [+0.000, +0.000] | 59/24 | Inconclusive (interval spans 0) | not_backtestable |
| capital_allocation | 8% | INCONCLUSIVE | – | – – | – – | -0.042 | -0.000 [-0.001, +0.001] | 59/24 | Inconclusive (interval spans 0) | no_verdict |
| accounting_quality | 8% | INCONCLUSIVE | – | – – | – – | -0.047 | -0.000 [-0.001, +0.000] | 59/24 | Inconclusive (interval spans 0) | no_verdict |
| news_sentiment | 4% | NOT_BACKTESTABLE | – | – – | – – | – | +0.000 [+0.000, +0.000] | 59/24 | Inconclusive (interval spans 0) | not_backtestable |

Verdict reasons:

- **valuation** — INCONCLUSIVE: 0 independent periods, below the floor of 24
- **profitability** — INCONCLUSIVE: 0 independent periods, below the floor of 24
- **market_behavior** — INCONCLUSIVE: drop-one interval missing in train or validation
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
