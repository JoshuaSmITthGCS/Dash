"""The years before 2017 for the Strategy lab page (/lab), built once and never on refresh.

Source: "Huge Stock Market Dataset" by Boris Marjanovic on Kaggle (CC0, public domain): daily
prices, adjusted for splits and dividends, of the US stocks still listed in November 2017. Most of
the files begin in February 2005. Run by hand, only when the rules below change:

    PYTHONPATH=pipeline python pipeline/build_strategy_lab_early.py --source <folder with Stocks/>

It writes three files beside the ones ``build_strategy_lab.py`` publishes. The page joins the two
sets where they meet (``withEarly`` in src/lib/strategyLab.js).

What keeps it honest:

  * A company is matched to today's by how its price moved over the months both files cover, not by
    its ticker, because tickers are renamed and handed to other companies.
  * Companies that disappeared after 2017 are in here, so a rule can buy them up to October 2016 and
    hold them to October 2017, where the source ends.
  * Companies that failed or were bought before November 2017 are missing: no Lehman Brothers, no
    Washington Mutual. Results through 2008 are too good, by an amount nobody can read from this.
"""
from __future__ import annotations

import argparse
import bisect
import csv
import json
import os
import re
import sys
from multiprocessing import Pool

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import build_strategy_lab as lab_build  # noqa: E402
import strategy_lab_filings as filings  # noqa: E402
from common import LOG, load_json, save_json  # noqa: E402

OUTPUT = "strategy-lab-early.json"
STOPS_OUTPUT = "strategy-lab-early-stops.json"
FILINGS_OUTPUT = "strategy-lab-early-filings.json"
NAMES_PATH = os.path.join(HERE, "config", "strategy_lab_early_names.json")
SCHEMA_VERSION = 1
FIRST_MONTH = "2005-02"
# The first "most traded" rank with the 63 sessions behind it that every later one has.
FIRST_RANKED = "2005-05"
LAST_MONTH = "2017-10"  # the source stops on 10 November 2017
# From here on ``strategy-lab.json`` has its own ranks.
LAST_RANKED = "2016-10"
ORDINARY = re.compile(r"^[A-Z]{1,5}(-[AB])?$")  # no preferred shares, warrants or units
MATCHED_MONTHS = 8       # months in common before two price histories can be called the same
MATCHED_SHARE = 0.85     # and this share of their monthly moves has to agree
SAME_MOVE = 0.012        # to within this much
FACTS_SHARE = 0.75       # a filing rule waits until this share of the companies it could read later can be read


def read_prices(path):
    """(dates, closes, volumes) from one source file."""
    rows = []
    with open(path, newline="") as handle:
        for row in csv.DictReader(handle):
            try:
                rows.append((row["Date"], float(row["Close"]), float(row["Volume"])))
            except (KeyError, TypeError, ValueError):
                continue
    dates, closes, volumes, _ = lab_build.clean(*zip(*rows)) if rows else ([], [], [], [])
    return dates, closes, volumes


def monthly(task):
    """One company's row for every month-end, with its daily lows after each purchase date and,
    for the ``releases`` on file, how the price took the newest earnings report."""
    path, months, releases, starts = task
    dates, closes, volumes = read_prices(path)
    keep = bisect.bisect_left(dates, starts)
    dates, closes, volumes = dates[keep:], closes[keep:], volumes[keep:]
    if len(dates) < 60 or max(closes) > lab_build.MAX_PLAUSIBLE_CLOSE:
        return None
    rows = [lab_build.month_row(dates, closes, volumes, day, following) for day, following in months]
    for index, (row, (_, bought)) in enumerate(zip(rows[:-1], months[:-1])):
        if row:
            row["lows"] = lab_build.running_lows(dates, closes, bought, months[index + 1][1])
    if releases:
        jumps = filings.reactions(dates, closes, releases)
        for (day, _), row in zip(months, rows):
            if row:
                row["react"] = filings.latest_reaction(jumps, day)
    return rows


def moves(closes):
    return {i: closes[i] / closes[i - 1] - 1 for i in range(1, len(closes)) if closes[i] and closes[i - 1]}


def agreement(ours, theirs):
    """The share of monthly moves two price histories have in common, 0 with too few to compare."""
    shared = ours.keys() & theirs.keys()
    if len(shared) < MATCHED_MONTHS:
        return 0
    return sum(abs(ours[i] - theirs[i]) <= SAME_MOVE for i in shared) / len(shared)


def match(lab_closes, early_closes):
    """{ticker today: ticker in the source}, judged only on how the price moved."""
    theirs = {ticker: moves(closes) for ticker, closes in early_closes.items()}
    output, taken = {}, set()
    for same_name in (True, False):
        for ticker, closes in lab_closes.items():
            if ticker in output:
                continue
            ours = moves(closes)
            if len(ours) < MATCHED_MONTHS:
                continue
            names = [ticker] if same_name else [name for name in theirs if name not in taken]
            best = max(((agreement(ours, theirs[name]), name) for name in names if name in theirs), default=(0, None))
            if best[0] >= MATCHED_SHARE:
                output[ticker] = best[1]
                taken.add(best[1])
    return output


def market(source, months):
    """The S&P 500 fund at each month-end, in the shape the page already reads."""
    rows = source["price_series"]["fund"]
    series = {"dates": [row["date"] for row in rows],
              "symbols": {"SPY": {"closes": [row["adjusted_close"] for row in rows]}}}
    output = lab_build.market_rows(series, months)
    output.pop("last")
    return output


def early_names():
    with open(NAMES_PATH) as handle:
        return json.load(handle)


def rank(rows, months):
    """Number the most traded companies for each month up to where the newer file takes over."""
    for index, (day, _) in enumerate(months):
        if not FIRST_RANKED <= day[:7] <= LAST_RANKED:
            continue
        traded = sorted(((series[index]["dollars"], ticker) for ticker, series in rows.items()
                         if series[index] and series[index].get("dollars")), reverse=True)
        for position, (_, ticker) in enumerate(traded[:lab_build.POOL_SIZE], 1):
            rows[ticker][index]["traded"] = position


def load_source(folder, months, releases, starts):
    stocks = os.path.join(folder, "Stocks")
    tasks = {}
    for name in sorted(os.listdir(stocks)):
        ticker = name.removesuffix(".us.txt").upper()
        if name.endswith(".us.txt") and ORDINARY.match(ticker):
            tasks[ticker] = (os.path.join(stocks, name), months, releases.get(ticker), starts.get(ticker, ""))
    with Pool() as pool:
        done = pool.map(monthly, tasks.values(), chunksize=16)
    return {ticker: rows for ticker, rows in zip(tasks, done) if rows and any(rows)}


def filed_columns(rows, months):
    """The filing figures, for companies whose filings are on file.

    A size here is today's-basis shares times a dividend-adjusted price, which is too low the
    further back it goes. The page therefore uses these yields only for their sign.
    """
    companies, shares = filings.load(set(rows)), lab_build.share_counts()
    output = {}
    for ticker, company in sorted(companies.items()):
        values = []
        for (day, _), row in zip(months, rows[ticker]):
            count = lab_build.newest_shares(shares.get(ticker) or [], day) if row else None
            values.append(filings.values(company, day, count * row["close"] if count else None) if row else {})
        item = {key: lab_build.trim([row.get(key) for row in values]) for key in filings.KEYS}
        item["react"] = lab_build.trim([(row or {}).get("react") for row in rows[ticker]])
        item = {key: value for key, value in item.items() if value}
        if item:
            output[ticker] = item
    return output


def spread(packed, length):
    first, values = packed or (0, [])
    return [None] * first + values + [None] * (length - first - len(values))


def facts_from(filed, tickers, months, ranks_to):
    """{figure: first month a rule may read it}. Companies began filing readable figures in stages
    from 2009, the biggest first, and a rule tested on a handful of them says little."""
    ranked = {ticker: spread(item.get("traded"), len(months)) for ticker, item in tickers.items()}
    output = {}
    for key in (*filings.KEYS, "react"):
        counts = [0] * len(months)
        for ticker, item in filed.items():
            for index, value in enumerate(spread(item.get(key), len(months))):
                counts[index] += value is not None and ranked[ticker][index] is not None
        output[key] = next((i for i in range(ranks_to + 1) if counts[ranks_to] and counts[i] >= FACTS_SHARE * counts[ranks_to]), None)
    return output


def build(folder, lab, market_source):
    known = early_names()
    days = [row["date"] for row in market_source["price_series"]["fund"]]
    months = [pair for pair in lab_build.signal_days(days, FIRST_MONTH) if pair[0][:7] <= LAST_MONTH]
    joins_at = next(i for i, (day, _) in enumerate(months) if day == lab["months"][0])
    source = load_source(folder, months, filings.releases(), known["starts"])

    span = range(joins_at, len(months))
    early_closes = {ticker: [rows[i] and rows[i]["close"] for i in span] for ticker, rows in source.items()}
    lab_closes = {}
    for ticker, item in lab["tickers"].items():
        first, values = item["close"]
        column = [None] * first + values
        lab_closes[ticker] = [column[i] if i < len(column) else None for i in range(len(span))]
    matched = match(lab_closes, early_closes)
    renamed = {theirs: ours for ours, theirs in matched.items()}
    # A company still to be collected is not in the newer file yet. Its ticker has not changed.
    waiting = set(lab_build.wanted_companies())
    rows = {}
    for ticker, series in source.items():
        name = renamed.get(ticker, ticker)
        if ticker not in renamed and (ticker in known["reused"] or (ticker in lab["tickers"] and ticker not in waiting)):
            name = f"{ticker}-2017"  # not known to be the company that has this ticker today
        rows[name] = series
    rank(rows, months)

    names, sectors = lab_build.names_and_sectors()
    kept = {ticker for ticker, series in rows.items()
            if ticker in matched or any(row and row.get("traded") for row in series)}
    tickers, lows = {}, {}
    for ticker in sorted(kept):
        series, base = rows[ticker], ticker.removesuffix("-2017")
        listed = None if ticker in matched else known["companies"].get(base)
        item = {"name": listed[0] if listed else names.get(ticker) or base,
                "sector": listed[1] if listed else sectors.get(ticker)}
        for key in ("close", "next", "low", "high", "vol", "traded"):
            packed = lab_build.trim([(row or {}).get(key) for row in series])
            if packed:
                item[key] = packed
        tickers[ticker] = item
        fallen = {str(i): row["lows"] for i, row in enumerate(series) if row and row.get("lows")}
        if fallen:
            lows[ticker] = fallen
    filed = filed_columns({ticker: rows[ticker] for ticker in kept if not ticker.endswith("-2017")}, months)
    ranks_to = next(i for i, (day, _) in enumerate(months) if day[:7] == LAST_RANKED)
    head = {"schema_version": SCHEMA_VERSION, "months": len(months)}
    panel = {
        "schema_version": SCHEMA_VERSION,
        "source": "Huge Stock Market Dataset, Boris Marjanovic, Kaggle, CC0",
        "months": [day for day, _ in months], "trade_days": [following for _, following in months],
        "joins_at": joins_at,
        "pool_from": next(i for i, (day, _) in enumerate(months) if day[:7] >= FIRST_RANKED),
        "ranks_to": ranks_to, "facts_from": facts_from(filed, tickers, months, ranks_to),
        "market": market(market_source, months),
        "tickers": tickers,
        "coverage": {"companies": len(tickers), "matched": len(matched),
                     "renamed": sum(1 for ours, theirs in matched.items() if ours != theirs),
                     "gone_since": sum(1 for ticker in tickers if ticker not in matched)},
    }
    return panel, {**head, "tickers": lows}, {**head, "tickers": filed}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--source", required=True, help="folder that holds the source's Stocks/ folder")
    args = parser.parse_args(argv)
    panel, stops, filed = build(args.source, load_json(lab_build.OUTPUT), load_json("etf/SPY.json"))
    save_json(OUTPUT, panel)
    save_json(STOPS_OUTPUT, stops)
    save_json(FILINGS_OUTPUT, filed)
    LOG.info(f"strategy lab, early years: {json.dumps(panel['coverage'])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
