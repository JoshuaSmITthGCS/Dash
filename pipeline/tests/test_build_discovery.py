"""The Discover data file: what it carries, and the comparisons it must refuse to make."""

import json
from datetime import date, timedelta

import pytest

import build_discovery as discovery
import validate_data


def observation(ticker, score, price, config="a", valuation=50.0, **extra):
    return {"ticker": ticker, "config_hash": config, "price": price,
            "scores": {"champion": score, "challenger": 1},
            "category_scores": {"champion": {"valuation": valuation, "growth": 40.0}},
            "raw_metric_inputs": {"market_implied_growth": 0.031, "market_cap": 1e9},
            "modifiers": {"champion": {"all_points": {"insider_activity": 2.0, "liquidity": 0.0},
                                       "notes": ["2 insiders bought $1.0M on the open market"]}},
            **extra}


def write(store, day, rows):
    with open(store / f"{day}.jsonl", "w") as handle:
        handle.writelines(json.dumps(row) + "\n" for row in rows)


def weeks_of(store, configs, start=date(2026, 9, 4)):
    days = [(start + timedelta(weeks=index)).isoformat() for index in range(len(configs))]
    for index, (day, config) in enumerate(zip(days, configs)):
        write(store, day, [observation("AAA", 50 + index, 100 + index, config,
                                       valuation=50.0 + 4 * index)])
    return days


def test_score_change_and_the_category_behind_it(tmp_path):
    days = weeks_of(tmp_path, "aaaaaa")
    payload = discovery.build(tmp_path)
    assert payload["changed_from"] == days[1]
    assert payload["companies"]["AAA"]["change"] == {"score": 4.0, "categories": {"valuation": 16.0}}


def test_change_never_crosses_a_settings_change(tmp_path):
    days = weeks_of(tmp_path, "aaaabb")
    payload = discovery.build(tmp_path)
    assert payload["settings_changes"] == [days[4]]
    assert payload["changed_from"] == days[4]
    assert payload["companies"]["AAA"]["change"]["score"] == 1.0


def test_no_change_published_right_after_a_settings_change(tmp_path):
    weeks_of(tmp_path, "aaaaab")
    payload = discovery.build(tmp_path)
    assert payload["changed_from"] is None
    assert "change" not in payload["companies"]["AAA"]


def test_last_run_of_the_day_wins_and_older_model_days_are_ignored(tmp_path):
    write(tmp_path, "2026-08-20", [observation("AAA", 10, 10)])
    write(tmp_path, "2026-09-04", [observation("AAA", 20, 20), observation("AAA", 30, 30)])
    payload = discovery.build(tmp_path)
    assert payload["dates"] == ["2026-09-04"]
    assert payload["companies"]["AAA"]["scores"] == [30.0]


def test_only_nonzero_modifier_points_are_kept(tmp_path):
    weeks_of(tmp_path, "aa")
    assert discovery.build(tmp_path)["companies"]["AAA"]["points"] == {"insider_activity": 2.0}


def test_price_line_restarts_at_a_split():
    assert discovery.split_safe([158.0, 159.0, 79.5, 81.0]) == [None, None, 79.5, 81.0]
    assert discovery.split_safe([None, 10.0, 11.0]) == [None, 10.0, 11.0]


def test_neighbours_ignore_the_shared_market_move():
    # B copies A, C mirrors A, and all of them ride a much larger common market move.
    days, day = [], date(2026, 9, 7)
    prices = {ticker: 100.0 for ticker in "ABCDEFG"}
    for step in range(70):
        while day.weekday() > 4:
            day += timedelta(days=1)
        own = 0.004 if step * 7 % 5 < 2 else -0.004
        market = 0.03 if step % 2 else -0.028
        tilt = {"A": own, "B": own, "C": -own}
        for index, ticker in enumerate(prices):
            noise = 0.002 * ((step * (index + 3)) % 7 - 3) / 3
            prices[ticker] *= 1 + market + tilt.get(ticker, 0) + noise * (ticker not in tilt)
        days.append({"date": day.isoformat(), "config": "a",
                     "rows": {ticker: {"price": price} for ticker, price in prices.items()}})
        day += timedelta(days=1)
    found = discovery.price_neighbours(days, sorted(prices))
    assert found["A"]["with"][0][0] == "B"
    assert found["A"]["against"][0][0] == "C"


def test_too_little_history_publishes_no_neighbours():
    days = [{"date": f"2026-09-0{day}", "rows": {"A": {"price": 1.0}}} for day in (1, 2, 3)]
    assert discovery.price_neighbours(days, ["A"]) == {}


@pytest.mark.parametrize("breakage, message", [
    (lambda payload: payload["companies"]["AAA"]["prices"].pop(), "values for"),
    (lambda payload: payload["settings_changes"].append("2026-12-31"), "span a settings change"),
    (lambda payload: payload["companies"]["AAA"].update(surprise=1), "surprise"),
])
def test_validator_catches_a_broken_file(tmp_path, breakage, message):
    weeks_of(tmp_path, "aaaaaa")
    payload = discovery.build(tmp_path)
    target = tmp_path / "discovery.json"
    target.write_text(json.dumps(payload))
    assert validate_data.discovery_errors(str(target)) == []
    breakage(payload)
    target.write_text(json.dumps(payload))
    assert any(message in error for error in validate_data.discovery_errors(str(target)))
