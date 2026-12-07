"""Point-in-time reconstruction of every screen's weighted legs, for Round 12C.

Nothing here reimplements a screen. Each historical date calls the same production row
builders and scorers the live screens call, on inputs sliced to what was knowable that day:

  swing                 backtest_swing.historical_row -> swing_signals.swing_scores
  momentum              research_screens_v2.momentum_factors / industry_relative_returns ->
                        momentum_scores (same row shape build_momentum_screen.build_rows makes)
  earnings_timeliness   build_tactical_screens.build_rows -> attach_industry_factors ->
                        attach_tradability -> rank_factors -> score_rows
  breakout_in_progress  advisor_engine's return_5d / return_20d / volume_confirmation ->
                        validation.growth_ic.breakout_components
  pre_breakout          build_pre_breakout_screen.build_rows -> pre_breakout_signals.pre_breakout_scores

Point-in-time rules, each one a place a backtest usually leaks:

  * Prices and volumes come from ``pipeline/data/backtest_cache`` sliced to the as-of session
    (trimmed to the last ``WINDOW`` sessions, which every leg here is invariant to -
    pipeline/tests/test_leg_reconstruction.py checks that).
  * The cached income/balance/cashflow statements are *current-as-reported*. They are never
    passed to a historical row: margin_turn and roa_delta, which read them, are therefore
    unresolved, not reconstructed from restated numbers.
  * EDGAR-derived legs (SUE, earnings and revenue acceleration) read the PIT store with
    filed <= as_of, through the same functions production calls.
  * Estimate-driven legs see an empty estimate store: the live store collects forward only.
  * Universe rows are today's rows with every time-varying field (price, market cap, score,
    estimates, insider activity, polling time) removed. Sector and peer-group classification
    is today's, applied backward - the same disclosed approximation backtest_swing.py makes.

The universe is today's cache walked backward, so it carries survivorship bias; the
market-cap gate is disabled because no point-in-time share count exists offline.
"""

from __future__ import annotations

import json
import os
import tempfile
import sys
from bisect import bisect_right

_VALIDATION_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "validation")
if _VALIDATION_DIR not in sys.path:
    sys.path.insert(0, _VALIDATION_DIR)

from advisor_engine import volume_confirmation
import backtest_swing
import build_pre_breakout_screen as pre_breakout_builder
import build_tactical_screens as tactical_builder
from pre_breakout_signals import DEFAULT_CONFIG as PRE_BREAKOUT_CONFIG, pre_breakout_scores
from research_screens_v2 import industry_relative_returns, momentum_factors, momentum_scores
from screen_inputs import median_dollar_volume, universe_rows
import swing_signals
from peer_groups import peer_group

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
SPY_PATH = os.path.join(REPO, "public", "data", "etf", "SPY.json")
WINDOW = 300
MINIMUM_HISTORY_SESSIONS = 253

# Fields that describe a company *today* and would leak into a historical row.
TIME_VARYING_FIELDS = {"price", "market_cap", "score", "data_coverage", "estimate_detail",
                       "insider_activity", "last_polled_at", "score_variants", "analyst_count",
                       "analyst_target_upside", "analyst_consensus_target"}

_EMPTY_ESTIMATES = tempfile.mkdtemp(prefix="round12c-no-estimates-")


def spy_series():
    with open(SPY_PATH) as handle:
        rows = json.load(handle)["price_series"]["fund"]
    return [row["date"] for row in rows], [row["adjusted_close"] for row in rows]


def trading_calendar(start=None, end=None):
    dates, _ = spy_series()
    return [day for day in dates if (start is None or day >= start) and (end is None or day <= end)]


class Context:
    """Everything reused across dates: the cached universe, today's classification rows
    stripped of time-varying fields, and a sector map."""

    def __init__(self, limit=0):
        self.universe = backtest_swing.load_universe(limit=limit)
        stripped = {}
        for row in universe_rows():
            ticker = row.get("ticker")
            if ticker in self.universe:
                stripped[ticker] = {key: value for key, value in row.items() if key not in TIME_VARYING_FIELDS}
        for ticker in self.universe:
            stripped.setdefault(ticker, {"ticker": ticker})
        self.rows = stripped
        self.sector = {ticker: row.get("sector") for ticker, row in stripped.items()}
        self.peer = {ticker: peer_group(row) for ticker, row in stripped.items()}

    def index(self, ticker, as_of):
        dates = self.universe[ticker]["dates"]
        position = bisect_right(dates, as_of) - 1
        return position if position >= 0 else None

    def sliced(self, ticker, idx, window=WINDOW):
        payload = self.universe[ticker]
        start = max(0, idx + 1 - window)
        return {"dates": payload["dates"][start:idx + 1], "closes": payload["closes"][start:idx + 1],
                "volumes": payload["volumes"][start:idx + 1], "is_etf": False}

    def live_tickers(self, as_of, minimum_sessions=21):
        """Tickers with at least ``minimum_sessions`` of history and a session within five
        trading days of ``as_of`` (a delisted or stale name is not tradeable that day)."""
        output = []
        for ticker, payload in self.universe.items():
            idx = self.index(ticker, as_of)
            if idx is None or idx + 1 < minimum_sessions:
                continue
            if as_of > payload["dates"][-1]:
                continue
            output.append((ticker, idx))
        return output


# --------------------------------------------------------------------------- screens

def _present(values):
    """Only legs that actually resolved. A key carrying None is an unresolved leg, and
    counting it as covered would fabricate coverage for legs like analyst_revision that have
    no history at all."""
    return {key: value for key, value in (values or {}).items() if value is not None}


def swing_period(ctx, as_of, live):
    config = {**swing_signals.DEFAULT_CONFIG, "minimum_market_cap": 0}
    rows = []
    for ticker, idx in live:
        if idx + 1 < MINIMUM_HISTORY_SESSIONS:
            continue
        sliced = ctx.sliced(ticker, idx)
        row = backtest_swing.historical_row(ticker, sliced, len(sliced["closes"]) - 1, as_of,
                                            sector=ctx.sector.get(ticker))
        row["history_sessions"] = idx + 1
        rows.append(row)
    scored = swing_signals.swing_scores(rows, config=config)
    return {row["ticker"]: {"legs": _present(row.get("leg_scores")), "composite": row.get("score"),
                            "eligible": bool(row.get("eligibility"))} for row in scored}


def momentum_period(ctx, as_of, live):
    rows = []
    for ticker, idx in live:
        sliced = ctx.sliced(ticker, idx)
        prices = [{"date": day, "adjusted_close": close} for day, close in zip(sliced["dates"], sliced["closes"])]
        factors = momentum_factors(prices, as_of=sliced["dates"][-1])
        if factors is None:
            continue
        group_id, group_label = ctx.peer[ticker]
        rows.append({"ticker": ticker, "peer_group": group_id, "peer_group_label": group_label,
                     "price": sliced["closes"][-1], "market_cap": None,
                     "median_dollar_volume_60d": median_dollar_volume(sliced["closes"], sliced["volumes"]),
                     "history_sessions": idx + 1, "sector": ctx.sector.get(ticker),
                     "momentum_12_1": factors.get("momentum_12_1"), "factors": factors})
    peer_returns = industry_relative_returns(rows)
    for row in rows:
        relative = (peer_returns.get(row["ticker"]) or {}).get("industry_relative_momentum")
        if relative is not None:
            row["factors"]["industry_relative_momentum"] = relative
    scored = momentum_scores(rows, config={"minimum_history_sessions": MINIMUM_HISTORY_SESSIONS,
                                           "minimum_market_cap": 0})
    return {row["ticker"]: {"legs": {k: v for k, v in (row.get("standardized_factors") or {}).items()
                                     if (row.get("factors") or {}).get(k) is not None},
                            "composite": row.get("score"), "eligible": bool(row.get("eligibility"))}
            for row in scored}


def _universe_for(ctx, live):
    return [dict(ctx.rows[ticker]) for ticker, _ in live]


def tactical_period(ctx, as_of, live):
    indices = dict(live)

    def entry_for(ticker):
        idx = indices.get(ticker)
        return None if idx is None else ctx.sliced(ticker, idx)

    rows = tactical_builder.build_rows(_universe_for(ctx, live), as_of, entry_for=entry_for,
                                       estimates_root=_EMPTY_ESTIMATES, observations={})
    rows = tactical_builder.score_rows(tactical_builder.rank_factors(
        tactical_builder.attach_tradability(tactical_builder.attach_industry_factors(rows))))
    output = {}
    for row in rows:
        idx = indices.get(row["ticker"])
        eligible = idx is not None and idx + 1 >= MINIMUM_HISTORY_SESSIONS
        output[row["ticker"]] = {"legs": _present(row.get("factors")), "composite": row.get("tactical_score"),
                                 "eligible": eligible}
    return output


def breakout_inputs(closes, volumes):
    """The three technical fields growth_pit_store records, computed with advisor_engine's
    own formulas (technical_factors: ret_5 / ret_20 in percent, rounded to 2 places;
    volume_confirmation for volume_ratio_60d)."""
    if len(closes) < 21:
        return None
    last = closes[-1]
    return {
        "return_5d": round((last / closes[-6] - 1) * 100, 2) if len(closes) >= 6 else None,
        "return_20d": round((last / closes[-21] - 1) * 100, 2),
        "volume_ratio_60d": volume_confirmation(closes, volumes),
    }


def breakout_period(ctx, as_of, live):
    from growth_ic import BREAKOUT_WEIGHTS, breakout_components
    output = {}
    for ticker, idx in live:
        sliced = ctx.sliced(ticker, idx)
        inputs = breakout_inputs(sliced["closes"], sliced["volumes"])
        components = breakout_components(inputs) if inputs else None
        if components is None:
            continue
        composite = sum(components[name] * weight for name, weight in BREAKOUT_WEIGHTS.items())
        output[ticker] = {"legs": components, "composite": composite, "eligible": True}
    return output


def pre_breakout_period(ctx, as_of, live):
    indices = dict(live)

    def entry_for(ticker):
        idx = indices.get(ticker)
        return None if idx is None else ctx.sliced(ticker, idx)

    config = {**PRE_BREAKOUT_CONFIG, "minimum_market_cap": 0}
    rows = pre_breakout_builder.build_rows(_universe_for(ctx, live), entry_for=entry_for, observations={},
                                           observation_rows=[], as_of=as_of, archive_for=lambda _t: {},
                                           config=config)
    for row in rows:
        idx = indices.get(row["ticker"])
        row["history_sessions"] = None if idx is None else idx + 1
    scored = pre_breakout_scores(rows, config=config)
    output = {}
    for row in scored:
        legs = {}
        for detail in (row.get("sub_scores") or {}).values():
            legs.update({k: v for k, v in (detail.get("subfactor_z") or {}).items() if v is not None})
        output[row["ticker"]] = {"legs": legs, "composite": row.get("composite_z"),
                                 "eligible": bool(row.get("eligibility"))}
    return output


PERIOD_BUILDERS = {
    "swing": swing_period,
    "momentum": momentum_period,
    "earnings_timeliness": tactical_period,
    "breakout_in_progress": breakout_period,
    "pre_breakout": pre_breakout_period,
}


def forward_returns(ctx, as_of, calendar, horizons):
    """{h: {ticker: return}} from the as-of session to the calendar session h trading days
    later, read from each ticker's own adjusted closes. Missing end price -> absent, never
    filled."""
    position = bisect_right(calendar, as_of) - 1
    output = {h: {} for h in horizons}
    for ticker, payload in ctx.universe.items():
        start_idx = ctx.index(ticker, as_of)
        if start_idx is None or payload["dates"][start_idx] != calendar[position]:
            continue
        start = payload["closes"][start_idx]
        for h in horizons:
            if position + h >= len(calendar):
                continue
            end_day = calendar[position + h]
            end_idx = ctx.index(ticker, end_day)
            if end_idx is None or payload["dates"][end_idx] != end_day or not start:
                continue
            output[h][ticker] = payload["closes"][end_idx] / start - 1
    return output


def build_period(ctx, as_of, calendar, screens, horizons):
    live = ctx.live_tickers(as_of)
    return {"date": as_of,
            "screens": {name: PERIOD_BUILDERS[name](ctx, as_of, live) for name in screens},
            "forward": {str(h): values for h, values in forward_returns(ctx, as_of, calendar, horizons).items()}}
