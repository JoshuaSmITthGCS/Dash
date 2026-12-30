import os
import sys
from datetime import date, timedelta

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

import build_screen_lab as lab  # noqa: E402
import validate_data  # noqa: E402
from composite_attribution import one_per_month  # noqa: E402

WEIGHTS = {"a": .6, "b": .4}


class Store:
    def __init__(self, snapshots):
        self.snapshots = snapshots

    def snapshot_dates(self, _=None):
        return sorted(self.snapshots)

    def load_snapshot(self, day, _=None):
        return self.snapshots[day]


def days(count, start=date(2026, 9, 1)):
    return [(start + timedelta(days=offset)).isoformat() for offset in range(count)]


def priced(dates, series):
    return lab.Prices([{"date": day, "rows": {ticker: [50, values[index]]
                                              for ticker, values in series.items()
                                              if values[index] is not None}}
                       for index, day in enumerate(dates)])


def screen(dates, store, prices, is_clean=None, horizon=14):
    spec = ("swing", "Swing", store, WEIGHTS, horizon, None, is_clean)
    return lab.recorded_screen(spec, prices, date.fromisoformat(dates[-1]))


def rows(day, tickers=("X", "Y"), **extra):
    return [{"ticker": ticker, "recorded_at": f"{day}T12:00:00+00:00", "a": 1.23456, "b": None,
             **extra} for ticker in tickers]


def test_windows_run_back_to_back_and_never_overlap():
    dates = days(60)
    pairs = lab.separate_windows(dates, dates, 14)
    assert len(pairs) == 4
    assert all(later[0] >= earlier[1] for earlier, later in zip(pairs, pairs[1:]))


def test_daily_readings_count_once_a_month():
    periods = [{"start_date": day, "rank_ic": 0} for day in days(61)]
    assert [item["start_date"] for item in one_per_month(periods)] == ["2026-09-01", "2026-10-01"]


def test_a_company_that_leaves_the_list_still_counts():
    dates = days(16)
    store = Store({dates[0]: rows(dates[0]), dates[-1]: rows(dates[-1], ("X",))})
    prices = priced(dates, {"X": [10.0] * 16, "Y": [10.0] * 14 + [8.0] * 2})
    _, detail = screen(dates, store, prices)
    # Y dropped off the list by the end day. Its loss is still in the results.
    window = detail["windows"][0]
    assert window["legs"] == ["1.23,", "1.23,"]
    assert window["forward"] == "0.0,-0.2"


def test_a_split_is_left_out():
    dates = days(3)
    prices = priced(dates, {"X": [100.0, 50.0, 50.0], "Y": [100.0, 90.0, 80.0]})
    assert prices.move("X", dates[0], dates[2]) is None
    assert round(prices.move("Y", dates[0], dates[2]), 4) == -.2


def test_lists_from_frozen_prices_never_count_and_never_share_a_window_with_clean_ones():
    dates = days(50)
    fixed = dates[20]
    store = Store({day: rows(day, price_history="current" if day >= fixed else None)
                   for day in dates})
    prices = priced(dates, {"X": [10.0] * 50, "Y": [11.0] * 50})
    entry, detail = screen(dates, store, prices, lab.marked_current)
    assert entry["started"] == fixed
    assert entry["frozen_windows"] == 2 and entry["windows"] == 2
    assert [item["start"] for item in detail["windows"] if not item["frozen"]][0] == fixed
    assert entry["weights_on"] == "2028-09-21"
    # 13 two-week windows are needed for six months; two are in.
    assert entry["windows_needed"] == 13 and not entry["verdict_ready"]
    assert entry["verdict_on"] == lab.plus_days(detail["windows"][-1]["end"], 11 * 14)


def test_no_clean_list_means_no_dates():
    dates = days(20)
    store = Store({day: rows(day) for day in dates})
    entry, _ = screen(dates, store, priced(dates, {"X": [1.0] * 20, "Y": [1.0] * 20}),
                      lab.marked_current)
    assert entry["started"] is None and entry["verdict_on"] is None and entry["weights_on"] is None
    assert not entry["verdict_ready"] and entry["windows"] == 0


def test_published_shape_and_the_verdict_gate():
    dates = days(20)
    store = Store({day: rows(day) for day in dates})
    entry, _ = screen(dates, store, priced(dates, {"X": [1.0] * 20, "Y": [1.0] * 20}))
    payload = {"schema_version": 1, "generated_at": "2026-12-30T00:00:00+00:00",
               "as_of": dates[-1], "screens": [entry]}
    name = "validation/screen_lab.json"
    assert validate_data.track_record_errors({name: payload}) == []
    entry["verdict_ready"] = True
    assert "verdicts opened" in validate_data.track_record_errors({name: payload})[0]
