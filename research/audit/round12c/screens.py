"""Round 12C screen and leg inventory: weights, horizons, panel sources and the
backtestability class of every weighted leg. Shared by backtestability.py and run_analysis.py."""

import gzip
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
PIPELINE = os.path.join(REPO, "pipeline")
for path in (PIPELINE, os.path.join(PIPELINE, "validation")):
    if path not in sys.path:
        sys.path.insert(0, path)

from build_quality_value_screen import QUALITY_WEIGHTS  # noqa: E402
from growth_ic import BREAKOUT_WEIGHTS, EMERGING_WEIGHTS  # noqa: E402
from pre_breakout_signals import PRE_BREAKOUT_WEIGHTS, SUBWEIGHTS_BY_LEG  # noqa: E402
from research_screens_v2 import MOMENTUM_WEIGHTS, TACTICAL_WEIGHTS  # noqa: E402
from swing_signals import SWING_WEIGHTS  # noqa: E402

PANEL_DIR = os.path.join(HERE, "panels")
CHAMPION_PANEL = os.path.join(PIPELINE, "backtest_signal_panel.json")

PRICE = "BACKTESTABLE_PRICE"
PIT_FUNDAMENTAL = "BACKTESTABLE_PIT_FUNDAMENTAL"
NOT = "NOT_BACKTESTABLE"

PRE_BREAKOUT_FLAT = {sub: PRE_BREAKOUT_WEIGHTS[leg] * weight
                     for leg, subs in SUBWEIGHTS_BY_LEG.items() for sub, weight in subs.items()}

with open(CHAMPION_PANEL) as _handle:
    CHAMPION_WEIGHTS = json.load(_handle)["leg_weights"]

NO_ESTIMATES = ("estimate history is not stored: the estimate store collects forward only, so a "
                "consensus or revision as of a past date cannot be read")
NO_STATEMENT_ADAPTER = ("PIT EDGAR data exists but no point-in-time adapter feeds this leg; the cached "
                        "statements are current-as-reported and would leak restated numbers")
NO_FLOW = "no historical insider-cluster or short-interest snapshots are stored offline"
NO_CHAINS = "no historical option chains; the target (option payoff) cannot be graded offline"
NO_NEWS = "no historical news-sentiment archive before the live store began"
PANEL_FIDELITY = ("monthly panel (backtest_monthly.py): statements gated by period end + reporting lag, "
                  "not EDGAR filed dates; Yahoo's retained statement window limits coverage")

# Legs whose class is not BACKTESTABLE_PRICE. Anything unlisted on a reconstructed screen is price.
CLASSES = {
    "swing": {"pead_drift": (PIT_FUNDAMENTAL, "EDGAR SUE, filed <= as-of"),
              "analyst_revision": (NOT, NO_ESTIMATES)},
    "momentum": {},
    "earnings_timeliness": {
        **{leg: (NOT, NO_ESTIMATES) for leg in ("revision_agreement", "revision_magnitude", "revision_acceleration",
                                                 "fresh_estimate_delta", "dispersion_trend", "eps_surprise",
                                                 "surprise_consistency", "revenue_surprise", "post_earnings_drift",
                                                 "industry_revision_breadth")}},
    "breakout_in_progress": {},
    "emerging_growth": {leg: (NOT, "screen gate (PIT revenue growth) and growth/margin legs have no point-in-time "
                                   "adapter; " + NO_STATEMENT_ADAPTER) for leg in EMERGING_WEIGHTS},
    "pre_breakout": {"earnings_acceleration": (PIT_FUNDAMENTAL, "EDGAR, filed <= as-of"),
                     "revenue_acceleration": (PIT_FUNDAMENTAL, "EDGAR, filed <= as-of"),
                     "standardized_unexpected_earnings": (PIT_FUNDAMENTAL, "EDGAR SUE, filed <= as-of"),
                     "roa_delta": (NOT, NO_STATEMENT_ADAPTER), "margin_turn": (NOT, NO_STATEMENT_ADAPTER),
                     "insider_cluster_score": (NOT, NO_FLOW), "short_interest_change": (NOT, NO_FLOW)},
    "quality": {leg: (PIT_FUNDAMENTAL, PANEL_FIDELITY) for leg in QUALITY_WEIGHTS},
    "champion": {**{leg: (PIT_FUNDAMENTAL, PANEL_FIDELITY) for leg in
                    ("valuation", "profitability", "financial_health", "capital_allocation", "accounting_quality")},
                 "market_behavior": (PRICE, "monthly panel, price/volume only"),
                 "growth": (NOT, "no growth-leg values in the committed panel (0 of 51,600 ticker-periods)"),
                 "news_sentiment": (NOT, NO_NEWS)},
}

OPTIONS_LEGS = {
    "buy": ["iv_value", "liquidity", "trend_strength", "news_sentiment", "research_confidence"],
    "sell_call": ["expected_value_pct", "liquidity", "cushion", "news_sentiment", "research_confidence"],
    "sell_put": ["expected_value_pct", "probability_otm", "liquidity", "news_sentiment", "research_confidence"],
}

# (key, label, weights, horizon_sessions, step_sessions, source, live metrics file)
SCREENS = [
    ("swing", "Swing", SWING_WEIGHTS, 10, 5, "panel", "swing_metrics.json"),
    ("momentum", "Momentum", MOMENTUM_WEIGHTS, 21, 5, "panel", "momentum_metrics.json"),
    ("breakout_in_progress", "Breakout in progress", BREAKOUT_WEIGHTS, 21, 5, "panel", "growth_metrics.json"),
    ("earnings_timeliness", "Earnings timeliness", TACTICAL_WEIGHTS, 21, 5, "panel", "earnings_timeliness_metrics.json"),
    ("quality", "Quality", QUALITY_WEIGHTS, 63, 21, "champion_panel", "quality_metrics.json"),
    ("pre_breakout", "Pre-breakout", PRE_BREAKOUT_FLAT, 63, 5, "panel", "pre_breakout_metrics.json"),
    ("emerging_growth", "Emerging growth", EMERGING_WEIGHTS, 21, 5, None, "growth_metrics.json"),
    ("champion_21d", "Champion (21d)", CHAMPION_WEIGHTS, 21, 21, "champion_panel", "signal_metrics.json"),
    ("champion_63d", "Champion (63d)", CHAMPION_WEIGHTS, 63, 21, "champion_panel", "signal_metrics.json"),
]


def class_of(screen, leg):
    base = "champion" if screen.startswith("champion") else screen
    return CLASSES.get(base, {}).get(leg, (PRICE, "price/volume history sliced to as-of"))


def not_backtestable(screen, weights):
    return {leg: class_of(screen, leg)[1] for leg in weights if class_of(screen, leg)[0] == NOT}


# ----------------------------------------------------------------------------- loading

def _horizon_key(horizon_sessions):
    return str(horizon_sessions)


def load_reconstructed(screen, horizon_sessions):
    """Engine-shaped periods for a screen rebuilt by build_panels.py."""
    with gzip.open(os.path.join(PANEL_DIR, f"{screen}.json.gz"), "rt") as handle:
        panel = json.load(handle)
    with gzip.open(os.path.join(PANEL_DIR, "forward.json.gz"), "rt") as handle:
        forward = json.load(handle)
    by_date = {row["date"]: row["forward"].get(_horizon_key(horizon_sessions), {}) for row in forward["periods"]}
    periods = []
    for row in panel["periods"]:
        fwd = by_date.get(row["date"], {})
        if not fwd:
            continue   # no forward window this far out: not a fill, just absent
        periods.append({"date": row["date"], "forward": fwd,
                        "rows": {t: {"legs": legs, "eligible": bool(eligible)}
                                 for t, (legs, _composite, eligible) in row["rows"].items()}})
    return periods, forward["sector"]


def load_champion_panel(horizon_sessions, legs):
    with open(CHAMPION_PANEL) as handle:
        panel = json.load(handle)
    key = f"{horizon_sessions}d"
    periods = []
    for row in panel["periods"]:
        fwd = {t: v for t, v in ((row.get("forward_returns_by_horizon") or {}).get(key) or {}).items() if v is not None}
        if not fwd:
            continue
        periods.append({"date": row["date"], "forward": fwd,
                        "rows": {t: {"legs": {leg: v for leg, v in (scores or {}).items()
                                              if leg in legs and v is not None}, "eligible": True}
                                 for t, scores in (row.get("leg_scores") or {}).items()}})
    return periods


def sector_map():
    with gzip.open(os.path.join(PANEL_DIR, "forward.json.gz"), "rt") as handle:
        return json.load(handle)["sector"]


def load(screen_spec):
    key, _label, weights, horizon, _step, source, _live = screen_spec
    if source == "panel":
        return load_reconstructed(key, horizon)
    if source == "champion_panel":
        return load_champion_panel(horizon, set(weights)), sector_map()
    return [], {}
