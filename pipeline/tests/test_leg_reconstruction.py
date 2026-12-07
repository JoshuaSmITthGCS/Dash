"""Point-in-time guarantees of pipeline/leg_reconstruction.py (Round 12C)."""

import math
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

import leg_reconstruction as lr  # noqa: E402

AS_OF = "2019-06-28"

pytestmark = pytest.mark.skipif(not os.path.isdir(os.path.join(lr.HERE, "data", "backtest_cache")),
                                reason="backtest price cache not present")


@pytest.fixture(scope="module")
def ctx():
    return lr.Context(limit=14)


@pytest.fixture(scope="module")
def calendar():
    return lr.trading_calendar("2016-01-01")


def _close(a, b):
    if a is None or b is None:
        return a is None and b is None
    return math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-9)


def test_sliced_payload_carries_no_statements_and_no_future_dates(ctx):
    for ticker in ctx.universe:
        idx = ctx.index(ticker, AS_OF)
        if idx is None:
            continue
        sliced = ctx.sliced(ticker, idx)
        assert set(sliced) == {"dates", "closes", "volumes", "is_etf"}
        assert sliced["dates"][-1] <= AS_OF
        assert len(sliced["dates"]) <= lr.WINDOW


def test_universe_rows_drop_every_time_varying_field(ctx):
    for row in ctx.rows.values():
        assert not (set(row) & lr.TIME_VARYING_FIELDS)


@pytest.mark.parametrize("screen", sorted(lr.PERIOD_BUILDERS))
def test_trimming_to_window_does_not_change_any_leg(ctx, screen, monkeypatch):
    live = ctx.live_tickers(AS_OF)
    trimmed = lr.PERIOD_BUILDERS[screen](ctx, AS_OF, live)
    monkeypatch.setattr(ctx, "sliced", lambda t, i, window=10 ** 6: lr.Context.sliced(ctx, t, i, window))
    full = lr.PERIOD_BUILDERS[screen](ctx, AS_OF, live)
    assert set(trimmed) == set(full)
    for ticker, row in trimmed.items():
        assert set(row["legs"]) == set(full[ticker]["legs"]), (screen, ticker)
        for leg, value in row["legs"].items():
            assert _close(value, full[ticker]["legs"][leg]), (screen, ticker, leg)
        assert _close(row["composite"], full[ticker]["composite"]), (screen, ticker)


def test_unresolved_legs_are_never_reported_as_covered(ctx):
    swing = lr.swing_period(ctx, AS_OF, ctx.live_tickers(AS_OF))
    assert swing
    for row in swing.values():
        assert all(value is not None for value in row["legs"].values())
        # No estimate history exists offline, so analyst revision can never resolve.
        assert "analyst_revision" not in row["legs"]


def test_forward_returns_are_exact_and_never_filled(ctx, calendar):
    forward = lr.forward_returns(ctx, AS_OF, calendar, (10,))[10]
    position = calendar.index(AS_OF)
    end_day = calendar[position + 10]
    for ticker, value in forward.items():
        payload = ctx.universe[ticker]
        start = payload["closes"][payload["dates"].index(AS_OF)]
        end = payload["closes"][payload["dates"].index(end_day)]
        assert _close(value, end / start - 1)
    # Past the end of the calendar there is nothing to read, so nothing is returned.
    assert lr.forward_returns(ctx, calendar[-3], calendar, (10,))[10] == {}
