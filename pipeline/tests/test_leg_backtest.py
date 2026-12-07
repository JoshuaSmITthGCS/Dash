"""Round 12C: planted legs are classified correctly, overlap cannot manufacture HELPS,
NOT_BACKTESTABLE legs never get a statistic, and the holdout is never read."""

import copy
import json
import os
import random
import sys
from datetime import date, timedelta

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

import leg_backtest as lb  # noqa: E402
import leg_verdicts as lv  # noqa: E402

WEIGHTS = {"good": 1 / 3, "bad": 1 / 3, "noise": 1 / 3}


def _planted(periods=140, tickers=80, seed=11, regime_leg=False):
    """Independent periods (step == horizon). Forward return rises with ``good`` and falls with
    ``bad``; ``noise`` is unrelated. With ``regime_leg`` a fourth leg predicts only in the
    second half of the sample."""
    rng = random.Random(seed)
    start = date(2015, 1, 2)
    output = []
    for index in range(periods):
        rows, forward = {}, {}
        for i in range(tickers):
            legs = {name: rng.gauss(0, 1) for name in ("good", "bad", "noise", "late")}
            signal = 0.03 * legs["good"] - 0.03 * legs["bad"]
            if regime_leg and index >= periods // 2:
                signal += 0.03 * legs["late"]
            if not regime_leg:
                legs.pop("late")
            rows[f"T{i}"] = {"legs": legs, "eligible": True}
            forward[f"T{i}"] = signal + rng.gauss(0, 0.05)
        output.append({"date": (start + timedelta(days=7 * index)).isoformat(), "rows": rows, "forward": forward})
    return output


def _regimes(periods):
    middle = periods[len(periods) // 2]["date"]
    return {"era": ({p["date"]: ("early" if p["date"] < middle else "late") for p in periods}, "early", "late")}


def _sector(periods):
    return {ticker: f"S{int(ticker[1:]) % 4}" for ticker in periods[0]["rows"]}


def _run(periods, weights=WEIGHTS, horizon=5, step=5, not_backtestable=None):
    return lb.analyze_screen(periods, weights=weights, horizon_sessions=horizon, step_sessions=step,
                             sector=_sector(periods), regimes=_regimes(periods),
                             not_backtestable=not_backtestable)


def test_planted_helping_hurting_and_noise_legs_are_classified_correctly():
    report = _run(_planted())
    verdicts = {leg: row["verdict"]["verdict"] for leg, row in report["legs"].items()}
    assert verdicts["good"] == lv.HELPS
    assert verdicts["bad"] == lv.HURTS
    assert verdicts["noise"] == lv.INCONCLUSIVE


def test_leg_that_works_in_one_regime_only_is_regime_dependent():
    periods = _planted(regime_leg=True, periods=200)
    weights = {"good": 0.25, "bad": 0.25, "noise": 0.25, "late": 0.25}
    report = _run(periods, weights=weights)
    assert report["legs"]["late"]["verdict"]["verdict"] == lv.REGIME_DEPENDENT
    assert report["legs"]["good"]["verdict"]["verdict"] == lv.HELPS


def _overlapping_daily(days=130, horizon=21, tickers=60, seed=4):
    """Daily snapshots on a short history with a 21-session forward return. The leg is a
    persistent noise score (fixed per ticker), so consecutive daily ICs are nearly identical
    and a naive count would treat ~110 of them as independent evidence."""
    rng = random.Random(seed)
    leg = {f"T{i}": rng.gauss(0, 1) for i in range(tickers)}
    prices = {t: [100.0] for t in leg}
    for _ in range(days + horizon):
        for t in leg:
            prices[t].append(prices[t][-1] * (1 + rng.gauss(0, 0.02)))
    start = date(2026, 1, 1)
    periods = []
    for d in range(days):
        rows = {t: {"legs": {"persistent": leg[t], "other": rng.gauss(0, 1)}, "eligible": True} for t in leg}
        forward = {t: prices[t][d + horizon] / prices[t][d] - 1 for t in leg}
        periods.append({"date": (start + timedelta(days=d)).isoformat(), "rows": rows, "forward": forward})
    return periods


def test_overlapping_daily_snapshots_on_short_history_never_yield_helps():
    periods = _overlapping_daily()
    report = _run(periods, weights={"persistent": 0.5, "other": 0.5}, horizon=21, step=1)
    row = report["legs"]["persistent"]
    assert row["standalone"]["raw"]["observations"] > 2 * lv.MINIMUM_INDEPENDENT_PERIODS
    assert row["standalone"]["raw"]["independent_periods"] < lv.MINIMUM_INDEPENDENT_PERIODS
    for leg_row in report["legs"].values():
        assert leg_row["verdict"]["verdict"] not in (lv.HELPS, lv.HURTS)


def test_not_backtestable_legs_never_get_a_statistic():
    report = _run(_planted(), not_backtestable={"noise": "estimate history not stored"})
    row = report["legs"]["noise"]
    assert row["verdict"]["verdict"] == lv.NOT_BACKTESTABLE
    assert set(row) == {"weight", "backtestable", "reason", "verdict"}
    assert "noise" not in report["compared_legs"]
    assert lv.classify({"backtestable": False, "train_delta_ci": [0.1, 0.2], "validation_delta_ci": [0.1, 0.2],
                        "independent_periods": 500, "standalone_nw_t": 9})["verdict"] == lv.NOT_BACKTESTABLE


def test_holdout_is_never_read():
    periods = _planted()
    baseline = _run(periods)
    tampered = copy.deepcopy(periods)
    holdout = lb.split(tampered, 1)["holdout"]
    assert holdout
    for period in holdout:
        for ticker in period["forward"]:
            period["forward"][ticker] = -period["forward"][ticker] * 50
        for row in period["rows"].values():
            row["legs"] = {k: -v for k, v in row["legs"].items()}
    assert json.dumps(_run(tampered), sort_keys=True) == json.dumps(baseline, sort_keys=True)


def test_split_embargoes_overlapping_boundary_periods():
    periods = [{"date": f"d{i:03d}"} for i in range(100)]
    slices = lb.split(periods, overlap=4)
    assert len(slices["train"]) == 47 and slices["validation"][0]["date"] == "d050"
    assert len(slices["validation"]) == 22 and slices["holdout"][0]["date"] == "d075"


def test_drop_one_uses_common_sample_and_reports_drops():
    periods = _planted(periods=60)
    for period in periods:
        for i, row in enumerate(period["rows"].values()):
            if i % 5 == 0:
                row["legs"].pop("noise")
    report = _run(periods)
    common = report["common_sample"]
    assert common["dropped_ticker_periods"] == common["eligible_ticker_periods"] // 5
    shares = report["coverage_weighted_share"]
    assert shares["noise"] < shares["good"]


def test_quintile_spread_is_net_of_cost_and_flags_monotonicity():
    report = _run(_planted())
    good = report["legs"]["good"]["quintiles"]
    assert good["net_spread"] < good["gross_spread"]
    assert good["monotone"] and good["quintile_means"][4] > good["quintile_means"][0]


def test_screen_summary_and_live_labels():
    summary = lv.screen_summary([lv.HURTS, lv.HELPS, lv.INCONCLUSIVE, lv.NOT_BACKTESTABLE])
    assert summary["text"] == "3 of 4 legs have a backtest verdict; 1 hurt, 1 help, 1 inconclusive."
    assert lv.live_label([-0.2, -0.1], 10)["status"] == "insufficient"
    assert lv.live_label([-0.2, -0.1], 30)["status"] == "hurts"
    assert lv.live_label([-0.2, 0.1], 30)["status"] == "inconclusive"
    assert lv.agreement(lv.HELPS, {"status": "hurts"}) == "disagree"
    assert lv.agreement(lv.INCONCLUSIVE, {"status": "hurts"}) == "no_verdict"
