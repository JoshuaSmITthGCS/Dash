# Round 12C — backtest vs live disagreements

Listed first: interval-level disagreements (backtest HELPS/HURTS, or both backtest slice intervals on one side of zero, against the opposite live label). Then point-estimate disagreements, where neither side is significant. Point-estimate disagreements are not evidence about the leg; they explain why the old live labels should not be read as verdicts.

## Interval-level disagreements: 0

None. No leg has a backtest HELPS or HURTS verdict, and no leg has both backtest slice intervals on the opposite side of zero from its live point label.

## Point-estimate disagreements: 11

| Screen | Leg | Weight | Live Δ [CI] | Live periods | Backtest pooled Δ | Train Δ [CI] | Validation Δ [CI] | Backtest verdict | Tags |
|---|---|---|---|---|---|---|---|---|---|
| Swing | pead_drift | 30% | -0.089 [-0.172, -0.005] | 6/24 | +0.005 | +0.009 [-0.002, +0.020] | -0.002 [-0.017, +0.012] | INCONCLUSIVE | sample-size, reconstruction-fidelity |
| Momentum | momentum_12_1 | 40% | -0.033 [-0.055, -0.009] | 3/24 | +0.004 | +0.006 [+0.000, +0.011] | +0.000 [-0.005, +0.006] | INCONCLUSIVE | sample-size |
| Earnings timeliness | momentum_12_1 | 8% | -0.084 [-0.165, +0.013] | 3/24 | +0.010 | +0.010 [-0.003, +0.021] | +0.010 [-0.005, +0.023] | INCONCLUSIVE | sample-size |
| Momentum | momentum_12_7 | 20% | -0.017 [-0.028, -0.009] | 3/24 | +0.001 | -0.001 [-0.009, +0.008] | +0.005 [-0.003, +0.014] | INCONCLUSIVE | sample-size |
| Momentum | high_52w_proximity | 15% | +0.016 [+0.006, +0.029] | 3/24 | -0.003 | -0.003 [-0.008, +0.002] | -0.002 [-0.009, +0.005] | INCONCLUSIVE | sample-size |
| Breakout in progress | burst | 40% | -0.003 [-0.051, +0.039] | 3/24 | +0.003 | +0.002 [-0.005, +0.009] | +0.005 [-0.007, +0.017] | INCONCLUSIVE | sample-size |
| Earnings timeliness | industry_relative_momentum | 4% | -0.025 [-0.042, -0.005] | 3/24 | +0.002 | +0.002 [-0.001, +0.006] | +0.002 [-0.004, +0.006] | INCONCLUSIVE | sample-size |
| Earnings timeliness | high_52w_proximity | 4% | +0.011 [-0.028, +0.038] | 3/24 | -0.003 | -0.004 [-0.009, +0.001] | -0.001 [-0.007, +0.005] | INCONCLUSIVE | sample-size |
| Earnings timeliness | momentum_6_1 | 4% | -0.009 [-0.040, +0.026] | 3/24 | +0.001 | +0.003 [-0.004, +0.009] | -0.001 [-0.006, +0.005] | REGIME_DEPENDENT | sample-size, regime |
| Momentum | momentum_6_1 | 15% | -0.002 [-0.015, +0.013] | 3/24 | +0.000 | +0.001 [-0.005, +0.007] | -0.002 [-0.007, +0.004] | INCONCLUSIVE | sample-size, regime |
| Earnings timeliness | risk_tradability | 5% | +0.000 [-0.020, +0.018] | 3/24 | -0.006 | -0.007 [-0.018, +0.002] | -0.004 [-0.016, +0.008] | INCONCLUSIVE | sample-size |

## Tags

- **sample-size**: live has fewer than 24 independent periods, so its point estimate is mostly noise
- **regime**: the backtest's post-2021-03 delta points the same way as live, or the leg is regime-dependent
- **reconstruction-fidelity**: the backtest leg is a point-in-time fundamental or comes from the monthly panel, whose statements are gated by reporting lag rather than EDGAR filed dates

## Reconstruction-fidelity check (R11-P7 style)

- pead_drift (swing) and the pre-breakout EDGAR legs read the same `edgar_sue.sue_for` / `earnings_acceleration.acceleration_for` functions on the same PIT store as production, so value fidelity is by construction. What differs is the population: the backtest grades every eligible name, while live grades the published head (swing 300, momentum about 150).
- A value-level EDGAR vs Yahoo-native comparison needs dates where both a reconstructed panel and a live PIT snapshot exist. The price cache ends 2026-08-07 and the live stores start 2026-09-02, so no date overlaps offline. This is listed under Needs a real run.
- Champion and quality fundamentals come from the monthly panel, whose statements are gated by period end plus reporting lag and Yahoo's retained window: fundamental legs exist only from 2025-06 (financial health, valuation) or 2026-03 (profitability, capital allocation, accounting quality). Round 11's drop-one on those legs therefore compared composites on different samples in different periods (the R7 §4.3 artifact). On the common sample they have 0 usable independent periods.
