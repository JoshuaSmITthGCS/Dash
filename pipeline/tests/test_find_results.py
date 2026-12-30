import json
from datetime import date, timedelta

import pytest

import build_find_results as finds
import build_track_record as track
from validate_data import filing_change_errors, find_result_errors


def weekdays(count, start="2026-08-24"):
    day, found = date.fromisoformat(start), []
    while len(found) < count:
        if day.weekday() < 5:
            found.append(day.isoformat())
        day += timedelta(days=1)
    return found


def published(sessions, matches):
    """AAA gains 1% a session and BBB nothing. ``matches`` is {position: tickers in the find}."""
    return [{"date": day, "recorded_at": f"{day}T21:00:00+00:00",
             "rows": {"AAA": [70, 100 * 1.01 ** position] + [None] * 9,
                      "BBB": [60, 50 + position * 1e-6] + [None] * 9},
             "finds": {"idea": matches.get(position, [])}}
            for position, day in enumerate(sessions)]


def benchmark(monkeypatch, sessions):
    monkeypatch.setattr(track, "spy_series", lambda _: (sessions, [100.0] * len(sessions)))


def test_a_company_that_leaves_and_returns_within_a_month_counts_once(monkeypatch):
    sessions = weekdays(60)
    days = published(sessions, {1: ["AAA"], 2: ["AAA"], 5: ["AAA"], 40: ["AAA"], 41: ["BBB"]})
    history = track.History(days, sessions, [100.0] * 60)
    assert finds.entries(history, "idea") == [(1, "AAA"), (40, "AAA"), (41, "BBB")]


def test_returns_are_measured_from_the_first_day_after_cost(monkeypatch):
    sessions = weekdays(60)
    benchmark(monkeypatch, sessions)
    days = published(sessions, {1: ["AAA"], 2: ["AAA", "BBB"], 50: ["AAA"], 59: ["AAA", "BBB"]})
    store = {day["date"]: day.pop("finds") for day in days}
    result = finds.build(days, store, None)["finds"]["idea"]
    month = result["horizons"]["1m"]
    assert result["matched"] == 4 and month["count"] == 2
    ahead, new = result["open"]
    assert (ahead["ticker"], ahead["since"], ahead["sp500"]) == ("AAA", sessions[50], 0)
    assert ahead["return"] == pytest.approx(1.01 ** 9 - 1, abs=1e-3)
    assert new == {"ticker": "BBB", "since": sessions[59], "return": None, "sp500": None}
    expected = ((1.01 ** 21 - 1) + 0) / 2 - track.COST
    assert month["ahead"] == pytest.approx(expected, abs=1e-3)
    assert month["beat_share"] == 0.5 and month["verdict"] == "early"
    assert month["replayed"] == 2 and result["horizons"]["3m"]["count"] == 0


def test_verdict_waits_for_months_and_ignores_a_lucky_crowd():
    weeks = [(date(2026, 1, 5) + timedelta(weeks=index)).isoformat() for index in range(30)]
    steady = [(week, 0.05 + (index % 2) * 0.01) for index, week in enumerate(weeks)]
    assert finds.verdict(steady, 21) == "ahead"
    assert finds.verdict([(week, -gap) for week, gap in steady], 21) == "behind"
    assert finds.verdict([(week, 0.3 * (-1) ** index) for index, week in enumerate(weeks)], 21) == "unclear"
    assert finds.verdict(steady[:10] * 5, 21) == "early"
    assert finds.verdict([(weeks[0], 0.2)] * 500, 21) == "early"


def test_the_site_rules_run_from_python():
    row = {"ticker": "AAA", "name": "A", "sector": "Technology", "score": 72, "price": 10, "forward_pe": 10}
    report = {"screen_universe": [row, {**row, "ticker": "ETF", "is_etf": True}]}
    discovery = {"companies": {"AAA": {"change": {"score": -9, "categories": {"valuation": -20}}}}}
    found = finds.run_finds([{"date": "2026-12-29", "report": report, "discovery": discovery, "inside": None}])
    assert found["2026-12-29"]["slipping"] == ["AAA"] and found["2026-12-29"]["climbing"] == []


def test_published_checks_catch_a_thin_verdict_and_a_missing_comparison(tmp_path):
    horizon = {"count": 4, "average": 0.1, "sp500": 0, "ahead": 0.1, "median_ahead": 0.1, "beat_share": 1,
               "every_company": 0, "unpriced": 0, "replayed": 4, "verdict": "ahead", "verdict_from": None}
    payload = {"schema_version": 1, "generated_at": "2026-12-30T00:00:00Z", "as_of": "2026-12-29",
               "since": "2026-08-24", "written_on": "2026-12-29", "cost": 0.002, "months_needed": 6,
               "finds": {"idea": {"open": [], "matched": 4, "since": "2026-08-24", "horizons": {"1m": horizon, "3m": horizon}}}}
    assert len(find_result_errors(payload)) == 2
    (tmp_path / "filing-changes.json").write_text(json.dumps({
        "schema_version": 1, "generated_at": "2026-12-30T00:00:00Z", "covered": 1, "waiting": 0, "companies": {
            "AAA": {"status": "partial", "checked": "2026-12-30", "method": 1, "url": "https://www.sec.gov/Archives/a"},
            "BBB": {"status": "foreign", "checked": "2026-12-30", "method": 1}}}))
    assert filing_change_errors(str(tmp_path)) == [
        "filing-changes.json: AAA is listed but filings/AAA.json is missing"]
