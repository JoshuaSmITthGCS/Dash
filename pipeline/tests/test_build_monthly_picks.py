from datetime import date

import build_monthly_picks as picks
import market_calendar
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
