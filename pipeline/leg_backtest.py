"""Per-leg and drop-one statistics for Round 12C, on point-in-time reconstructed panels.

Input is a chronologically ordered list of periods:

    {"date": "YYYY-MM-DD",
     "rows": {ticker: {"legs": {leg: value}, "eligible": bool}},
     "forward": {ticker: forward_return}}

sampled every ``step_sessions`` trading sessions against a ``horizon_sessions`` forward return,
so consecutive periods overlap by ``ceil(horizon / step)``. Every statistic here is
overlap-honest (``leg_statistics``), and every verdict input comes from train and validation
only: ``split`` removes the holdout before any number is computed, and nothing in this module
reads it. Verdicts themselves are ``leg_verdicts.classify`` (frozen before results).
"""

from __future__ import annotations

from collections import defaultdict
from itertools import combinations

import leg_statistics as ls
import leg_verdicts
from evaluation import composite_score, pearson, rank, rank_ic

MINIMUM_NAMES = 30          # a period is usable for a leg only with this many scored names
COST_BPS = 20               # per side, charged on quintile turnover
SECTOR_MINIMUM_PEERS = 3
CORRELATED_PAIR = 0.5
BOOTSTRAP_SAMPLES = 1000
TRAIN_FRACTION, VALIDATION_FRACTION = 0.5, 0.25


# ----------------------------------------------------------------------------- splits

def split(periods, overlap):
    """Chronological train / validation / holdout (50/25/25, the optimization_harness
    fractions). The last ``overlap - 1`` periods of train and of validation are embargoed,
    because their forward windows run into the next slice."""
    n = len(periods)
    train_end = int(n * TRAIN_FRACTION)
    validation_end = int(n * (TRAIN_FRACTION + VALIDATION_FRACTION))
    embargo = max(0, overlap - 1)
    return {"train": periods[:max(0, train_end - embargo)],
            "validation": periods[train_end:max(train_end, validation_end - embargo)],
            "holdout": periods[validation_end:]}


# ----------------------------------------------------------------------------- per period

def _eligible(period):
    forward = period["forward"]
    return {ticker: row["legs"] for ticker, row in period["rows"].items()
            if row.get("eligible") and forward.get(ticker) is not None}


def sector_residual(forward, sector, minimum_peers=SECTOR_MINIMUM_PEERS):
    """Return minus the equal-weight mean of *other* same-sector names (universe mean when a
    sector has fewer than ``minimum_peers`` others) - ic_harness.sector_residual_returns'
    definition."""
    by_sector = defaultdict(list)
    for ticker, value in forward.items():
        by_sector[sector.get(ticker)].append(value)
    total, count = sum(forward.values()), len(forward)
    output = {}
    for ticker, value in forward.items():
        group = sector.get(ticker)
        peers = by_sector.get(group, []) if group else []
        if group and len(peers) - 1 >= minimum_peers:
            output[ticker] = value - (sum(peers) - value) / (len(peers) - 1)
        elif count > 1:
            output[ticker] = value - (total - value) / (count - 1)
    return output


def _ic(scores, returns):
    tickers = [t for t in scores if scores[t] is not None and returns.get(t) is not None]
    if len(tickers) < MINIMUM_NAMES:
        return None
    return rank_ic([scores[t] for t in tickers], [returns[t] for t in tickers])


def leg_ic_series(periods, leg, *, residual=False, sector=None):
    series = []
    for period in periods:
        rows = _eligible(period)
        returns = period["forward"]
        if residual:
            returns = sector_residual({t: returns[t] for t in rows}, sector or {})
        series.append(_ic({t: legs.get(leg) for t, legs in rows.items()}, returns))
    return series


def common_rows(period, legs):
    """Eligible tickers on which every compared leg resolved."""
    return {t: values for t, values in _eligible(period).items() if all(values.get(leg) is not None for leg in legs)}


def composite_series(periods, weights, legs):
    """Per-period IC of the renormalized composite of ``weights`` on the common sample of
    ``legs`` (the full compared set), so with/without comparisons share tickers."""
    series = []
    for period in periods:
        rows = common_rows(period, legs)
        scores = {t: composite_score(values, weights) for t, values in rows.items()}
        series.append(_ic(scores, period["forward"]))
    return series


# ----------------------------------------------------------------------------- quintiles

def quintile_spread(periods, leg_or_weights, overlap, *, legs=None):
    """Top-minus-bottom quintile forward return on non-overlapping periods, net of
    COST_BPS per side on quintile turnover, plus the mean return of each quintile and whether
    the five are monotone."""
    independent = ls.non_overlapping(periods, overlap)
    spreads_gross, spreads_net, buckets = [], [], [[] for _ in range(5)]
    previous = None
    for period in independent:
        rows = common_rows(period, legs) if legs else _eligible(period)
        if isinstance(leg_or_weights, dict):
            scores = {t: composite_score(values, leg_or_weights) for t, values in rows.items()}
        else:
            scores = {t: values.get(leg_or_weights) for t, values in rows.items()}
        ranked = sorted((t for t in scores if scores[t] is not None), key=lambda t: scores[t])
        if len(ranked) < MINIMUM_NAMES:
            continue
        size = len(ranked) // 5
        quintiles = [ranked[i * size:(i + 1) * size] if i < 4 else ranked[4 * size:] for i in range(5)]
        means = [sum(period["forward"][t] for t in q) / len(q) for q in quintiles]
        for i, value in enumerate(means):
            buckets[i].append(value)
        gross = means[4] - means[0]
        top, bottom = set(quintiles[4]), set(quintiles[0])
        if previous is None:
            turnover = 2.0
        else:
            turnover = (len(top - previous[0]) / len(top)) + (len(bottom - previous[1]) / len(bottom))
        previous = (top, bottom)
        spreads_gross.append(gross)
        spreads_net.append(gross - 2 * COST_BPS / 10000 * turnover)
    if not spreads_net:
        return None
    quintile_means = [round(sum(b) / len(b), 5) for b in buckets]
    steps = [b - a for a, b in zip(quintile_means, quintile_means[1:])]
    return {
        "independent_periods": len(spreads_net),
        "gross_spread": round(sum(spreads_gross) / len(spreads_gross), 5),
        "net_spread": round(sum(spreads_net) / len(spreads_net), 5),
        "net_spread_ci95": ls.block_bootstrap_ci(spreads_net, lambda v: sum(v) / len(v), block=1,
                                                 samples=BOOTSTRAP_SAMPLES),
        "quintile_means": quintile_means,
        "monotone": all(s > 0 for s in steps) or all(s < 0 for s in steps),
    }


# ----------------------------------------------------------------------------- coverage

def coverage(periods, leg):
    """Share of eligible ticker-periods with the leg resolved, and the count of periods
    where at least MINIMUM_NAMES names carry it."""
    present = total = usable = 0
    first = last = None
    for period in periods:
        rows = _eligible(period)
        count = sum(1 for values in rows.values() if values.get(leg) is not None)
        present += count
        total += len(rows)
        if count >= MINIMUM_NAMES:
            usable += 1
            first = first or period["date"]
            last = period["date"]
    return {"ticker_periods": present, "eligible_ticker_periods": total,
            "share": round(present / total, 4) if total else 0.0,
            "usable_periods": usable, "first_date": first, "last_date": last}


def coverage_weighted_shares(weights, coverages):
    """R11-P6: the share of the composite each leg actually carries once missing values are
    renormalized away (nominal weight x coverage, normalized)."""
    raw = {leg: weight * (coverages.get(leg) or {}).get("share", 0.0) for leg, weight in weights.items()}
    total = sum(raw.values())
    return {leg: round(value / total, 4) if total else 0.0 for leg, value in raw.items()}


# ----------------------------------------------------------------------------- regimes

def _sides(dates_labels, periods, series, side_a, side_b):
    a = [v for p, v in zip(periods, series) if dates_labels.get(p["date"]) == side_a]
    b = [v for p, v in zip(periods, series) if dates_labels.get(p["date"]) == side_b]
    return a, b


def regime_delta(periods, full, without, overlap, regimes):
    """Per regime split, the leg's delta interval on each side and the interval on the
    difference between sides."""
    delta = [None if a is None or b is None else a - b for a, b in zip(full, without)]
    output = {}
    for name, (labels, side_a, side_b) in regimes.items():
        a, b = _sides(labels, periods, delta, side_a, side_b)
        a, b = [v for v in a if v is not None], [v for v in b if v is not None]
        block = max(1, overlap)
        output[name] = {
            "a": {"label": side_a, "periods": len(a), "mean_delta": round(sum(a) / len(a), 4) if a else None,
                  "delta_ci": ls.block_bootstrap_ci(a, lambda v: sum(v) / len(v), block=block,
                                                    samples=BOOTSTRAP_SAMPLES) if len(a) >= 3 * block else None},
            "b": {"label": side_b, "periods": len(b), "mean_delta": round(sum(b) / len(b), 4) if b else None,
                  "delta_ci": ls.block_bootstrap_ci(b, lambda v: sum(v) / len(v), block=block,
                                                    samples=BOOTSTRAP_SAMPLES) if len(b) >= 3 * block else None},
            "interaction_ci": (ls.two_sample_block_bootstrap_ci(a, b, block=block, samples=BOOTSTRAP_SAMPLES)
                               if len(a) >= 3 * block and len(b) >= 3 * block else None),
        }
    return output


def regime_ic(periods, series, regimes):
    output = {}
    for name, (labels, side_a, side_b) in regimes.items():
        a, b = _sides(labels, periods, series, side_a, side_b)
        a, b = [v for v in a if v is not None], [v for v in b if v is not None]
        output[name] = {side_a: round(sum(a) / len(a), 4) if a else None,
                        side_b: round(sum(b) / len(b), 4) if b else None}
    return output


# ----------------------------------------------------------------------------- correlations

def leg_correlations(periods, legs, overlap):
    """Mean cross-sectional Spearman correlation per leg pair on non-overlapping periods."""
    sampled = ls.non_overlapping(periods, overlap)
    sums, counts = defaultdict(float), defaultdict(int)
    for period in sampled:
        rows = _eligible(period)
        ranks = {}
        for leg in legs:
            tickers = [t for t, values in rows.items() if values.get(leg) is not None]
            ranks[leg] = dict(zip(tickers, rank([rows[t][leg] for t in tickers])))
        for left, right in combinations(legs, 2):
            shared = [t for t in ranks[left] if t in ranks[right]]
            if len(shared) < MINIMUM_NAMES:
                continue
            value = pearson([ranks[left][t] for t in shared], [ranks[right][t] for t in shared])
            if value is not None:
                sums[(left, right)] += value
                counts[(left, right)] += 1
    return {f"{left}|{right}": round(sums[(left, right)] / counts[(left, right)], 4)
            for left, right in combinations(legs, 2) if counts[(left, right)]}


# ----------------------------------------------------------------------------- screen

def _independent(periods, overlap):
    """Non-overlapping periods among ``periods`` consecutive ones: ceil(periods / overlap),
    the count leg_statistics.non_overlapping returns."""
    return -(-periods // max(1, overlap))


def _mean(values):
    values = [v for v in values if v is not None]
    return round(sum(values) / len(values), 4) if values else None


def _delta_block(train_full, train_without, val_full, val_without, overlap):
    block = max(1, overlap)
    return {
        "train_mean_delta": _mean([a - b for a, b in zip(train_full, train_without) if a is not None and b is not None]),
        "train_delta_ci": ls.paired_block_bootstrap_ci(train_full, train_without, block=block,
                                                       samples=BOOTSTRAP_SAMPLES),
        "validation_mean_delta": _mean([a - b for a, b in zip(val_full, val_without)
                                        if a is not None and b is not None]),
        "validation_delta_ci": ls.paired_block_bootstrap_ci(val_full, val_without, block=block,
                                                            samples=BOOTSTRAP_SAMPLES),
    }


def analyze_screen(periods, *, weights, horizon_sessions, step_sessions, sector, regimes,
                   not_backtestable=None):
    """Every Round 12C statistic for one screen at one horizon. ``weights`` is the
    production weight map; ``not_backtestable`` maps leg -> reason for legs the Step 1 map
    excluded (they get no statistic at all)."""
    not_backtestable = dict(not_backtestable or {})
    overlap = ls.overlap_stride(horizon_sessions, step_sessions)
    periods_per_year = 252 / horizon_sessions
    slices = split(periods, overlap)
    train, validation = slices["train"], slices["validation"]
    sample = train + validation          # the holdout is never read below this line
    candidate_legs = [leg for leg in weights if leg not in not_backtestable]
    coverages = {leg: coverage(sample, leg) for leg in candidate_legs}
    # Legs in the drop-one composite: enough usable periods for at least the verdict floor
    # of independent observations. Thinner legs still get standalone statistics.
    compared = [leg for leg in candidate_legs
                if _independent(coverages[leg]["usable_periods"], overlap) >= leg_verdicts.MINIMUM_INDEPENDENT_PERIODS]
    compared_weights = {leg: weights[leg] for leg in compared}

    eligible_tp = sum(len(_eligible(p)) for p in sample)
    common_tp = sum(len(common_rows(p, compared)) for p in sample) if compared else 0

    full_train = composite_series(train, compared_weights, compared) if compared else []
    full_val = composite_series(validation, compared_weights, compared) if compared else []
    composite_stats = ls.ic_statistics(full_train + full_val, overlap=overlap, periods_per_year=periods_per_year,
                                       samples=BOOTSTRAP_SAMPLES) if compared else None
    composite_quintiles = quintile_spread(sample, compared_weights, overlap, legs=compared) if compared else None

    legs_out = {}
    for leg, weight in weights.items():
        if leg in not_backtestable:
            evidence = {"backtestable": False, "reason": not_backtestable[leg]}
            legs_out[leg] = {"weight": weight, "backtestable": False, "reason": not_backtestable[leg],
                             "verdict": leg_verdicts.classify(evidence)}
            continue
        raw = leg_ic_series(sample, leg)
        resid = leg_ic_series(sample, leg, residual=True, sector=sector)
        raw_stats = ls.ic_statistics(raw, overlap=overlap, periods_per_year=periods_per_year,
                                     samples=BOOTSTRAP_SAMPLES)
        resid_stats = ls.ic_statistics(resid, overlap=overlap, periods_per_year=periods_per_year,
                                       samples=BOOTSTRAP_SAMPLES)
        row = {"weight": weight, "backtestable": True, "coverage": coverages[leg],
               "in_common_composite": leg in compared,
               "standalone": {"raw": raw_stats, "sector_residual": resid_stats,
                              "train_mean_ic": _mean(raw[:len(train)]),
                              "validation_mean_ic": _mean(raw[len(train):]),
                              "regime_mean_ic": regime_ic(sample, raw, regimes)},
               "quintiles": quintile_spread(sample, leg, overlap)}
        evidence = {"backtestable": True, "independent_periods": raw_stats["independent_periods"],
                    "standalone_ic_ci": raw_stats["mean_ic_ci95"], "standalone_nw_t": raw_stats["newey_west_t"]}
        if leg in compared and len(compared) > 1:
            remaining = {name: w for name, w in compared_weights.items() if name != leg}
            without_train = composite_series(train, remaining, compared)
            without_val = composite_series(validation, remaining, compared)
            delta = _delta_block(full_train, without_train, full_val, without_val, overlap)
            delta["regimes"] = regime_delta(sample, full_train + full_val, without_train + without_val,
                                            overlap, regimes)
            all_delta = [None if a is None or b is None else a - b
                         for a, b in zip(full_train + full_val, without_train + without_val)]
            delta["newey_west_t"] = ls.newey_west_t([v for v in all_delta if v is not None], overlap=overlap)
            row["drop_one"] = delta
            evidence.update({"train_delta_ci": delta["train_delta_ci"],
                             "validation_delta_ci": delta["validation_delta_ci"],
                             "regimes": delta["regimes"]})
        else:
            row["drop_one"] = None
            if leg not in compared:
                evidence["independent_periods"] = min(evidence["independent_periods"],
                                                      _independent(coverages[leg]["usable_periods"], overlap))
        row["verdict"] = leg_verdicts.classify(evidence)
        row["regime_dependent_label"] = bool(leg_verdicts.regime_dependent_splits(evidence.get("regimes")))
        legs_out[leg] = row

    correlations = leg_correlations(sample, compared, overlap) if len(compared) > 1 else {}
    pair_drops = {}
    for key, value in correlations.items():
        left, right = key.split("|")
        if abs(value) < CORRELATED_PAIR or len(compared) <= 2:
            continue
        remaining = {name: w for name, w in compared_weights.items() if name not in (left, right)}
        pair_drops[key] = {"correlation": value,
                           **_delta_block(full_train, composite_series(train, remaining, compared),
                                          full_val, composite_series(validation, remaining, compared), overlap)}

    return {
        "horizon_sessions": horizon_sessions, "step_sessions": step_sessions, "overlap": overlap,
        "periods": {"train": len(train), "validation": len(validation), "holdout_untouched": len(slices["holdout"]),
                    "train_dates": [train[0]["date"], train[-1]["date"]] if train else None,
                    "validation_dates": [validation[0]["date"], validation[-1]["date"]] if validation else None},
        "compared_legs": compared,
        "compared_weight_share": round(sum(compared_weights.values()) / sum(weights.values()), 4),
        "common_sample": {"eligible_ticker_periods": eligible_tp, "common_ticker_periods": common_tp,
                          "dropped_ticker_periods": eligible_tp - common_tp},
        "coverage_weighted_share": coverage_weighted_shares(weights, coverages),
        "composite": {"ic": composite_stats, "quintiles": composite_quintiles},
        "legs": legs_out,
        "correlations": correlations,
        "pair_drops": pair_drops,
    }


def attach_q_values(screens):
    """BH q-values across every backtested leg of every screen (one family)."""
    keys, pvalues = [], []
    for screen_key, report in screens.items():
        for leg, row in report["legs"].items():
            if row.get("backtestable"):
                keys.append((screen_key, leg))
                pvalues.append(row["standalone"]["raw"]["p_value"])
    for (screen_key, leg), q in zip(keys, ls.benjamini_hochberg(pvalues)):
        screens[screen_key]["legs"][leg]["standalone"]["raw"]["bh_q_value"] = q
    return screens
