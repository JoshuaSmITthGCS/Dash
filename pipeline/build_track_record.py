"""How the published picks have actually done, from what the site showed on each day.

Reads ``track_record_store/`` (one file per day of published scores, prices and screen lists)
and publishes three files. It scores nothing, ranks nothing and makes no network calls.

``track-record.json``
  * what companies scoring 80+ returned 1, 3 and 6 months after first reaching 80
  * a letter grade for each calendar month
  * for every short-window list: when each name first appeared, how long its window has left,
    what it has done since, and how the finished ones turned out
``validation/ingredient_lab.json``
  * the ranking test rerun with every combination of score ingredients switched off
``changes.json``
  * per company, what moved over the last week and month, for the holdings feed

Rules that keep the numbers honest:
  * History starts 2026-08-24. Earlier scores came from a different model.
  * Returns run between trading sessions, against SPY over the same sessions. Flag results
    subtract ``COST`` for buying and selling.
  * A price identical to the previous day's is a quote that was not refreshed, so it is skipped
    and the next fresh one within ``PRICE_SLACK`` sessions is used for both sides.
  * A price that jumps by more than ``SPLIT_RATIO`` in a day is a split or a reused ticker far
    more often than a real move. Results that span one are left out and counted.
  * A list gets a grade only after ``MIN_FINISHED`` flags have finished across
    ``MIN_START_WEEKS`` different weeks. Names flagged together move together.
  * The lab calls an ingredient only after ``MIN_VERDICT_MONTHS`` separate months.
"""

import json
import math
import statistics
from bisect import bisect_left, bisect_right
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import numpy as np
from pandas.tseries.holiday import (AbstractHolidayCalendar, GoodFriday, Holiday, USLaborDay,
                                    USMartinLutherKingJr, USMemorialDay, USPresidentsDay,
                                    USThanksgivingDay, nearest_workday, sunday_to_monday)

import shadow_portfolios
import track_record_store
from common import LOG, load_json, save_json
from evaluation import rank_ic

LEGS = track_record_store.LEGS
LEG_LABELS = {
    "valuation": "Valuation", "profitability": "Profitability",
    "financial_health": "Financial health", "growth": "Growth",
    "capital_allocation": "Use of cash", "accounting_quality": "Accounting quality",
    "market_behavior": "Price behavior", "news_sentiment": "News",
}
BOARDS = {
    "swing_F": {"label": "3-day swing", "window": 3},
    "swing_M": {"label": "2-week swing", "window": 10},
    "swing_S": {"label": "13-week swing", "window": 65},
    "breakout": {"label": "Fast growth: breakouts", "window": 21},
    "emerging": {"label": "Fast growth: emerging", "window": 63},
    "pre_breakout": {"label": "Pre-breakout", "window": 63},
    "momentum": {"label": "Momentum", "window": 21},
}
HORIZONS = {"1m": 21, "3m": 63, "6m": 126}
BANDS = (("80+", 80, 101), ("70 to 79", 70, 80), ("60 to 69", 60, 70), ("Below 60", 0, 60))
TOP_SCORE = 80
COST = 0.002
PRICE_SLACK = 3
SPLIT_RATIO = 1.7
MIN_FINISHED = 20
MIN_START_WEEKS = 4
# Below six separate months the error range itself is too rough to call an ingredient on.
MIN_VERDICT_MONTHS = 6
# The gate shadow_portfolios.py publishes for replacing the live weights with a candidate.
TRIAL_MONTHS = 36
FREEZE_PATH = Path(__file__).resolve().parent / "validation" / "harness_freeze.json"
# Lists that read a price history frozen on 2026-08-07 until their builders were fixed.
FROZEN_BOARDS = ("swing_F", "swing_M", "swing_S", "pre_breakout")
MIN_VOL_DAYS = 15
LAB_TOP = 45
STAGES = ("early", "middle", "late", "ran", "fell")
LETTERS = ((80, "A"), (65, "B"), (50, "C"), (35, "D"), (-1, "F"))


class _MarketHolidays(AbstractHolidayCalendar):
    rules = [Holiday("New Year", month=1, day=1, observance=sunday_to_monday),
             USMartinLutherKingJr, USPresidentsDay, GoodFriday, USMemorialDay,
             Holiday("Juneteenth", month=6, day=19, observance=nearest_workday),
             Holiday("Independence Day", month=7, day=4, observance=nearest_workday),
             USLaborDay, USThanksgivingDay,
             Holiday("Christmas", month=12, day=25, observance=nearest_workday)]


def session_after(day, count):
    """The date ``count`` trading sessions after ``day``, for windows that end in the future."""
    current = date.fromisoformat(day)
    holidays = {stamp.date() for stamp in
                _MarketHolidays().holidays(current, current + timedelta(days=count * 2 + 15))}
    while count > 0:
        current += timedelta(days=1)
        if current.weekday() < 5 and current not in holidays:
            count -= 1
    return current.isoformat()


def rounded(value, digits=4):
    return None if value is None or not math.isfinite(value) else round(float(value), digits)


def mean(values):
    return statistics.fmean(values) if values else None


class History:
    """Published days lined up on SPY's trading sessions, with refreshed prices only."""

    def __init__(self, days, spy_dates, spy_closes):
        self.sessions, self.spy = list(spy_dates), list(spy_closes)
        by_session = {}
        for day in days:
            by_session[self._session_of(track_record_store.recorded_time(day))] = day
        self.index = sorted(by_session)
        self.days = [by_session[index] for index in self.index]
        self.fields = {name: position for position, name in
                       enumerate(track_record_store.ROW_FIELDS)}
        self.prices = {}
        for index, day in zip(self.index, self.days):
            for ticker, row in day["rows"].items():
                series = self.prices.setdefault(ticker, ([], []))
                if not series[1] or series[1][-1] != row[1]:
                    series[0].append(index)
                    series[1].append(row[1])
        self.breaks = {ticker: [index for index, before, after in
                                zip(indexes[1:], values, values[1:])
                                if max(after / before, before / after) > SPLIT_RATIO]
                       for ticker, (indexes, values) in self.prices.items()}

    def _session_of(self, moment):
        """The session whose close a run's prices sit nearest: today's once trading is under
        way, otherwise the one before."""
        day = moment.date().isoformat()
        before_open = moment.hour * 60 + moment.minute < 14 * 60 + 30
        position = (bisect_left if before_open else bisect_right)(self.sessions, day)
        return position - 1

    @property
    def now(self):
        return self.index[-1]

    def value(self, day, ticker, field):
        row = day["rows"].get(ticker)
        return row[self.fields[field]] if row else None

    def price_at(self, ticker, index, slack=PRICE_SLACK):
        indexes, values = self.prices.get(ticker) or ([], [])
        position = bisect_left(indexes, index)
        if position < len(indexes) and indexes[position] <= index + slack:
            return indexes[position], values[position]
        return None

    def latest_price(self, ticker, after):
        """The newest refreshed price, or None when it stopped updating well before now."""
        indexes, values = self.prices.get(ticker) or ([], [])
        if not indexes or indexes[-1] < after or indexes[-1] < self.now - 2 * PRICE_SLACK:
            return None
        return indexes[-1], values[-1]

    def between(self, ticker, start, end):
        """``(return, SPY return)`` between two ``(session index, price)`` points."""
        if not start or not end or end[0] < start[0]:
            return None
        if any(start[0] < index <= end[0] for index in self.breaks.get(ticker, ())):
            return None
        return end[1] / start[1] - 1, self.spy[end[0]] / self.spy[start[0]] - 1

    def forward(self, ticker, index, sessions):
        if index + sessions > self.now:
            return None
        return self.between(ticker, self.price_at(ticker, index),
                            self.price_at(ticker, index + sessions))

    def daily_volatility(self, ticker):
        """Typical one-session move, scaled for the gaps between refreshed prices."""
        indexes, values = self.prices.get(ticker) or ([], [])
        moves = [math.log(after / before) / math.sqrt(right - left)
                 for left, right, before, after in zip(indexes, indexes[1:], values, values[1:])
                 if right > left and max(after / before, before / after) <= SPLIT_RATIO]
        return statistics.pstdev(moves) if len(moves) >= MIN_VOL_DAYS else None


# --- 80+ and the other score ranges ---------------------------------------------------------

def band_entries(history, low, high, gap=HORIZONS["1m"]):
    """``(position, ticker, score)`` for each first day a company's score is in a range.

    A company that dips out and returns within a month is the same entry, so a score that
    hovers at 80 counts once rather than every few days.
    """
    last_inside, entries = {}, []
    for position, (index, day) in enumerate(zip(history.index, history.days)):
        for ticker, row in day["rows"].items():
            if low <= row[0] < high:
                if ticker not in last_inside or index - last_inside[ticker] > gap:
                    entries.append((position, ticker, row[0]))
                last_inside[ticker] = index
    return entries


def summarize(pairs, cost=0.0):
    returns = [own - cost for own, _ in pairs]
    ahead = [own - cost - spy for own, spy in pairs]
    return {
        "count": len(pairs),
        "average": rounded(mean(returns)),
        "sp500": rounded(mean([spy for _, spy in pairs])),
        "ahead": rounded(mean(ahead)),
        "median_ahead": rounded(statistics.median(ahead)) if ahead else None,
        "beat_share": rounded(mean([value > 0 for value in ahead]), 3),
    }


def suspect_tickers(report):
    """Companies whose published ratios contradict each other, usually because the statements
    and the share price are in different currencies. Same test as src/lib/discovery.js."""
    flagged = set()
    for ticker, row in track_record_store.stock_rows(report or {}).items():
        cash_yield = row.get("free_cash_flow_yield")
        to_sales, ev_to_sales = row.get("price_to_sales"), row.get("ev_to_sales")
        if cash_yield is not None and cash_yield > 0.25:
            flagged.add(ticker)
        elif to_sales and ev_to_sales and to_sales > 0 and ev_to_sales > 0:
            if not 0.15 <= ev_to_sales / to_sales <= 6:
                flagged.add(ticker)
    return flagged


def score_results(history, suspect):
    covered = {}

    def covered_average(index, sessions):
        if (index, sessions) not in covered:
            results = [history.forward(ticker, index, sessions) for ticker in history.prices]
            covered[index, sessions] = mean([pair[0] for pair in results if pair])
        return covered[index, sessions]

    bands = []
    for label, low, high in BANDS:
        entries = band_entries(history, low, high)
        band = {"label": label, "entries": len(entries), "horizons": {}}
        for key, sessions in HORIZONS.items():
            graded = [(history.index[position], ticker,
                       history.forward(ticker, history.index[position], sessions))
                      for position, ticker, _ in entries]
            due = [item for item in graded if item[0] + sessions <= history.now]
            usable = [item for item in due if item[2]]
            result = {**summarize([pair for _, _, pair in usable]),
                      "unpriced": len(due) - len(usable)}
            if low == TOP_SCORE:
                result["every_company"] = rounded(mean(
                    [covered_average(index, sessions) for index, _, _ in usable]))
                clean = [pair for _, ticker, pair in usable if ticker not in suspect]
                result["without_suspect"] = summarize(clean)
            band["horizons"][key] = result
        bands.append(band)

    picks = []
    for position, ticker, score in reversed(band_entries(history, TOP_SCORE, 101)):
        index = history.index[position]
        pick = {"ticker": ticker, "date": history.sessions[index], "score": rounded(score, 1)}
        for key, sessions in HORIZONS.items():
            pair = history.forward(ticker, index, sessions)
            pick[key] = [rounded(value) for value in pair] if pair else None
        now = history.between(ticker, history.price_at(ticker, index),
                              history.latest_price(ticker, index))
        pick["now"] = [rounded(value) for value in now] if now else None
        if ticker in suspect:
            pick["suspect"] = True
        picks.append(pick)
    first = history.sessions[history.index[0]]
    return {
        "bands": bands, "picks": picks,
        "ready_on": {key: session_after(first, sessions) for key, sessions in HORIZONS.items()
                     if history.index[0] + sessions > history.now},
    }


# --- monthly grade --------------------------------------------------------------------------

def points(value, worst, best):
    return max(0.0, min(100.0, (value - worst) / (best - worst) * 100))


def letter(score):
    return next(name for floor, name in LETTERS if score >= floor)


def month_card(history, label, start, end, complete):
    """One month: buy every 80+ company at the start, look again at the end."""
    day, from_index, to_index = history.days[start], history.index[start], history.index[end]
    results = {}
    for ticker, row in day["rows"].items():
        close = history.price_at(ticker, to_index) if complete else history.latest_price(
            ticker, from_index)
        pair = history.between(ticker, history.price_at(ticker, from_index), close)
        if pair:
            results[ticker] = (row[0], *pair)
    held = {ticker: item for ticker, item in results.items() if item[0] >= TOP_SCORE}
    if len(held) < 5:
        return None
    summary = summarize([item[1:] for item in held.values()])
    ordering = rank_ic([item[0] for item in results.values()],
                       [item[1] for item in results.values()])
    checks = {"ahead": points(summary["ahead"], -0.04, 0.04),
              "beat_share": points(summary["beat_share"], 0.30, 0.70),
              "ordering": points(ordering, -0.10, 0.10)}
    total = mean(list(checks.values()))
    ranked = sorted(held, key=lambda ticker: held[ticker][1])
    return {
        "month": label, "complete": complete,
        "from": history.sessions[from_index], "to": history.sessions[to_index],
        "grade": letter(total), "points": rounded(total, 0),
        "checks": {key: rounded(value, 0) for key, value in checks.items()},
        **summary, "ordering": rounded(ordering, 3),
        "every_company": rounded(mean([item[1] for item in results.values()])),
        "best": [ranked[-1], rounded(held[ranked[-1]][1])],
        "worst": [ranked[0], rounded(held[ranked[0]][1])],
    }


def month_cards(history):
    months = defaultdict(list)
    for position, index in enumerate(history.index):
        months[history.sessions[index][:7]].append(position)
    labels = sorted(months)
    cards = []
    for before, label in zip(labels, labels[1:]):
        end = months[label][-1]
        last_day = history.sessions[history.index[end]]
        complete = label != labels[-1] or session_after(last_day, 1)[:7] != label
        cards.append(month_card(history, label, months[before][-1], end, complete))
    return [card for card in cards if card]


def report_card(history):
    cards = month_cards(history)
    done = [card for card in cards if card["complete"]]
    overall = mean([card["points"] for card in done])
    return {"months": cards[::-1], "graded_months": len(done),
            "overall": None if overall is None else
            {"grade": letter(overall), "points": rounded(overall, 0)}}


# --- short-window lists ---------------------------------------------------------------------

def board_flags(history, board, window):
    """Every time a name started a clock on one list.

    The clock starts the first session a name appears and runs to the end of its window even if
    the name drops off partway, because that is when a reader who acted on it would be done.
    A name still listed when its window ends is cleared: it needs to leave the list and come
    back before it starts a new clock.
    """
    flags, active, cleared, previous = [], {}, set(), None
    repaired = False
    for index, day in zip(history.index, history.days):
        if not repaired and board in day.get("repaired", ()):
            # The repaired list is a different list. Names flagged by the broken one keep
            # their clocks, but being cleared from it says nothing about the new one.
            repaired, cleared = True, set()
        listed = day["boards"].get(board)
        for ticker in [ticker for ticker, flag in active.items()
                       if index - flag["start"] >= window]:
            del active[ticker]
            if previous is None or ticker in previous:
                cleared.add(ticker)
        if listed is None:
            continue
        cleared &= set(listed)
        for rank, ticker in enumerate(listed, 1):
            if ticker not in active and ticker not in cleared:
                flag = {"ticker": ticker, "start": index, "rank": rank}
                active[ticker] = flag
                flags.append(flag)
        previous = set(listed)
    return flags, cleared


def stage(moved, elapsed, window, volatility):
    """Where a flag stands. ``ran`` and ``fell`` mean the price already covered the distance
    this stock normally travels in a whole window, up or down."""
    if volatility and moved is not None:
        typical = volatility * math.sqrt(window)
        if moved >= typical:
            return "ran"
        if moved <= -typical:
            return "fell"
    if elapsed * 3 < window:
        return "early"
    return "middle" if elapsed * 3 < window * 2 else "late"


def grade_board(summary, window, start_weeks):
    if summary["count"] < MIN_FINISHED or start_weeks < MIN_START_WEEKS:
        return None
    reach = 0.04 * math.sqrt(window / 21)
    total = (points(summary["ahead"], -reach, reach) + points(summary["beat_share"], .3, .7)) / 2
    return {"grade": letter(total), "points": rounded(total, 0)}


def board_record(history, board):
    window = BOARDS[board]["window"]
    flags, cleared = board_flags(history, board, window)
    open_flags, finished, unpriced = [], [], 0
    remaining = defaultdict(list)
    volatility = {ticker: history.daily_volatility(ticker)
                  for ticker in {flag["ticker"] for flag in flags}}
    for flag in flags:
        ticker, start = flag["ticker"], flag["start"]
        entry = history.price_at(ticker, start)
        elapsed = history.now - start
        if elapsed < window:
            latest = history.between(ticker, entry, history.latest_price(ticker, start))
            typical = volatility[ticker] and volatility[ticker] * math.sqrt(window)
            open_flags.append({
                "ticker": ticker, "since": history.sessions[start], "price": entry and entry[1],
                "elapsed": elapsed, "left": window - elapsed,
                "ends": session_after(history.sessions[history.now], window - elapsed),
                "return": latest and rounded(latest[0]), "sp500": latest and rounded(latest[1]),
                "typical": rounded(typical) if typical else None,
                "stage": stage(latest and latest[0], elapsed, window, volatility[ticker]),
            })
            continue
        end = history.price_at(ticker, start + window)
        result = history.between(ticker, entry, end)
        if not result:
            unpriced += 1
            continue
        finished.append({"ticker": ticker, "since": history.sessions[start],
                         "ended": history.sessions[start + window],
                         "return": rounded(result[0]), "sp500": rounded(result[1])})
        # What was left to gain at each point of the window, by how the flag looked then.
        seen = {}
        for step in range(window):
            point = history.price_at(ticker, start + step, slack=0)
            if not point:
                continue
            moved = history.between(ticker, entry, point)
            rest = history.between(ticker, point, end)
            if moved and rest:
                seen.setdefault(stage(moved[0], step, window, volatility[ticker]),
                                []).append(rest[0] - rest[1])
        for name, rest in seen.items():
            remaining[name].append(statistics.fmean(rest) - COST)
    repaired_since = next((history.sessions[index] for index, day in
                           zip(history.index, history.days) if board in day.get("repaired", ())),
                          None)
    counted = finished
    if repaired_since:
        # Once the repaired list has enough results of its own, the broken one stops counting.
        newer = [item for item in finished if item["since"] >= repaired_since]
        if len(newer) >= MIN_FINISHED:
            counted = newer
    summary = summarize([(item["return"], item["sp500"]) for item in counted], COST)
    weeks = {date.fromisoformat(item["since"]).isocalendar()[:2] for item in counted}
    running = [(item["return"], item["sp500"]) for item in open_flags
               if item["return"] is not None]
    return {
        **BOARDS[board], "since": history.sessions[history.index[0]],
        # True while the numbers still include picks made from the frozen price history.
        "frozen_prices": board in FROZEN_BOARDS and counted is finished
                         and any(item["since"] < (repaired_since or "9999") for item in counted),
        "finished": {**summary, "start_weeks": len(weeks), "unpriced": unpriced},
        "grade": grade_board(summary, window, len(weeks)),
        "open_now": summarize(running),
        "from_stage": {name: {"count": len(remaining[name]), "ahead": rounded(mean(remaining[name])),
                              "beat_share": rounded(mean([value > 0 for value in remaining[name]]), 3)}
                       for name in STAGES if remaining[name]},
        "open": sorted(open_flags, key=lambda item: (item["since"], item["ticker"]), reverse=True),
        "cleared": sorted(cleared),
        "recent": sorted(finished, key=lambda item: (item["ended"], item["ticker"]))[-40:][::-1],
    }


def swing_overall(records):
    """The three swing lists as one result: the plain average of their grades."""
    books = [records[board] for board in track_record_store.SWING_BOARDS if records[board]["grade"]]
    if not books:
        return None
    total = mean([book["grade"]["points"] for book in books])
    count = sum(book["finished"]["count"] for book in books)
    return {"grade": letter(total), "points": rounded(total, 0), "lists": len(books),
            "count": count,
            **{key: rounded(sum(book["finished"][key] * book["finished"]["count"]
                                for book in books) / count)
               for key in ("average", "sp500", "ahead", "beat_share")}}


# --- ingredient lab -------------------------------------------------------------------------

def lab_live_periods(history):
    """One reading a week, each graded on the following month."""
    weeks = {}
    for position, index in enumerate(history.index):
        weeks[date.fromisoformat(history.sessions[index]).isocalendar()[:2]] = position
    first = history.fields[LEGS[0]]
    periods = []
    for position in weeks.values():
        index = history.index[position]
        if index + HORIZONS["1m"] > history.now:
            continue
        rows = [(row[first:first + len(LEGS)], history.forward(ticker, index, HORIZONS["1m"]))
                for ticker, row in history.days[position]["rows"].items()]
        rows = [(legs, pair) for legs, pair in rows if pair]
        periods.append({"date": history.sessions[index],
                        "legs": np.array([legs for legs, _ in rows], dtype=float),
                        "forward": np.array([pair[0] for _, pair in rows]),
                        "sp500": rows[0][1][1]})
    return periods


def lab_backtest_periods(panel, sessions, closes):
    """The backtest months that carry company fundamentals. Most months only have prices."""
    periods = []
    for period in (panel or {}).get("periods") or []:
        scores, forward = period["leg_scores"], period["forward_returns"]
        tickers = [ticker for ticker in forward if scores.get(ticker)]
        if not tickers or sum("valuation" in scores[t] for t in tickers) < len(tickers) / 2:
            continue
        start = bisect_left(sessions, period["date"])
        if start + HORIZONS["1m"] >= len(sessions):
            continue
        periods.append({
            "date": period["date"],
            "legs": np.array([[scores[ticker].get(leg, np.nan) for leg in LEGS]
                              for ticker in tickers], dtype=float),
            "forward": np.array([forward[ticker] for ticker in tickers]),
            "sp500": closes[start + HORIZONS["1m"]] / closes[start] - 1})
    return periods


def _ranks(values):
    """Average ranks, so tied scores do not get an arbitrary order."""
    _, inverse, counts = np.unique(values, return_inverse=True, return_counts=True)
    ends = np.cumsum(counts)
    return (ends - (counts - 1) / 2)[inverse]


def _spearman(left, right):
    if len(left) < 30 or np.ptp(left) == 0:
        return None
    return float(np.corrcoef(_ranks(left), _ranks(right))[0, 1])


def _blend(legs, weights):
    present = ~np.isnan(legs)
    total = present @ weights
    with np.errstate(invalid="ignore", divide="ignore"):
        return np.where(total > 0, np.nan_to_num(legs) @ weights / total, np.nan)


def _verdict(difference, error, enough=True):
    """What switching ingredients off did, only when it clears twice its own noise."""
    if not enough:
        return "early"
    if difference is None or error is None or abs(difference) <= 2 * error:
        return "unclear"
    return "hurts" if difference > 0 else "helps"


def lab_source(periods, weights, overlap):
    """Every combination of ingredients, judged on the same dates and companies.

    ``overlap`` widens the error for readings whose months overlap: weekly readings of a
    monthly return repeat most of the same days.
    """
    if len(periods) < 3:
        return None
    coverage = {leg: rounded(mean([float(np.mean(~np.isnan(period["legs"][:, position])))
                                   for period in periods]), 3)
                for position, leg in enumerate(LEGS)}
    usable = [position for position, leg in enumerate(LEGS) if coverage[leg] >= 0.25]
    vector = np.array([weights[leg] for leg in LEGS])
    full = [_blend(period["legs"], vector) for period in periods]

    def top_ahead(scores, period):
        valid = np.flatnonzero(~np.isnan(scores))
        best = valid[np.argsort(-scores[valid], kind="stable")[:LAB_TOP]]
        return float(period["forward"][best].mean() - period["sp500"])

    def error(differences):
        return (statistics.stdev(differences) / math.sqrt(len(differences)) * math.sqrt(overlap)
                if len(differences) > 1 else None)

    enough = len(periods) / overlap >= MIN_VERDICT_MONTHS
    combos = {}
    for mask in range(1, 1 << len(LEGS)):
        # Combinations that differ only by an ingredient nobody measured give the same answer.
        if any(not mask >> position & 1 for position in range(len(LEGS)) if position not in usable):
            continue
        if not any(mask >> position & 1 for position in usable):
            continue
        active = np.array([mask >> position & 1 for position in range(len(LEGS))]) * vector
        ordering, ordering_change, top, top_change = [], [], [], []
        for period, everything in zip(periods, full):
            scores = _blend(period["legs"], active)
            both = ~np.isnan(scores) & ~np.isnan(everything)
            own = _spearman(scores[both], period["forward"][both])
            base = _spearman(everything[both], period["forward"][both])
            if own is None or base is None:
                continue
            ordering.append(own)
            ordering_change.append(own - base)
            top.append(top_ahead(scores, period))
            top_change.append(top[-1] - top_ahead(everything, period))
        if not ordering:
            continue
        combos[str(mask)] = {
            "ordering": rounded(mean(ordering)), "ordering_change": rounded(mean(ordering_change)),
            "ordering_error": rounded(error(ordering_change)),
            "top": rounded(mean(top)), "top_change": rounded(mean(top_change)),
            "top_error": rounded(error(top_change)),
            "verdict": _verdict(mean(ordering_change), error(ordering_change), enough),
        }
    return {"readings": len(periods), "from": periods[0]["date"], "to": periods[-1]["date"],
            "independent_months": max(1, round(len(periods) / overlap)),
            "companies": round(mean([len(period["forward"]) for period in periods])),
            "coverage": coverage, "combos": combos}


def whole_months(start, end):
    return (end.year - start.year) * 12 + end.month - start.month - (end.day < start.day)


def add_months(start, months):
    years, month = divmod(start.month - 1 + months, 12)
    return start.replace(year=start.year + years, month=month + 1)


def decision_clock(as_of, live_readings, overlap):
    """When the evidence is enough to act on, from rules written down before it existed.

    The weights date is the registered end of the frozen test in ``harness_freeze.json``.
    The first-verdict date is when the lab will hold ``MIN_VERDICT_MONTHS`` separate months.
    """
    with open(FREEZE_PATH, encoding="utf-8") as handle:
        freeze = json.load(handle)
    today, start = date.fromisoformat(as_of), date.fromisoformat(freeze["harness_start_date"])
    needed = freeze["promotion_criteria_champion_or_challenger"]["minimum_periods"]
    missing = max(0, math.ceil(MIN_VERDICT_MONTHS * overlap) - live_readings)
    candidates = shadow_portfolios.research_candidate_strategies()
    return {
        "started": start.isoformat(), "months_done": max(0, min(needed, whole_months(start, today))),
        "months_needed": needed, "weights_on": add_months(start, needed).isoformat(),
        "verdict_months_needed": MIN_VERDICT_MONTHS,
        "verdict_months_done": rounded(min(live_readings / overlap, MIN_VERDICT_MONTHS), 1),
        "first_verdict_on": (today + timedelta(weeks=missing)).isoformat() if missing else None,
        "trials": [{"strategy": shadow_portfolios.STRATEGIES[key], "started": day,
                    "months_done": max(0, whole_months(date.fromisoformat(day), today)),
                    "months_needed": TRIAL_MONTHS,
                    "ready_on": add_months(date.fromisoformat(day), TRIAL_MONTHS).isoformat()}
                   for key, day in candidates.items()],
        "trial_slots": shadow_portfolios.MAX_CONCURRENT_RESEARCH_CANDIDATES,
    }


def ingredient_lab(history, panel, spy_dates, spy_closes):
    weights = (panel or {}).get("leg_weights")
    if not weights:
        return None
    # Five sessions between weekly readings of a 21-session return.
    overlap = HORIZONS["1m"] / 5
    live = lab_source(lab_live_periods(history), weights, overlap)
    backtest = lab_source(lab_backtest_periods(panel, spy_dates, spy_closes), weights, 1)
    return {"ingredients": [{"id": leg, "label": LEG_LABELS[leg], "weight": weights[leg],
                             "bit": 1 << position} for position, leg in enumerate(LEGS)],
            "top_count": LAB_TOP,
            "clock": decision_clock(history.sessions[history.now], live["readings"] if live else 0, overlap),
            "sources": {"live": live, "backtest": backtest}}


# --- what changed ---------------------------------------------------------------------------

def day_before(history, sessions):
    """The latest published day at least ``sessions`` sessions ago under today's settings."""
    position = bisect_right(history.index, history.now - sessions) - 1
    if position < 0:
        return None
    later = history.days[position:]
    if any(day.get("config_hash") != later[-1].get("config_hash") for day in later):
        return None
    return position


def leg_moves(before, after, weights):
    """Ingredients ordered by how much of the score change each explains."""
    first = 2
    moves = [(leg, after[first + position] - before[first + position])
             for position, leg in enumerate(LEGS)
             if after[first + position] is not None and before[first + position] is not None]
    moves = [(leg, change) for leg, change in moves
             if abs(change) >= 1 and abs(change * weights.get(leg, 0)) >= 0.25]
    moves.sort(key=lambda item: -abs(item[1] * weights.get(item[0], 0)))
    return [[leg, rounded(change, 1)] for leg, change in moves[:3]]


def company_changes(history, records, weights, sessions=HORIZONS["1m"]):
    now, today = history.now, history.days[-1]
    bases = {"week": day_before(history, 5), "month": day_before(history, sessions)}
    companies = {ticker: {"score": rounded(row[0], 1), "stance": row[history.fields["stance"]],
                          "events": []} for ticker, row in today["rows"].items()}
    for key, position in bases.items():
        if position is None:
            continue
        base = history.days[position]
        for ticker, entry in companies.items():
            before, after = base["rows"].get(ticker), today["rows"][ticker]
            if not before:
                continue
            moved = history.between(ticker, history.price_at(ticker, history.index[position]),
                                    history.latest_price(ticker, history.index[position]))
            entry[key] = {"score": rounded(after[0] - before[0], 1),
                          "price": moved and rounded(moved[0]),
                          "sp500": moved and rounded(moved[1]),
                          "why": leg_moves(before, after, weights)}
    # The most recent change of rating and crossing of 80, if it still stands.
    recent = [(index, day) for index, day in zip(history.index, history.days)
              if index >= now - sessions]
    stance = history.fields["stance"]
    for (_, earlier), (index, later) in zip(recent, recent[1:]):
        if earlier.get("config_hash") != later.get("config_hash"):
            continue
        for ticker, row in later["rows"].items():
            before = earlier["rows"].get(ticker)
            entry = companies.get(ticker)
            if not before or not entry:
                continue
            if (before[0] >= TOP_SCORE) != (row[0] >= TOP_SCORE):
                entry["_80"] = {"date": history.sessions[index], "kind": "crossed_80",
                                "up": row[0] >= TOP_SCORE}
            if before[stance] != row[stance]:
                entry["_stance"] = {"date": history.sessions[index], "kind": "rating",
                                    "from": before[stance], "to": row[stance]}
    for ticker, entry in companies.items():
        entry["events"] += [entry.pop(key) for key in ("_80", "_stance") if key in entry]
    earliest = history.sessions[max(0, now - sessions)]
    for board, record in records.items():
        for flag in record["open"]:
            if flag["ticker"] in companies and flag["since"] >= earliest:
                companies[flag["ticker"]]["events"].append(
                    {"date": flag["since"], "kind": "flagged", "board": board})
        for flag in record["recent"]:
            if flag["ticker"] in companies and flag["ended"] >= earliest:
                companies[flag["ticker"]]["events"].append(
                    {"date": flag["ended"], "kind": "finished", "board": board,
                     "return": flag["return"], "sp500": flag["sp500"]})
    for entry in companies.values():
        entry["events"].sort(key=lambda event: event["date"], reverse=True)
    return {"since": {key: history.sessions[history.index[position]] if position is not None else None
                      for key, position in bases.items()}, "companies": companies}


def spy_series(benchmark):
    spy = ((benchmark or {}).get("histories") or {}).get("SPY") or {}
    pairs = [(day, close) for day, close in zip(spy.get("dates") or [], spy.get("closes") or [])
             if close]
    return [day for day, _ in pairs], [close for _, close in pairs]


def build(days, benchmark, report=None, panel=None):
    sessions, closes = spy_series(benchmark)
    days = [day for day in days if sessions and day["date"] > sessions[0]]
    if len(days) < 2:
        return None
    history = History(days, sessions, closes)
    records = {board: board_record(history, board) for board in BOARDS}
    weights = (panel or {}).get("leg_weights") or {}
    common = {"schema_version": 1, "generated_at": datetime.now(timezone.utc).isoformat(),
              "as_of": sessions[history.now]}
    lab = ingredient_lab(history, panel, sessions, closes)
    return {
        "track-record.json": {
            **common, "since": sessions[history.index[0]], "days": len(history.index),
            "cost": COST, "scores": score_results(history, suspect_tickers(report)),
            "report_card": report_card(history), "boards": records,
            "swing_overall": swing_overall(records)},
        "validation/ingredient_lab.json": lab and {**common, **lab},
        "changes.json": {**common, **company_changes(history, records, weights)},
    }


def run():
    track_record_store.record_today()
    payloads = build(track_record_store.load_days(), load_json("benchmark-report.json"),
                     load_json("report.json"), load_panel())
    if payloads is None:
        LOG.warn("Track record: not enough published days yet; keeping the previous files")
        return None
    for name, payload in payloads.items():
        if payload:
            save_json(name, payload)
    LOG.info(f"Track record: {payloads['track-record.json']['days']} sessions of published picks")
    return payloads


def load_panel():
    """The backtest panel lives beside the pipeline source, not in the public data folder."""
    import os
    path = os.path.join(track_record_store.HERE, "backtest_signal_panel.json")
    if not os.path.exists(path):
        return None
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


if __name__ == "__main__":
    run()
