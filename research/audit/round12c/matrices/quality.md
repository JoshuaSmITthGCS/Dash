# Quality — leg verdicts (Round 12C)

4 of 4 legs have a backtest verdict; 0 hurt, 0 help, 4 inconclusive.

Backtest: horizon 63 sessions, sampled every 21 (overlap 3); train 2021-09-01→2023-10-02 (26), validation 2024-01-02→2024-12-02 (12); holdout (15 periods) untouched.
Common sample: 0 of 32,470 eligible ticker-periods (32,470 dropped). Compared legs carry 0% of nominal weight.

Live: public/data/validation (prospective PIT store); independent periods 1 of 24.

| Leg | Weight | Backtest verdict | Eff. N | Train Δ [CI] | Validation Δ [CI] | Live own IC | Live Δ [CI] | Live periods | Live label | Agreement |
|---|---|---|---|---|---|---|---|---|---|---|
| profitability | 35% | INCONCLUSIVE | – | – – | – – | – | – – | 1/24 | Too few periods (1 of 24) | no_verdict |
| financial_health | 30% | INCONCLUSIVE | – | – – | – – | – | – – | 1/24 | Too few periods (1 of 24) | no_verdict |
| accounting_quality | 20% | INCONCLUSIVE | – | – – | – – | – | – – | 1/24 | Too few periods (1 of 24) | no_verdict |
| capital_allocation | 15% | INCONCLUSIVE | – | – – | – – | – | – – | 1/24 | Too few periods (1 of 24) | no_verdict |

Verdict reasons:

- **profitability** — INCONCLUSIVE: 0 independent periods, below the floor of 24
- **financial_health** — INCONCLUSIVE: 0 independent periods, below the floor of 24
- **accounting_quality** — INCONCLUSIVE: 0 independent periods, below the floor of 24
- **capital_allocation** — INCONCLUSIVE: 0 independent periods, below the floor of 24

Coverage-weighted share (nominal weight × coverage, renormalized; R11-P6):

- profitability: nominal 35%, effective 0%
- financial_health: nominal 30%, effective 0%
- accounting_quality: nominal 20%, effective 0%
- capital_allocation: nominal 15%, effective 0%
