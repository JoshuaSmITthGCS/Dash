"""One small file per day holding what the site actually showed that day.

``build_track_record.py`` needs every covered company's published score, price, ingredient
scores and stance, plus who was on each short-window screen, for every day since scoring began.
``pit_store/`` holds the scores but not the screens or the market-behavior ingredient, at 5-30MB
a day; the per-screen stores hold their own legs but not the lists a reader saw. This keeps just
the published answer, about 50KB a day.

Append-only, one file per UTC date, last run of the day wins, never reconstructed from a
different model. The files dated before 2026-12-30 were seeded once from the published
``report.json`` and ``screens/swing.json`` in this repository's own git history, so they are
the lists and scores that were live on those days, not a replay.
"""

import glob
import json
import os
from datetime import datetime, timezone

from common import LOG, load_json
from fast_growth_rank import rank_breakout_in_progress, rank_emerging_growth

HERE = os.path.dirname(os.path.abspath(__file__))
STORE_DIR = os.path.join(HERE, "track_record_store")
# Scores before this date came from a model that enriched only its top ~150 names, and
# docs/SYSTEM-SETUP.md 4.1 forbids comparing across that change.
HISTORY_START = "2026-08-24"
LEGS = ("valuation", "profitability", "financial_health", "growth", "capital_allocation",
        "accounting_quality", "market_behavior", "news_sentiment")
ROW_FIELDS = ("score", "price", *LEGS, "stance")
SWING_BOARDS = {"swing_F": "F", "swing_M": "M", "swing_S": "S"}
TOP_N = 10


def stock_rows(report):
    """Every covered company once, fullest version last so it wins, funds left out."""
    rows = {}
    for key in ("screen_universe", "portfolio_coverage", "research"):
        for row in report.get(key) or []:
            if row.get("ticker") and not row.get("is_etf"):
                rows[row["ticker"]] = row
    return rows


def compact(row):
    categories = row.get("fundamental_categories") or {}
    components = row.get("components") or {}
    legs = [categories.get(leg) for leg in LEGS[:6]] + [
        components.get("market_behavior"), components.get("news_sentiment")]
    return [row.get("score"), row.get("price"), *legs, row.get("stance")]


def fast_growth_boards(report):
    """The two Fast Growth lists over the same rows FastGrowthScreen.jsx ranks."""
    rows = list({row["ticker"]: row for row in
                 [*(report.get("research") or []), *(report.get("screen_universe") or [])]
                 if row.get("ticker")}.values())
    return {"breakout": [row["ticker"] for row in rank_breakout_in_progress(rows, limit=TOP_N)],
            "emerging": [row["ticker"] for row in rank_emerging_growth(rows, limit=TOP_N)]}


def top_ranked(screen):
    """The first ten different companies. The momentum screen can list one company twice."""
    ranked = sorted((row for row in screen["results"] if row.get("ticker") and row.get("rank")),
                    key=lambda row: row["rank"])
    return list(dict.fromkeys(row["ticker"] for row in ranked))[:TOP_N]


def build_day(report, swing=None, pre_breakout=None, momentum=None):
    boards = fast_growth_boards(report)
    for board, tier in SWING_BOARDS.items():
        book = ((swing or {}).get("tiers") or {}).get(tier)
        if book:
            boards[board] = [row["ticker"] for row in book.get("results") or []
                             if row.get("current_membership")]
    # A missing screen is left out entirely: an empty list would read as "everything left".
    for board, screen in (("pre_breakout", pre_breakout), ("momentum", momentum)):
        if (screen or {}).get("results"):
            boards[board] = top_ranked(screen)
    # Swing and pre-breakout read prices frozen on 2026-08-07 until their builders were fixed.
    # Boards listed here were built after that.
    repaired = [board for board in boards
                if (board in SWING_BOARDS and (swing or {}).get("price_history") == "current")
                or (board == "pre_breakout"
                    and (pre_breakout or {}).get("price_history") == "current")]
    return {
        "recorded_at": report["generated_at"],
        "config_hash": (report.get("model_metadata") or {}).get("config_hash"),
        "fields": list(ROW_FIELDS),
        "rows": {ticker: compact(row) for ticker, row in sorted(stock_rows(report).items())
                 if row.get("score") is not None and row.get("price")},
        "boards": boards,
        **({"repaired": repaired} if repaired else {}),
    }


def write_day(day, store_dir=None):
    store_dir = store_dir or STORE_DIR
    os.makedirs(store_dir, exist_ok=True)
    path = os.path.join(store_dir, f"{day['recorded_at'][:10]}.json")
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(day, handle, separators=(",", ":"))
        handle.write("\n")
    return path


def load_days(store_dir=None, start=HISTORY_START):
    days = []
    for path in sorted(glob.glob(os.path.join(store_dir or STORE_DIR, "20??-??-??.json"))):
        date = os.path.basename(path)[:10]
        if date < start:
            continue
        with open(path, encoding="utf-8") as handle:
            days.append({"date": date, **json.load(handle)})
    return days


def record_today(store_dir=None):
    report = load_json("report.json")
    if not report or not report.get("generated_at"):
        LOG.warn("track_record_store: report.json is missing; nothing recorded")
        return None
    day = build_day(report, load_json("screens/swing.json"), load_json("screens/pre-breakout.json"),
                    load_json("screens/momentum.json"))
    path = write_day(day, store_dir)
    LOG.info(f"track_record_store: {len(day['rows'])} companies and {len(day['boards'])} boards "
             f"in {os.path.basename(path)}")
    return path


def recorded_time(day):
    return datetime.fromisoformat(day["recorded_at"].replace("Z", "+00:00")).astimezone(timezone.utc)
