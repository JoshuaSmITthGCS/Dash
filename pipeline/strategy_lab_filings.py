"""What each company had filed by each month-end, for the Strategy lab's filing rules.

Every number uses only filings accepted by that date (see pit_derive) and earnings releases
already out. Shares of 1000 are whole numbers in tenths of a percent, so 52 means 5.2%.
"""
from __future__ import annotations

import bisect
import glob
import json
import os
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import pit_derive
import pit_shares
from common import STORE_DIR
from pit_fundamentals_store import expand

CONCEPTS = {"revenue", "cost_of_revenue", "gross_profit", "operating_income", "net_income",
            "operating_cash_flow", "capital_expenditure", "dividends_paid", "assets", "equity",
            "cash", "long_term_debt", "short_term_debt", "current_assets", "current_liabilities",
            "shares_diluted"}
KEYS = ("ey", "ebitev", "fcf", "div", "sales", "profit", "roic", "margin", "debt", "shares",
        "fscore")
STALE_DAYS = 200     # a company this far behind on its filings has no current numbers
# Cash flow is often only usable as a full year, which is over a year old just before the next.
ANNUAL_STALE_DAYS = 460
REACTION_DAYS = 100  # a report older than this is not the latest quarter any more
EASTERN = ZoneInfo("America/New_York")


def _entities():
    with open(os.path.join(STORE_DIR, "pit", "entity_map.json")) as handle:
        return json.load(handle)["rows"]


def _facts(row):
    """The levels filed by one date. A figure the company stopped reporting is dropped on its
    own, so a bank whose revenue tag ended years ago keeps its current profit."""
    today = date.fromisoformat(row["as_of"])

    def current(through, allowed=STALE_DAYS):
        return bool(through) and (today - date.fromisoformat(through)).days <= allowed

    output = {}
    for name, detail in row["flow_detail"].items():
        allowed = ANNUAL_STALE_DAYS if detail.get("method") == "latest_annual" else STALE_DAYS
        fresh = current(detail.get("as_reported_through"), allowed)
        output[name] = row["components"][name] if fresh else None
    for name, detail in row["instant_detail"].items():
        output[name] = row["components"][name] if current((detail or {}).get("period_end")) else None
    cash, spent = output.get("operating_cash_flow"), output.get("capital_expenditure")
    output["free_cash_flow"] = cash - abs(spent) if None not in (cash, spent) else None
    parts = [output.get("long_term_debt"), output.get("short_term_debt")]
    output["debt"] = None if parts == [None, None] else sum(part or 0 for part in parts)
    output["nopat"] = row["components"]["nopat"] if output.get("operating_income") is not None else None
    return output if any(value is not None for value in output.values()) else None


class Company:
    """One company's filings, answering "what was known on this day" without repeating work."""

    def __init__(self, observations, counts):
        self.observations = observations
        self.counts = counts
        self.filed = sorted({str(row["filed"])[:10] for row in observations})
        self.cache = {}

    def at(self, day):
        # The answer only changes when something new is filed or the old figures go stale.
        key = (bisect.bisect_right(self.filed, day), day[:4] + str((int(day[5:7]) - 1) // 3))
        if key not in self.cache:
            self.cache[key] = _facts(pit_derive.derive(self.observations, day)) if key[0] else None
        return self.cache[key]


def load(wanted):
    """{ticker: Company} for the tickers in ``wanted`` that file with the SEC."""
    tickers = {}
    for row in _entities():
        if row["ticker"] in wanted:
            tickers.setdefault(int(row["cik_str"]), []).append(row["ticker"])
    output = {}
    for path in sorted(glob.glob(os.path.join(STORE_DIR, "pit", "fundamentals", "*.jsonl"))):
        grouped = {}
        with open(path) as handle:
            for line in handle:
                raw = json.loads(line)
                if raw.get("concept") in CONCEPTS and int(raw["cik"]) in tickers:
                    grouped.setdefault(int(raw["cik"]), []).append(expand(raw))
        for cik, rows in grouped.items():
            counts, _ = pit_shares.current_basis_shares(rows)
            company = Company(rows, counts)
            for ticker in tickers[cik]:
                output[ticker] = company
    return output


def _per_thousand(top, bottom, limit=1000):
    if top is None or not bottom or bottom < 0:
        return None
    value = round(top / bottom * 1000)
    return value if abs(value) <= limit else None


def _growth(now, before):
    if now is None or before is None or before <= 0:
        return None
    return min(round((now / before - 1) * 1000), 100_000)


def _shares(counts, day):
    found = (pit_shares.shares_as_of(counts, day, period_type=kind) for kind in ("quarter", "annual"))
    return next((value for value in found if value), None)


def f_score(now, before, share_change):
    """Piotroski's nine yes-or-no checks. None unless every one of them can be answered."""
    def ratios(facts):
        gross = facts.get("gross_profit")
        if gross is None and None not in (facts.get("revenue"), facts.get("cost_of_revenue")):
            gross = facts["revenue"] - facts["cost_of_revenue"]
        divide = lambda a, b: a / b if a is not None and b else None  # noqa: E731
        return {"roa": divide(facts.get("net_income"), facts.get("assets")),
                "debt": divide(facts.get("long_term_debt") or 0, facts.get("assets")),
                "current": divide(facts.get("current_assets"), facts.get("current_liabilities")),
                "gross": divide(gross, facts.get("revenue")),
                "turnover": divide(facts.get("revenue"), facts.get("assets"))}
    if not now or not before:
        return None
    this, last = ratios(now), ratios(before)
    profit, cash = now.get("net_income"), now.get("operating_cash_flow")
    if None in (profit, cash, share_change, *this.values(), *last.values()):
        return None
    return sum((profit > 0, cash > 0, this["roa"] > last["roa"], cash > profit,
                this["debt"] <= last["debt"], this["current"] > last["current"],
                share_change <= 5, this["gross"] > last["gross"], this["turnover"] > last["turnover"]))


def values(company, day, cap):
    """The published numbers for one company at one month-end. ``cap`` is its size that day."""
    now = company.at(day)
    if not now:
        return {}
    year_ago = (date.fromisoformat(day) - timedelta(days=365)).isoformat()
    before = company.at(year_ago)
    change = _growth(_shares(company.counts, day), _shares(company.counts, year_ago))
    # A jump this large is a merger or a units error, not a buyback.
    change = change if change is not None and abs(change) <= 600 else None
    debt, cash, operating = now.get("debt"), now.get("cash"), now.get("operating_income")
    enterprise = cap + debt - (cash or 0) if cap and debt is not None else None
    equity, revenue = now.get("equity"), now.get("revenue")
    invested = equity + debt - (cash or 0) if None not in (equity, debt) else None
    roic = now["nopat"] / invested if now.get("nopat") is not None and invested and invested > 0 else None
    margin = operating / revenue if operating is not None and revenue and revenue > 0 else None
    leverage = debt / equity if debt is not None and equity and equity > 0 else None
    output = {
        "ey": _per_thousand(now.get("net_income"), cap),
        "ebitev": _per_thousand(operating, enterprise),
        "fcf": _per_thousand(now.get("free_cash_flow"), cap),
        "div": _per_thousand(abs(now["dividends_paid"]) if now.get("dividends_paid") is not None else 0,
                             cap, limit=300),
        "sales": _growth(now.get("revenue"), before and before.get("revenue")),
        "profit": _growth(now.get("net_income"), before and before.get("net_income")),
        "roic": round(roic * 1000) if roic is not None and abs(roic) <= 5 else None,
        "margin": round(margin * 1000) if margin is not None and abs(margin) <= 1 else None,
        "debt": round(leverage * 100) if leverage is not None and 0 <= leverage <= 100 else None,
        "shares": change,
        "fscore": f_score(now, before, change),
    }
    return {key: value for key, value in output.items() if value is not None}


def releases():
    """{ticker: [release time in New York, ...]} for every earnings release on file."""
    tickers = {}
    for row in _entities():
        tickers.setdefault(int(row["cik_str"]), []).append(row["ticker"])
    output = {}
    with open(os.path.join(STORE_DIR, "pit", "earnings_releases.jsonl")) as handle:
        for line in handle:
            row = json.loads(line)
            when = datetime.fromisoformat(row["release_datetime"]).astimezone(EASTERN)
            for ticker in tickers.get(int(row["cik"]), []):
                output.setdefault(ticker, []).append(when)
    return {ticker: sorted(times) for ticker, times in output.items()}


def reactions(dates, closes, times):
    """[(session the move was complete, move)] from the close before each release to the next."""
    output = []
    for when in times:
        day = when.date().isoformat()
        # Out after the close: that day's close is still the price before the news.
        base = (bisect.bisect_right if when.hour >= 16 else bisect.bisect_left)(dates, day) - 1
        if base < 0 or base + 1 >= len(dates):
            continue
        if (date.fromisoformat(dates[base + 1]) - date.fromisoformat(dates[base])).days > 7:
            continue
        output.append((dates[base + 1], round((closes[base + 1] / closes[base] - 1) * 1000)))
    return output


def latest_reaction(moves, day):
    index = bisect.bisect_right([done for done, _ in moves], day) - 1
    if index < 0 or (date.fromisoformat(day) - date.fromisoformat(moves[index][0])).days > REACTION_DAYS:
        return None
    return moves[index][1]
