"""The evidence behind custom weights, for the main score and every weighted screen.

Every screen records its ingredient readings daily, so any set of weights can be tried on what
was really recorded, and a set saved today can be followed from today without another recorder.
The browser does the blending (``src/lib/screenLab.js``); this publishes what it needs and the
date each screen's evidence is enough to act on. It ranks nothing and makes no network calls.

``validation/screen_lab.json``       one entry per screen: weights, counts and countdown dates
``validation/screen_lab/<id>.json``  that screen's readings, what followed, and the latest list

Rules that keep it honest:
  * Windows never overlap: the next one starts on or after the day the last one ended.
  * Prices come from the daily record of every covered company, so a company that later fell
    off a list still counts. A window with a split-sized jump in it is left out.
  * Windows picked from the price history frozen on 2026-08-07 are marked ``frozen`` and never
    count toward a date or a verdict.
  * Verdicts wait for six months and at least six windows, whichever is longer. Changing live
    weights waits 24 months, the rule registered for the main score in ``harness_freeze.json``.
"""

import math
import os
import statistics
import sys
from bisect import bisect_left, bisect_right
from datetime import date, datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "validation"))

import earnings_timeliness_ic  # noqa: E402
import earnings_timeliness_pit_store  # noqa: E402
import growth_ic  # noqa: E402
import growth_pit_store  # noqa: E402
import momentum_ic  # noqa: E402
import momentum_pit_store  # noqa: E402
import options_ic  # noqa: E402
import options_pit_store  # noqa: E402
import pre_breakout_ic  # noqa: E402
import pre_breakout_pit_store  # noqa: E402
import quality_ic  # noqa: E402
import quality_pit_store  # noqa: E402
import swing_ic  # noqa: E402
import swing_pit_store  # noqa: E402
import track_record_store  # noqa: E402
from build_track_record import LEG_LABELS, MIN_VERDICT_MONTHS, SPLIT_RATIO, add_months, whole_months  # noqa: E402
from common import LOG, load_json, save_json  # noqa: E402
from pre_breakout_signals import SUBWEIGHTS_BY_LEG  # noqa: E402
from research_screens_v2 import MOMENTUM_WEIGHTS, TACTICAL_WEIGHTS  # noqa: E402

INDEX_NAME = "validation/screen_lab.json"
MIN_WINDOWS = 6
WEIGHT_MONTHS = 24
MAX_WINDOWS = 24
MONTH_DAYS = 30
# When the swing and pre-breakout builders stopped reading the frozen price history (PR 149).
PRICES_FIXED_AT = "2026-12-30T03:06:00+00:00"
LABELS = {
    **LEG_LABELS,
    "pead_drift": "Earnings surprise drift", "analyst_revision": "Analyst revisions",
    "high_volume_premium": "Unusual volume", "high_52w_proximity": "Near its 52-week high",
    "short_term_reversal": "Last week's reversal",
    "burst": "This week's jump", "accel_score": "Speeding up", "trend": "One-month trend",
    "volume": "Volume", "growth_score": "Sales growth", "margin_score": "Margin trend",
    "strength_score": "Strength vs the market", "contraction_score": "Calming price swings",
    "earnings_acceleration": "Earnings speeding up", "revenue_acceleration": "Sales speeding up",
    "roa_delta": "Return on assets change", "margin_turn": "Margins turning up",
    "standardized_unexpected_earnings": "Earnings surprise",
    "high_52w_drawdown_sigmas": "Distance from 52-week high",
    "momentum_12_1": "12-month momentum", "momentum_12_7": "Older momentum (months 7 to 12)",
    "momentum_6_1": "6-month momentum", "industry_relative_momentum": "Momentum vs its industry",
    "trailing_month_extension": "Not stretched this month",
    "volume_ratio_5d_50d": "Volume this week", "path_smoothness": "Smooth climb",
    "volatility_contraction": "Tightening price range",
    "insider_cluster_score": "Insider buying", "short_interest_change": "Short interest change",
    "revision_agreement": "Analysts agreeing", "revision_magnitude": "Size of analyst revisions",
    "revision_acceleration": "Revisions speeding up", "fresh_estimate_delta": "Fresh estimates",
    "dispersion_trend": "Estimates converging", "eps_surprise": "Earnings surprise",
    "surprise_consistency": "Steady surprises", "revenue_surprise": "Sales surprise",
    "post_earnings_drift": "Drift after earnings", "industry_revision_breadth": "Industry revisions",
    "risk_tradability": "Easy to trade",
}
OPTION_LABELS = {"buy": "Options: buying calls and puts", "sell_call": "Options: covered calls",
                 "sell_put": "Options: cash-secured puts"}


def fixed_in_december(rows):
    return any(row["recorded_at"] >= PRICES_FIXED_AT for row in rows)


def marked_current(rows):
    return any(row.get("price_history") == "current" for row in rows)


def _screens():
    """(id, label, store, weights, horizon in days, ingredient reader, clean-day test)."""
    growth = growth_ic.GRADED_SCREENS
    days = growth_ic.HORIZONS_DAYS
    return [
        ("swing", "Swing (2 weeks)", swing_pit_store, swing_ic.SWING_WEIGHTS,
         swing_ic.HORIZON_DAYS, None, fixed_in_december),
        ("breakout", "Fast growth: breakouts", growth_pit_store, growth_ic.BREAKOUT_WEIGHTS,
         days.get("1M", 30), growth["breakout_in_progress"]["components_fn"], None),
        ("emerging", "Fast growth: emerging", growth_pit_store, growth_ic.EMERGING_WEIGHTS,
         days.get("3M", 91), growth["emerging_growth"]["components_fn"], None),
        ("pre_breakout", "Pre-breakout", pre_breakout_pit_store, pre_breakout_ic.FLAT_WEIGHTS,
         pre_breakout_ic.HORIZON_DAYS, None, fixed_in_december),
        ("momentum", "Momentum", momentum_pit_store, MOMENTUM_WEIGHTS,
         momentum_ic.HORIZON_DAYS, None, None),
        ("quality", "Quality", quality_pit_store, quality_ic.QUALITY_WEIGHTS,
         quality_ic.HORIZON_DAYS, None, None),
        ("earnings_timeliness", "Earnings timeliness", earnings_timeliness_pit_store,
         TACTICAL_WEIGHTS, earnings_timeliness_ic.HORIZON_DAYS, None, marked_current),
    ]


class Prices:
    """Published price of every covered company on every recorded day."""

    def __init__(self, days):
        self.dates = [day["date"] for day in days]
        self.series = {}
        for day in days:
            for ticker, row in day["rows"].items():
                if row[1]:
                    dates, values = self.series.setdefault(ticker, ([], []))
                    dates.append(day["date"])
                    values.append(row[1])

    def move(self, ticker, start, end):
        """Return between two recorded days, or None without both prices or across a split."""
        dates, values = self.series.get(ticker, ((), ()))
        first, last = bisect_left(dates, start), bisect_right(dates, end) - 1
        if first >= last or dates[first] != start or dates[last] != end:
            return None
        window = values[first:last + 1]
        if any(max(b / a, a / b) > SPLIT_RATIO for a, b in zip(window, window[1:])):
            return None
        return window[-1] / window[0] - 1

    def history(self):
        """The shape ``options_ic`` settles positions from."""
        return {ticker: [{"observed_at": day, "value": value} for day, value in zip(*pair)]
                for ticker, pair in self.series.items()}


def plus_days(day, count):
    return (date.fromisoformat(day) + timedelta(days=count)).isoformat()


def separate_windows(starts, ends, horizon):
    """Back-to-back (start, end) pairs at least ``horizon`` days long, oldest first."""
    pairs, free_from = [], ""
    for start in starts:
        if start < free_from:
            continue
        position = bisect_left(ends, plus_days(start, horizon))
        if position == len(ends):
            break
        pairs.append((start, ends[position]))
        free_from = ends[position]
    return pairs


def compact(value):
    """Three significant digits: enough to rank on, a third of the file size."""
    if value is None or not math.isfinite(value):
        return None
    short = float(f"{value:.3g}")
    return int(short) if short.is_integer() else short


def encoded(values):
    """One company's readings as text, blank where missing. Published JSON puts every array item
    on its own line, which would make these files ten times larger."""
    return ",".join("" if value is None else str(value) for value in values)


def readings(rows, weights, reader=None):
    """{ticker: "reading,reading,..."} in ingredient order, for companies with at least one reading."""
    found = {}
    for row in rows:
        source = reader(row) if reader else row
        values = [compact((source or {}).get(leg)) for leg in weights]
        if any(value is not None for value in values):
            found[row["ticker"]] = encoded(values)
    return found


def window_payload(start, end, legs, forward, frozen):
    kept = [ticker for ticker in legs if forward.get(ticker) is not None]
    return {"start": start, "end": end, "frozen": frozen,
            "legs": [legs[ticker] for ticker in kept],
            "forward": encoded([round(forward[ticker], 4) for ticker in kept])}


def due_date(windows, needed, horizon, started):
    """The day the last needed window closes, or None once they are all in."""
    missing = needed - len(windows)
    if missing <= 0:
        return None
    return plus_days(windows[-1]["end"] if windows else started, missing * horizon)


def top_count(windows, latest):
    typical = statistics.median([len(item["legs"]) for item in windows] or [len(latest)])
    return 20 if typical >= 150 else 10 if typical >= 40 else 3


def build_screen(key, label, weights, horizon, windows, latest_day, latest, started, today):
    """(index entry, detail file). ``started`` is None while no clean day has been recorded."""
    clean = [item for item in windows if not item["frozen"]]
    needed = max(MIN_WINDOWS, math.ceil(MIN_VERDICT_MONTHS * MONTH_DAYS / horizon))
    groups = {leg: group for group, legs in SUBWEIGHTS_BY_LEG.items() for leg in legs} \
        if key == "pre_breakout" else {}
    entry = {
        "id": key, "label": label, "horizon_days": horizon,
        "top_count": top_count(windows, latest),
        "ingredients": [{"id": leg, "label": LABELS.get(leg) or leg.replace("_", " ").capitalize(),
                         "weight": round(weight, 6), "group": groups.get(leg)}
                        for leg, weight in weights.items()],
        "started": started, "windows": len(clean), "windows_needed": needed,
        "frozen_windows": len(windows) - len(clean),
        "verdict_on": due_date(clean, needed, horizon, started) if started else None,
        "verdict_ready": len(clean) >= needed,
        "weights_on": add_months(date.fromisoformat(started), WEIGHT_MONTHS).isoformat()
        if started else None,
        "months_done": max(0, min(WEIGHT_MONTHS, whole_months(date.fromisoformat(started), today)))
        if started else 0,
        "months_needed": WEIGHT_MONTHS,
    }
    detail = {"id": key, "windows": windows[-MAX_WINDOWS:],
              "latest": {"date": latest_day, "tickers": encoded(latest), "legs": list(latest.values())}}
    return entry, detail


def recorded_screen(spec, prices, today, store_dir=None):
    key, label, store, weights, horizon, reader, is_clean = spec
    snapshots = {day: store.load_snapshot(day, store_dir) for day in store.snapshot_dates(store_dir)
                 if prices.dates and day >= prices.dates[0]}
    snapshots = {day: rows for day, rows in snapshots.items() if rows}
    if not snapshots:
        return None
    clean_days = [day for day, rows in snapshots.items() if is_clean is None or is_clean(rows)]
    # Everything from the first clean day on is clean; the frozen days before it are kept apart
    # so no window mixes the two.
    started = clean_days[0] if clean_days else None
    windows = []
    for frozen in (True, False):
        starts = [day for day in snapshots if (started is None or day < started) == frozen]
        for start, end in separate_windows(starts, prices.dates, horizon):
            legs = readings(snapshots[start], weights, reader)
            windows.append(window_payload(
                start, end, legs, {t: prices.move(t, start, end) for t in legs}, frozen))
    latest_day = max(snapshots)
    return build_screen(key, label, weights, horizon, windows, latest_day,
                        readings(snapshots[latest_day], weights, reader), started, today)


def main_screen(days, lab, prices, today):
    """The main score, whose dates the ingredient lab already publishes."""
    if not days or not lab:
        return None
    weights = {item["id"]: item["weight"] for item in lab["ingredients"]}
    by_date = {day["date"]: day["rows"] for day in days}

    def legs_on(day):
        return {ticker: encoded([None if value is None else round(value)
                                 for value in row[2:2 + len(track_record_store.LEGS)]])
                for ticker, row in by_date[day].items()
                if any(value is not None for value in row[2:2 + len(track_record_store.LEGS)])}

    ordered = {leg: weights[leg] for leg in track_record_store.LEGS}
    windows = []
    for start, end in separate_windows(prices.dates, prices.dates, MONTH_DAYS):
        legs = legs_on(start)
        windows.append(window_payload(
            start, end, legs, {t: prices.move(t, start, end) for t in legs}, False))
    latest_day = prices.dates[-1]
    entry, detail = build_screen("main", "Main score", ordered, MONTH_DAYS, windows, latest_day,
                                 legs_on(latest_day), prices.dates[0], today)
    clock = lab["clock"]
    entry.update(verdict_on=clock["first_verdict_on"], weights_on=clock["weights_on"],
                 months_done=clock["months_done"], months_needed=clock["months_needed"],
                 verdict_ready=entry["verdict_ready"] and clock["first_verdict_on"] is None)
    return entry, detail


def option_screens(prices, today, store_dir=None):
    """Options resolve on their own expiration, so a window is one week of expirations."""
    rows = options_pit_store.all_rows(store_dir)
    if not rows:
        return []
    resolved = options_ic._resolved_rows(
        datetime.combine(today, datetime.min.time(), timezone.utc), store_dir, prices.history())
    built = []
    for mechanism, strategies in options_ic.MECHANISM_STRATEGIES.items():
        mine = [row for row in rows if row.get("strategy") in strategies and row.get("factors")]
        if not mine:
            continue
        weights = options_ic.MECHANISM_WEIGHTS[mechanism]
        weeks = {}
        for row in resolved:
            if row.get("strategy") in strategies and row.get("factors"):
                weeks.setdefault(options_ic._expiration_week(row["expiration"]), []).append(row)
        windows = []
        for _, picks in sorted(weeks.items()):
            # One result per company: its last recommendation for that week, as options_ic does.
            last = {row["ticker"]: row for row in picks}
            legs = readings([{**row["factors"], "ticker": ticker} for ticker, row in last.items()],
                            weights)
            windows.append(window_payload(
                min(row["recorded_at"][:10] for row in last.values()),
                max(row["expiration"] for row in last.values()), legs,
                {ticker: row["realized_return"] for ticker, row in last.items()}, False))
        latest_day = max(row["recorded_at"][:10] for row in mine)
        latest = readings([{**row["factors"], "ticker": row["ticker"]} for row in mine
                           if row["recorded_at"][:10] == latest_day], weights)
        built.append(build_screen(f"options_{mechanism}", OPTION_LABELS[mechanism], weights, 7,
                                  windows, latest_day, latest,
                                  min(row["recorded_at"][:10] for row in mine), today))
    return built


def build(days, lab, today=None):
    today = today or datetime.now(timezone.utc).date()
    prices = Prices(days)
    screens = [main_screen(days, lab, prices, today)]
    screens += [recorded_screen(spec, prices, today) for spec in _screens()]
    screens += option_screens(prices, today)
    screens = [item for item in screens if item]
    common = {"schema_version": 1, "generated_at": datetime.now(timezone.utc).isoformat()}
    index = {**common, "as_of": prices.dates[-1], "screens": [entry for entry, _ in screens]}
    return index, {entry["id"]: {**common, **detail} for entry, detail in screens}


def run():
    days = track_record_store.load_days()
    if not days:
        LOG.warn("Screen lab: no published days yet")
        return None
    index, details = build(days, load_json("validation/ingredient_lab.json"))
    for key, detail in details.items():
        save_json(f"validation/screen_lab/{key}.json", detail)
    save_json(INDEX_NAME, index)
    LOG.info(f"Screen lab: {len(details)} screens")
    return index


if __name__ == "__main__":
    run()
