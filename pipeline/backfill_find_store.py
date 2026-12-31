"""Replay today's Discover rules over what the site had published on each past day.

    python pipeline/backfill_find_store.py REPORTS_DIR

``REPORTS_DIR`` holds ``report-YYYY-MM-DD.json`` and ``inside-YYYY-MM-DD.json``, the versions of
``public/data/report.json`` and ``screens/inside-information.json`` that git history shows were
live at the end of each day. Score changes, assumed growth and insider notes come from the
point-in-time store using only days up to the one being replayed, so no later information leaks
in. The rules themselves are newer than the days, which ``build_find_results`` publishes.

Rerun it after changing a rule in src/lib/discovery.js. The refresh never calls it.
"""

import glob
import os
import sys

import build_discovery as discovery
from build_find_results import run_finds, write_day


def discovery_by_day(wanted):
    """``(date, payload)`` for each day, built as if that day were the latest one."""
    days = []
    for path in sorted(glob.glob(os.path.join(discovery.PIT_STORE, "20??-??-??.jsonl"))):
        day = os.path.basename(path)[:10]
        if day < discovery.HISTORY_START:
            continue
        rows = discovery.last_rows(path)
        if not rows:
            continue
        days.append(discovery.slim_day(day, rows))
        if day in wanted:
            weeks = discovery.weekly(days)
            base = discovery.change_base(weeks)
            yield day, {"as_of": day, "companies": {
                ticker: discovery.company(ticker, row, weeks, base, {})
                for ticker, row in rows.items()}}


def run(folder):
    reports = {os.path.basename(path)[7:17]: path
               for path in glob.glob(os.path.join(folder, "report-*.json"))}
    inside = sorted(glob.glob(os.path.join(folder, "inside-*.json")))
    count = 0
    for day, payload in discovery_by_day(set(reports)):
        earlier = [path for path in inside if os.path.basename(path)[7:17] <= day]
        found = run_finds([{"date": day, "report": reports[day], "discovery": payload,
                            "inside": earlier[-1] if earlier else None}])
        write_day(day, found[day])
        count += 1
    print(f"Replayed {count} of {len(reports)} days")


if __name__ == "__main__":
    run(sys.argv[1])
