"""Once a month, write down what the top Strategy lab rules would buy, then follow those lists.

A list is made from prices up to the last session of the month before and is never rewritten.
It is bought at the first session's close. A few sessions before a month starts, an early look at
its list is published under ``upcoming`` and redone each refresh until the final one is made. Lists made before ``tracking_starts`` are shown but
not graded, because they were published after their month had begun.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile
from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import build_strategy_lab as lab  # noqa: E402
import market_calendar  # noqa: E402
import track_record_store  # noqa: E402
from common import CONFIG_DIR, DATA_DIR, LOG, load_json, save_json  # noqa: E402

OUTPUT = "monthly-picks.json"
SCHEMA_VERSION = 1
SCRIPT = os.path.join(os.path.dirname(HERE), "scripts", "monthly-picks.mjs")
EXITS = ("trail", "stop", "take")
MARKS = (1, 3, 6, 12)  # months after buying at which a list's result is frozen


def config():
    with open(os.path.join(CONFIG_DIR, "monthly_picks.json")) as handle:
        return json.load(handle)


def list_entry(month, made, buy_date):
    return {
        "month": month, "signal_date": made["signal_date"], "buy_date": buy_date,
        "picks": {rule["id"]: [item["ticker"] for item in rule["picks"]] for rule in made["rules"]},
        # The rules followed can change from month to month, so a list keeps its own names and exits.
        "about": {rule["id"]: {"name": rule["name"], **{key: rule.get(key, 0) for key in EXITS}}
                  for rule in made["rules"]},
    }


def early_look(index_history, newest, today, wanted, sessions, previous, make):
    """Next month's list from the prices so far, once its first session is close enough."""
    following = market_calendar.next_month(newest)
    opens = market_calendar.sessions_from(following, 1)[0]
    ahead = [day for day in market_calendar.sessions_from(today, sessions + 1) if today < day <= opens]
    if not ahead or ahead[-1] != opens or len(ahead) > sessions:
        return None
    month = following.isoformat()[:7]
    try:
        made = make(index_history, following, wanted, True)
    except Exception as error:  # an early look must never cost the month's grading
        LOG.warn(f"monthly picks: no early look at {month}: {error}")
        return previous if previous and previous["month"] == month else None
    return made and {"month": month, "signal_date": made["signal_date"], "buy_date": opens.isoformat(),
                     "rules": made["rules"]}


def window(month_start, entry_sessions):
    return [day.isoformat() for day in market_calendar.sessions_from(month_start, entry_sessions)]


def priced(index_history):
    """The index history up to its last S&P 500 close. The newest day can be listed before its close is in."""
    closes = index_history["symbols"]["SPY"]["closes"]
    keep = len(closes)
    while keep and closes[keep - 1] is None:
        keep -= 1
    return {"dates": index_history["dates"][:keep], "symbols": {"SPY": {"closes": closes[:keep]}}}


def history_before(index_history, month_start, early=False):
    """The index history up to the month before, plus the coming first session at the last price,
    so the finished month counts as a month-end. None when that month's last close is not in yet,
    unless an early look is wanted."""
    dates = index_history["dates"]
    keep = sum(1 for day in dates if day < month_start.isoformat())
    if not keep or not early and dates[keep - 1] != market_calendar.previous_session(month_start).isoformat():
        return None
    spy = index_history["symbols"]["SPY"]["closes"][:keep]
    first = market_calendar.sessions_from(month_start, 1)[0].isoformat()
    return {"dates": [*dates[:keep], first], "symbols": {"SPY": {"closes": [*spy, spy[-1]]}}}


def fill_next(payload):
    """The newest month-end has no next session yet. Price its trade at the signal close."""
    last = len(payload["months"]) - 1
    for item in payload["tickers"].values():
        close = item.get("close")
        if not close or close[0] + len(close[1]) <= last or close[1][last - close[0]] is None:
            continue
        start, values = item.get("next") or [last, []]
        values = values + [None] * (last - start + 1 - len(values))
        if values[last - start] is None:
            values[last - start] = 0
        item["next"] = [start, values]


def make_list(index_history, month_start, wanted, early=False):
    cut = history_before(index_history, month_start, early)
    if cut is None:
        return None
    days = track_record_store.load_days()
    lab.collect(cut["dates"][-2], days)
    payload, stops, filed = lab.build(lab.read_seed(), cut, days)
    fill_next(payload)
    with tempfile.TemporaryDirectory() as folder:
        for name, body in ((lab.OUTPUT, payload), (lab.STOPS_OUTPUT, stops), (lab.FILINGS_OUTPUT, filed)):
            with open(os.path.join(folder, name), "w") as handle:
                json.dump(body, handle)
        arguments = [rule if isinstance(rule, str) else json.dumps(rule) for rule in wanted]
        done = subprocess.run(["node", SCRIPT, folder, *arguments], capture_output=True, text=True,
                              check=True, timeout=300)
    made = json.loads(done.stdout)
    if made["signal_date"][:7] >= month_start.isoformat()[:7]:
        raise ValueError(f"list for {month_start} read prices from {made['signal_date']}")
    return made


def months_after(day, count):
    year, month = divmod(day.year * 12 + day.month - 1 + count, 12)
    return market_calendar.sessions_from(date(year, month + 1, 1), 1)[0]


def change(series, start, end, trail=0, stop=0, take=0):
    """Return from the close on ``start`` to the close on ``end``, or None if either is missing.

    A trailing stop sells at the first close that far under the highest close since buying, a stop
    loss at the first close that far under cost. A take profit is checked on each month's first
    session, as the lab does.
    """
    dates, closes = series
    first, last = lab._at(dates, start, max_gap=0), lab._at(dates, end)
    if first is None or last is None or last < first:
        return None
    if trail or stop or take:
        paid = peak = closes[first]
        for place in range(first + 1, last + 1):
            close = closes[place]
            if close is None:
                continue
            new_month = dates[place][:7] != dates[place - 1][:7]
            if (trail and close <= peak * (1 - trail) or stop and close <= paid * (1 - stop)
                    or take and new_month and close >= paid * (1 + take)):
                return close / paid - 1
            peak = max(peak, close)
    return closes[last] / closes[first] - 1


def grade(entry, prices, market, today):
    """Returns so far for one month's lists, each against the S&P 500 over the same days."""
    start = entry["buy_date"]
    points = [("now", today)]
    for count in MARKS:
        day = months_after(date.fromisoformat(start), count).isoformat()
        if day <= today:
            points.append((f"{count}m", day))
    output = {}
    for rule, tickers in entry["picks"].items():
        results = dict(entry.get("results", {}).get(rule) or {})
        for label, end in points:
            if label != "now" and label in results:
                continue
            about = (entry.get("about") or {}).get(rule, {})
            exits = [about.get(key, 0) for key in EXITS]
            moves = [value for value in (change(prices(ticker), start, end, *exits) for ticker in tickers)
                     if value is not None]
            against = change(market, start, end)
            # Most of a list has to be priced, or the figure describes a different list.
            if against is None or len(moves) < 0.8 * len(tickers) or not tickers:
                continue
            results[label] = {"return": round(sum(moves) / len(moves), 5), "market": round(against, 5),
                              "priced": len(moves), "as_of": end}
        output[rule] = results
    return output


def update(published, index_history, today, settings=None, make=make_list, prices=None):
    """The next published file. ``today`` is the date in New York."""
    settings = settings or config()
    index_history = priced(index_history)
    wanted, entry_sessions = settings["rules"], settings["entry_sessions"]
    month_start = today.replace(day=1)
    month = month_start.isoformat()[:7]
    published = published or {"rules": [], "history": []}
    history, rules = list(published["history"]), published["rules"]
    top_rule = published.get("top_rule")
    have = history and history[-1]["month"] == month
    # A list first made after its buying window closed is for reading only.
    in_window = today.isoformat() <= window(month_start, entry_sessions)[-1]
    if not have:
        made = make(index_history, month_start, wanted)
        if made:
            rules, top_rule = made["rules"], made.get("top_rule")
            history.append({**list_entry(month, made, window(month_start, 1)[0]), "results": {},
                            "tracked": month >= settings["tracking_starts"] and in_window})
    if not history:
        return None
    if prices is None:
        recorded = lab.recorded_prices()
        cache = {}

        def prices(ticker):
            if ticker not in cache:
                cache[ticker] = lab.recent_series(ticker, recorded, index_history["dates"][-1])[:2]
            return cache[ticker]
    market = (index_history["dates"], index_history["symbols"]["SPY"]["closes"])
    last = index_history["dates"][-1]
    history = [{**entry, "results": grade(entry, prices, market, last)} if entry["tracked"] else entry
               for entry in history]
    newest = date.fromisoformat(f"{history[-1]['month']}-01")
    following = market_calendar.next_month(newest)
    buying, next_buying = window(newest, entry_sessions), window(following, entry_sessions)
    # Every session from this window to the end of the next, so the page can count down.
    calendar, day = [], date.fromisoformat(buying[0])
    for day in market_calendar.sessions_from(day, 40):
        if day.isoformat() > next_buying[-1]:
            break
        calendar.append(day.isoformat())
    return {
        "schema_version": SCHEMA_VERSION,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "as_of": last,
        "entry_sessions": entry_sessions,
        "tracking_starts": window(date.fromisoformat(f"{settings['tracking_starts']}-01"), 1)[0],
        "window": buying,
        "next_window": next_buying,
        "calendar": calendar,
        "top_rule": top_rule,
        "rules": rules,
        "upcoming": early_look(index_history, newest, today, wanted, settings.get("early_sessions", 0),
                               published.get("upcoming"), make),
        "history": history,
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.parse_args(argv)
    today = datetime.now(ZoneInfo("America/New_York")).date()
    existing = load_json(OUTPUT) if os.path.exists(os.path.join(DATA_DIR, OUTPUT)) else None
    payload = update(existing, load_json("index-history.json"), today)
    if payload is None:
        LOG.warn("monthly picks: last month's final close is not in yet")
        return 0
    save_json(OUTPUT, payload)
    LOG.info(f"monthly picks: {payload['history'][-1]['month']}, {len(payload['rules'])} rules")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
