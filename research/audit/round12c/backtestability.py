"""Round 12C Step 1: which legs can be rebuilt point-in-time offline, over what dates, and
with how much coverage. Reads availability only (which legs resolved, which names have a
forward window); no IC or return statistic is computed here.

    python research/audit/round12c/backtestability.py
"""

import json
import os
import statistics
import sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import screens as sp  # noqa: E402
import leg_backtest as lb  # noqa: E402
import leg_statistics as ls  # noqa: E402
import leg_verdicts as lv  # noqa: E402

OUTPUT = os.path.join(sp.HERE, "backtestability.json")


def _per_period(periods, leg):
    counts, by_year = [], defaultdict(lambda: [0, 0])
    for period in periods:
        rows = lb._eligible(period)
        present = sum(1 for values in rows.values() if values.get(leg) is not None)
        counts.append(present)
        by_year[period["date"][:4]][0] += present
        by_year[period["date"][:4]][1] += len(rows)
    return {"min_names": min(counts) if counts else 0,
            "median_names": statistics.median(counts) if counts else 0,
            "max_names": max(counts) if counts else 0,
            "share_by_year": {year: round(p / t, 3) if t else 0.0 for year, (p, t) in sorted(by_year.items())}}


def screen_map(spec):
    key, label, weights, horizon, step, source, _live = spec
    periods, _sector = sp.load(spec)
    overlap = ls.overlap_stride(horizon, step)
    sample = lb.split(periods, overlap)
    verdict_sample = sample["train"] + sample["validation"]
    legs = {}
    for leg, weight in weights.items():
        klass, note = sp.class_of(key, leg)
        entry = {"weight": round(weight, 4), "class": klass, "note": note}
        if klass != sp.NOT:
            full = lb.coverage(periods, leg)
            verdict_cov = lb.coverage(verdict_sample, leg)
            # Same count leg_statistics.non_overlapping gives: every overlap-th usable period.
            independent = -(-verdict_cov["usable_periods"] // overlap)
            entry.update({
                "first_date": full["first_date"], "last_date": full["last_date"],
                "ticker_periods": full["ticker_periods"], "eligible_ticker_periods": full["eligible_ticker_periods"],
                "coverage_share": full["share"], "usable_periods": full["usable_periods"],
                "independent_usable_periods_train_validation": independent,
                "per_period": _per_period(periods, leg),
                "under_usable_period_floor": independent < lv.MINIMUM_INDEPENDENT_PERIODS,
            })
            if full["ticker_periods"] == 0:
                entry.update({"class": sp.NOT, "note": "reconstruction resolved this leg on no ticker-period: " + note})
        legs[leg] = entry
    return {"label": label, "horizon_sessions": horizon, "step_sessions": step, "overlap": overlap,
            "source": source, "periods": len(periods),
            "first_period": periods[0]["date"] if periods else None,
            "last_period": periods[-1]["date"] if periods else None,
            "slices": {name: len(rows) for name, rows in sample.items()},
            "legs": legs}


def main():
    screens = {spec[0]: screen_map(spec) for spec in sp.SCREENS}
    screens["options"] = {
        "label": "Options", "source": None,
        "legs": {f"{mechanism}.{leg}": {"class": sp.NOT, "note": sp.NO_CHAINS}
                 for mechanism, legs in sp.OPTIONS_LEGS.items() for leg in legs}}
    totals = defaultdict(int)
    for report in screens.values():
        for entry in report["legs"].values():
            totals[entry["class"]] += 1
    payload = {
        "round": "12C", "step": 1,
        "written_before_statistics": True,
        "usable_period_rule": f"a period is usable for a leg when at least {lb.MINIMUM_NAMES} eligible names carry "
                              f"it and have a forward return; a leg is under the floor when its usable periods in "
                              f"train + validation give fewer than {lv.MINIMUM_INDEPENDENT_PERIODS} independent "
                              f"(non-overlapping) periods",
        "point_in_time_rules": [
            "prices and volumes sliced to the as-of session (pipeline/leg_reconstruction.py)",
            "cached statements are current-as-reported and never passed to a historical row",
            "EDGAR legs read the PIT store with filed <= as-of",
            "estimate store is empty for history (collects forward only)",
            "today's sector and peer-group classification applied backward (disclosed approximation)",
            "universe is today's cache walked backward: survivorship bias; market-cap gate disabled",
            "missing values stay missing: nothing is forward-filled or imputed",
        ],
        "leg_counts_by_class": dict(totals),
        "screens": screens,
    }
    with open(OUTPUT, "w") as handle:
        json.dump(payload, handle, indent=1, sort_keys=False)
        handle.write("\n")
    print(json.dumps(dict(totals)))
    for key, report in screens.items():
        flags = [leg for leg, e in report["legs"].items() if e.get("under_usable_period_floor")]
        print(key, report.get("periods"), "under floor:", flags)


if __name__ == "__main__":
    main()
