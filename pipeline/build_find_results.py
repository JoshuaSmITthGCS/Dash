"""What happened to the stocks each Discover find pointed at.

Records which companies matched each find today, then grades every earlier match against SPY.
Publishes ``find-results.json``. It scores nothing, ranks nothing and makes no network calls.

  * ``find_store/`` holds one small file per day: ``{find id: [tickers]}``. The finds are rules in
    src/lib/discovery.js, and ``scripts/run-finds.mjs`` runs those same rules, so the page and
    the results can never use different ones.
  * Prices, sessions and cost come from the track record (``build_track_record.History``).
  * A company counts once each time it enters a find. Leaving and returning within a month is the
    same entry.
  * The finds were written on ``WRITTEN_ON``. Matches before that are a replay of the new rules
    over what the site had published on each day (``backfill_find_store.py``), not picks anyone
    saw, and the published file says how many of the results those are.
  * A verdict needs ``MIN_FINISHED`` results from ``MIN_WEEKS`` different starting weeks that
    cover ``MIN_MONTHS`` months, and an average gap to SPY more than ``MIN_ERRORS`` times its own error. With thirteen finds, a
    looser bar would call one of them a winner by luck. Until then the numbers are shown
    without a verdict.

Changing a rule in discovery.js changes what the stored matches mean. Rerun the backfill then.
"""

import glob
import json
import math
import os
import statistics
import subprocess
from datetime import date, datetime, timezone

import build_track_record as track
import track_record_store
from common import HERE, LOG, load_json, save_json

STORE_DIR = os.path.join(HERE, "find_store")
SCRIPT = os.path.join(os.path.dirname(HERE), "scripts", "run-finds.mjs")
WRITTEN_ON = "2026-12-29"
HORIZONS = {"1m": 21, "3m": 63}
MIN_FINISHED = 20
MIN_WEEKS = 12
MIN_MONTHS = 6
MIN_ERRORS = 3
SESSIONS_PER_MONTH = 21


def run_finds(days):
    """``{date: {find id: [tickers]}}`` from the rules the site uses."""
    done = subprocess.run(["node", SCRIPT], input=json.dumps(days), text=True,
                          capture_output=True, check=True, timeout=600)
    return json.loads(done.stdout)


def write_day(day, finds, store_dir=None):
    store_dir = store_dir or STORE_DIR
    os.makedirs(store_dir, exist_ok=True)
    with open(os.path.join(store_dir, f"{day}.json"), "w", encoding="utf-8") as handle:
        json.dump({name: sorted(tickers) for name, tickers in finds.items()}, handle,
                  separators=(",", ":"))
        handle.write("\n")


def load_store(store_dir=None):
    store = {}
    for path in sorted(glob.glob(os.path.join(store_dir or STORE_DIR, "20??-??-??.json"))):
        with open(path, encoding="utf-8") as handle:
            store[os.path.basename(path)[:10]] = json.load(handle)
    return store


def record_today(store_dir=None):
    report = load_json("report.json") or {}
    discovery = load_json("discovery.json")
    day = (report.get("generated_at") or "")[:10]
    if not day or not discovery:
        LOG.warn("Find results: report.json or discovery.json is missing; nothing recorded")
        return
    write_day(day, run_finds([{"date": day, "report": report, "discovery": discovery,
                               "inside": load_json("screens/inside-information.json")}])[day],
              store_dir)


def entries(history, name, gap=SESSIONS_PER_MONTH):
    """``(session index, ticker)`` for each time a company newly matched one find."""
    last_seen, found = {}, []
    for index, day in zip(history.index, history.days):
        for ticker in (day.get("finds") or {}).get(name) or []:
            if ticker not in last_seen or index - last_seen[ticker] > gap:
                found.append((index, ticker))
            last_seen[ticker] = index
    return found


def verdict(results, sessions):
    """``results`` is ``[(start date, gap to SPY)]``. Matches from one week rise and fall
    together, so a week is one reading, and weekly readings of a longer return overlap."""
    weeks = {}
    for start, ahead in results:
        weeks.setdefault(date.fromisoformat(start).isocalendar()[:2], []).append(ahead)
    readings = [statistics.fmean(values) for values in weeks.values()]
    starts = [date.fromisoformat(start) for start, _ in results]
    if (len(results) < MIN_FINISHED or len(readings) < MIN_WEEKS
            or (max(starts) - min(starts)).days < MIN_MONTHS * 30):
        return "early"
    error = statistics.stdev(readings) / math.sqrt(len(readings) / (sessions / 5))
    average = statistics.fmean(readings)
    if abs(average) <= MIN_ERRORS * error:
        return "unclear"
    return "ahead" if average > 0 else "behind"


def open_matches(history, name, found):
    """Companies in a find now, with what they and SPY did since each entered, before costs.
    Those that entered in the latest session have nothing to measure yet and carry nulls."""
    entered = {ticker: index for index, ticker in found}
    rows = []
    for ticker in history.days[-1]["finds"].get(name) or []:
        start = entered[ticker]
        pair = (history.between(ticker, history.price_at(ticker, start),
                                history.latest_price(ticker, start))
                if start < history.now else None)
        rows.append({"ticker": ticker, "since": history.sessions[start],
                     "return": track.rounded(pair[0]) if pair else None,
                     "sp500": track.rounded(pair[1]) if pair else None})
    return rows


def grade(history, name, covered_average):
    found = entries(history, name)
    horizons = {}
    for key, sessions in HORIZONS.items():
        due = [(index, history.forward(ticker, index, sessions)) for index, ticker in found
               if index + sessions <= history.now]
        done = [(index, pair) for index, pair in due if pair]
        dates = [history.sessions[index] for index, _ in done]
        horizons[key] = {
            **track.summarize([pair for _, pair in done], track.COST),
            "every_company": track.rounded(track.mean(
                [covered_average(index, sessions) for index, _ in done])),
            "unpriced": len(due) - len(done),
            "replayed": sum(day < WRITTEN_ON for day in dates),
            "verdict": verdict([(day, pair[0] - track.COST - pair[1])
                                for day, (_, pair) in zip(dates, done)], sessions),
            "verdict_from": track.session_after(
                history.sessions[found[0][0]], MIN_MONTHS * SESSIONS_PER_MONTH + sessions)
            if found else None,
        }
    return {"open": open_matches(history, name, found), "matched": len(found), "since": history.sessions[found[0][0]] if found else None,
            "horizons": horizons}


def build(days, store, benchmark):
    sessions, closes = track.spy_series(benchmark)
    days = [{**day, "finds": store[day["date"]]} for day in days
            if day["date"] in store and sessions and day["date"] > sessions[0]]
    if len(days) < 2:
        return None
    history = track.History(days, sessions, closes)
    averages = {}

    def covered_average(index, length):
        if (index, length) not in averages:
            pairs = [history.forward(ticker, index, length) for ticker in history.prices]
            averages[index, length] = track.mean([pair[0] for pair in pairs if pair])
        return averages[index, length]

    names = list(dict.fromkeys(name for day in days for name in day["finds"]))
    return {"schema_version": 1, "generated_at": datetime.now(timezone.utc).isoformat(),
            "as_of": history.sessions[history.now], "since": history.sessions[history.index[0]],
            "written_on": WRITTEN_ON, "cost": track.COST, "months_needed": MIN_MONTHS,
            "finds": {name: grade(history, name, covered_average) for name in names}}


def run():
    record_today()
    payload = build(track_record_store.load_days(), load_store(), load_json("benchmark-report.json"))
    if payload is None:
        LOG.warn("Find results: not enough days recorded yet; keeping the previous file")
        return None
    save_json("find-results.json", payload)
    LOG.info(f"Find results: {len(payload['finds'])} finds since {payload['since']}")
    return payload


if __name__ == "__main__":
    run()
