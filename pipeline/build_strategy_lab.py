"""Month-end price panel behind the Strategy lab page (/lab).

The page runs every backtest in the browser (src/lib/strategyLab.js). This file only prepares
what those runs read, so a rule can be changed without touching the pipeline.

Two stages:

  seed    Reads the pinned backtest cache, the price archive and the filed share counts once
          and writes ``pipeline/data/strategy_lab/seed.json.gz``. Month-ends up to
          ``SEED_END`` never change after that. Run by hand: ``--seed``.
  build   Carries the seed forward with the months since, from the price history the refresh
          just downloaded, and writes ``public/data/strategy-lab.json``. Runs on refresh.

What keeps it honest:

  * A signal uses the close on the last trading day of a month. The trade happens at the next
    trading day's close, stored separately as ``next``.
  * "Most traded" and "biggest" are ranked with what was known on that date, not with today's
    list. Companies that stopped trading stay in for as long as their prices were recorded.
  * Prices of most companies that failed before 2025 were never recorded anywhere this
    project can read, so results are still too good. ``coverage`` says how many are known.
"""
from __future__ import annotations

import argparse
import bisect
import glob
import gzip
import json
import math
import os
import statistics
import sys
from datetime import date, datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import screen_inputs  # noqa: E402
import strategy_lab_filings as filings  # noqa: E402
import track_record_store  # noqa: E402
from common import LOG, STORE_DIR, load_json, save_json  # noqa: E402
from panel_io import load_panel  # noqa: E402

SEED_PATH = os.path.join(STORE_DIR, "strategy_lab", "seed.json.gz")
GAP_FILL_PATH = os.path.join(STORE_DIR, "strategy_lab", "monthly_gap_fill.json")
MISSING_PATH = os.path.join(HERE, "config", "strategy_lab_sectors.json")
OUTPUT = "strategy-lab.json"
STOPS_OUTPUT = "strategy-lab-stops.json"
STOPS_VERSION = 1
FILINGS_OUTPUT = "strategy-lab-filings.json"
FILINGS_VERSION = 1
# A new low is only kept when it is this much below the last one kept, in hundredths of a percent.
LOW_STEP = 50
SCHEMA_VERSION = 1
FIRST_MONTH = "2016-08"
SEED_END = "2026-07"
POOL_SIZE = 500
CAP_KEEP = 100
YEAR = 252
MAX_PLAUSIBLE_CLOSE = 20_000
# Funds that reached the price archive with the delisting log. This page picks companies.
FUNDS = {"VOO", "VGT", "AGQ", "AAAU"}
# The cache starts in August 2016, so before this month only a handful of companies have the
# 40 sessions a "most traded" rank needs.
FIRST_RANKED = "2016-11"
# Companies whose filings carry no usable diluted share count (several share classes, or a tag
# the store does not collect). Class B equivalents, constant: only the rank is used.
SHARES_BY_HAND = {"BRK-B": 2.25e9, "TSLA": 3.3e9}
# Whole-number splits only, and only at or after the cache was pinned: everything before is
# already split-adjusted by the provider.
SPLITS = (2, 3, 4, 5, 6, 7, 8, 10, 15, 20, 25, 50)
SPLIT_TOLERANCE = 0.06
PINNED = "2026-08-07"
CURRENT_MODEL = "2026-08-24"
HISTORY_START = "2015-06-01"  # a year of lookback before the first month-end
REFRESH_START = "2026-07-01"  # overlaps the end of the seed, so the two series can be joined

def signal_days(trading_days, first=FIRST_MONTH):
    """[(last trading day of month, next trading day or None)] for every finished month."""
    pairs = []
    for index, day in enumerate(trading_days):
        following = trading_days[index + 1] if index + 1 < len(trading_days) else None
        if day[:7] >= first and following and following[:7] != day[:7]:
            pairs.append((day, following))
    return pairs


def _at(dates, day, max_gap=7):
    """Index of the last session on or before ``day``, or None when the series is not live."""
    index = bisect.bisect_right(dates, day) - 1
    if index < 0:
        return None
    gap = (date.fromisoformat(day) - date.fromisoformat(dates[index][:10])).days
    return index if gap <= max_gap else None


def round_price(value):
    return float(f"{value:.5g}")


def month_row(dates, closes, volumes, day, following):
    """What one company looked like at one signal date, using nothing after it but ``next``."""
    index = _at(dates, day)
    if index is None:
        return None
    close = closes[index]
    window = closes[max(0, index - YEAR + 1):index + 1]
    row = {"close": round_price(close), "next": None, "low": None, "high": None,
           "vol": None, "dollars": None}
    after = index + 1
    if after < len(dates) and dates[after][:10] == following:
        row["next"] = round((closes[after] / close - 1) * 1e4)
    if len(window) >= 200:
        row["low"] = round((close / min(window) - 1) * 100)
        row["high"] = round((1 - close / max(window)) * 100)
        moves = [math.log(b / a) for a, b in zip(window, window[1:])]
        row["vol"] = round(statistics.pstdev(moves) * math.sqrt(YEAR) * 100)
    if volumes:
        dollars = [c * v for c, v in zip(closes[max(0, index - 62):index + 1],
                                         volumes[max(0, index - 62):index + 1]) if v]
        if len(dollars) >= 40:
            row["dollars"] = statistics.median(dollars)
    return row


def running_lows(dates, closes, bought, until):
    """Each new lowest close after buying on ``bought``, up to ``until``, as hundredths of a
    percent from the price paid. The first entry at or below any stop level is the close a stop
    order would have sold at. None when the trade day itself has no price."""
    start = bisect.bisect_right(dates, bought) - 1
    if start < 0 or dates[start] != bought:
        return None
    paid, lows = closes[start], []
    stop = bisect.bisect_right(dates, until)
    for close in closes[start + 1:stop]:
        move = round((close / paid - 1) * 1e4)
        if move < 0 and (not lows or move <= lows[-1] - LOW_STEP):
            lows.append(move)
    lowest = round((min(closes[start:stop]) / paid - 1) * 1e4)
    if lows and lowest < lows[-1]:
        lows.append(lowest)
    return lows


def clean(dates, closes, volumes=None, raw=None):
    volumes = volumes or [None] * len(dates)
    raw = raw or [None] * len(dates)
    rows = [(d[:10], c, v, r) for d, c, v, r in zip(dates, closes, volumes, raw) if c and c > 0]
    return [list(column) for column in zip(*rows)] if rows else [[], [], [], []]


def repair_splits(dates, closes, start=PINNED):
    """Undo an unadjusted split in the stretch that was appended day by day.

    The archive keeps the first price it saw, so a split leaves a cliff there. Only a one-day
    move that lands on a whole-number ratio is treated as a split; a crash is left alone.
    """
    closes, found = list(closes), []
    for index in range(1, len(closes)):
        if dates[index] <= start or not closes[index - 1]:
            continue
        ratio = closes[index - 1] / closes[index]
        factor = split_factor(ratio)
        if factor:
            found.append((dates[index], factor))
            closes[:index] = [value / factor for value in closes[:index]]
    return closes, found


def split_factor(ratio):
    for size in SPLITS:
        for factor in (size, 1 / size):
            if abs(ratio / factor - 1) <= SPLIT_TOLERANCE:
                return factor
    return None


# --- seed -------------------------------------------------------------------------------

def share_counts():
    """{ticker: rows for pit_shares.shares_as_of} from the filed fundamentals store."""
    import pit_shares
    from pit_fundamentals_store import expand
    with open(os.path.join(STORE_DIR, "pit", "entity_map.json")) as handle:
        entities = json.load(handle)["rows"]
    tickers = {}
    for row in entities:
        tickers.setdefault(int(row["cik_str"]), []).append(row["ticker"])
    output = {}
    for path in sorted(glob.glob(os.path.join(STORE_DIR, "pit", "fundamentals", "*.jsonl"))):
        grouped = {}
        with open(path) as handle:
            for line in handle:
                if '"shares_diluted"' not in line:
                    continue
                row = expand(json.loads(line))
                grouped.setdefault(int(row["cik"]), []).append(row)
        for cik, rows in grouped.items():
            counts, _ = pit_shares.current_basis_shares(rows)
            for ticker in tickers.get(cik, []):
                output[ticker] = counts
    return output


def foreign_otc(ticker):
    """Off-exchange foreign listings. Their recorded volumes are on a different split basis
    than their prices, which put one of them above Nvidia as the most traded stock."""
    return len(ticker) == 5 and ticker.endswith("F") and ticker.isalpha()


def recent_shares(entry):
    """The oldest share count in the cached statements, for companies the filings store misses.

    It is a 2024-25 count carried back, so buybacks and issuance before that are ignored. The
    price is still the price of the day, which is what moves a company up or down this ranking.
    """
    for table, names in (("income", ("Diluted Average Shares", "Basic Average Shares")),
                         ("balance", ("Ordinary Shares Number",))):
        lines = ((entry or {}).get(table) or {}).get("rows") or {}
        for name in names:
            known = [value for value in lines.get(name) or [] if value]
            if known:
                return known[-1]
    return None


def newest_shares(rows, day):
    import pit_shares
    found = [pit_shares.shares_as_of(rows, day, period_type=kind) for kind in ("quarter", "annual")]
    return next((value for value in found if value), None)


def gap_fill():
    with open(GAP_FILL_PATH) as handle:
        return json.load(handle)["companies"]


def gap_row(company, day):
    """``month_row`` for a company known only by its month-end closes.

    The trade is priced at the signal close itself, highs and lows are of month-ends, and the
    dollar volume is that calendar year's average.
    """
    start_year, start_month = (int(part) for part in company["first_month"].split("-"))
    index = (int(day[:4]) - start_year) * 12 + int(day[5:7]) - start_month
    closes = company["closes"]
    if not 0 <= index < len(closes) - 1:  # the last value is a month still in progress
        return None
    close, window = closes[index], closes[max(0, index - 11):index + 1]
    millions = company["dollars_m_per_day"].get(day[:4])
    row = {"close": close, "next": 0, "low": None, "high": None, "vol": None,
           "dollars": millions * 1e6 if millions else None}
    if len(window) == 12:
        row["low"] = round((close / min(window) - 1) * 100)
        row["high"] = round((1 - close / max(window)) * 100)
        moves = [math.log(b / a) for a, b in zip(window, window[1:])]
        row["vol"] = round(statistics.pstdev(moves) * math.sqrt(12) * 100)
    return row


def build_seed(trading_days):
    months = [pair for pair in signal_days(trading_days) if pair[0][:7] <= SEED_END]
    shares = share_counts()
    paths = glob.glob(os.path.join(STORE_DIR, "price_archive", "*.json"))
    tickers = sorted({os.path.basename(path)[:-5] for path in paths} - {"archive_manifest"} - FUNDS)
    tickers = [ticker for ticker in tickers if not foreign_otc(ticker)]
    first = (date.fromisoformat(months[0][0]) - timedelta(days=400)).isoformat()
    rows, pinned = {}, set()
    announced = filings.releases()
    for ticker in tickers:
        entry = screen_inputs.backtest_entry(ticker)
        if entry:
            pinned.add(ticker)
            dates, closes, volumes, raw = clean(entry["dates"], entry["closes"],
                                                entry.get("volumes"), entry.get("raw_closes"))
        else:
            with open(os.path.join(STORE_DIR, "price_archive", f"{ticker}.json")) as handle:
                archived = json.load(handle).get("rows") or {}
            keys = sorted(key for key in archived if key >= first)
            dates, closes, volumes, _ = clean(keys, [archived[key][0] for key in keys],
                                              [archived[key][1] for key in keys])
            closes, _ = repair_splits(dates, closes)
            raw = None
        # Repeated reverse splits leave prices in the millions next to volumes that were never
        # restated, which makes a tiny company look like the most traded one.
        if len(dates) < 60 or max(closes) > MAX_PLAUSIBLE_CLOSE:
            continue
        series = [month_row(dates, closes, volumes, day, following) for day, following in months]
        moves = filings.reactions(dates, closes, announced.get(ticker, []))
        for (day, _), row in zip(months, series):
            if row:
                row["react"] = filings.latest_reaction(moves, day)
        counts = shares.get(ticker)
        fallback = SHARES_BY_HAND.get(ticker) or recent_shares(entry)
        for (day, _), row in zip(months, series):
            if not row:
                continue
            count = (newest_shares(counts, day) if counts else None) or fallback
            index = _at(dates, day)
            row["cap"] = count * ((raw or closes)[index]) if count else None
        rows[ticker] = series
        # The last seed month runs past the pinned data, so ``extend`` fills its lows.
        for index, (row, (_, bought)) in enumerate(zip(series[:-1], months[:-1])):
            if row:
                row["lows"] = running_lows(dates, closes, bought, months[index + 1][1])
    gap = gap_fill()
    for ticker, company in gap.items():
        if ticker in rows:
            continue  # daily history has been collected since, and it is better
        counts = shares.get(ticker)
        rows[ticker] = [gap_row(company, day) for day, _ in months]
        for (day, _), row in zip(months, rows[ticker]):
            count = (newest_shares(counts, day) if counts else None) or SHARES_BY_HAND.get(ticker)
            if row:
                row["cap"] = count * row["close"] if count else None
    for (day, _), index in zip(months, range(len(months))):
        rank_month({ticker: series[index] for ticker, series in rows.items() if series[index]}, day)
    panel = {}
    for ticker, series in rows.items():
        if ticker in pinned or any(row and row.get("traded") for row in series):
            panel[ticker] = {key: [row.get(key) if row else None for row in series]
                             for key in (*FIELDS, *KEPT)}
            panel[ticker]["cap"] = [round(value / 1e6) if value else None for value in panel[ticker]["cap"]]
            last = series[-1] or {}
            panel[ticker]["last"] = {key: last.get(key) for key in ("dollars", "cap")}
    return {"months": [list(pair) for pair in months], "tickers": panel,
            "scores": seed_scores([day for day, _ in months])}


def rank_month(rows, day):
    """Turn dollar volume and company size into ranks for one month. Changes ``rows``."""
    if day[:7] < FIRST_RANKED:
        return
    traded = sorted(((row["dollars"], ticker) for ticker, row in rows.items() if row.get("dollars")),
                    reverse=True)[:POOL_SIZE]
    for position, (_, ticker) in enumerate(traded, 1):
        rows[ticker]["traded"] = position
    # Size is only ranked among actively traded companies: a tiny company with a units error in
    # one filing would otherwise read as the biggest in the country.
    sized = sorted(((rows[ticker]["cap"], ticker) for _, ticker in traded if rows[ticker].get("cap")),
                   reverse=True)[:CAP_KEEP]
    for position, (_, ticker) in enumerate(sized, 1):
        rows[ticker]["size"] = position


def seed_scores(days):
    """{ticker: [score per month]} from the committed point-in-time replay, None before it."""
    panel = load_panel(os.path.join(HERE, "backtest_signal_panel.json")) or {"periods": []}
    by_day = {period["signal_date"]: period["scores"] for period in panel["periods"]}
    tickers = sorted({ticker for scores in by_day.values() for ticker in scores})
    return {ticker: [by_day.get(day, {}).get(ticker) for day in days] for ticker in tickers}


FIELDS = ("close", "next", "low", "high", "vol", "traded", "size")
# In the seed only: the lows go to the stops file, size and report moves to the filings file.
KEPT = ("lows", "cap", "react")


def write_seed(seed):
    os.makedirs(os.path.dirname(SEED_PATH), exist_ok=True)
    with open(SEED_PATH, "wb") as raw, gzip.GzipFile(fileobj=raw, mode="wb", mtime=0) as handle:
        handle.write(json.dumps(seed, separators=(",", ":"), sort_keys=True).encode())


def read_seed():
    with gzip.open(SEED_PATH, "rt") as handle:
        return json.load(handle)


# --- build ------------------------------------------------------------------------------

def recorded_prices(days=None):
    """{ticker: ([dates], [prices])} from the daily record of what the site showed."""
    output = {}
    for day in days if days is not None else track_record_store.load_days():
        for ticker, row in day["rows"].items():
            if row[1]:
                dates, prices = output.setdefault(ticker, ([], []))
                dates.append(day["date"])
                prices.append(float(row[1]))
    return output


def recent_series(ticker, recorded, today):
    """(dates, closes, volumes, splits undone) from late 2025 to now, from the best source.

    The history downloaded in this run is dividend-adjusted and preferred. Without it the
    published daily prices carry the pinned series forward, which leaves out a few months of
    dividends for those companies.
    """
    pinned = screen_inputs.backtest_entry(ticker)
    fresh = screen_inputs.fresh_history(ticker)
    entry = screen_inputs.join_history(pinned, fresh) if pinned else fresh
    if not entry or not entry.get("dates"):
        return [], [], [], []
    start = (date.fromisoformat(today) - timedelta(days=700)).isoformat()
    dates, closes, volumes, _ = clean(entry["dates"], entry["closes"], entry.get("volumes"))
    keep = bisect.bisect_left(dates, start)
    dates, closes, volumes = dates[keep:], closes[keep:], volumes[keep:]
    extra = recorded.get(ticker)
    if dates and extra and extra[0][-1] > dates[-1]:
        later = [(d, p) for d, p in zip(*extra) if d > dates[-1]]
        dates += [d for d, _ in later]
        closes += [p for _, p in later]
        volumes += [None] * len(later)
    closes, splits = repair_splits(dates, closes)
    return dates, closes, volumes, splits


def following_session(dates, closes, index, day, limit=5):
    """The first recorded close after ``day``, when the exact next session was not recorded."""
    after = index + 1
    if after >= len(dates):
        return None
    if (date.fromisoformat(dates[after]) - date.fromisoformat(day)).days > limit:
        return None
    return round((closes[after] / closes[index] - 1) * 1e4)


def extend(seed, trading_days, recorded, series_for=recent_series, announced=None):
    """Add every finished month after the seed. Returns (months, tickers, last prices, splits)."""
    today = trading_days[-1]
    anchor = seed["months"][-1][0]
    months = [pair for pair in signal_days(trading_days) if pair[0] > anchor]
    sessions, repaired, final, added, gap = set(trading_days), {}, {}, {}, gap_fill()
    anchor_trade = seed["months"][-1][1]
    buys = [anchor_trade, *(following for _, following in months)]
    lows = {}  # {ticker: [lows for the last seed month, then each added month]}
    for ticker, columns in seed["tickers"].items():
        added[ticker] = [None] * len(months)
        dates, closes, volumes, splits = series_for(ticker, recorded, today)
        if not dates and ticker in gap:
            added[ticker] = [gap_row(gap[ticker], day) for day, _ in months]
            for row in added[ticker]:
                if row:
                    row["cap"] = columns["last"]["cap"] and (
                        columns["last"]["cap"] * row["close"] / columns["close"][-1])
            final[ticker] = gap[ticker]["closes"][-1]
            continue
        if len(splits) > 1:  # prices jumping between two bases, not a company splitting twice
            continue
        kept = [i for i, day in enumerate(dates) if day in sessions]
        dates, closes, volumes = ([column[i] for i in kept] for column in (dates, closes, volumes))
        start = _at(dates, anchor) if dates else None
        base = columns["close"][-1]
        if start is None or not base:
            continue
        if splits:
            repaired[ticker] = [[day, factor] for day, factor in splits]
        scale = base / closes[start]
        closes = [value * scale for value in closes]
        lows[ticker] = [running_lows(dates, closes, bought, until)
                        for bought, until in zip(buys, [*buys[1:], today])]
        moves = filings.reactions(dates, closes, (announced or {}).get(ticker, []))
        end = _at(dates, today)
        final[ticker] = round_price(closes[end]) if end is not None else None
        last = columns["last"]
        for position, (day, following) in enumerate(months):
            row = month_row(dates, closes, volumes, day, following)
            if not row:
                continue
            index = _at(dates, day)
            if row["next"] is None:
                row["next"] = following_session(dates, closes, index, day)
            # No volume in the published record: keep July's trading level at today's price.
            grown = row["close"] / base
            row["dollars"] = row["dollars"] or (last["dollars"] and last["dollars"] * grown)
            row["cap"] = last["cap"] and last["cap"] * grown
            row["react"] = filings.latest_reaction(moves, day)
            added[ticker][position] = row
    for position, (day, _) in enumerate(months):
        rank_month({ticker: rows[position] for ticker, rows in added.items() if rows[position]}, day)
    return months, added, final, repaired, lows


def live_scores(months, days):
    """{ticker: [score per added month]}, from the last published day at or before each one."""
    picked = []
    for day, _ in months:
        known = [item for item in days if item["date"] <= day
                 and (date.fromisoformat(day) - date.fromisoformat(item["date"])).days <= 7]
        picked.append(known[-1]["rows"] if known else {})
    tickers = {ticker for rows in picked for ticker in rows}
    return {ticker: [rows.get(ticker, [None])[0] for rows in picked] for ticker in tickers}


def trim(values):
    """[index of first value, values from there], so young companies cost nothing."""
    start = next((i for i, value in enumerate(values) if value is not None), None)
    if start is None:
        return None
    end = max(i for i, value in enumerate(values) if value is not None)
    return [start, values[start:end + 1]]


def names_and_sectors():
    with open(os.path.join(HERE, "config", "strategy_lab_sectors.json")) as handle:
        sectors = dict(json.load(handle)["sectors"])
    with open(os.path.join(STORE_DIR, "pit", "entity_map.json")) as handle:
        names = {row["ticker"]: row["title"] for row in json.load(handle)["rows"]}
    for ticker, company in gap_fill().items():
        names[ticker], sectors[ticker] = company["name"], company["sector"]
    for row in screen_inputs.universe_rows():
        names[row["ticker"]] = row.get("name") or names.get(row["ticker"])
        if row.get("sector") and row["sector"] != "ETF":
            sectors[row["ticker"]] = row["sector"]
    return names, sectors


def market_rows(index_history, months):
    """S&P 500 at each signal date, the next close, and whether the usual trend rules were on."""
    dates, closes = index_history["dates"], index_history["symbols"]["SPY"]["closes"]
    position = {day: i for i, day in enumerate(dates)}
    output = {"close": [], "next": [], "above_200": [], "golden": []}
    for day, following in months:
        i = position[day]
        average = lambda span: sum(closes[i - span + 1:i + 1]) / span  # noqa: E731
        output["close"].append(round_price(closes[i]))
        output["next"].append(round((closes[position[following]] / closes[i] - 1) * 1e4))
        output["above_200"].append(int(closes[i] > average(200)) if i >= 199 else None)
        output["golden"].append(int(average(50) > average(200)) if i >= 199 else None)
    output["last"] = round_price(closes[-1])
    return output


def pack_lows(seed, lows):
    """{ticker: {month index: lows}}. A ticker in here has daily prices; a month without an
    entry never closed below the price paid."""
    anchor = len(seed["months"]) - 1
    output = {}
    for ticker, columns in seed["tickers"].items():
        traded = any(value for value in columns["traded"])
        if not (traded or ticker in seed["scores"]):
            continue
        joined = list(columns.get("lows") or [None] * len(seed["months"]))
        later = lows.get(ticker)
        if later:
            joined[anchor:] = later
        if all(value is None for value in joined):
            continue
        output[ticker] = {str(index): value for index, value in enumerate(joined) if value}
    return output


def filing_columns(seed, months, added, companies):
    """{ticker: {key: [start, values]}} for every company a rule could ever pick."""
    every = [day for day, _ in seed["months"]] + [day for day, _ in months]
    output = {}
    for ticker, columns in sorted(seed["tickers"].items()):
        if not (any(columns["traded"]) or ticker in seed["scores"]):
            continue
        later = [row or {} for row in added[ticker]]
        caps = [value and value * 1e6 for value in columns.get("cap") or [None] * len(seed["months"])]
        caps += [row.get("cap") for row in later]
        company = companies.get(ticker)
        rows = [filings.values(company, day, cap) if company and close else {}
                for day, cap, close in zip(every, caps, columns["close"] + [row.get("close") for row in later])]
        item = {key: trim([row.get(key) for row in rows]) for key in filings.KEYS}
        item["react"] = trim((columns.get("react") or [None] * len(seed["months"]))
                             + [row.get("react") for row in later])
        item = {key: value for key, value in item.items() if value}
        if item:
            output[ticker] = item
    return output


def build(seed, index_history, days):
    """(panel, stops, filed): the file the page always reads, and the two that rules add."""
    trading_days = index_history["dates"]
    months, added, final, repaired, lows = extend(seed, trading_days, recorded_prices(days),
                                                  announced=filings.releases())
    scores_added = live_scores(months, days)
    names, sectors = names_and_sectors()
    every = [tuple(pair) for pair in seed["months"]] + months
    tickers = {}
    for ticker, columns in sorted(seed["tickers"].items()):
        item = {"name": names.get(ticker) or ticker, "sector": sectors.get(ticker)}
        for key in FIELDS:
            joined = trim(columns[key] + [(row or {}).get(key) for row in added[ticker]])
            if joined:
                item[key] = joined
        scored = trim((seed["scores"].get(ticker) or [None] * len(seed["months"]))
                      + (scores_added.get(ticker) or [None] * len(months)))
        if scored:
            item["score"] = scored
        if final.get(ticker):
            item["last"] = final[ticker]
        tickers[ticker] = item
    latest = trading_days[-1]
    stops = {"schema_version": STOPS_VERSION, "as_of": latest, "months": len(every),
             "tickers": pack_lows(seed, lows)}
    filed = {"schema_version": FILINGS_VERSION, "as_of": latest, "months": len(every),
             "tickers": filing_columns(seed, months, added, filings.load(set(seed["tickers"])))}
    return {
        "schema_version": SCHEMA_VERSION,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "as_of": latest,
        "months": [day for day, _ in every],
        "trade_days": [following for _, following in every],
        "pool_from": next(i for i, (day, _) in enumerate(every) if day[:7] >= FIRST_RANKED),
        "pool_size": POOL_SIZE,
        "score_from": next((i for i, (day, _) in enumerate(every)
                            if any(row[i] is not None for row in seed["scores"].values())), None)
        if seed["scores"] else None,
        "score_model_changed": CURRENT_MODEL,
        "market": market_rows(index_history, every),
        "tickers": tickers,
        "coverage": {
            "companies": len(tickers),
            "current": sum(1 for item in tickers.values() if item.get("last")),
            "stopped": sum(1 for item in tickers.values() if not item.get("last")),
            "splits_undone": repaired,
            "not_collected": sum(1 for ticker in wanted_companies() if ticker not in tickers),
        },
    }, stops, filed


def due(existing, as_of):
    """Once per finished month and once a week otherwise: this file is large and slow-moving."""
    if not existing or existing.get("schema_version") != SCHEMA_VERSION:
        return True
    before = existing.get("as_of") or "2000-01-01"
    age = (date.fromisoformat(as_of) - date.fromisoformat(before)).days
    return as_of[:7] != before[:7] or age >= 7


def fetch_history(tickers, start):
    """Download daily history from ``start`` into the price archive. Runs on the scheduled
    runner; a failure leaves the archive as it was. Returns how many companies were stored."""
    import price_archive
    try:
        import yfinance as yf
    except ImportError:
        LOG.warn("strategy lab: yfinance missing, no history downloaded")
        return 0
    stored = 0
    for ticker in tickers:
        try:
            frame = yf.Ticker(ticker).history(start=start, auto_adjust=True)
        except Exception as error:  # one dead ticker must not stop the rest
            LOG.warn(f"strategy lab: no history for {ticker}: {error}")
            continue
        kept = [(str(day)[:10], float(close), int(volume or 0)) for day, close, volume
                in zip(frame.index, frame.get("Close", []), frame.get("Volume", [])) if close == close]
        if kept:
            days, closes, volumes = (list(column) for column in zip(*kept))
            price_archive.append_series(ticker, days, closes, volumes, "strategy_lab")
            stored += 1
    return stored


def wanted_companies():
    with open(MISSING_PATH) as handle:
        return json.load(handle)["collect_history"]


def missing_companies():
    """Well-known companies still trading whose daily history was never collected."""
    listed = wanted_companies()
    folder = os.path.join(STORE_DIR, "price_archive")
    return [ticker for ticker in listed if not os.path.exists(os.path.join(folder, f"{ticker}.json"))]


def stale_companies(seed, recorded, today):
    """Actively traded companies whose prices no longer reach today. The daily refresh only
    downloads companies the site scores, so the rest go quiet unless this page asks for them."""
    output = []
    for ticker, columns in seed["tickers"].items():
        if not columns["traded"][-1]:
            continue
        dates = recent_series(ticker, recorded, today)[0]
        if not dates or _at(dates, today) is None:
            output.append(ticker)
    return output


def collect(today, days):
    """Fill the holes this page cares about. True when the pinned history should be rebuilt."""
    added = fetch_history(missing_companies(), HISTORY_START)
    stale = stale_companies(read_seed(), recorded_prices(days), today)
    known = [ticker for ticker in stale if ticker not in set(missing_companies())]
    refreshed = fetch_history(known, REFRESH_START)
    LOG.info(f"strategy lab: added {added} companies, brought {refreshed} of {len(known)} up to date")
    return added > 0


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--seed", action="store_true", help="rebuild the pinned history first")
    parser.add_argument("--force", action="store_true", help="publish even if this week's file exists")
    parser.add_argument("--collect", action="store_true",
                        help="download prices for traded companies the daily refresh does not cover")
    args = parser.parse_args(argv)
    index_history = load_json("index-history.json")
    today = index_history["dates"][-1]
    if not (args.seed or args.force) and not due(load_json(OUTPUT), today):
        LOG.info("strategy lab data is less than a week old; nothing to do")
        return 0
    days = track_record_store.load_days()
    new_companies = args.collect and collect(today, days)
    if args.seed or new_companies:
        write_seed(build_seed(index_history["dates"]))
    payload, stops, filed = build(read_seed(), index_history, days)
    save_json(OUTPUT, payload)
    save_json(STOPS_OUTPUT, stops)
    save_json(FILINGS_OUTPUT, filed)
    LOG.info(f"strategy lab: {payload['coverage']['companies']} companies, "
             f"{len(payload['months'])} month-ends to {payload['as_of']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
