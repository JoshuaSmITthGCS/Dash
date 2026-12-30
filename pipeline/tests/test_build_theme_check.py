import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

import build_theme_check as check  # noqa: E402


class FakeHistory:
    """``beats`` maps a ticker to its lead over SPY in each stretch, oldest first."""

    def __init__(self, beats, stretches=3):
        self.beats, self.stretches = beats, stretches
        self.now = check.STEP * stretches
        self.index = [0, self.now]
        self.sessions = [f"day-{index}" for index in range(self.now + 1)]

    def forward(self, ticker, start, _):
        lead = self.beats[ticker][start // check.STEP]
        return None if lead is None else (lead + .01, .01)


def leads(*columns):
    """Six companies, with this many ahead in each stretch."""
    return {f"T{n}": [.05 if n < count else -.05 for count in columns] for n in range(6)}


def test_broadening_needs_half_the_companies_and_two_more_than_before():
    def label(*columns):
        return check.breadth(FakeHistory(leads(*columns)), leads(*columns))["label"]
    assert label(1, 1, 4) == "broadening"
    assert label(0, 0, 2) == "steady"      # rising, but still a minority
    assert label(5, 5, 6) == "steady"
    assert label(6, 5, 3) == "narrowing"


def test_breadth_counts_the_same_companies_every_time():
    beats = {**leads(1, 1, 4), "NEW": [None, None, .5]}
    result = check.breadth(FakeHistory(beats), beats)
    assert result["members"] == 6 and [p["ahead"] for p in result["points"]] == [1, 1, 4]
    assert check.breadth(FakeHistory(beats), ["T0", "T1"]) is None


def test_picks_are_the_list_from_the_day_each_month_began():
    history = FakeHistory({name: [.05, .05, -.02] for name in "ABCDE"} | {"LATE": [.9, .9, .9]})
    early, late = list("ABCDE"), ["LATE", *"ABCD"]
    result = check.picks(history, {0: early, check.STEP: early, 2 * check.STEP: early,
                                   3 * check.STEP: late})
    # LATE only made the list today, so its past gains are not credited.
    assert [item["return"] for item in result["stretches"]] == [.058, .058, -.012]
    assert result["won"] == 2 and result["label"] == "ahead"


def test_doing_well_takes_three_months_and_most_of_them():
    beats = {name: [.3, -.02, -.02] for name in "ABC"}
    lists = {step * check.STEP: list("ABC") for step in range(3)}
    assert check.picks(FakeHistory(beats), lists)["label"] == "behind"
    assert check.picks(FakeHistory(beats), {0: list("ABC")})["label"] == "early"
    assert check.picks(FakeHistory(beats), {}) is None


def test_only_eligible_companies_rank():
    rows = [{"ticker": "A", "eligible": True, "opportunity_score": 50},
            {"ticker": "B", "eligible": False, "opportunity_score": 90},
            {"ticker": "C", "eligible": True, "opportunity_score": 70}]
    assert check.ranked(rows) == ["C", "A"]
