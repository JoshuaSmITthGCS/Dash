"""Two plain checks on each theme: is it broadening, and are its picks doing well?

Publishes ``validation/theme_check.json`` from the committed daily records. It feeds no score
and makes no network calls. ``theme_trend.py`` labels a theme "broadening" from one day's
readings; this asks whether more of its companies are beating the market than a month earlier.

  * **Broadening** counts how many of the theme's current companies beat the S&P 500 over the
    last 21 sessions, and how many of the same companies did over each 21 sessions before that.
    Same companies each time, so a change of membership cannot look like a change of breadth.
    It takes at least half of them ahead now, and at least two more than a month ago.
  * **Picks** are the theme's top companies as published on the day each 21-session stretch
    began, against the S&P 500 and against the theme's other eligible companies.
    Doing well takes three stretches, an average ahead of the S&P 500, and more than half of
    the stretches ahead.
"""

from datetime import datetime, timezone

import theme_pit_store
import track_record_store
from build_track_record import COST, HORIZONS, History, mean, rounded, spy_series
from common import LOG, load_json, save_json
from theme_trend import MINIMUM_MEMBERS

NAME = "validation/theme_check.json"
STEP = HORIZONS["1m"]
BREADTH_POINTS = 3
PICKS = 5
MIN_PICKS = 3
MIN_STRETCHES = 3
MIN_MORE = 2


def breadth(history, tickers):
    """Members beating SPY over back-to-back stretches ending now, oldest first."""
    ends = [history.now - STEP * back for back in reversed(range(BREADTH_POINTS))]
    ends = [end for end in ends if end - STEP >= history.index[0]]
    moves = {ticker: [history.forward(ticker, end - STEP, STEP) for end in ends]
             for ticker in tickers}
    # Only companies priced through every stretch, so each count is of the same names.
    kept = [pairs for pairs in moves.values() if all(pairs)]
    if len(kept) < MINIMUM_MEMBERS or len(ends) < 2:
        return None
    points = [{"end": history.sessions[end],
               "ahead": sum(pairs[position][0] > pairs[position][1] for pairs in kept)}
              for position, end in enumerate(ends)]
    now, before, members = points[-1]["ahead"], points[-2]["ahead"], len(kept)
    label = ("broadening" if now >= before + MIN_MORE and now * 2 >= members
             else "narrowing" if now <= before - MIN_MORE
             else "steady")
    return {"members": members, "points": points, "label": label}


def ranked(rows):
    """Eligible companies, best first, the order the theme page lists them in."""
    rows = [row for row in rows if row.get("eligible") and row.get("opportunity_score") is not None]
    return [row["ticker"] for row in
            sorted(rows, key=lambda row: (-row["opportunity_score"], row["ticker"]))]


def picks(history, lists):
    """How the top picks did over back-to-back stretches. ``lists`` is {session index: tickers}."""
    stretches, others = [], []
    start = history.now - STEP
    while start >= history.index[0]:
        # The list published that session, or the last one in the few sessions before it.
        day = max((index for index in lists if start - 3 <= index <= start), default=None)
        if day is not None:
            results = [(ticker, history.forward(ticker, start, STEP)) for ticker in lists[day]]
            top = [pair for _, pair in results[:PICKS] if pair]
            rest = [pair[0] for _, pair in results[PICKS:] if pair]
            if len(top) >= MIN_PICKS:
                gain = mean([pair[0] for pair in top]) - COST
                stretches.append({"start": history.sessions[start],
                                  "end": history.sessions[start + STEP], "picks": len(top),
                                  "return": rounded(gain), "sp500": rounded(top[0][1])})
                if len(rest) >= MIN_PICKS:
                    others.append(gain - mean(rest) + COST)
        start -= STEP
    if not stretches:
        return None
    ahead = [item["return"] - item["sp500"] for item in stretches]
    won = sum(value > 0 for value in ahead)
    label = ("early" if len(stretches) < MIN_STRETCHES
             else "ahead" if mean(ahead) > 0 and won * 2 > len(ahead)
             else "behind")
    return {"stretches": stretches[::-1], "ahead": rounded(mean(ahead)), "won": won,
            "vs_rest": rounded(mean(others)), "label": label}


def build(days, benchmark, names, store_dir=None):
    sessions, closes = spy_series(benchmark)
    days = [day for day in days if sessions and day["date"] > sessions[0]]
    if len(days) < 2:
        return None
    history = History(days, sessions, closes)
    lists = {}
    for day in theme_pit_store.snapshot_dates(store_dir):
        rows = theme_pit_store.load_snapshot(day, store_dir)
        if not rows:
            continue
        index = history._session_of(datetime.fromisoformat(rows[0]["recorded_at"]))
        by_theme = {}
        for row in rows:
            by_theme.setdefault(row["theme_id"], []).append(row)
        for theme, members in by_theme.items():
            lists.setdefault(theme, {})[index] = ranked(members)
    if not lists:
        return None
    newest = max(max(entries) for entries in lists.values())
    themes = []
    for theme, entries in sorted(lists.items()):
        # A theme the site stopped publishing is not one to act on.
        if newest not in entries:
            continue
        current = entries[newest]
        themes.append({"id": theme, "name": names.get(theme) or theme.replace("_", " ").capitalize(),
                       "eligible": len(current), "current_picks": current[:PICKS],
                       "breadth": breadth(history, current), "picks": picks(history, entries)})
    return {"schema_version": 1, "generated_at": datetime.now(timezone.utc).isoformat(),
            "as_of": history.sessions[history.now], "stretch_sessions": STEP,
            "pick_count": PICKS, "cost": COST, "themes": themes}


def run():
    screen = (load_json("advisor.json") or {}).get("theme_screen") or {}
    names = {theme["id"]: theme.get("display_name") for theme in screen.get("themes") or []}
    payload = build(track_record_store.load_days(), load_json("benchmark-report.json"), names)
    if payload is None:
        LOG.warn("Theme check: not enough recorded days yet; keeping the previous file")
        return None
    save_json(NAME, payload)
    LOG.info(f"Theme check: {len(payload['themes'])} themes")
    return payload


if __name__ == "__main__":
    run()
