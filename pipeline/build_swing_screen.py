"""Publishes the swing-horizon screen (2 trading days to 8 weeks) to screens/swing.json.

swing_signals.py holds every formula, weight, gate and citation; this script is the part
that assembles real inputs for it and writes the file. Like the other research screens it
costs no network call: the price and volume series come from the on-disk backtest cache,
carried up to date with the history fetch_advisor.py downloaded in the same run, and the
revision, surprise and short-interest inputs come from the advisor snapshot published moments
earlier.

What lands in the file beyond the ranked rows: the declared weights, the citation and
published (gross, pre-decay) effect size behind each leg, the McLean-Pontiff decay haircut,
the eligibility thresholds actually applied, and per-leg coverage across the universe. A leg
that resolved on 4% of the cross-section produces a very different screen from one that
resolved on 90%, and the page has to be able to say which it is showing.
"""

from datetime import datetime, timezone

from common import LOG, load_json, save_json
from earnings_release import latest_release
from edgar_sue import (ANNOUNCEMENT_ANCHOR_NOTE, _ticker_to_cik, announcement_age_trading_days,
                       sue_for)
from market_regime import regime_gate as compute_market_regime_gate
from peer_groups import peer_group
import swing_pit_store
from screen_inputs import (is_current, latest_observations, live_entry, live_range,
                           median_dollar_volume, universe_rows, with_current_price)
from swing_signals import (BASELINE_VARIANT, CONTEXT_NOTE, CONTEXT_SIGNAL_EVIDENCE,
                           CONTRACTION_NOTE, DECAY_HAIRCUT, DEFAULT_CONFIG, HOLDING_HORIZON,
                           SHORT_INTEREST_EVIDENCE, SWING_EVIDENCE, SWING_SUBFACTORS,
                           SWING_VARIANTS, SWING_WEIGHTS, capacity_profile, leg_coverage,
                           legs_resolved_distribution, pead_anchor_diagnostic, sector_cap_log,
                           sector_relative_strength, TREND_NOTE, TREND_STATES, swing_factors,
                           swing_scores, trailing_dollar_volume, universe_daily_returns)
from swing_tiers import (ALPHA_NOTE, ANALYST_TARGET_HORIZON_SESSIONS, ANNOUNCEMENT_EVIDENCE,
                         ASSUMED_GROSS_ALPHA_BPS_PER_MONTH, DECAY_CAPTURE, DECAY_CAPTURE_NOTE,
                         DEFAULT_BOOK_DOLLARS, TIER_ORDER, TIER_SPECS, TRACK_RECORD_NOTE,
                         UPSIDE_NOTE, VALUATION_UPSIDE_NOTE, score_tier, tier_config,
                         tier_evidence, tier_spec, tier_summary, valuation_predicted_upside)

SCHEMA_VERSION = "1.4.0"
MODEL_VERSION = "swing-v1.1.0"
CONFIG_VERSION = "screens-v2.0.0"
OUTPUT = "screens/swing.json"
# Same ranked-head convention as the quality-value and tactical screens: publish the head
# with both counts stated rather than shipping a megabyte of table to a phone.
PUBLISH_LIMIT = 300
# Every tier's holding period, so each row carries the distribution of its own past travel over
# exactly the window that tier holds for. Sorted and de-duplicated so two tiers sharing a hold
# measure it once.
FORWARD_HORIZONS = tuple(sorted({spec["target_hold_sessions"] for spec in TIER_SPECS.values()}))


def publishable(scored):
    """The head, plus every name the short-interest screen suppressed out of it.

    A negative screen that silently deletes its hits is indistinguishable from a screen that
    never fired. A name scoring in the head and removed for carrying 14% of its float short
    is a *result* - arguably the most actionable one on the page - so it is published with
    its reason attached and its eligibility false, rather than dropped off the bottom.
    Rows excluded for price, size, liquidity, history or thin coverage are ordinary universe
    misses and stay counted-but-unpublished.
    """
    keep = [row for row in scored
            if row.get("eligibility") or (row.get("short_interest") or {}).get("suppressed")]
    return sorted(keep, key=lambda row: row["score"], reverse=True)[:PUBLISH_LIMIT]


def newest_release(ticker, as_of):
    """The company's latest earnings release, whether or not its quarter is on file yet."""
    cik = _ticker_to_cik().get(str(ticker).upper())
    return latest_release(cik, as_of) if cik else None


def resolve_sue(ticker, as_of, sessions, sue_for=sue_for, newest_release=newest_release):
    """The row's standardized unexpected earnings, with its drift window aged in sessions.

    Reads the EDGAR point-in-time store rather than the advisor snapshot's `earnings_surprise`
    field, which is 0/839 populated and is in any case a different construct - see
    edgar_sue's module docstring. Ages the window on the ticker's own trading calendar so a
    holiday or a stale cache cannot quietly reopen a closed window.

    Spec amendment SA-2026-08-12-02: the window is aged from the earnings *release* datetime,
    which comes from Form 8-K Item 2.02 and is independent of the 10-Q filing date. A row
    whose release does not resolve gets no age, and pead_factor drops it. Nothing here
    substitutes the filing date for the missing anchor.

    The announcement-return leg is aged separately, on the newest release. It needs only
    prices and the release timestamp, and the quarter behind a new release takes up to a month
    to reach the fundamentals store. Tying it to the surprise's quarter left the 3-day list,
    which requires an announcement from the last 5 sessions, with nothing to choose from.
    """
    sue = sue_for(ticker, as_of) or {}
    newest = newest_release(ticker, as_of) or {}
    if not sue and not newest:
        return None
    return {**sue,
            "age_trading_days": announcement_age_trading_days(
                sue.get("release_datetime"), sessions),
            "announcement_age_trading_days": announcement_age_trading_days(
                newest.get("release_datetime"), sessions)}


def build_rows(universe, entry_for=None, observations=None, as_of=None, sue_resolver=resolve_sue,
               archive_for=None):
    """One pre-score row per ticker: its context, plus every raw swing subfactor.

    Two passes rather than one. The announcement-return leg is an *abnormal* return, so it
    needs the universe's own daily return series as its market leg, and that cannot be built
    until every row's closes have been read. The first pass gathers the series, the second
    scores against it. Nothing here fetches: the market leg is the equal-weighted mean of the
    same cached closes the factors come from, not an index from a provider.

    ``archive_for`` defaults to screen_inputs.live_range - the separate, younger high/low
    series the two range-based contraction context signals read. Injectable for the same
    reason ``entry_for`` and ``sue_resolver`` are: a test builds a row without touching disk.
    """
    entry_for = entry_for or live_entry
    archive_for = archive_for or live_range
    observations = observations if observations is not None else latest_observations()
    as_of = as_of or datetime.now(timezone.utc).date().isoformat()
    prepared, stale = [], 0
    for row in universe:
        ticker = row.get("ticker")
        if not ticker or row.get("is_etf"):
            continue
        # Dividend-adjusted closes: every factor here is a return or a ratio of returns, and
        # an unadjusted series reads each ex-dividend date as a real decline.
        history = entry_for(ticker) or {}
        if not is_current(history, row.get("last_polled_at")):
            stale += 1
            continue
        entry = with_current_price(history, row.get("price"),
                                   row.get("last_polled_at")) or {}
        closes, volumes = entry.get("closes") or [], entry.get("volumes") or []
        if not closes:
            continue
        prepared.append((row, ticker, entry, closes, volumes))
    if stale:
        LOG.warn(f"Swing screen: left out {stale} companies whose price history is out of date")

    market_returns = universe_daily_returns([closes for _, _, _, closes, _ in prepared])

    rows = []
    for row, ticker, entry, closes, volumes in prepared:
        observed = observations.get(ticker) or {}
        sue = sue_resolver(ticker, as_of, entry.get("dates") or [])
        group_id, group_label = peer_group(row)
        archive = archive_for(ticker) or {}
        rows.append({
            "ticker": ticker, "name": row.get("name"), "sector": row.get("sector"),
            "peer_group": group_id, "peer_group_label": group_label,
            "price": row.get("price") or closes[-1],
            "market_cap": row.get("market_cap") or observed.get("market_cap"),
            "median_dollar_volume_60d": median_dollar_volume(closes, volumes),
            # The participation cap reads a trailing 20-session mean, not the 60-day median
            # the eligibility screens use. See swing_signals.trailing_dollar_volume for why
            # the two are kept apart rather than one standing in for the other.
            "adv_20d_dollar_volume": trailing_dollar_volume(closes, volumes),
            "history_sessions": len(closes),
            "structural_score": row.get("score"),
            "data_coverage": row.get("data_coverage"),
            "short_percent_of_float": row.get("short_percent_of_float") or observed.get("short_percent_of_float"),
            "days_to_cover": row.get("days_to_cover") or observed.get("days_to_cover"),
            # Carried through only for valuation_predicted_upside - the analyst-consensus-target
            # arithmetic already computed once in fundamentals_extended.py, not recomputed here.
            "analyst_target_upside": row.get("analyst_target_upside"),
            "analyst_count": row.get("analyst_count"),
            "analyst_consensus_target": row.get("analyst_consensus_target"),
            "factors": swing_factors(row, closes=closes, volumes=volumes, sue=sue,
                                     market_returns=market_returns,
                                     forward_horizons=FORWARD_HORIZONS,
                                     archive_highs=archive.get("highs"),
                                     archive_lows=archive.get("lows"),
                                     archive_closes=archive.get("closes"),
                                     archive_volumes=archive.get("volumes")),
        })
    # Cross-sectional, so it runs once over the whole built list rather than inside
    # swing_factors: sector_relative_strength needs every row's own return_20d, which only
    # exists once every row above has been through swing_factors. See
    # swing_signals.CONTEXT_NOTE and sector_relative_strength's own docstring.
    relative_strength = sector_relative_strength(rows)
    for scored_row in rows:
        scored_row["factors"]["sector_relative_strength"] = relative_strength.get(
            scored_row["ticker"])
    return rows


def previous_members(screen):
    return {row["ticker"]: True for row in (screen or {}).get("results", [])
            if row.get("current_membership") and row.get("ticker")}


def _rounded(value, places=4):
    return round(value, places) if isinstance(value, float) else value


def to_result(rank, row, weights=None):
    """One published row. ``weights`` is the leg set that scored it, so a tier row publishes
    its own legs rather than the frozen five the single-book screen declares."""
    weights = weights or SWING_WEIGHTS
    factors = row.get("factors") or {}
    legs = row.get("leg_scores") or {}
    contributions = row.get("leg_contributions") or {}
    economics = row.get("economics") or {}
    tier = row.get("tier")
    valuation_upside, valuation_basis = valuation_predicted_upside(row, tier)
    return {
        **({"tier": row["tier"], "tier_id": row.get("tier_id")} if row.get("tier") else {}),
        # The cost arithmetic, per row, so a name can be sorted on whether it survives being
        # traded rather than only on where it ranks. net_edge_bps below zero means one round
        # trip costs more than the tier assumes the name earns over its whole holding period.
        **({f"economics_{key}": value for key, value in economics.items()} if economics else {}),
        # A valuation view of upside, separate from economics_predicted_upside_pct above (which
        # is priced off this name's own past travel). See swing_tiers.VALUATION_UPSIDE_NOTE.
        "valuation": {
            "predicted_upside_pct": valuation_upside,
            "basis": valuation_basis,
            "source_upside_pct": _rounded(row.get("analyst_target_upside"), 2),
            "source_horizon_sessions": ANALYST_TARGET_HORIZON_SESSIONS,
            "target_horizon_sessions": tier_spec(tier)["target_hold_sessions"] if tier else None,
            "analyst_count": row.get("analyst_count"),
            "analyst_consensus_target": _rounded(row.get("analyst_consensus_target"), 2),
        },
        "rank": rank, "ticker": row["ticker"], "name": row.get("name"),
        "sector": row.get("sector"),
        "peer_group": row.get("peer_group_label") or row.get("peer_group"),
        "eligibility": row["eligibility"],
        "current_membership": bool(row.get("current_membership")),
        "percentile": round(row["percentile"], 2) if row.get("percentile") is not None else None,
        "composite_z": round(row["score"], 4),
        # The zero-filled divisor superseded by spec amendment SA-2026-08-12-04, published for
        # comparison against anything computed before renormalization returned. Never ranked on.
        "composite_z_zero_filled": round(row.get("score_zero_filled", 0.0), 4),
        "coverage": row.get("coverage"),
        "legs_resolved": row.get("legs_resolved"),
        "legs_declared": row.get("legs_declared"),
        "sector_capped": bool(row.get("sector_capped")),
        "sector_trim": row.get("sector_trim"),
        # Same key the shared screen table reads on every other screen, so a row here is
        # legible beside a momentum or quality-value row without special casing.
        "structural_score": row.get("structural_score"),
        "tactical_score": None,
        "data_coverage": row.get("data_coverage"),
        "market_cap": row.get("market_cap"),
        "price": _rounded(row.get("price"), 2),
        "median_dollar_volume_60d": _rounded(row.get("median_dollar_volume_60d"), 0),
        "legs": {leg: {
            "z": None if legs.get(leg) is None else round(legs[leg], 4),
            "weight": weights[leg],
            "declared_weight": weights[leg],
            # What the leg was actually worth on this row after renormalizing across the legs
            # that resolved. Equal to the declared weight only on a full row.
            "effective_weight": (round(weights[leg] * (row.get("renormalization_factor") or 0), 4)
                                 if legs.get(leg) is not None else 0.0),
            "contribution": round(contributions.get(leg, 0.0), 4),
            "applied": legs.get(leg) is not None,
        } for leg in weights},
        "dropped_legs": row.get("dropped_legs", []),
        "reversal_cost_gated": row.get("reversal_cost_gated", False),
        "short_interest": row.get("short_interest"),
        # Descriptive price position, never a scoring leg. See swing_signals.TREND_NOTE.
        "trend": factors.get("trend"),
        "range_position_52w": _rounded(factors.get("range_position_52w")),
        # Descriptive setup context, never a scoring leg. See swing_signals.CONTRACTION_NOTE.
        "contraction": factors.get("contraction"),
        # Descriptive accumulation/trend-stage/relative-strength context, never a scoring
        # leg. See swing_signals.CONTEXT_NOTE.
        "context": {
            "sector_relative_strength": factors.get("sector_relative_strength"),
            "chaikin_money_flow": factors.get("chaikin_money_flow"),
            "weinstein_stage2": factors.get("weinstein_stage2"),
        },
        "pead_status": factors.get("pead_status"),
        "pead_detail": {key: factors.get(key) for key in
                        ("pead_basis", "pead_period_end", "pead_announced_on",
                         "pead_release_datetime", "pead_release_source",
                         "pead_release_precision", "pead_anchor_status", "pead_filed",
                         "pead_expectation_model", "pead_drift_term",
                         "pead_age_trading_days") if factors.get(key) is not None},
        "raw_factors": {key: _rounded(value) for key, value in factors.items()
                        if not key.startswith("pead_") and value is not None},
        "reason_codes": row.get("reason_codes", []),
    }


def track_record_for(row, seen):
    """This row's top-10 history: when it (or another tier's book) first ranked it top 10, and
    its plain price return since. ``seen`` is ``swing_pit_store.load_first_seen()``'s entry for
    this ticker, or ``None`` if it has never ranked top 10. See swing_tiers.TRACK_RECORD_NOTE
    for what these fields do and do not claim.
    """
    if not seen or not row.get("price"):
        return {"date_predicted": None, "predicted_in_tier": None,
                "price_at_prediction": None, "upside_since_prediction_pct": None}
    entry_price = seen.get("price_at_prediction")
    return {
        "date_predicted": seen.get("date_predicted"),
        "predicted_in_tier": seen.get("tier"),
        "price_at_prediction": entry_price,
        "upside_since_prediction_pct": (round((row["price"] / entry_price - 1) * 100, 2)
                                        if entry_price else None),
    }


def tier_book(rows, tier, previous, book_dollars=DEFAULT_BOOK_DOLLARS):
    """One horizon tier: its ranked rows, its economics and the evidence behind its legs."""
    spec = tier_spec(tier)
    scored = score_tier(rows, tier, current_members=previous.get(tier) or {},
                        book_dollars=book_dollars)
    published = [to_result(rank + 1, row, spec["weights"])
                 for rank, row in enumerate(publishable(scored))]
    return {
        **tier_summary(scored, tier, book_dollars),
        "evidence": tier_evidence(tier),
        "decay_capture": {leg: DECAY_CAPTURE.get(leg, {}).get(tier) for leg in spec["weights"]},
        "thresholds": tier_config(tier),
        "leg_coverage": leg_coverage(scored, weights=spec["weights"]),
        "scored_count": len(scored),
        "published_count": len(published),
        "results": published,
    }


def previous_tier_members(screen):
    return {tier: {row["ticker"]: True
                   for row in ((screen or {}).get("tiers", {}).get(tier) or {}).get("results", [])
                   if row.get("current_membership") and row.get("ticker")}
            for tier in TIER_ORDER}


def payload(results, scored, generated_at, tiers=None, regime_gate=None):
    return {
        # Boards published before this marker read a price history frozen on 2026-08-07.
        # track_record_store.py copies it so the two periods can be told apart.
        "price_history": "current",
        "tiers": tiers or {},
        "tier_order": list(TIER_ORDER),
        "default_tier": "S",
        "tier_note": (
            "Three separately-specified books, not one composite sorted three ways. Each tier "
            "carries only the legs whose documented payoff lands inside its own holding window, "
            "at its own weights, behind its own liquidity floor, against its own cost budget. "
            "The 3-day book is event-triggered: a name enters it only in the sessions after it "
            "reports, so its turnover follows the earnings calendar rather than the trading "
            "calendar."),
        "decay_capture": DECAY_CAPTURE,
        "decay_capture_note": DECAY_CAPTURE_NOTE,
        "alpha_assumption": {
            "gross_bps_per_month": ASSUMED_GROSS_ALPHA_BPS_PER_MONTH,
            "note": ALPHA_NOTE,
            "upside_note": UPSIDE_NOTE,
            "valuation_upside_note": VALUATION_UPSIDE_NOTE,
        },
        "track_record_note": TRACK_RECORD_NOTE,
        "trend_states": TREND_STATES,
        "trend_note": TREND_NOTE,
        "contraction_note": CONTRACTION_NOTE,
        "context_signal_evidence": CONTEXT_SIGNAL_EVIDENCE,
        "context_note": CONTEXT_NOTE,
        "regime_gate": regime_gate,
        "schema_version": SCHEMA_VERSION, "model_version": MODEL_VERSION,
        "config_version": CONFIG_VERSION, "generated_at": generated_at,
        "status": "success",
        "horizon": HOLDING_HORIZON,
        "weights": SWING_WEIGHTS,
        "subfactors": {leg: [name for name, _ in subfactors]
                       for leg, subfactors in SWING_SUBFACTORS.items()},
        "evidence": {**SWING_EVIDENCE, "announcement_return": ANNOUNCEMENT_EVIDENCE},
        "negative_screen": SHORT_INTEREST_EVIDENCE,
        "decay_haircut": DECAY_HAIRCUT,
        "thresholds": DEFAULT_CONFIG,
        "leg_coverage": leg_coverage(scored),
        "legs_resolved": legs_resolved_distribution(scored),
        "pead_anchor_diagnostic": pead_anchor_diagnostic(scored),
        "sector_concentration": {
            "cap": DEFAULT_CONFIG["sector_concentration_cap"],
            "applied": "after ranking, by trimming the lowest-scoring names in the "
                       "over-represented sector",
            "trims": sector_cap_log(scored),
            "trimmed_count": len(sector_cap_log(scored)),
        },
        "registered_variants": {key: {"id": spec["id"], "label": spec["label"],
                                      "weights": spec["weights"],
                                      "is_frozen_baseline": spec["is_frozen_baseline"]}
                                for key, spec in SWING_VARIANTS.items()},
        "published_variant": BASELINE_VARIANT,
        "pead_source": {
            "store": "pipeline/data/pit/fundamentals (EDGAR as-filed XBRL)",
            "construct": "seasonal random walk with drift, standardized by the firm's own "
                         "history of seasonal differences (Foster 1977; Foster, Olsen & "
                         "Shevlin 1984; Bernard & Thomas 1989, 1990)",
            "announcement_anchor": "earnings_release_datetime_8k_item_202",
            "announcement_anchor_store": "pipeline/data/pit/earnings_releases.jsonl "
                                         "(EDGAR Form 8-K Item 2.02)",
            "announcement_anchor_note": ANNOUNCEMENT_ANCHOR_NOTE,
            "replaces": "advisor snapshot earnings_surprise (0/839 populated, and a "
                        "four-quarter weighted average of percent surprise rather than the "
                        "most-recent standardized surprise PEAD is a claim about)",
        },
        "cost_model": capacity_profile(scored),
        "scored_count": len(scored),
        "eligible_count": sum(1 for row in scored if row["eligibility"]),
        "suppressed_count": sum(1 for row in scored
                                if (row.get("short_interest") or {}).get("suppressed")),
        "published_count": len(results),
        "published_suppressed_count": sum(1 for row in results
                                          if (row.get("short_interest") or {}).get("suppressed")),
        "coverage_note": (
            "Cross-sectional ranks over the scored universe, recomputed every refresh. Effect "
            "sizes quoted per leg are the published gross, pre-cost, pre-decay figures; apply "
            "the McLean-Pontiff haircuts before reading them as live expectations, and read "
            "`cost_model` for what the traded book costs to turn over. A leg a row cannot fill "
            "is renormalized away and the legs that did resolve carry their declared weight, "
            "so read `coverage` and `legs_resolved` beside every score; a row resolving fewer "
            "than three of five legs is excluded from the ranking entirely. This model has no "
            "out-of-sample record: it is registered in pipeline/validation/harness_freeze.json "
            "on the prospective clock that starts 2026-09-01 and should be read as a research "
            "filter until that clock reports."),
        "results": results,
    }


def unavailable(reason_code, generated_at):
    return {
        "schema_version": SCHEMA_VERSION, "model_version": MODEL_VERSION,
        "config_version": CONFIG_VERSION, "generated_at": generated_at,
        "status": "unavailable", "reason_code": reason_code,
        "horizon": HOLDING_HORIZON, "weights": SWING_WEIGHTS, "evidence": SWING_EVIDENCE,
        "negative_screen": SHORT_INTEREST_EVIDENCE, "decay_haircut": DECAY_HAIRCUT,
        "results": [],
    }


def run():
    generated_dt = datetime.now(timezone.utc)
    generated_at = generated_dt.isoformat()
    universe = universe_rows()
    if not universe:
        LOG.warn("Swing screen: no scored universe to rank, skipping")
        return None

    rows = build_rows(universe)
    if not rows:
        result = unavailable("INSUFFICIENT_PRICE_HISTORY", generated_at)
        save_json(OUTPUT, result)
        return result

    existing = load_json(OUTPUT)
    scored = swing_scores(rows, current_members=previous_members(existing))
    results = [to_result(rank + 1, row) for rank, row in enumerate(publishable(scored))]
    previous = previous_tier_members(existing)
    tiers = {tier: tier_book(rows, tier, previous) for tier in TIER_ORDER}
    # First top-10 sighting, across all three tiers, then the plain price return since. See
    # swing_pit_store.update_first_seen and swing_tiers.TRACK_RECORD_NOTE. Guarded the same way
    # as the append_snapshot call below: a store failure degrades the new fields to None rather
    # than sinking the whole screen.
    try:
        first_seen = swing_pit_store.update_first_seen(
            {tier: tiers[tier]["results"] for tier in TIER_ORDER}, recorded_at=generated_dt)
    except Exception as exc:  # noqa: BLE001
        LOG.warn(f"swing_pit_store first-seen update failed ({type(exc).__name__}): {exc}")
        first_seen = {}
    for tier in TIER_ORDER:
        for tier_row in tiers[tier]["results"]:
            tier_row["track_record"] = track_record_for(tier_row, first_seen.get(tier_row["ticker"]))
    advisor = load_json("advisor.json") or {}
    macro_regime = (advisor.get("market") or {}).get("macro", {}).get("regime") or {}
    market_regime_gate = compute_market_regime_gate(universe, macro_regime, live_entry)
    result = payload(results, scored, generated_at, tiers, market_regime_gate)
    save_json(OUTPUT, result)
    # Point-in-time capture of the composite and its leg z-scores, for future per-metric
    # attribution validation - starts recording today, never reconstructs history. See
    # swing_pit_store.py and validation/swing_attribution_ic.py.
    try:
        swing_pit_store.append_snapshot(results)
    except Exception as exc:  # noqa: BLE001
        LOG.warn(f"swing_pit_store snapshot failed ({type(exc).__name__}): {exc}")
    LOG.info(f"Swing screen: scored {len(scored)} tickers "
             f"({result['eligible_count']} eligible, {result['suppressed_count']} suppressed on "
             f"short interest), published {len(results)}")
    for tier in TIER_ORDER:
        book = tiers[tier]
        LOG.info(f"  tier {tier} ({book['label']}, {book['horizon_label']}): "
                 f"{book['book_count']} in book, {book['eligible_count']} eligible, "
                 f"median round trip {book['median_round_trip_bps']}bps against "
                 f"{book['expected_alpha_bps_per_period']}bps assumed alpha, "
                 f"{book['book_clearing_cost']} of {book['book_count']} clearing cost")
    return result


if __name__ == "__main__":
    run()
