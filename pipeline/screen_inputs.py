"""Shared inputs for the research screens that score the whole published universe.

Three screens (quality-value, earnings-timeliness, structural-tactical) all need the same
four things: the scored universe, a company's cached price and statement history, whatever
the point-in-time store last observed about it, and a way to turn a raw factor into a
cross-sectional percentile. Collecting that here keeps the three builders to their own
scoring logic and keeps one definition of, for example, what "market cap" means.

Nothing here fetches. Every source is already on disk and already committed: the published
advisor snapshot, the backtest cache's decade of closes and recent statements, and the
point-in-time observation store. That is deliberate - these screens have to be rebuildable
from the repository alone, without a provider key, or they cannot be tested or re-derived.
"""

from __future__ import annotations

import json
import math
import os
from datetime import date

import pit_store
import price_archive
from cache import DiskCache
from common import STORE_DIR, load_json

BACKTEST_CACHE = os.path.join(STORE_DIR, "backtest_cache")


def universe_rows(advisor=None):
    """The scored universe, richest row per ticker.

    `screen_universe` covers the whole scored cross-section but carries only published
    summary detail; `research` and `portfolio_coverage` carry the full fundamental row for the
    names that made the report. Merging gives every ticker whatever detail exists for it -
    notably `industry`, which the business-profile classifier needs and the summary row lacks.
    """
    advisor = advisor if advisor is not None else (load_json("advisor.json") or {})
    merged = {}
    for row in advisor.get("screen_universe") or []:
        if row.get("ticker"):
            merged[row["ticker"]] = dict(row)
    for row in [*(advisor.get("research") or []), *(advisor.get("portfolio_coverage") or [])]:
        ticker = row.get("ticker")
        if not ticker:
            continue
        merged[ticker] = {**row, **merged.get(ticker, {}),
                          # The detailed row is the only source of these two.
                          "industry": row.get("industry"), "market_cap": row.get("market_cap")}
    return list(merged.values())


def backtest_entry(ticker, root=None):
    """One ticker's cached daily closes, volumes and quarterly statements, or None."""
    path = os.path.join(root or BACKTEST_CACHE, f"{str(ticker).upper()}.json")
    if not os.path.exists(path):
        return None
    try:
        with open(path) as handle:
            return json.load(handle)
    except (OSError, ValueError):
        return None


def latest_observations(path=None):
    """{ticker: values} from the newest point-in-time observation recorded for each ticker.

    The store is append-only and one ticker appears on many days, so the last line wins.
    ``path`` reads one file; by default every file of pit_store's (sharded) store is read.
    """
    paths = [path] if path else pit_store.store_paths(pit_store.OBSERVATIONS)
    latest = {}
    for store_path in paths:
        if not os.path.exists(store_path):
            continue
        with open(store_path) as handle:
            for line in handle:
                line = line.strip()
                if not line:
                    continue
                try:
                    row = json.loads(line)
                except ValueError:
                    continue
                if not isinstance(row, dict):
                    continue
                ticker, observed = row.get("ticker"), str(row.get("observed_at") or row.get("observation_date") or "")
                if not ticker:
                    continue
                if ticker not in latest or observed >= latest[ticker]["observed_at"]:
                    latest[ticker] = {"observed_at": observed, "values": row.get("values") or {}}
    return {ticker: item["values"] for ticker, item in latest.items()}


# A series whose newest close is older than this cannot answer a question about "the last five
# sessions". Ten calendar days covers a holiday week plus a few missed refreshes.
MAX_PRICE_GAP_DAYS = 10


def fresh_history(ticker, cache=None):
    """The newest daily history on disk for one ticker, or None.

    Reads the response cache fetch_advisor.py fills in the same run, at any age and without a
    network call, and the committed price archive. Whichever ends later wins.
    """
    entry = (cache or DiskCache()).read_entry("price_history", f"{str(ticker).upper()}:2y")
    candidates = [series for series in ((entry or {}).get("value"),
                                        price_archive.load_series(ticker))
                  if series and series.get("dates") and series.get("closes")]
    return max(candidates, key=lambda series: series["dates"][-1], default=None)


def join_history(entry, fresh):
    """A pinned entry carried forward with the sessions that happened after it was pinned.

    The backtest cache stopped on 2026-08-07 on purpose, so backtests stay reproducible. The
    pinned closes are rescaled to meet the fresh series on their last shared session, because
    the two adjust for dividends and splits differently and an unscaled join would read as a
    price jump on that day.
    """
    dates = (entry or {}).get("dates") or []
    if not fresh or not fresh.get("dates") or (dates and fresh["dates"][-1] <= dates[-1]):
        return entry
    volumes = fresh.get("volumes") or [None] * len(fresh["dates"])
    if not dates:
        return {**(entry or {}), "dates": list(fresh["dates"]),
                "closes": list(fresh["closes"]), "volumes": list(volumes)}
    positions = {day: index for index, day in enumerate(fresh["dates"])}
    shared = next((index for index in range(len(dates) - 1, -1, -1)
                   if dates[index] in positions and entry["closes"][index]), None)
    if shared is None:
        return entry
    start = positions[dates[shared]]
    scale = fresh["closes"][start] / entry["closes"][shared]
    joined = {**entry, "dates": [*dates[:shared], *fresh["dates"][start:]],
              "closes": [None if close is None else close * scale
                         for close in entry["closes"][:shared]] + list(fresh["closes"][start:])}
    # Only the pinned series has separately stored raw closes, and nothing reads them here.
    joined.pop("raw_closes", None)
    if entry.get("volumes"):
        joined["volumes"] = [*entry["volumes"][:shared], *volumes[start:]]
    return joined


def live_entry(ticker):
    """What a screen about *today* should read: the pinned entry carried up to date."""
    return join_history(backtest_entry(ticker), fresh_history(ticker))


def live_range(ticker):
    """Highs and lows for the contraction readings, from whichever source is newest."""
    return fresh_history(ticker) or price_archive.load_series(ticker)


def is_current(entry, as_of, limit=MAX_PRICE_GAP_DAYS):
    """Whether a series runs up to ``as_of``. Checked before today's price is appended: one
    new price on the end of a months-old series makes every short-window measure wrong."""
    dates = (entry or {}).get("dates") or []
    if not dates or not as_of:
        return bool(dates)
    return (date.fromisoformat(str(as_of)[:10]) - date.fromisoformat(dates[-1][:10])).days <= limit


def with_current_price(entry, price, as_of):
    """Extend a cached price series by today's published close.

    The backtest cache is refreshed on its own schedule, so its last session can be several
    days old - and "cheapest in its own history" is a statement about *today's* price. This
    appends the price the advisor snapshot just polled, when it is genuinely newer than
    anything cached. Volume is appended as None rather than invented: there is no volume
    figure in the snapshot, and repeating yesterday's would fabricate liquidity.
    """
    dates = (entry or {}).get("dates") or []
    day = str(as_of)[:10] if as_of else None
    if not entry or not dates or price is None or not day or day <= dates[-1]:
        return entry
    updated = {**entry, "dates": [*dates, day]}
    for key in ("closes", "raw_closes"):
        if entry.get(key):
            updated[key] = [*entry[key], float(price)]
    if entry.get("volumes"):
        updated["volumes"] = [*entry["volumes"], None]
    return updated


def median_dollar_volume(closes, volumes, window=60):
    """Median daily dollar volume over the trailing window - the liquidity screen filters use."""
    if not closes or not volumes or len(closes) != len(volumes):
        return None
    paired = [(close, volume) for close, volume in zip(closes[-window:], volumes[-window:])
              if close is not None and volume is not None]
    if not paired:
        return None
    dollar = sorted(close * volume for close, volume in paired)
    middle = len(dollar) // 2
    return dollar[middle] if len(dollar) % 2 else (dollar[middle - 1] + dollar[middle]) / 2


def cross_sectional_percentiles(values):
    """Rank a factor across the universe onto 0-100, highest value at 100.

    The tactical formulas in research_screens_v2 read their inputs on a 0-100 scale and treat
    60 as the "timely" line, so raw factors (a revision breadth of -0.2, a 17% twelve-month
    return) have to be ranked before they mean anything to it. Ties share the average rank so
    a factor that is flat across half the universe does not hand half the universe a 100.
    """
    present = sorted((float(value), index) for index, value in enumerate(values)
                     if value is not None and math.isfinite(float(value)))
    output = [None] * len(values)
    if not present:
        return output
    if len(present) == 1:
        output[present[0][1]] = 50.0
        return output
    position, count = 0, len(present)
    while position < count:
        end = position
        while end + 1 < count and present[end + 1][0] == present[position][0]:
            end += 1
        rank = (position + end) / 2
        for item in present[position:end + 1]:
            output[item[1]] = 100 * rank / (count - 1)
        position = end + 1
    return output
