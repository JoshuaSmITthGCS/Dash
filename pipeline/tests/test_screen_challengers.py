import os
import random
import sys
from datetime import date, timedelta

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(__file__)), "validation"))

import screen_challengers as sc  # noqa: E402
from common import load_json  # noqa: E402

WEIGHTS = {"good": 0.5, "bad": 0.5}


def _synthetic_snapshots(days=400, step=10, tickers=30, seed=7):
    """Snapshots every ``step`` days. Each name's next-snapshot return rises with ``good`` and
    falls with ``bad``, so a challenger that drops ``bad`` must out-predict the champion."""
    rng = random.Random(seed)
    prices = {f"T{i}": 100.0 for i in range(tickers)}
    snapshots = []
    start = date(2026, 1, 1)
    legs = {ticker: (rng.gauss(0, 1), rng.gauss(0, 1)) for ticker in prices}
    for offset in range(0, days, step):
        rows = [{"ticker": ticker, "price": prices[ticker], "good": legs[ticker][0], "bad": legs[ticker][1]}
                for ticker in prices]
        snapshots.append({"date": (start + timedelta(days=offset)).isoformat(), "rows": rows})
        for ticker in prices:
            good, bad = legs[ticker]
            prices[ticker] *= 1 + 0.02 * good - 0.02 * bad + rng.gauss(0, 0.005)
        legs = {ticker: (rng.gauss(0, 1), rng.gauss(0, 1)) for ticker in prices}
    return snapshots


def _screens(horizon_days=10):
    return {"demo": {"label": "Demo", "weights": WEIGHTS, "horizon_days": horizon_days,
                     "snapshots": lambda: []}}


def _config(frozen_at="2026-07-01", removed=("bad",), minimum_windows=6):
    return {"frozen_at": frozen_at, "minimum_independent_windows": minimum_windows, "promotion_t_stat": 3.0,
            "challengers": [{"id": "demo_drop_all_flagged", "screen": "demo", "removed_legs": list(removed)}]}


def test_challenger_weights_rejects_unknown_legs_and_removing_everything():
    assert sc.challenger_weights(WEIGHTS, ["bad"]) == {"good": 0.5}
    with pytest.raises(ValueError):
        sc.challenger_weights(WEIGHTS, ["nonexistent"])
    with pytest.raises(ValueError):
        sc.challenger_weights(WEIGHTS, ["good", "bad"])


def test_independent_windows_never_overlap():
    paired = [{"start_date": f"2026-01-{day:02d}", "end_date": f"2026-01-{day + 10:02d}", "difference": 0}
              for day in range(1, 21)]
    kept = sc.independent_windows(paired)
    assert [row["start_date"] for row in kept] == ["2026-01-01", "2026-01-11"]
    for previous, current in zip(kept, kept[1:]):
        assert current["start_date"] >= previous["end_date"]


def test_overlapping_daily_periods_collapse_to_a_handful_of_windows():
    # Daily snapshots, 30-day horizon: ~90 days of history is ~3 observations, not ~60.
    snapshots = _synthetic_snapshots(days=95, step=1)
    report = sc.build_report(config=_config(frozen_at="2027-01-01"), screens=_screens(horizon_days=30),
                             snapshots_by_screen={"demo": snapshots})
    selection = report["screens"]["demo"]["challengers"][0]["selection_sample"]
    assert selection["overlapping_periods"] > 50
    assert selection["independent_windows"] <= 3


def test_prospective_split_and_a_real_improvement_reads_challenger_leads():
    report = sc.build_report(config=_config(), screens=_screens(),
                             snapshots_by_screen={"demo": _synthetic_snapshots()})
    row = report["screens"]["demo"]["challengers"][0]
    assert all(window["start_date"] < "2026-07-01" for window in row["selection_sample"]["windows"])
    assert all(window["start_date"] >= "2026-07-01" for window in row["prospective"]["windows"])
    assert row["prospective"]["independent_windows"] >= 6
    assert row["prospective"]["difference"]["mean_ic"] > 0
    assert row["verdict"]["status"] == "challenger_leads"
    assert row["weights"] == {"good": 1.0}


def test_removing_the_predictive_leg_reads_champion_leads():
    report = sc.build_report(config=_config(removed=("good",)), screens=_screens(),
                             snapshots_by_screen={"demo": _synthetic_snapshots()})
    assert report["screens"]["demo"]["challengers"][0]["verdict"]["status"] == "champion_leads"


def test_too_few_prospective_windows_stays_accumulating():
    report = sc.build_report(config=_config(frozen_at="2027-01-20"), screens=_screens(),
                             snapshots_by_screen={"demo": _synthetic_snapshots()})
    row = report["screens"]["demo"]["challengers"][0]
    assert row["prospective"]["independent_windows"] < 6
    assert row["verdict"]["status"] == "accumulating"


def test_champion_and_challenger_are_graded_on_the_same_tickers():
    periods = [{"start_date": "2026-01-01", "end_date": "2026-01-31",
                "leg_scores": {f"T{i}": {"good": i, "bad": (i * 5) % 7} for i in range(6)} | {"ONLY_BAD": {"bad": 9}},
                "forward_returns": {**{f"T{i}": i / 100 for i in range(6)}, "ONLY_BAD": -0.5}}]
    paired = sc.paired_period_ics(periods, WEIGHTS, {"good": 0.5})
    # ONLY_BAD has no leg the challenger keeps, so it drops out of both sides.
    assert paired[0]["sample_size"] == 6


def test_unknown_screen_in_config_is_rejected():
    config = _config()
    config["challengers"][0]["screen"] = "missing"
    with pytest.raises(ValueError):
        sc.build_report(config=config, screens=_screens(), snapshots_by_screen={})


def test_committed_config_is_well_formed():
    config = load_json(sc.CONFIG_NAME, from_config=True)
    ids = [row["id"] for row in config["challengers"]]
    assert len(ids) == len(set(ids))
    by_screen = {}
    for row in config["challengers"]:
        weights = sc.SCREENS[row["screen"]]["weights"]
        sc.challenger_weights(weights, row["removed_legs"])  # raises on unknown/empty
        by_screen.setdefault(row["screen"], {})[row["id"].rsplit("_drop_", 1)[1]] = row
    threshold = config["material_delta_ic"]
    for screen, variants in by_screen.items():
        assert set(variants) == {"all_flagged", "material"}, screen
        flagged, material = variants["all_flagged"], variants["material"]
        assert set(material["removed_legs"]) <= set(flagged["removed_legs"])
        deltas = flagged["evidence_at_freeze"]["delta_ic"]
        assert sorted(material["removed_legs"]) == sorted(leg for leg, delta in deltas.items() if delta <= -threshold)


def test_every_committed_challenger_is_registered_as_a_trial():
    import experiment_registry
    config = load_json(sc.CONFIG_NAME, from_config=True)
    entry = next(row for row in experiment_registry.REGISTRY if row["id"] == "R12-screen-challengers-drop-hurting-legs")
    assert entry["number_of_variants_tested"] == len(config["challengers"])
    assert sorted(entry["configuration"]["challengers"]) == sorted(row["id"] for row in config["challengers"])
