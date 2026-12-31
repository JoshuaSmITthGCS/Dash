"""Publish what the Discover, stock and Compare pages need that no other file carries.

``report.json`` holds today's reading of every covered company but no memory: price history is
published for ~150 names and score history for none. The point-in-time store has recorded
every name on every run since 2026-08-05, so this module reads it back into one small file:

  * weekly score and price history for every covered company
  * which of the six score categories moved over the last four weeks
  * the companies whose day-to-day moves track each other, and the ones that move apart
  * the growth rate each price assumes (``reverse_dcf.py`` computes it; it was never published)
  * the score-modifier notes, which name insider, Congressional and short-interest evidence

It scores nothing and ranks nothing, and makes no network calls. History starts at
``HISTORY_START`` because docs/SYSTEM-SETUP.md 4.1 forbids comparing scores across the
2026-08-24 enrichment change. A later settings change is published in ``settings_changes``, and
``changed_from`` never reaches back past the latest one, so a published score change is always
the company moving and never the model being retuned.
"""

import glob
import json
import os
from datetime import date, datetime, timedelta, timezone

import numpy as np

from common import HERE, LOG, save_json

PIT_STORE = os.path.join(HERE, "pit_store")
HISTORY_START = "2026-08-24"
HISTORY_WEEKS = 52
CHANGE_WEEKS = 4
CORRELATION_DAYS = 120
MIN_SHARED_DAYS = 40
MIN_CORRELATION = 0.25
NEIGHBOURS = 5
# A day-over-day price ratio outside this range is a split, a ticker reuse or a bad quote far
# more often than a real move, so the price line restarts there instead of drawing a cliff.
SPLIT_RATIO = 1.7
CATEGORIES = ("valuation", "profitability", "financial_health", "growth",
              "capital_allocation", "accounting_quality")


def last_rows(path):
    """The final observation of each ticker in one day's file (a day holds several runs)."""
    rows = {}
    with open(path, encoding="utf-8") as handle:
        for line in handle:
            if line.strip():
                row = json.loads(line)
                rows[row["ticker"]] = row
    return rows


def slim(row):
    champion = (row.get("category_scores") or {}).get("champion") or {}
    return {
        "score": (row.get("scores") or {}).get("champion"),
        "price": row.get("price"),
        "categories": {key: champion.get(key) for key in CATEGORIES},
    }


def slim_day(day, rows):
    hashes = [row.get("config_hash") for row in rows.values()]
    return {"date": day, "config": max(set(hashes), key=hashes.count),
            "rows": {ticker: slim(row) for ticker, row in rows.items()}}


def load_days(store=PIT_STORE, start=HISTORY_START):
    """``(days, latest)``: slim rows per day, plus the newest day's full rows."""
    paths = [path for path in sorted(glob.glob(os.path.join(store, "20??-??-??.jsonl")))
             if os.path.basename(path)[:10] >= start]
    if not paths:
        return [], {}
    earliest = (date.fromisoformat(os.path.basename(paths[-1])[:10])
                - timedelta(weeks=HISTORY_WEEKS)).isoformat()
    days, latest = [], {}
    for path in paths:
        day = os.path.basename(path)[:10]
        if day < earliest:
            continue
        rows = last_rows(path)
        if not rows:
            continue
        days.append(slim_day(day, rows))
        latest = rows
    return days, latest


def weekly(days):
    """The last day of each ISO week, so the grid is even whatever days the pipeline ran."""
    by_week = {}
    for day in days:
        by_week[date.fromisoformat(day["date"]).isocalendar()[:2]] = day
    return list(by_week.values())


def settings_changes(days):
    return [day["date"] for previous, day in zip(days, days[1:])
            if day["config"] != previous["config"]]


def change_base(weeks):
    """The week score changes are measured from, or None with no comparable earlier week."""
    if len(weeks) < 2:
        return None
    comparable = [week for week in weeks[-1 - CHANGE_WEEKS:-1]
                  if all(later["config"] == week["config"] for later in weeks[weeks.index(week):])]
    return comparable[0] if comparable else None


def split_safe(prices):
    """Drop everything before the last implausible jump."""
    start = 0
    previous = None
    for index, price in enumerate(prices):
        if not price:
            continue
        if previous and max(price / previous, previous / price) > SPLIT_RATIO:
            start = index
        previous = price
    return [None if index < start or not price else price for index, price in enumerate(prices)]


def price_neighbours(days, tickers):
    """Correlate daily moves after removing the market's own move that day.

    Without that subtraction every stock looks like every other one, because most of any
    large company's daily move is the market's.
    """
    weekdays = [day for day in days if date.fromisoformat(day["date"]).weekday() < 5]
    weekdays = weekdays[-CORRELATION_DAYS:]
    if len(weekdays) < MIN_SHARED_DAYS + 1:
        return {}
    prices = np.array([[(day["rows"].get(ticker) or {}).get("price") or np.nan
                        for day in weekdays] for ticker in tickers], dtype=float)
    moves = prices[:, 1:] / prices[:, :-1] - 1
    # Market holidays and carried-forward quotes: most of the universe did not move at all.
    traded = np.array([np.mean(column[~np.isnan(column)] == 0) < 0.5 if (~np.isnan(column)).any()
                       else False for column in moves.T])
    moves = moves[:, traded]
    if moves.shape[1] < MIN_SHARED_DAYS:
        return {}
    moves[np.abs(moves) > SPLIT_RATIO - 1] = np.nan
    moves = moves - np.nanmedian(moves, axis=0)
    seen = ~np.isnan(moves)
    values = np.where(seen, moves, 0.0)
    mask = seen.astype(float)
    shared = mask @ mask.T
    with np.errstate(divide="ignore", invalid="ignore"):
        sum_x = values @ mask.T
        covariance = values @ values.T - sum_x * sum_x.T / shared
        spread = (values ** 2) @ mask.T - sum_x ** 2 / shared
        correlation = covariance / np.sqrt(spread * spread.T)
    correlation[shared < MIN_SHARED_DAYS] = np.nan
    np.fill_diagonal(correlation, np.nan)

    result = {}
    for index, ticker in enumerate(tickers):
        row = correlation[index]
        order = [j for j in np.argsort(-np.nan_to_num(row, nan=-9)) if not np.isnan(row[j])]
        if not order:
            continue
        result[ticker] = {
            "with": [[tickers[j], round(float(row[j]), 2)] for j in order[:NEIGHBOURS]
                     if row[j] >= MIN_CORRELATION],
            "against": [[tickers[j], round(float(row[j]), 2)] for j in reversed(order[-NEIGHBOURS:])
                        if row[j] <= -MIN_CORRELATION],
        }
    return result


def rounded(value, digits):
    return None if value is None else round(float(value), digits)


def company(ticker, row, weeks, base, neighbours):
    current = slim(row)
    raw = row.get("raw_metric_inputs") or {}
    modifiers = (row.get("modifiers") or {}).get("champion") or {}
    entry = {
        "scores": [rounded((week["rows"].get(ticker) or {}).get("score"), 1) for week in weeks],
        "prices": [rounded(price, 2) for price in split_safe(
            [(week["rows"].get(ticker) or {}).get("price") for week in weeks])],
    }
    before = (base["rows"].get(ticker) if base else None) or {}
    if before.get("score") is not None and current["score"] is not None:
        moved = {key: round(current["categories"][key] - before["categories"][key], 1)
                 for key in CATEGORIES
                 if current["categories"].get(key) is not None
                 and before["categories"].get(key) is not None
                 and abs(current["categories"][key] - before["categories"][key]) >= 1}
        entry["change"] = {"score": round(current["score"] - before["score"], 1),
                           "categories": moved}
    for key, source, digits in (("market_cap", "market_cap", 0),
                                ("implied_growth", "market_implied_growth", 4),
                                ("discount_rate", "market_implied_growth_wacc", 4),
                                ("gross_margin", "gross_margin", 4)):
        if raw.get(source) is not None:
            entry[key] = rounded(raw[source], digits)
    points = {key: value for key, value in (modifiers.get("all_points") or {}).items() if value}
    if points:
        entry["points"] = points
    if modifiers.get("notes"):
        entry["notes"] = modifiers["notes"]
    if neighbours.get(ticker):
        entry["moves"] = neighbours[ticker]
    return entry


def build(store=PIT_STORE):
    days, latest = load_days(store)
    if not days:
        return None
    weeks = weekly(days)
    base = change_base(weeks)
    tickers = sorted(latest)
    neighbours = price_neighbours(days, tickers)
    return {
        "schema_version": 1,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "as_of": days[-1]["date"],
        "dates": [week["date"] for week in weeks],
        "settings_changes": settings_changes(days),
        "changed_from": base["date"] if base else None,
        "companies": {ticker: company(ticker, latest[ticker], weeks, base, neighbours)
                      for ticker in tickers},
    }


def run():
    payload = build()
    if payload is None:
        LOG.warn("Discovery: no point-in-time history yet; keeping the previous discovery.json")
        return None
    save_json("discovery.json", payload)
    LOG.info(f"Discovery: {len(payload['companies'])} companies over {len(payload['dates'])} weeks")
    return payload


if __name__ == "__main__":
    run()
