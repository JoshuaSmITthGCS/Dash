from datetime import date

import build_monthly_picks as picks
import market_calendar
import pytest
import shadow_portfolios
import validate_data


def test_holidays_and_first_sessions():
    assert market_calendar.sessions_from(date(2027, 1, 1), 1) == [date(2027, 1, 4)]
    assert date(2027, 3, 26) in market_calendar.holidays(2027)  # Good Friday
    assert date(2027, 11, 25) in market_calendar.holidays(2027)
    assert date(2027, 12, 31) not in market_calendar.holidays(2027)
    assert market_calendar.previous_session(date(2027, 1, 1)) == date(2026, 12, 31)


def history(days, spy=None):
    return {"dates": days, "symbols": {"SPY": {"closes": spy or [100.0] * len(days)}}}


def test_a_list_waits_for_the_last_close_and_never_reads_its_own_month():
    month = date(2027, 1, 1)
    assert picks.history_before(history(["2026-12-30"]), month) is None
    cut = picks.history_before(history(["2026-12-30", "2026-12-31", "2027-01-04"], [1, 2, 99]), month)
    assert cut["dates"] == ["2026-12-30", "2026-12-31", "2027-01-04"]
    assert cut["symbols"]["SPY"]["closes"] == [1, 2, 2]


def test_the_newest_month_end_is_priced_at_its_own_close():
    payload = {"months": ["a", "b"], "tickers": {"A": {"close": [0, [1, 2]], "next": [0, [5]]},
                                                 "GONE": {"close": [0, [1]]}}}
    picks.fill_next(payload)
    assert payload["tickers"]["A"]["next"] == [0, [5, 0]]
    assert "next" not in payload["tickers"]["GONE"]


SETTINGS = {"rules": ["a"], "entry_sessions": 5, "tracking_starts": "2027-01"}


def made(signal):
    return lambda *_: {"signal_date": signal, "rules": [{
        "id": "a", "name": "A", "detail": "", "hold_months": 1, "tested": {},
        "picks": [{"ticker": "ABC", "name": "Abc"}]}]}


def prices(_):
    return ["2027-01-04", "2027-02-01", "2027-02-02"], [10.0, 11.0, 12.0]


def test_a_list_is_written_once_and_graded_from_its_buy_day():
    index = history(["2026-12-31", "2027-01-04"])
    first = picks.update(None, index, date(2027, 1, 4), SETTINGS, make=made("2026-12-31"), prices=prices)
    assert first["history"][0]["tracked"] and first["history"][0]["buy_date"] == "2027-01-04"
    assert validate_data.monthly_picks_errors(first) == []

    def never(*_):
        raise AssertionError("the month already has a list")

    later = history(["2026-12-31", "2027-01-04", "2027-02-01", "2027-02-02"], [1, 100, 105, 105])
    again = picks.update(first, later, date(2027, 1, 20), SETTINGS, make=never, prices=prices)
    result = again["history"][0]["results"]["a"]
    assert result["now"]["return"] == 0.2 and result["now"]["market"] == 0.05
    assert result["1m"]["return"] == 0.1


def test_a_list_made_after_its_window_is_not_graded():
    late = picks.update(None, history(["2026-11-30", "2026-12-30"]), date(2026, 12, 30),
                        {**SETTINGS, "tracking_starts": "2026-12"}, make=made("2026-11-30"), prices=prices)
    assert late["history"][0]["tracked"] is False


def test_shadow_holds_a_tracked_list_from_its_buy_day_only():
    published = {"rules": [{"id": "a", "name": "A"}],
                 "history": [{"month": "2027-01", "tracked": True, "buy_date": "2027-01-04", "picks": {"a": ["ABC", "NOPRICE"]}}]}
    priced = {"ABC": {"price": 10}}
    assert shadow_portfolios._rule_selections(published, priced, "2027-01-03") == {}
    assert shadow_portfolios._rule_selections(published, priced, "2027-02-01") == {}
    rows = shadow_portfolios._rule_selections(published, priced, "2027-01-04")["rule_a"]
    assert [row["ticker"] for row in rows] == ["ABC"] and rows[0]["weight"] == 1
    assert list(shadow_portfolios.rule_strategies(published)) == ["rule_a"]
    assert "rule_a" not in shadow_portfolios.STRATEGIES


def test_a_trailing_stop_sells_at_the_first_close_far_enough_under_the_high():
    series = (["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07"], [10.0, 20.0, 15.0, 30.0])
    assert picks.change(series, "2027-01-04", "2027-01-07") == 2.0
    assert picks.change(series, "2027-01-04", "2027-01-07", 0.2) == 0.5
    assert picks.change(series, "2027-01-04", "2027-01-07", 0.3) == 2.0


def test_stop_loss_and_take_profit_exits():
    series = (["2027-01-04", "2027-01-05", "2027-01-20", "2027-02-01", "2027-02-02"], [10.0, 8.5, 45.0, 41.0, 5.0])
    assert picks.change(series, "2027-01-04", "2027-02-02", 0, 0.1) == pytest.approx(-0.15)
    assert picks.change(series, "2027-01-04", "2027-02-02", 0, 0.2, 3) == pytest.approx(3.1)  # not on Jan 20, mid-month
    assert picks.change(series, "2027-01-04", "2027-02-02") == -0.5


def test_next_month_shows_early_then_becomes_final():
    settings = {**SETTINGS, "early_sessions": 3}
    calls = []

    def make(index, month_start, wanted, early=False):
        calls.append((month_start.isoformat(), early))
        return made(index["dates"][-1] if early else "2026-11-30")()

    # The last close has not been published yet, so the look uses the day before.
    index = history(["2026-11-30", "2026-12-01", "2026-12-28", "2026-12-29"], [1, 1, 1, None])
    before = picks.update(None, index, date(2026, 12, 28), settings, make=make, prices=prices)
    assert before["upcoming"] is None  # four sessions before Jan 4
    look = picks.update(before, index, date(2026, 12, 29), settings, make=make, prices=prices)
    assert look["upcoming"]["month"] == "2027-01" and look["upcoming"]["signal_date"] == "2026-12-28"
    assert [entry["month"] for entry in look["history"]] == ["2026-12"]
    assert validate_data.monthly_picks_errors(look) == []

    def broken(*_):
        raise RuntimeError("no prices")

    kept = picks.update(look, index, date(2026, 12, 30), settings, make=broken, prices=prices)
    assert kept["upcoming"] == look["upcoming"]
    final = picks.update(kept, history(["2026-12-31"]), date(2027, 1, 1), settings, make=made("2026-12-31"), prices=prices)
    assert final["history"][-1]["month"] == "2027-01" and final["history"][-1]["tracked"]
    assert final["upcoming"] is None
    assert calls == [("2026-12-01", False), ("2027-01-01", True)]


def test_a_replaced_rule_keeps_its_name_in_the_records():
    published = {"rules": [{"id": "new", "name": "New"}], "history": [
        {"month": "2027-01", "tracked": True, "about": {"old": {"name": "Old"}}, "picks": {}, "buy_date": "2027-01-04"}]}
    assert dict(shadow_portfolios.rule_strategies(published)) == {"rule_new": "New", "rule_old": "Old"}
