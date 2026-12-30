import os
from datetime import date, timedelta

import numpy as np

import build_track_record as record
import track_record_store as store
import validate_data


def weekdays(count, start="2026-08-24"):
    day, found = date.fromisoformat(start), []
    while len(found) < count:
        if day.weekday() < 5:
            found.append(day.isoformat())
        day += timedelta(days=1)
    return found


def make_history(prices, boards=None, scores=None, extra=None):
    """``prices`` is {ticker: [price per session]}; SPY stays flat."""
    count = len(next(iter(prices.values())))
    dates = weekdays(count)
    days = [{"date": day, "recorded_at": f"{day}T21:30:00+00:00", "config_hash": "x",
             "rows": {ticker: [(scores or {}).get(ticker, [50] * count)[index], series[index],
                               *[50] * len(store.LEGS), "PROMISING"]
                      for ticker, series in prices.items()},
             "boards": {name: lists[index] for name, lists in (boards or {}).items()
                        if lists[index] is not None},
             **((extra or {}).get(index, {}))} for index, day in enumerate(dates)]
    return record.History(days, dates, [100.0] * count)


def rising(count, start=100.0, step=1.0):
    return [start + step * index for index in range(count)]


def test_a_name_is_cleared_when_its_window_ends_and_restarts_only_after_leaving():
    listed = [["A"]] * 6 + [[]] + [["A"]] * 2
    history = make_history({"A": rising(9)}, {"swing_F": listed})
    flags, cleared = record.board_flags(history, "swing_F", 3)
    assert [flag["start"] for flag in flags] == [0, 7]
    assert cleared == set()

    still_there = make_history({"A": rising(6)}, {"swing_F": listed[:6]})
    flags, cleared = record.board_flags(still_there, "swing_F", 3)
    assert [flag["start"] for flag in flags] == [0]
    assert cleared == {"A"}


def test_the_clock_keeps_running_after_a_name_drops_off_early():
    history = make_history({"A": rising(8)}, {"swing_M": [["A"], [], ["A"]] + [[]] * 5})
    flags, _ = record.board_flags(history, "swing_M", 10)
    assert [flag["start"] for flag in flags] == [0]
    board = record.board_record(history, "swing_M")
    assert board["open"][0]["left"] == 3
    assert board["open"][0]["elapsed"] == 7


def test_a_missing_screen_is_not_read_as_an_empty_one():
    history = make_history({"A": rising(6)}, {"swing_F": [["A"], None, None, None, ["A"], ["A"]]})
    flags, cleared = record.board_flags(history, "swing_F", 3)
    assert len(flags) == 1 and cleared == {"A"}


def test_a_repaired_list_starts_clean_but_keeps_running_clocks():
    history = make_history({"A": rising(7), "B": rising(7)},
                           {"swing_F": [["A"]] * 4 + [["A", "B"]] * 3},
                           extra={4: {"repaired": ["swing_F"]}})
    flags, _ = record.board_flags(history, "swing_F", 3)
    assert [(flag["ticker"], flag["start"]) for flag in flags] == [("A", 0), ("A", 4), ("B", 4)]
    assert record.board_record(history, "swing_F")["frozen_prices"] is True


def test_flag_results_are_measured_from_first_sight_after_cost():
    history = make_history({"A": rising(6)}, {"swing_F": [["A"]] * 6})
    board = record.board_record(history, "swing_F")
    assert board["recent"][0]["return"] == 0.03
    assert board["finished"]["average"] == round(0.03 - record.COST, 4)
    assert board["grade"] is None  # one result is not a record


def test_quotes_that_did_not_refresh_are_skipped_not_scored_as_flat():
    history = make_history({"A": [100, 100, 100, 110, 110, 110, 110, 110]})
    assert history.price_at("A", 1) == (3, 110)
    assert history.price_at("A", 4) is None


def test_a_split_is_left_out_of_results():
    history = make_history({"A": [100, 101, 50, 51, 52]})
    assert history.forward("A", 0, 4) is None
    assert history.forward("A", 2, 2) is not None


def test_a_score_that_hovers_at_80_counts_once():
    history = make_history({"A": rising(5)}, scores={"A": [81, 79, 82, 78, 80]})
    assert record.band_entries(history, 80, 101) == [(0, "A", 81)]


def test_runs_before_the_open_belong_to_the_previous_session():
    dates = weekdays(3)
    days = [{"date": dates[2], "recorded_at": f"{dates[2]}T12:00:00+00:00", "rows": {}, "boards": {}}]
    assert record.History(days, dates, [1, 1, 1]).index == [1]


def test_stage_reads_distance_first_then_time():
    assert record.stage(0.0, 1, 10, 0.02) == "early"
    assert record.stage(0.0, 5, 10, 0.02) == "middle"
    assert record.stage(0.0, 8, 10, 0.02) == "late"
    assert record.stage(0.10, 1, 10, 0.02) == "ran"
    assert record.stage(-0.10, 1, 10, 0.02) == "fell"
    assert record.stage(None, 1, 10, None) == "early"


def test_future_window_ends_skip_holidays():
    assert record.session_after("2026-12-24", 1) == "2026-12-28"
    assert record.session_after("2026-12-31", 1) == "2027-01-04"


def test_lab_compares_the_same_companies_and_flags_unmeasured_ingredients():
    rng = np.random.default_rng(7)
    periods = []
    for month in range(12):
        legs = rng.normal(50, 10, (200, len(store.LEGS)))
        legs[:, 7] = np.nan
        # Valuation carries the signal and profitability points the wrong way.
        forward = (legs[:, 0] - legs[:, 1]) / 100 + rng.normal(0, .02, 200)
        periods.append({"date": f"2026-{month + 1:02d}-01", "legs": legs, "forward": forward,
                        "sp500": 0.0})
    source = record.lab_source(periods, dict.fromkeys(store.LEGS, 1.0), 1)
    everything = (1 << len(store.LEGS)) - 1
    assert source["combos"][str(everything)]["ordering_change"] == 0
    assert source["combos"][str(everything & ~1)]["verdict"] == "helps"
    assert source["combos"][str(everything & ~2)]["verdict"] == "hurts"
    assert str(everything & ~128) not in source["combos"]


def test_lab_gives_no_verdict_before_six_separate_months():
    assert record._verdict(1.0, 0.1, enough=False) == "early"
    assert record._verdict(1.0, 0.1) == "hurts"


def test_decision_clock_reads_the_registered_dates():
    clock = record.decision_clock("2026-12-29", 14, 4.2)
    assert (clock["months_done"], clock["months_needed"]) == (3, 24)
    assert clock["weights_on"] == "2028-09-01"
    assert clock["first_verdict_on"] == "2027-03-23"
    assert record.decision_clock("2027-04-01", 27, 4.2)["first_verdict_on"] is None


def test_changes_explain_a_score_move():
    count = 8
    history = make_history({"A": rising(count)}, scores={"A": [70] * 4 + [85] * 4})
    for day in history.days[4:]:
        day["rows"]["A"][2] = 90
    weights = dict.fromkeys(store.LEGS, 0.1)
    company = record.company_changes(history, {}, weights)["companies"]["A"]
    assert company["week"]["score"] == 15
    assert company["week"]["why"] == [["valuation", 40]]
    assert company["events"][0]["kind"] == "crossed_80" and company["events"][0]["up"]


def test_published_files_pass_their_contract():
    assert validate_data.track_record_errors() == []


def test_the_contract_rejects_an_overdue_flag():
    payload = validate_data.load(os.path.join(validate_data.DATA_DIR, "track-record.json"))
    board = payload["boards"]["swing_S"]
    board["open"][0]["elapsed"] = board["window"]
    assert any("still open" in error for error in
               validate_data.track_record_errors({"track-record.json": payload}))
