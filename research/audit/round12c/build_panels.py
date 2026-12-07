"""Build the Round 12C point-in-time leg panels (offline, committed caches only).

One period per sampled session (every STEP_SESSIONS trading sessions), each holding, per
screen, every ticker's resolved leg values, composite and eligibility exactly as the
production scorer produced them on data sliced to that session (pipeline/leg_reconstruction.py),
plus raw forward returns at every horizon the round grades.

    python research/audit/round12c/build_panels.py [--workers 3] [--limit 0]

Writes research/audit/round12c/panels/{screen}.json.gz and forward.json.gz.
"""

import argparse
import gzip
import json
import os
import sys
import time
import warnings
from multiprocessing import Pool

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
sys.path.insert(0, os.path.join(REPO, "pipeline"))

import leg_reconstruction as lr  # noqa: E402

START, END = "2017-09-01", "2026-08-07"
STEP_SESSIONS = 5
HORIZONS = (10, 21, 63)
OUT_DIR = os.path.join(HERE, "panels")

_CTX = None


def _init(limit):
    global _CTX
    warnings.filterwarnings("ignore")
    _CTX = lr.Context(limit=limit)


def _round(value):
    return None if value is None else round(float(value), 4)


def _build(args):
    as_of, calendar = args
    period = lr.build_period(_CTX, as_of, calendar, list(lr.PERIOD_BUILDERS), HORIZONS)
    compact = {}
    for screen, rows in period["screens"].items():
        compact[screen] = {ticker: [{k: _round(v) for k, v in row["legs"].items()},
                                    _round(row["composite"]), 1 if row["eligible"] else 0]
                           for ticker, row in rows.items()}
    forward = {h: {t: _round(r) for t, r in values.items()} for h, values in period["forward"].items()}
    return as_of, compact, forward


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--workers", type=int, default=3)
    parser.add_argument("--limit", type=int, default=0)
    args = parser.parse_args(argv)
    calendar = lr.trading_calendar("2016-01-01")
    sampled = [day for day in calendar if START <= day <= END][::STEP_SESSIONS]
    started = time.time()
    results = []
    with Pool(args.workers, initializer=_init, initargs=(args.limit,)) as pool:
        for count, item in enumerate(pool.imap(_build, [(day, calendar) for day in sampled], chunksize=4), 1):
            results.append(item)
            if count % 25 == 0:
                print(f"{count}/{len(sampled)} periods, {time.time() - started:.0f}s", flush=True)
    results.sort(key=lambda item: item[0])
    ctx = lr.Context(limit=args.limit)
    os.makedirs(OUT_DIR, exist_ok=True)
    meta = {"start": START, "end": END, "step_sessions": STEP_SESSIONS, "horizons_sessions": list(HORIZONS),
            "tickers": len(ctx.universe), "row_format": "[legs, composite, eligible]",
            "built_at_seconds": round(time.time() - started)}
    for screen in lr.PERIOD_BUILDERS:
        payload = {"meta": meta, "screen": screen,
                   "periods": [{"date": day, "rows": compact[screen]} for day, compact, _ in results]}
        with gzip.open(os.path.join(OUT_DIR, f"{screen}.json.gz"), "wt") as handle:
            json.dump(payload, handle, separators=(",", ":"))
    with gzip.open(os.path.join(OUT_DIR, "forward.json.gz"), "wt") as handle:
        json.dump({"meta": meta, "sector": ctx.sector,
                   "periods": [{"date": day, "forward": forward} for day, _, forward in results]},
                  handle, separators=(",", ":"))
    print(f"done: {len(results)} periods in {time.time() - started:.0f}s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
