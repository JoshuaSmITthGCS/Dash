import json
from datetime import date, datetime, timedelta

import build_strategy_lab as lab
import strategy_lab_filings as filings
import validate_data


def weekdays(start, count):
    day, output = date.fromisoformat(start), []
    while len(output) < count:
        if day.weekday() < 5:
            output.append(day.isoformat())
        day += timedelta(days=1)
    return output


def test_signal_is_month_end_and_trade_is_next_session():
    days = weekdays("2026-01-01", 45)
    pairs = lab.signal_days(days, first="2026-01")
    assert pairs[0] == ("2026-01-30", "2026-02-02")
    assert all(day < following for day, following in pairs)


def test_unfinished_month_has_no_signal():
    assert lab.signal_days(weekdays("2026-01-01", 10), first="2026-01") == []


def test_month_row_ignores_everything_after_the_trade_day():
    days = weekdays("2025-01-01", 300)
    closes = [100 + i * 0.1 for i in range(300)]
    volumes = [1000] * 300
    day, following = days[250], days[251]
    row = lab.month_row(days, closes, volumes, day, following)
    changed = closes[:252] + [1.0] * 48
    assert lab.month_row(days, changed, volumes, day, following) == row
    assert row["next"] == round((closes[251] / closes[250] - 1) * 1e4)
    assert row["high"] == 0


def test_month_row_is_empty_once_prices_stop():
    days = weekdays("2025-01-01", 100)
    assert lab.month_row(days[:60], [10.0] * 60, [1] * 60, days[90], days[91]) is None


def test_lows_keep_every_step_down_from_the_price_paid():
    days = weekdays("2026-01-01", 6)
    lows = lab.running_lows(days, [90, 100, 95, 94.9, 110, 80], days[1], days[5])
    assert lows == [-500, -2000]
    assert lab.running_lows(days, [90, 100, 101, 102, 103, 104], days[1], days[5]) == []
    assert lab.running_lows(days, [1] * 6, "2025-12-31", days[5]) is None


def test_lows_stop_at_the_next_purchase():
    days = weekdays("2026-01-01", 6)
    assert lab.running_lows(days, [100, 100, 90, 90, 10, 10], days[1], days[3]) == [-1000]


def test_split_is_undone_but_a_crash_is_not():
    days = weekdays("2026-08-10", 6)
    closes, found = lab.repair_splits(days, [100, 100, 50, 51, 52, 52])
    assert found == [(days[2], 2)] and closes[:3] == [50, 50, 50]
    crash = [100, 100, 60, 61, 62, 62]
    assert lab.repair_splits(days, crash) == (crash, [])


def test_nothing_before_the_pinned_date_is_treated_as_a_split():
    closes = [100, 50, 50]
    assert lab.repair_splits(weekdays("2026-07-01", 3), closes) == (closes, [])


def test_size_is_ranked_only_among_traded_companies(monkeypatch):
    monkeypatch.setattr(lab, "POOL_SIZE", 2)
    rows = {"A": {"dollars": 9, "cap": 1}, "B": {"dollars": 8, "cap": 5}, "C": {"dollars": 1, "cap": 99}}
    lab.rank_month(rows, "2020-01-31")
    assert rows["A"]["traded"] == 1 and rows["B"]["size"] == 1
    assert "traded" not in rows["C"] and "size" not in rows["C"]


def test_gap_row_leaves_out_the_month_in_progress():
    company = {"first_month": "2026-10", "closes": [10, 11, 12], "dollars_m_per_day": {"2026": 5}}
    assert lab.gap_row(company, "2026-11-30")["close"] == 11
    assert lab.gap_row(company, "2026-12-31") is None


def test_publishes_weekly_or_on_a_new_month():
    current = {"schema_version": lab.SCHEMA_VERSION, "as_of": "2026-12-22"}
    assert lab.due(None, "2026-12-23")
    assert not lab.due(current, "2026-12-24")
    assert lab.due(current, "2026-12-29") and lab.due(current, "2027-01-02")


def test_collect_asks_for_long_history_only_when_a_company_is_new(monkeypatch):
    calls = []
    monkeypatch.setattr(lab, "missing_companies", lambda: ["NEW"])
    monkeypatch.setattr(lab, "read_seed", dict)
    monkeypatch.setattr(lab, "recorded_prices", lambda days: {})
    monkeypatch.setattr(lab, "stale_companies", lambda *args: ["NEW", "OLD"])
    monkeypatch.setattr(lab, "fetch_history", lambda tickers, start: calls.append((tickers, start)) or 0)
    assert lab.collect("2026-12-29", []) is False
    assert calls == [(["NEW"], lab.HISTORY_START), (["OLD"], lab.REFRESH_START)]


def payload():
    months = [f"{2020 + i // 12}-{i % 12 + 1:02d}-28" for i in range(24)]
    trades = [f"{2020 + (i + 1) // 12}-{(i + 1) % 12 + 1:02d}-01" for i in range(24)]
    tickers = {f"T{i}": {"name": "x", "sector": None, "close": [0, [1.0] * 24]} for i in range(100)}
    market = {"close": [1.0] * 24, "next": [0] * 24, "above_200": [1] * 24, "golden": [None] * 24, "last": 1.0}
    return {"schema_version": 1, "generated_at": "x", "as_of": "2022-01-10", "months": months,
            "trade_days": trades, "pool_from": 0, "pool_size": 500, "score_from": None,
            "score_model_changed": "2026-08-24", "market": market, "tickers": tickers,
            "coverage": {"companies": 100, "current": 0, "stopped": 100, "splits_undone": {}}}


def test_contract_rejects_same_day_trades_and_overlong_columns():
    assert validate_data.strategy_lab_errors(payload()) == []
    hindsight = payload()
    hindsight["trade_days"] = list(hindsight["months"])
    assert "on or before their signal" in validate_data.strategy_lab_errors(hindsight)[0]
    long = payload()
    long["tickers"]["T1"]["close"][0] = 3
    assert "past the last month" in validate_data.strategy_lab_errors(long)[0]


def test_stop_file_must_match_the_panel():
    panel = payload()
    stops = {"schema_version": 1, "as_of": panel["as_of"], "months": 24, "tickers": {"T1": {"3": [-100, -900]}}}
    assert validate_data.strategy_stop_errors(stops, panel) == []
    assert "out of order" in validate_data.strategy_stop_errors({**stops, "tickers": {"T1": {"3": [-900, -100]}}}, panel)[0]
    assert "does not match" in validate_data.strategy_stop_errors({**stops, "months": 25}, panel)[0]


def test_published_file_meets_the_contract():
    assert validate_data.strategy_lab_errors() == []


def test_every_company_on_the_collect_list_has_a_sector():
    with open(lab.MISSING_PATH) as handle:
        listed = json.load(handle)["collect_history"]
    _, sectors = lab.names_and_sectors()
    assert [ticker for ticker in listed if not sectors.get(ticker)] == []


def filing(concept, start, end, filed, value):
    kind = "instant" if start is None else "annual"
    return {"concept": concept, "period_start": start, "period_end": end, "filed": filed,
            "available_at": filed, "value": value, "period_type": kind}


def test_a_figure_only_counts_once_filed():
    rows = [filing("net_income", "2025-01-01", "2025-12-31", "2026-02-20", 50.0),
            filing("revenue", "2025-01-01", "2025-12-31", "2026-02-20", 500.0)]
    company = filings.Company(rows, [])
    assert filings.values(company, "2026-01-30", 1000.0) == {}
    assert filings.values(company, "2026-02-27", 1000.0)["ey"] == 50


def test_a_revenue_tag_that_stopped_does_not_hide_current_profit():
    rows = [filing("revenue", "2014-01-01", "2014-12-31", "2015-02-20", 500.0),
            filing("net_income", "2025-01-01", "2025-12-31", "2026-02-20", 50.0)]
    facts = filings.Company(rows, []).at("2026-03-31")
    assert facts["net_income"] == 50 and facts["revenue"] is None


def test_report_move_runs_from_the_last_close_before_the_news():
    days = ["2026-04-29", "2026-04-30", "2026-05-01"]
    closes = [100.0, 110.0, 121.0]
    before_open = datetime(2026, 4, 30, 7, 0, tzinfo=filings.EASTERN)
    after_close = datetime(2026, 4, 30, 16, 30, tzinfo=filings.EASTERN)
    assert filings.reactions(days, closes, [before_open]) == [("2026-04-30", 100)]
    moves = filings.reactions(days, closes, [after_close])
    assert moves == [("2026-05-01", 100)]
    assert filings.latest_reaction(moves, "2026-04-30") is None
    assert filings.latest_reaction(moves, "2026-05-29") == 100
    assert filings.latest_reaction(moves, "2026-12-31") is None


def test_filing_file_must_match_the_panel():
    panel = {"months": ["2026-01-30"] * 24, "as_of": "2026-02-01"}
    filed = {"schema_version": 1, "as_of": "2026-02-01", "months": 24, "tickers": {"A": {"ey": [23, [1]]}}}
    assert validate_data.strategy_filing_errors(filed, panel) == []
    filed["tickers"]["A"]["ey"] = [23, [1, 2]]
    assert "runs past" in validate_data.strategy_filing_errors(filed, panel)[0]
