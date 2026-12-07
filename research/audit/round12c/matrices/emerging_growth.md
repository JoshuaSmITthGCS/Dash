# Emerging growth — leg verdicts (Round 12C)

0 of 4 legs have a backtest verdict; 0 hurt, 0 help, 0 inconclusive.

Live: public/data/validation (prospective PIT store); independent periods 1 of 24.

| Leg | Weight | Backtest verdict | Eff. N | Train Δ [CI] | Validation Δ [CI] | Live own IC | Live Δ [CI] | Live periods | Live label | Agreement |
|---|---|---|---|---|---|---|---|---|---|---|
| growth_score | 35% | NOT_BACKTESTABLE | – | – – | – – | – | – – | 1/24 | Too few periods (1 of 24) | not_backtestable |
| margin_score | 20% | NOT_BACKTESTABLE | – | – – | – – | – | – – | 1/24 | Too few periods (1 of 24) | not_backtestable |
| strength_score | 20% | NOT_BACKTESTABLE | – | – – | – – | – | – – | 1/24 | Too few periods (1 of 24) | not_backtestable |
| contraction_score | 15% | NOT_BACKTESTABLE | – | – – | – – | – | – – | 1/24 | Too few periods (1 of 24) | not_backtestable |

Verdict reasons:

- **growth_score** — NOT_BACKTESTABLE: screen gate (PIT revenue growth) and growth/margin legs have no point-in-time adapter; PIT EDGAR data exists but no point-in-time adapter feeds this leg; the cached statements are current-as-reported and would leak restated numbers
- **margin_score** — NOT_BACKTESTABLE: screen gate (PIT revenue growth) and growth/margin legs have no point-in-time adapter; PIT EDGAR data exists but no point-in-time adapter feeds this leg; the cached statements are current-as-reported and would leak restated numbers
- **strength_score** — NOT_BACKTESTABLE: screen gate (PIT revenue growth) and growth/margin legs have no point-in-time adapter; PIT EDGAR data exists but no point-in-time adapter feeds this leg; the cached statements are current-as-reported and would leak restated numbers
- **contraction_score** — NOT_BACKTESTABLE: screen gate (PIT revenue growth) and growth/margin legs have no point-in-time adapter; PIT EDGAR data exists but no point-in-time adapter feeds this leg; the cached statements are current-as-reported and would leak restated numbers

Coverage-weighted share (nominal weight × coverage, renormalized; R11-P6):

- growth_score: nominal 35%, effective 0%
- margin_score: nominal 20%, effective 0%
- strength_score: nominal 20%, effective 0%
- contraction_score: nominal 15%, effective 0%
