"""Champion-versus-challenger rank IC for the screen composites whose per-metric attribution
flagged legs as hurting the blend.

The per-metric attribution tables (``composite_attribution.py``, fed by ``swing_ic.py``,
``momentum_ic.py``, ``earnings_timeliness_ic.py`` and ``growth_ic.py``) say which legs a
composite would predict better without. They do not test that claim. The legs were flagged by
looking at the same periods the claim is about, so removing them is a selection - and a
selection graded on its own selection sample always looks good. This module turns each flag
into a frozen challenger and grades it the way a promotion decision needs:

  * **Frozen definitions.** ``pipeline/config/screen_challengers.json`` names, per challenger,
    the screen and the legs removed. The remaining weights are renormalized, the exact
    construction ``evaluation.drop_one_leg_delta_ic`` used to raise the flag. Nothing here
    re-picks legs from a newer attribution reading: a newer flag is a new challenger.
  * **Same data, same names, same days.** Both champion and challenger are recomputed from the
    leg values each screen's point-in-time store already recorded that day, through the same
    ``evaluation.composite_score``, over the same tickers. No new recorder and no network.
  * **Selection sample versus prospective.** Periods starting before ``frozen_at`` are the
    sample the legs were chosen on and are reported only as context. Periods starting on or
    after ``frozen_at`` are the out-of-sample test.
  * **Independent windows only.** Snapshots are daily and horizons are 14-30 days, so
    consecutive periods overlap and share most of their forward return. Every verdict reads a
    non-overlapping subset (each window starts on or after the previous one's end), so a month
    of daily snapshots counts as about one observation, not twenty.

A verdict is information, never an action. ``challenger_leads`` means the paired difference
cleared ``promotion_t_stat`` on enough independent prospective windows; changing a screen's
production weights is still a manual edit plus a decision recorded in
``pipeline/experiment_registry.py``.

    python pipeline/validation/screen_challengers.py
"""

import os
import sys
from datetime import datetime, timezone

PIPELINE_DIR = os.path.dirname(os.path.dirname(__file__))
if PIPELINE_DIR not in sys.path:
    sys.path.insert(0, PIPELINE_DIR)
VALIDATION_DIR = os.path.dirname(__file__)
if VALIDATION_DIR not in sys.path:
    sys.path.insert(0, VALIDATION_DIR)

from common import LOG, load_json, save_json  # noqa: E402
from composite_attribution import periods_from_snapshots  # noqa: E402
from evaluation import composite_score, drop_one_leg_delta_ic, ic_summary, rank_ic  # noqa: E402
import earnings_timeliness_pit_store  # noqa: E402
import growth_pit_store  # noqa: E402
import momentum_pit_store  # noqa: E402
import swing_pit_store  # noqa: E402
from growth_ic import BREAKOUT_WEIGHTS, _component_snapshots, breakout_components  # noqa: E402
from research_screens_v2 import MOMENTUM_WEIGHTS, TACTICAL_WEIGHTS  # noqa: E402
from swing_signals import SWING_WEIGHTS  # noqa: E402

SETTINGS = load_json("settings.json", from_config=True) or {}
VALIDATION = SETTINGS.get("validation", {})
HORIZONS_DAYS = VALIDATION.get("horizons_days", {})
PUBLIC_NAME = "validation/screen_challengers.json"
CONFIG_NAME = "screen_challengers.json"


def _snapshots(store):
    return [{"date": date, "rows": store.load_snapshot(date)} for date in store.snapshot_dates()]


def _breakout_snapshots():
    return _component_snapshots(_snapshots(growth_pit_store), breakout_components)


# Each screen: where its point-in-time leg values live, its production weights (imported from
# the module that builds the screen, so a weight change there is picked up here rather than
# silently diverging), and the horizon its own *_ic.py report already grades at.
SCREENS = {
    "swing": {
        "label": "Swing screen",
        "source_report": "validation/swing_metrics.json",
        "weights": SWING_WEIGHTS,
        "horizon_days": VALIDATION.get("swing_horizon_days", 14),
        "snapshots": lambda: _snapshots(swing_pit_store),
    },
    "momentum": {
        "label": "Momentum screen",
        "source_report": "validation/momentum_metrics.json",
        "weights": MOMENTUM_WEIGHTS,
        "horizon_days": HORIZONS_DAYS.get("1M", 30),
        "snapshots": lambda: _snapshots(momentum_pit_store),
    },
    "earnings_timeliness": {
        "label": "Earnings-timeliness screen",
        "source_report": "validation/earnings_timeliness_metrics.json",
        "weights": TACTICAL_WEIGHTS,
        "horizon_days": HORIZONS_DAYS.get("1M", 30),
        "snapshots": lambda: _snapshots(earnings_timeliness_pit_store),
    },
    "breakout_in_progress": {
        "label": "Breakout-in-progress screen",
        "source_report": "validation/growth_metrics.json",
        "weights": BREAKOUT_WEIGHTS,
        "horizon_days": HORIZONS_DAYS.get(VALIDATION.get("growth_breakout_horizon_days_key", "1M"), 30),
        "snapshots": _breakout_snapshots,
    },
}


def load_config(config=None):
    config = config if config is not None else load_json(CONFIG_NAME, from_config=True)
    if not config:
        raise ValueError(f"pipeline/config/{CONFIG_NAME} is missing or empty")
    return config


def challenger_weights(weights, removed_legs):
    """The screen's weights with ``removed_legs`` dropped. Renormalization happens inside
    ``evaluation.composite_score``, exactly as it does for the drop-one test that raised the
    flag, so a challenger is scored the same way its own evidence was measured."""
    unknown = set(removed_legs) - set(weights)
    if unknown:
        raise ValueError(f"removed legs not in the screen's weights: {sorted(unknown)}")
    remaining = {leg: weight for leg, weight in weights.items() if leg not in removed_legs}
    if not remaining:
        raise ValueError("a challenger must keep at least one leg")
    return remaining


def paired_period_ics(periods, champion_weights, challenger_weights_):
    """Per period: champion and challenger rank IC over the *same* tickers - those both
    composites can score - so the difference measures the weighting, not a change in which
    names happened to be graded."""
    output = []
    for period in periods:
        leg_scores = period.get("leg_scores") or {}
        forwards = period.get("forward_returns") or {}
        champion_scores, challenger_scores, returns = [], [], []
        for ticker, forward in forwards.items():
            legs = leg_scores.get(ticker) or {}
            champion = composite_score(legs, champion_weights)
            challenger = composite_score(legs, challenger_weights_)
            if champion is None or challenger is None or forward is None:
                continue
            champion_scores.append(champion)
            challenger_scores.append(challenger)
            returns.append(forward)
        champion_ic = rank_ic(champion_scores, returns)
        challenger_ic = rank_ic(challenger_scores, returns)
        if champion_ic is None or challenger_ic is None:
            continue
        output.append({"start_date": period["start_date"], "end_date": period["end_date"],
                       "sample_size": len(returns), "champion_ic": round(champion_ic, 4),
                       "challenger_ic": round(challenger_ic, 4),
                       "difference": round(challenger_ic - champion_ic, 4)})
    return output


def independent_windows(paired):
    """Greedy non-overlapping subset: each kept window starts on or after the previous kept
    window's end date. Overlapping 30-day periods started a day apart share ~29 days of
    forward return; counting them separately manufactures a t-statistic."""
    kept, last_end = [], None
    for period in sorted(paired, key=lambda item: item["start_date"]):
        if last_end is None or period["start_date"] >= last_end:
            kept.append(period)
            last_end = period["end_date"]
    return kept


def _summary(values):
    summary = ic_summary(values)
    return {key: summary.get(key) for key in ("periods", "mean_ic", "ic_std", "t_stat", "hit_rate")}


def compare(paired):
    """Champion, challenger and paired-difference statistics on all periods (descriptive,
    overlapping) and on independent windows (what any verdict reads)."""
    windows = independent_windows(paired)
    return {
        "overlapping_periods": len(paired),
        "independent_windows": len(windows),
        "champion": _summary([row["champion_ic"] for row in windows]),
        "challenger": _summary([row["challenger_ic"] for row in windows]),
        "difference": _summary([row["difference"] for row in windows]),
        "overlapping_mean_difference": (round(sum(row["difference"] for row in paired) / len(paired), 4)
                                        if paired else None),
        "windows": windows,
    }


def verdict(prospective, *, minimum_windows, promotion_t_stat):
    windows = prospective["independent_windows"]
    if windows < minimum_windows:
        return {"status": "accumulating",
                "message": f"{windows} of {minimum_windows} independent prospective windows"}
    t_stat = prospective["difference"]["t_stat"]
    mean = prospective["difference"]["mean_ic"]
    if t_stat is not None and mean is not None and mean > 0 and t_stat >= promotion_t_stat:
        return {"status": "challenger_leads",
                "message": f"challenger beats champion by {mean:+.4f} IC per window, t={t_stat:.2f}"}
    if t_stat is not None and mean is not None and mean < 0 and t_stat <= -promotion_t_stat:
        return {"status": "champion_leads",
                "message": f"champion beats challenger by {-mean:.4f} IC per window, t={t_stat:.2f}"}
    return {"status": "no_significant_difference",
            "message": (f"mean difference {mean:+.4f}, t={t_stat:.2f}; below the |t| >= "
                        f"{promotion_t_stat:g} bar" if mean is not None and t_stat is not None
                        else "difference not estimable")}


def evaluate_challenger(challenger, spec, periods, *, frozen_at, minimum_windows, promotion_t_stat):
    weights = dict(spec["weights"])
    variant = challenger_weights(weights, challenger["removed_legs"])
    paired = paired_period_ics(periods, weights, variant)
    selection = compare([row for row in paired if row["start_date"] < frozen_at])
    prospective = compare([row for row in paired if row["start_date"] >= frozen_at])
    total = sum(variant.values())
    return {
        "id": challenger["id"],
        "removed_legs": list(challenger["removed_legs"]),
        "weights": {leg: round(weight / total, 4) for leg, weight in variant.items()},
        "evidence_at_freeze": challenger.get("evidence_at_freeze"),
        "selection_sample": selection,
        "prospective": prospective,
        "verdict": verdict(prospective, minimum_windows=minimum_windows, promotion_t_stat=promotion_t_stat),
    }


def current_flags(periods, weights):
    """Which legs the drop-one test flags today, over every recorded period. Context only:
    if this drifts away from a challenger's frozen removed_legs, that is a reason to declare a
    new challenger, never to edit the frozen one."""
    if not periods:
        return []
    legs = drop_one_leg_delta_ic(periods, dict(weights))["legs"]
    return sorted(leg for leg, row in legs.items() if row.get("hurts_composite"))


def build_report(config=None, screens=None, snapshots_by_screen=None):
    config = load_config(config)
    screens = screens or SCREENS
    frozen_at = config["frozen_at"]
    minimum_windows = config.get("minimum_independent_windows", 6)
    promotion_t_stat = config.get("promotion_t_stat", 3.0)

    by_screen = {}
    for challenger in config["challengers"]:
        by_screen.setdefault(challenger["screen"], []).append(challenger)
    unknown = set(by_screen) - set(screens)
    if unknown:
        raise ValueError(f"challengers reference unknown screens: {sorted(unknown)}")

    output = {}
    for screen_id, challengers in by_screen.items():
        spec = screens[screen_id]
        snapshots = (snapshots_by_screen or {}).get(screen_id)
        if snapshots is None:
            snapshots = spec["snapshots"]()
        periods = periods_from_snapshots(snapshots, list(spec["weights"]), spec["horizon_days"])
        flagged_now = current_flags(periods, spec["weights"])
        evaluated = []
        for challenger in challengers:
            row = evaluate_challenger(challenger, spec, periods, frozen_at=frozen_at,
                                      minimum_windows=minimum_windows, promotion_t_stat=promotion_t_stat)
            row["flags_changed_since_freeze"] = (challenger["id"].endswith("_drop_all_flagged")
                                                 and sorted(challenger["removed_legs"]) != flagged_now)
            evaluated.append(row)
        output[screen_id] = {
            "label": spec.get("label", screen_id),
            "source_report": spec.get("source_report"),
            "horizon_days": spec["horizon_days"],
            "snapshot_dates_recorded": len(snapshots),
            "champion_weights": dict(spec["weights"]),
            "currently_flagged_legs": flagged_now,
            "challengers": evaluated,
        }

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "data_integrity": "prospective_point_in_time",
        "frozen_at": frozen_at,
        "minimum_independent_windows": minimum_windows,
        "promotion_t_stat": promotion_t_stat,
        "method": ("Challenger = the screen's composite with the frozen removed_legs dropped and "
                   "the rest renormalized. Both composites are recomputed from the same recorded "
                   "leg values over the same tickers. Periods starting before frozen_at are the "
                   "sample the legs were chosen on (context only); verdicts read non-overlapping "
                   "windows starting on or after frozen_at. No verdict changes production weights."),
        "screens": output,
    }


def write_report(report=None):
    report = report or build_report()
    save_json(PUBLIC_NAME, report)
    return report


def main(argv=None):
    report = write_report()
    for screen_id, screen in report["screens"].items():
        for row in screen["challengers"]:
            selection = row["selection_sample"]["difference"]["mean_ic"]
            print(f"screen_challengers: {row['id']}: selection-sample diff "
                  f"{selection if selection is not None else '–'} over "
                  f"{row['selection_sample']['independent_windows']} independent window(s); "
                  f"prospective {row['verdict']['status']} ({row['verdict']['message']})")
    LOG.info(f"screen_challengers: graded {sum(len(s['challengers']) for s in report['screens'].values())} "
             f"challenger(s) frozen at {report['frozen_at']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
