"""Validate public JSON against versioned schemas and cross-file invariants."""

import argparse
import json
import os
import sys
from datetime import date
from jsonschema import Draft202012Validator, FormatChecker

from common import DATA_DIR
from theme_graph import ROOT_DRIVER_TAXONOMY

SCHEMA_DIR = os.path.join(os.path.dirname(__file__), "schemas")
FILES = ("trades", "prices", "news", "politicians", "signals", "picks", "status", "advisor", "etfs")
CONGRESS_TRADES_SCHEMA = os.path.join(SCHEMA_DIR, "congress-trades.schema.json")
PRE_BREAKOUT_SCREEN_PATH = os.path.join(DATA_DIR, "screens", "pre-breakout.json")
PRE_BREAKOUT_LEGS = {"fundamental_inflection", "momentum_rs", "flow_sentiment"}
DISCOVERY_PATH = os.path.join(DATA_DIR, "discovery.json")
DISCOVERY_SCHEMA = os.path.join(SCHEMA_DIR, "discovery.schema.json")
CATALYST_SCREEN_PATH = os.path.join(DATA_DIR, "screens", "catalyst.json")


def load(path):
    with open(path) as handle:
        return json.load(handle)


def theme_screen_errors(screen):
    """Enforce the anti-hype guardrails as a published contract, not just a code comment.

    The failure mode for a thematic screen is that it quietly becomes a momentum screen -
    exactly the pattern behind specialized ETFs losing about 30% risk-adjusted over five
    years. Two things make that impossible to ship by accident: price momentum must carry
    zero weight, and every published row must declare whether it cleared the guardrails.

    The theme *trend* block reads price deliberately - it answers whether a trend is moving
    and whether it is already paid for - so the separation between the two questions is
    enforced here rather than left to whoever edits ``themes.py`` next: a trend block must
    declare that it does not feed exposure, and an exposure row must not carry price behavior
    at all. A row that arrived with a technical block would be one careless spread away from
    a score that reads it.
    """
    price_fields = ("technical_detail", "history", "relative_strength", "momentum_12_1",
                    "return_20d", "return_60d")
    if not screen or not screen.get("themes"):
        return []
    errors = []
    for theme in screen["themes"]:
        theme_id = theme.get("id", "?")
        guardrails = theme.get("guardrails") or {}
        if guardrails.get("max_price_momentum_contribution", 0) != 0:
            errors.append(f"advisor.json:theme_screen.{theme_id}: price momentum must "
                          "contribute zero to theme exposure")
        for signal in theme.get("signals") or []:
            if signal.get("name") in ("price_momentum", "return_12m", "return_1m",
                                      "distance_from_52w_high", "social_mentions"):
                errors.append(f"advisor.json:theme_screen.{theme_id}: lagging signal "
                              f"'{signal['name']}' cannot contribute to theme exposure")
        for index, row in enumerate(theme.get("rows") or []):
            if row.get("eligible") is None:
                errors.append(f"advisor.json:theme_screen.{theme_id}.rows.{index}: "
                              "every row must declare whether it cleared the guardrails")
            score = row.get("theme_exposure_score")
            if score is not None and not 0 <= score <= 100:
                errors.append(f"advisor.json:theme_screen.{theme_id}.rows.{index}: "
                              f"exposure score {score} is outside 0-100")
            leaked = [field for field in price_fields if field in row]
            if leaked:
                errors.append(f"advisor.json:theme_screen.{theme_id}.rows.{index}: exposure "
                              f"rows must not carry price behavior ({', '.join(leaked)})")
        trend = theme.get("trend")
        if trend is not None and trend.get("contributes_to_exposure") is not False:
            errors.append(f"advisor.json:theme_screen.{theme_id}.trend: the trend block reads "
                          "price and must declare contributes_to_exposure: false")
        root_driver_tag = theme.get("root_driver_tag")
        if root_driver_tag is not None and root_driver_tag not in ROOT_DRIVER_TAXONOMY:
            errors.append(f"advisor.json:theme_screen.{theme_id}: root_driver_tag "
                          f"'{root_driver_tag}' is not one of the five declared macro drivers "
                          f"({', '.join(sorted(ROOT_DRIVER_TAXONOMY))})")

    errors.extend(connectivity_errors(screen.get("connectivity"), screen["themes"], price_fields))
    return errors


def connectivity_errors(connectivity, themes, price_fields):
    """The connectivity graph's own contract: structural_rank stays walled off from exposure the
    same way trend does, and a tail pick that is not a clean (Tier 1) pick must say so - the
    published enforcement of Stage 3's "never render a relaxed pick as a clean pure play".
    """
    if not connectivity:
        return []
    errors = []
    theme_ids = {theme.get("id") for theme in themes}
    per_theme = connectivity.get("per_theme") or {}
    for theme_id, entry in per_theme.items():
        if theme_id not in theme_ids:
            errors.append(f"advisor.json:theme_screen.connectivity.per_theme.{theme_id}: no "
                          "matching theme in theme_screen.themes")
        rank = entry.get("structural_rank")
        if rank is not None:
            if rank.get("contributes_to_exposure") is not False:
                errors.append(f"advisor.json:theme_screen.connectivity.per_theme.{theme_id}"
                              ".structural_rank: reads price and must declare "
                              "contributes_to_exposure: false")
            leaked = [field for field in price_fields if field in rank]
            if leaked:
                errors.append(f"advisor.json:theme_screen.connectivity.per_theme.{theme_id}"
                              f".structural_rank: must not carry price behavior "
                              f"({', '.join(leaked)})")
        pick = entry.get("tail_pick") or {}
        tier = pick.get("tier")
        if tier == 1 and not pick.get("ticker"):
            errors.append(f"advisor.json:theme_screen.connectivity.per_theme.{theme_id}"
                          ".tail_pick: a Tier 1 pick must name a ticker")
        if tier == 2 and not pick.get("caveat"):
            errors.append(f"advisor.json:theme_screen.connectivity.per_theme.{theme_id}"
                          ".tail_pick: a Tier 2 (relaxed) pick must publish a caveat naming its "
                          "secondary exposure - never rendered as a clean pure play")
        if tier == 4 and not pick.get("reason"):
            errors.append(f"advisor.json:theme_screen.connectivity.per_theme.{theme_id}"
                          ".tail_pick: a Tier 4 (no pick) result must publish the reason")
    return errors


def enrichment_coverage_errors(advisor):
    """A full sweep that attempts statement enrichment and enriches zero companies means
    Yahoo's statement endpoints are broken universe-wide (this happened on 2026-08-06: .info
    raised for every symbol and discarded already-fetched statement frames along with it,
    collapsing fundamental coverage to ~0.3 and confidence to ~0.4 across the board). That
    must block publication rather than ship a silently degraded dataset -- see
    docs/BASELINE-2026-08-06.md.
    """
    if not advisor:
        return []
    diagnostics = advisor.get("enrichment_diagnostics") or {}
    attempted = diagnostics.get("attempted", 0)
    enriched = advisor.get("statement_enriched_count", 0)
    if advisor.get("universe_mode") != "full" or not attempted or enriched:
        return []
    return [
        "advisor.json: statement_enriched_count is 0 on a full sweep despite "
        f"{attempted} enrichment attempts (info_fetch_failed="
        f"{diagnostics.get('info_fetch_failed', 'unknown')}, "
        f"statement_fetch_failed={diagnostics.get('statement_fetch_failed', 'unknown')}, "
        f"derivation_failed={diagnostics.get('derivation_failed', 'unknown')}, "
        f"no_statement_data={diagnostics.get('no_statement_data', 'unknown')}) -- "
        "Yahoo statement enrichment appears broken universe-wide; investigate before publishing"
    ]


def etf_peer_group_errors(payload):
    """A fund's rank is only meaningful inside its peer group; make that explicit."""
    rows = payload.get("etfs") or []
    if not rows or payload.get("schema_version", 2) < 3:
        return []
    errors = []
    for index, row in enumerate(rows):
        if not row.get("ranked_against"):
            errors.append(f"etfs.json:etfs.{index}: missing the peer group the fund was ranked in")
        if row.get("ranked_against") == "_pooled" and not row.get("cross_asset_class_rank"):
            errors.append(f"etfs.json:etfs.{index}: pooled ranking must be flagged as "
                          "cross-asset-class so it is not read as a like-for-like comparison")
        if payload.get("schema_version", 0) >= 4:
            available = bool(row.get("sector_weights"))
            if row.get("sector_lookthrough_available") is not available:
                errors.append(f"etfs.json:etfs.{index}: sector look-through flag does not match sector weights")
    groups = {row.get("ranked_against") for row in rows}
    if len(groups) == 1 and len(rows) > 10:
        errors.append("etfs.json: every fund landed in one peer group, so the whole batch is "
                      "being cross-ranked again")
    return errors


# Every context-only field the swing screen's extended context layer publishes - see
# pipeline/swing_signals.py's CONTEXT_SIGNAL_EVIDENCE/CONTEXT_NOTE and
# pipeline/market_regime.py's MARKET_REGIME_EVIDENCE. None of these may ever appear as a
# declared weight or among a row's scored legs - this is the structural check for that
# promise, mirroring theme_screen_errors's anti-hype guardrail pattern for a different screen.
SWING_CONTEXT_ONLY_FIELDS = {
    "bandwidth_squeeze", "volume_dry_up", "rsi_2", "narrow_range", "atr_compression", "vcp",
    "chaikin_money_flow", "weinstein_stage2", "sector_relative_strength",
    "above_50dma_pct", "above_200dma_pct", "hurst", "regime_gate",
}


def swing_context_signal_errors():
    """Context signals published on ``screens/swing.json`` must never enter a scored leg.

    A missing file is not reported here, matching congress_trades_schema_errors: this screen
    legitimately does not exist yet in a fresh checkout or an environment that has never run
    build_swing_screen.py.
    """
    data_path = os.path.join(DATA_DIR, "screens", "swing.json")
    if not os.path.exists(data_path):
        return []
    swing = load(data_path)
    errors = []
    if SWING_CONTEXT_ONLY_FIELDS & set(swing.get("weights") or {}):
        errors.append("screens/swing.json: a context-only signal appears in the top-level "
                      "declared weights")
    for index, row in enumerate(swing.get("results") or []):
        if SWING_CONTEXT_ONLY_FIELDS & set(row.get("legs") or {}):
            errors.append(f"screens/swing.json:results.{index}: a context-only signal "
                          "appears among the scored legs")
    for tier_key, tier in (swing.get("tiers") or {}).items():
        if SWING_CONTEXT_ONLY_FIELDS & set(tier.get("weights") or {}):
            errors.append(f"screens/swing.json:tiers.{tier_key}: a context-only signal "
                          "appears in this tier's declared weights")
        for index, row in enumerate(tier.get("results") or []):
            if SWING_CONTEXT_ONLY_FIELDS & set(row.get("legs") or {}):
                errors.append(f"screens/swing.json:tiers.{tier_key}.results.{index}: a "
                              "context-only signal appears among the scored legs")
    if "observations" in ((swing.get("regime_gate") or {}).get("vix") or {}):
        errors.append("screens/swing.json: raw FRED observations must not be published "
                      "inside regime_gate.vix")
    return errors


def congress_trades_schema_errors():
    """``screens/*.json`` files sit outside the ``FILES`` loop above, which only covers
    fixtures at ``DATA_DIR`` root - congress-trades.json is the first screen file to get
    schema coverage, added alongside its executive-branch (OGE) rows. A missing file is not
    reported here, unlike a ``FILES`` fixture: this screen legitimately does not exist yet
    in a fresh checkout or an environment that has never run ``build_congress_screen.py``,
    and that is that module's own concern (see ``run()``'s "nothing to publish yet" case),
    not this validator's.
    """
    data_path = os.path.join(DATA_DIR, "screens", "congress-trades.json")
    if not os.path.exists(data_path):
        return []
    payload = load(data_path)
    validator = Draft202012Validator(load(CONGRESS_TRADES_SCHEMA), format_checker=FormatChecker())
    return [f"screens/congress-trades.json:{'.'.join(str(part) for part in error.path) or '$'}: "
            f"{error.message}"
            for error in sorted(validator.iter_errors(payload), key=lambda e: list(e.path))]


def discovery_errors(path=DISCOVERY_PATH):
    """Schema plus the two promises build_discovery.py makes that a schema cannot express:
    every series lines up with the shared week grid, and score changes are never measured
    across a settings change. Absent until the first build, like the screens above.
    """
    if not os.path.exists(path):
        return []
    payload = load(path)
    validator = Draft202012Validator(load(DISCOVERY_SCHEMA), format_checker=FormatChecker())
    errors = [f"discovery.json:{'.'.join(str(part) for part in error.path) or '$'}: {error.message}"
              for error in sorted(validator.iter_errors(payload), key=lambda e: list(map(str, e.path)))]
    if errors:
        return errors
    weeks = len(payload["dates"])
    for ticker, entry in payload["companies"].items():
        for key in ("scores", "prices"):
            if len(entry[key]) != weeks:
                errors.append(f"discovery.json:companies.{ticker}.{key}: {len(entry[key])} values "
                              f"for {weeks} dates")
    base = payload.get("changed_from")
    crossed = [day for day in payload["settings_changes"] if base and day > base]
    if crossed:
        errors.append(f"discovery.json: score changes since {base} span a settings change on "
                      f"{', '.join(crossed)}")
    return errors


def pre_breakout_screen_errors():
    """Enforce the pre-breakout composite's own honesty contract, the same way
    theme_screen_errors enforces the theme screen's.

    No dedicated JSON Schema exists for screens/pre-breakout.json, matching swing.json's own
    precedent (see build_pre_breakout_screen.py's module docstring for that decision) -- this
    is the compensating semantic check instead. A missing file is not reported here, unlike a
    FILES fixture: this screen legitimately does not exist yet in a fresh checkout or before
    build_pre_breakout_screen.py has ever run, the same reasoning
    congress_trades_schema_errors() applies to congress-trades.json.
    """
    if not os.path.exists(PRE_BREAKOUT_SCREEN_PATH):
        return []
    screen = load(PRE_BREAKOUT_SCREEN_PATH)
    if screen.get("status") != "success":
        return []
    errors = []
    epsilon = 1e-6
    weights = screen.get("weights") or {}
    for leg, weight in weights.items():
        if weight > (1 / 3) + epsilon:
            errors.append(f"screens/pre-breakout.json: leg '{leg}' weight {weight} exceeds "
                          "the declared equal-weighted 1/3 + epsilon")
    minimum_legs_resolved = (screen.get("thresholds") or {}).get("minimum_legs_resolved", 2)
    for index, row in enumerate(screen.get("results") or []):
        missing = PRE_BREAKOUT_LEGS - set(row.get("sub_scores") or {})
        if missing:
            errors.append(f"screens/pre-breakout.json:results.{index}: row for "
                          f"{row.get('ticker')} is missing sub_scores {sorted(missing)}")
        legs_resolved = row.get("legs_resolved")
        if (row.get("eligibility") and legs_resolved is not None
                and legs_resolved < minimum_legs_resolved):
            errors.append(f"screens/pre-breakout.json:results.{index}: row for "
                          f"{row.get('ticker')} is eligible despite resolving only "
                          f"{legs_resolved} of {minimum_legs_resolved} required legs")
    return errors


def catalyst_screen_errors():
    """Enforce the catalyst screen's own honesty contract - same pattern and same reasoning
    as pre_breakout_screen_errors(): no dedicated JSON Schema, a missing/not-yet-built file
    is not an error, and eligibility must actually mean what it claims.
    """
    if not os.path.exists(CATALYST_SCREEN_PATH):
        return []
    screen = load(CATALYST_SCREEN_PATH)
    if screen.get("status") != "success":
        return []
    window = screen.get("window") or {}
    min_days = window.get("minimum_days_to_earnings", 0)
    max_days = window.get("maximum_days_to_earnings", 14)
    errors = []
    for index, row in enumerate(screen.get("results") or []):
        ticker = row.get("ticker")
        if row.get("eligibility") and row.get("expected_move_pct") is None:
            errors.append(f"screens/catalyst.json:results.{index}: row for {ticker} is "
                          "eligible with no resolved expected_move_pct")
        days_to_earnings = row.get("days_to_earnings")
        if row.get("eligibility") and (days_to_earnings is None
                                       or not (min_days <= days_to_earnings <= max_days)):
            errors.append(f"screens/catalyst.json:results.{index}: row for {ticker} is "
                          f"eligible with days_to_earnings={days_to_earnings} outside the "
                          f"declared [{min_days}, {max_days}] window")
        if row.get("eligibility") and row.get("reason_codes"):
            errors.append(f"screens/catalyst.json:results.{index}: row for {ticker} is "
                          f"eligible despite reason_codes {row['reason_codes']}")
    return errors


TRACK_RECORD_FILES = {"track-record.json": "track-record", "changes.json": "changes",
                      "validation/ingredient_lab.json": "ingredient-lab",
                      "validation/screen_lab.json": "screen-lab",
                      "validation/theme_check.json": "theme-check"}


def track_record_errors(payloads=None):
    """Results the site quotes about its own picks. ``payloads`` is {file: payload} in tests;
    a file that has not been built yet is skipped."""
    if payloads is None:
        payloads = {name: load(path) for name in TRACK_RECORD_FILES
                    if os.path.exists(path := os.path.join(DATA_DIR, name))}
    errors = []
    for name, payload in payloads.items():
        schema = load(os.path.join(SCHEMA_DIR, f"{TRACK_RECORD_FILES[name]}.schema.json"))
        for problem in Draft202012Validator(schema).iter_errors(payload):
            location = ".".join(str(part) for part in problem.absolute_path) or "root"
            errors.append(f"{name}:{location}: {problem.message[:200]}")
    if errors:
        return errors
    for screen in (payloads.get("validation/screen_lab.json") or {}).get("screens") or []:
        if screen["verdict_ready"] and screen["windows"] < screen["windows_needed"]:
            errors.append(f"validation/screen_lab.json:{screen['id']}: verdicts opened on "
                          f"{screen['windows']} of {screen['windows_needed']} windows")
    record = payloads.get("track-record.json") or {}
    for board, item in (record.get("boards") or {}).items():
        overdue = [flag["ticker"] for flag in item["open"] if flag["elapsed"] >= item["window"]]
        if overdue:
            errors.append(f"track-record.json:boards.{board}: window is over but still open: "
                          f"{', '.join(overdue[:5])}")
        both = {flag["ticker"] for flag in item["open"]} & set(item["cleared"])
        if both:
            errors.append(f"track-record.json:boards.{board}: both open and cleared: "
                          f"{', '.join(sorted(both)[:5])}")
        if item["grade"] and item["finished"]["count"] < 20:
            errors.append(f"track-record.json:boards.{board}: graded on fewer than 20 results")
    return errors


def find_result_errors(payload=None):
    """What each Discover find did next: no verdict on fewer results than the page promises."""
    path = os.path.join(DATA_DIR, "find-results.json")
    if payload is None:
        if not os.path.exists(path):
            return []
        payload = load(path)
    schema = load(os.path.join(SCHEMA_DIR, "find-results.schema.json"))
    errors = [f"find-results.json:{'.'.join(map(str, error.absolute_path)) or 'root'}: "
              f"{error.message[:200]}" for error in Draft202012Validator(schema).iter_errors(payload)]
    if not errors:
        errors = [f"find-results.json:finds.{name}.{key}: judged on fewer than 20 results"
                  for name, find in payload["finds"].items()
                  for key, item in find["horizons"].items()
                  if item["verdict"] != "early" and item["count"] < 20]
    return errors


def filing_change_errors(data_dir=DATA_DIR):
    """The annual-report index, each comparison behind it, and that the two agree."""
    index_path = os.path.join(data_dir, "filing-changes.json")
    if not os.path.exists(index_path):
        return []
    errors = []

    def check(name, schema):
        payload = load(os.path.join(data_dir, name))
        found = [f"{name}:{'.'.join(map(str, error.absolute_path)) or 'root'}: "
                 f"{error.message[:200]}" for error in
                 Draft202012Validator(load(os.path.join(SCHEMA_DIR, schema))).iter_errors(payload)]
        errors.extend(found)
        return None if found else payload

    index = check("filing-changes.json", "filing-changes.schema.json")
    for ticker, row in (index or {}).get("companies", {}).items():
        if row["status"] not in ("compared", "partial"):
            continue
        name = f"filings/{ticker}.json"
        if not os.path.exists(os.path.join(data_dir, name)):
            errors.append(f"filing-changes.json: {ticker} is listed but {name} is missing")
            continue
        detail = check(name, "filing-comparison.schema.json")
        if detail and detail["filing"]["url"] != row["url"]:
            errors.append(f"{name}: compares a different filing from the one in the index")
    return errors


def strategy_stop_errors(stops, panel):
    """The daily lows behind stop rules. They must describe the same months as the panel."""
    schema = load(os.path.join(SCHEMA_DIR, "strategy-lab-stops.schema.json"))
    errors = [f"strategy-lab-stops.json:{'.'.join(map(str, problem.absolute_path)) or 'root'}: {problem.message[:200]}"
              for problem in Draft202012Validator(schema).iter_errors(stops)]
    if errors:
        return errors
    if stops["as_of"] != panel["as_of"] or stops["months"] != len(panel["months"]):
        return ["strategy-lab-stops.json: does not match strategy-lab.json"]
    for ticker, months in stops["tickers"].items():
        if any(int(index) >= stops["months"] or lows != sorted(lows, reverse=True)
               for index, lows in months.items()):
            errors.append(f"strategy-lab-stops.json:tickers.{ticker}: lows are out of order or past the last month")
    return errors


def strategy_filing_errors(filed, panel):
    """The filing numbers behind some rules. They must describe the same months as the panel."""
    schema = load(os.path.join(SCHEMA_DIR, "strategy-lab-filings.schema.json"))
    errors = [f"strategy-lab-filings.json:{'.'.join(map(str, problem.absolute_path)) or 'root'}: {problem.message[:200]}"
              for problem in Draft202012Validator(schema).iter_errors(filed)]
    if errors:
        return errors[:20]
    if filed["months"] != len(panel["months"]) or filed["as_of"] != panel["as_of"]:
        return ["strategy-lab-filings.json: does not match strategy-lab.json"]
    for ticker, item in filed["tickers"].items():
        for key, (start, values) in item.items():
            if start + len(values) > filed["months"]:
                errors.append(f"strategy-lab-filings.json:tickers.{ticker}.{key}: runs past the last month")
    return errors


def strategy_early_errors(panel, early, stops, filed):
    """The years before the panel. They never change, so they have to go on meeting it."""
    schemas = (("strategy-lab-early", early, "strategy-lab-early"), ("strategy-lab-early-stops", stops, "strategy-lab-stops"),
               ("strategy-lab-early-filings", filed, "strategy-lab-filings"))
    errors = []
    for name, payload, schema_name in schemas:
        schema = load(os.path.join(SCHEMA_DIR, f"{schema_name}.schema.json"))
        # The two extra files share the newer files' shape, but have no "as of" day.
        schema["required"] = [key for key in schema["required"] if key != "as_of"]
        errors += [f"{name}.json:{'.'.join(map(str, problem.absolute_path)) or 'root'}: {problem.message[:200]}"
                   for problem in Draft202012Validator(schema).iter_errors(payload)]
    if errors:
        return errors[:20]
    months, joins_at = early["months"], early["joins_at"]
    overlap = months[joins_at:]
    if not overlap or overlap != panel["months"][:len(overlap)]:
        errors.append("strategy-lab-early.json: does not meet strategy-lab.json where it says it does")
    if early["ranks_to"] != joins_at + panel["pool_from"] - 1:
        errors.append("strategy-lab-early.json: most-traded ranks leave a gap or overlap at the join")
    if any(trade <= day for day, trade in zip(months, early["trade_days"])) or len(early["trade_days"]) != len(months):
        errors.append("strategy-lab-early.json: trades on or before their signal")
    if {stops["months"], filed["months"]} != {len(months)}:
        errors.append("strategy-lab-early.json: the extra files cover other months")
    packed = [(ticker, key, column) for item in (early["tickers"], filed["tickers"])
              for ticker, columns in item.items() for key, column in columns.items() if isinstance(column, list)]
    errors += [f"strategy-lab-early.json:tickers.{ticker}.{key}: runs past the last month"
               for ticker, key, (start, values) in packed if start + len(values) > len(months)]
    return errors[:20]


def monthly_picks_errors(payload=None):
    """The monthly buys lists. A list must be older than the day it is bought."""
    if payload is None:
        path = os.path.join(DATA_DIR, "monthly-picks.json")
        if not os.path.exists(path):
            return []
        payload = load(path)
    schema = load(os.path.join(SCHEMA_DIR, "monthly-picks.schema.json"))
    errors = [f"monthly-picks.json:{'.'.join(map(str, problem.absolute_path)) or 'root'}: {problem.message[:200]}"
              for problem in Draft202012Validator(schema).iter_errors(payload)]
    if errors:
        return errors[:20]
    months = [entry["month"] for entry in payload["history"]]
    if months != sorted(set(months)):
        errors.append("monthly-picks.json: months are repeated or out of order")
    early = payload.get("upcoming")
    if early and early["month"] <= months[-1]:
        errors.append("monthly-picks.json: the early look is not for a coming month")
    for entry in [*payload["history"], *([early] if early else [])]:
        if not entry["signal_date"] < entry["buy_date"] or entry["buy_date"][:7] != entry["month"]:
            errors.append(f"monthly-picks.json:{entry['month']}: the list reads prices from its own month")
    return errors


def strategy_lab_errors(payload=None):
    """The price panel every backtest on /lab reads. Skipped until it has been built."""
    published = payload is None
    if published:
        path = os.path.join(DATA_DIR, "strategy-lab.json")
        if not os.path.exists(path):
            return []
        payload = load(path)
    schema = load(os.path.join(SCHEMA_DIR, "strategy-lab.schema.json"))
    errors = [f"strategy-lab.json:{'.'.join(map(str, problem.absolute_path)) or 'root'}: {problem.message[:200]}"
              for problem in Draft202012Validator(schema).iter_errors(payload)]
    if errors:
        return errors
    months, trades, market = payload["months"], payload["trade_days"], payload["market"]
    for name, column in (("trade_days", trades), *((key, market[key]) for key in ("close", "next", "above_200", "golden"))):
        if len(column) != len(months):
            errors.append(f"strategy-lab.json:{name}: {len(column)} values for {len(months)} months")
    if months != sorted(set(months)) or trades != sorted(set(trades)):
        errors.append("strategy-lab.json: dates are not in order")
    # Buying on or before the day a signal was read would be hindsight.
    early = [day for day, trade in zip(months, trades) if trade <= day]
    if early:
        errors.append(f"strategy-lab.json: trades on or before their signal: {', '.join(early[:3])}")
    for ticker, item in payload["tickers"].items():
        for key, column in item.items():
            if isinstance(column, list) and column[0] + len(column[1]) > len(months):
                errors.append(f"strategy-lab.json:tickers.{ticker}.{key}: runs past the last month")
    stops_path = os.path.join(DATA_DIR, "strategy-lab-stops.json")
    if published and os.path.exists(stops_path):
        errors.extend(strategy_stop_errors(load(stops_path), payload))
    filed_path = os.path.join(DATA_DIR, "strategy-lab-filings.json")
    if published and os.path.exists(filed_path):
        errors.extend(strategy_filing_errors(load(filed_path), payload))
    early_paths = [os.path.join(DATA_DIR, f"strategy-lab-early{part}.json") for part in ("", "-stops", "-filings")]
    if published:
        missing = [os.path.basename(path) for path in early_paths if not os.path.exists(path)]
        errors.extend([f"{name}: missing" for name in missing]
                      or strategy_early_errors(payload, *(load(path) for path in early_paths)))
    return errors


def validate(production=False):
    errors = []
    payloads = {}
    for name in FILES:
        data_path = os.path.join(DATA_DIR, f"{name}.json")
        schema_path = os.path.join(SCHEMA_DIR, f"{name}.schema.json")
        if not os.path.exists(data_path):
            errors.append(f"{name}.json: missing")
            continue
        payload = payloads[name] = load(data_path)
        validator = Draft202012Validator(load(schema_path), format_checker=FormatChecker())
        for error in sorted(validator.iter_errors(payload), key=lambda e: list(e.path)):
            location = ".".join(str(part) for part in error.path) or "$"
            errors.append(f"{name}.json:{location}: {error.message}")

    for name in ("trades", "prices", "news", "politicians", "signals", "etfs"):
        payload = payloads.get(name, {})
        collection = payload.get(name if name != "politicians" else "leaderboard")
        if name == "prices":
            collection = payload.get("prices")
        if collection is not None and payload.get("count") != len(collection):
            errors.append(f"{name}.json: count does not match collection length")

    advisor = payloads.get("advisor", {})
    if advisor and advisor.get("count") != len(advisor.get("research", [])):
        errors.append("advisor.json: count does not match research length")
    # The blend is a config decision, so validate the contract rather than the constants:
    # three components that sum to one, fundamentals dominant, news a bounded tilt.
    weights = advisor.get("methodology", {}).get("weights") if advisor else None
    if advisor:
        if set(weights or {}) != {"fundamentals", "market_behavior", "news_sentiment"}:
            errors.append("advisor.json: methodology.weights must name exactly fundamentals, "
                          "market_behavior, and news_sentiment")
        else:
            total = sum(weights.values())
            if abs(total - 1.0) > 1e-6:
                errors.append(f"advisor.json: ranking weights sum to {total}, not 1.0")
            if weights["fundamentals"] < 0.6:
                errors.append("advisor.json: fundamentals must carry at least 60% of the blend")
            if weights["fundamentals"] <= weights["market_behavior"] + weights["news_sentiment"]:
                errors.append("advisor.json: fundamentals must outweigh price and news combined")
            # Headline sentiment alpha decays within days; it cannot be a core component.
            if weights["news_sentiment"] > 0.15:
                errors.append("advisor.json: news sentiment is a tilt, capped at 15% of the blend")
    regime = advisor.get("market", {}).get("macro", {}).get("regime")
    if regime and "observations" in regime:
        errors.append("advisor.json: raw FRED observations must not be published")
    scores = [row.get("score", -1) for row in advisor.get("research", [])]
    if scores != sorted(scores, reverse=True):
        errors.append("advisor.json: research rows are not ranked by descending score")
    if advisor:
        publish_limit = advisor.get("publish_limit", 20)
        expected = min(publish_limit, advisor.get("universe_count", publish_limit))
        if advisor.get("count") != expected:
            errors.append(f"advisor.json: expected {expected} published rankings, found {advisor.get('count')}")
    # Schema at which peer tiers replaced continuous percentiles (see peer_groups.py).
    PEER_TIER_SCHEMA = 6
    peer_contract_applies = int(advisor.get("schema_version") or 0) >= PEER_TIER_SCHEMA
    for index, row in enumerate(advisor.get("research", [])):
        if row.get("components", {}).get("fundamentals") is None:
            errors.append(f"advisor.json:research.{index}: ranked company lacks a fundamental score")
        if all(row.get(metric) is None for metric in ("peg", "forward_pe", "price_to_sales", "price_to_book")):
            errors.append(f"advisor.json:research.{index}: ranked company lacks every valuation metric")
        history = row.get("history")
        for key in ("closes", "growth"):
            if history and len(history.get("dates", [])) != len(history.get(key, [])):
                errors.append(f"advisor.json:research.{index}: price history dates and {key} series disagree")
        recommendation = row.get("recommendation")
        if recommendation and recommendation.get("action") in ("TRIM", "SELL") and recommendation.get("agreement_count", 0) < 2:
            errors.append(f"advisor.json:research.{index}: sell guidance requires two agreeing factors")
        percentile = row.get("valuation_percentile")
        # A payload is validated against the contract it was written under. The peer rules
        # below arrived with schema 6 (tiers replacing continuous percentiles); an older
        # committed artifact predates them and is migrated at read time by
        # src/lib/schemaMigrations.js advisorV5ToV6, which strips the fields this rejects.
        if percentile and peer_contract_applies:
            if row.get("sector_valuation_percentile") != percentile.get("ordinal"):
                errors.append(f"advisor.json:research.{index}: legacy and canonical peer ordinals disagree")
            # A peer claim below the minimum sample must be absent, not degraded, and no
            # continuous percentile may be published at all -- the ranked quantity is a
            # composite of discrete bands and cannot support one. See peer_groups.py.
            context = percentile.get("peer_context")
            valid_peers = percentile.get("peer_count_with_valid_data", 0)
            minimum = percentile.get("minimum_peer_count", 30)
            if context is not None and valid_peers < minimum:
                errors.append(f"advisor.json:research.{index}: peer context published below minimum peer count")
            if context is None and percentile.get("tier") is not None:
                errors.append(f"advisor.json:research.{index}: suppressed peer group still published a tier")
            for banned in ("value", "display_value"):
                if percentile.get(banned) is not None:
                    errors.append(f"advisor.json:research.{index}: peer payload published a continuous "
                                  f"percentile ('{banned}'), which the sample cannot support")
        analysis = row.get("analysis_v2", {})
        structural = analysis.get("structural", {})
        evidence_weight = structural.get("evidence_weight_resolved", structural.get("confidence", 1))
        if evidence_weight < 0.4 and analysis.get("company_classification") != "insufficient_evidence":
            errors.append(f"advisor.json:research.{index}: low resolved evidence weight must classify as "
                          "insufficient evidence")
    errors.extend(enrichment_coverage_errors(advisor))

    benchmark_history = advisor.get("benchmark_history", {})
    benchmark_dates = benchmark_history.get("dates", [])
    for key in ("closes", "growth"):
        if advisor and len(benchmark_history.get(key, [])) != len(benchmark_dates):
            errors.append(f"advisor.json: benchmark dates and {key} series disagree")
    configured_portfolio = {
        symbol.upper()
        for symbol in (load(os.path.join(os.path.dirname(__file__), "config", "advisor_universe.json"))
                       .get("portfolio_symbols", []))
    }
    covered_portfolio = {
        row.get("ticker", "").upper()
        for row in advisor.get("portfolio_coverage", [])
    }
    if advisor and configured_portfolio - covered_portfolio:
        missing = ", ".join(sorted(configured_portfolio - covered_portfolio))
        errors.append(f"advisor.json: portfolio coverage missing configured symbols: {missing}")

    errors.extend(theme_screen_errors(advisor.get("theme_screen")))
    errors.extend(etf_peer_group_errors(payloads.get("etfs", {})))
    errors.extend(congress_trades_schema_errors())
    errors.extend(swing_context_signal_errors())
    errors.extend(discovery_errors())
    errors.extend(pre_breakout_screen_errors())
    errors.extend(catalyst_screen_errors())
    errors.extend(track_record_errors())
    errors.extend(find_result_errors())
    errors.extend(filing_change_errors())
    errors.extend(strategy_lab_errors())
    errors.extend(monthly_picks_errors())

    # Legacy political fixtures stay explicitly demo while the independent advisor and ETF
    # datasets are live.
    modes = {p.get("data_mode") for key, p in payloads.items() if key not in ("status", "advisor", "etfs")}
    if len(modes) > 1:
        errors.append(f"data_mode mismatch across payloads: {sorted(modes)}")
    if production and modes != {"live"}:
        errors.append("production validation requires data_mode=live in every payload")

    for index, trade in enumerate(payloads.get("trades", {}).get("trades", [])):
        if trade.get("filing_lag_days") is not None and trade["filing_lag_days"] < 0:
            errors.append(f"trades.json:trades.{index}: filing date precedes trade date")
        if production and trade.get("source") == "mock":
            errors.append(f"trades.json:trades.{index}: mock source forbidden in production")

    if production:
        oldest = payloads.get("trades", {}).get("history_oldest_trade_date")
        try:
            history_days = (date.today() - date.fromisoformat(oldest)).days
        except (TypeError, ValueError):
            history_days = 0
        if history_days < 95:
            errors.append(f"production requires at least 95 days of trade history (found {history_days})")

    for index, item in enumerate(payloads.get("news", {}).get("items", [])):
        if payloads["news"].get("data_mode") == "live" and not item.get("url", "").startswith("http"):
            errors.append(f"news.json:items.{index}: live item needs an http(s) source URL")

    return errors


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--production", action="store_true", help="reject demo/mock data")
    args = parser.parse_args()
    errors = validate(production=args.production)
    if errors:
        print("Data validation failed:", file=sys.stderr)
        for error in errors:
            print(f"- {error}", file=sys.stderr)
        return 1
    print(f"Validated {len(FILES)} public data contracts ({'production' if args.production else 'any mode'}).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
