# Round 12C summary — every screen's legs, hurts vs helps

Rule frozen 2026-12-07 (research/audit/round12c/verdict_rule.md) before any statistic; Bonferroni floor |t| 3.42 for 80 tests. Holdout untouched. Diagnostics only: no production weight, screen weight or composite changed.

| Screen | Legs | Backtest verdict | HURTS | HELPS | INCONCLUSIVE | REGIME_DEPENDENT | NOT_BACKTESTABLE |
|---|---|---|---|---|---|---|---|
| Swing | 5 | 4 | 0 | 0 | 3 | 1 | 1 |
| Momentum | 5 | 5 | 0 | 0 | 5 | 0 | 0 |
| Breakout in progress | 4 | 4 | 0 | 0 | 4 | 0 | 0 |
| Earnings timeliness | 15 | 5 | 0 | 0 | 4 | 1 | 10 |
| Quality | 4 | 4 | 0 | 0 | 4 | 0 | 0 |
| Pre-breakout | 14 | 10 | 0 | 0 | 8 | 2 | 4 |
| Emerging growth | 4 | 0 | 0 | 0 | 0 | 0 | 4 |
| Champion (21d) | 8 | 6 | 0 | 0 | 6 | 0 | 2 |
| Champion (63d) | 8 | 6 | 0 | 0 | 6 | 0 | 2 |
| Options | 15 | 0 | 0 | 0 | 0 | 0 | 15 |
| **Total** | 82 | 44 | 0 | 0 | 40 | 4 | 38 |

## Regime-dependent legs

- **Swing / high_volume_premium**: helps in one regime only, interaction significant: era_2021_03
- **Earnings timeliness / momentum_6_1**: helps in one regime only, interaction significant: era_2021_03
- **Pre-breakout / revenue_acceleration**: helps in one regime only, interaction significant: rates
- **Pre-breakout / trailing_month_extension**: helps in one regime only, interaction significant: trend

## Strongest standalone legs (none clears the Bonferroni floor)

- Breakout in progress / accel_score: mean IC +0.0201 [+0.001, +0.040], NW t +2.08, BH q 0.82925, effective N 193.9
- Champion (21d) / market_behavior: mean IC +0.0356 [-0.022, +0.090], NW t +1.78, BH q 0.82925, effective N 44.0
- Swing / high_volume_premium: mean IC +0.0081 [-0.000, +0.017], NW t +1.72, BH q 0.82925, effective N 225.2
- Pre-breakout / standardized_unexpected_earnings: mean IC -0.0171 [-0.040, +0.006], NW t -1.50, BH q 0.82925, effective N 50.1
- Pre-breakout / volume_ratio_5d_50d: mean IC -0.0080 [-0.019, +0.005], NW t -1.32, BH q 0.82925, effective N 119.0

## Step 7 (gated reweighting)

Not run. It requires at least one HURTS leg on a screen and there is none. No shadow candidate was registered, no trial was added to the deflation count, and the holdout was never read.

## Disclosures

- Independent periods are counted as the non-overlapping subsample (ceil). An earlier map used floor, which read 23 against 24 for pre-breakout and skipped its drop-one; that was corrected in a separate commit before these results. No rule threshold changed.
- Regime-dependent labels are not corrected for the three splits tried per leg. With about 130 leg-split tests, a handful of significant interactions is roughly what chance alone produces.
- Backtest deltas are within the reconstructable sub-composite. Compared legs carry 75% of swing's nominal weight (analyst revision missing), and 25% of earnings timeliness's (price legs only).
- Populations differ: the backtest grades every eligible name in today's universe walked backward, which includes survivorship bias. Live grades the published head.
- Panels (research/audit/round12c/panels/) are rebuilt by build_panels.py in about 14 minutes and are not committed.

## Needs a real run

```bash
python pipeline/fetch_advisor.py
python research/audit/round12c/build_panels.py --workers 3
python research/audit/round12c/backtestability.py
python research/audit/round12c/run_analysis.py
```

- Refresh the price cache past 2026-09-02 first (the fetch above), so reconstructed panels overlap the live PIT stores. That allows the value-level reconstruction-fidelity comparison (EDGAR PIT against Yahoo-native) the offline run could not make.
- Live verdicts need 24 independent windows. Swing (14-day) gets there around 2027-09; the 1M screens around 2028-09. Re-run the screen IC scripts after each refresh:
```bash
python pipeline/validation/swing_ic.py
python pipeline/validation/momentum_ic.py
python pipeline/validation/earnings_timeliness_ic.py
python pipeline/validation/growth_ic.py
python pipeline/validation/pre_breakout_ic.py
python pipeline/validation/quality_ic.py
```
