"""Frozen Round 12C leg-verdict rule. Prose version: research/audit/round12c/verdict_rule.md.

Written and committed before any Round 12C statistic was computed. Changing a threshold here
after results exist is a new trial, not a correction: record it in experiment_registry.

A verdict reads only train and validation statistics. The holdout slice is never an input.

Inputs per leg (``LegEvidence``-shaped dict):

  backtestable           bool; False -> NOT_BACKTESTABLE, no statistic is consulted
  reason                 why it is not backtestable (copied through)
  independent_periods    non-overlapping periods across train + validation
  train_delta_ci         95% paired block-bootstrap CI on mean(IC_full - IC_without_leg), train
  validation_delta_ci    same, validation
  standalone_ic_ci       95% block-bootstrap CI on the leg's own mean rank IC (train + validation)
  standalone_nw_t        Newey-West t on the leg's own IC series (train + validation)
  regimes                {split_name: {"a": {"delta_ci": [lo, hi]}, "b": {...},
                                       "interaction_ci": [lo, hi]}}
                         interaction_ci = CI on (mean delta in a) - (mean delta in b)

Sign convention: delta = composite IC with the leg minus composite IC without it, so a
positive delta means the leg adds predictive power.
"""

from __future__ import annotations

import leg_statistics

FROZEN_AT = "2026-12-07"
TOTAL_LEG_TESTS = 80          # family size for Bonferroni (every weighted leg on every screen)
FAMILY_ALPHA = 0.05
MINIMUM_INDEPENDENT_PERIODS = 24   # below this a leg is INCONCLUSIVE whatever its intervals say
LIVE_MINIMUM_EFFECTIVE_PERIODS = 24

HELPS, HURTS, INCONCLUSIVE = "HELPS", "HURTS", "INCONCLUSIVE"
REGIME_DEPENDENT, NOT_BACKTESTABLE = "REGIME_DEPENDENT", "NOT_BACKTESTABLE"
VERDICTS = (HELPS, HURTS, INCONCLUSIVE, REGIME_DEPENDENT, NOT_BACKTESTABLE)


def bonferroni_floor(tests=TOTAL_LEG_TESTS):
    return leg_statistics.bonferroni_t_floor(tests, FAMILY_ALPHA)


def _above(ci):
    return bool(ci) and ci[0] is not None and ci[0] > 0


def _below(ci):
    return bool(ci) and ci[1] is not None and ci[1] < 0


def _helps_in(slice_):
    return _above((slice_ or {}).get("delta_ci"))


def regime_dependent_splits(regimes):
    """Splits where the leg's delta is entirely above zero in exactly one side and the
    interaction (difference between sides) interval excludes zero."""
    hits = []
    for name, split in (regimes or {}).items():
        a, b = _helps_in(split.get("a")), _helps_in(split.get("b"))
        interaction = split.get("interaction_ci")
        if a != b and (_above(interaction) or _below(interaction)):
            hits.append(name)
    return sorted(hits)


def classify(evidence, tests=TOTAL_LEG_TESTS):
    """Return {"verdict", "why"} for one leg. Default is INCONCLUSIVE."""
    if not evidence.get("backtestable"):
        return {"verdict": NOT_BACKTESTABLE, "why": evidence.get("reason") or "not reconstructable point-in-time"}
    periods = evidence.get("independent_periods") or 0
    if periods < MINIMUM_INDEPENDENT_PERIODS:
        return {"verdict": INCONCLUSIVE,
                "why": f"{periods} independent periods, below the floor of {MINIMUM_INDEPENDENT_PERIODS}"}
    train, validation = evidence.get("train_delta_ci"), evidence.get("validation_delta_ci")
    if not train or not validation:
        return {"verdict": INCONCLUSIVE, "why": "drop-one interval missing in train or validation"}
    regime_hits = regime_dependent_splits(evidence.get("regimes"))
    if regime_hits:
        return {"verdict": REGIME_DEPENDENT,
                "why": "helps in one regime only, interaction significant: " + ", ".join(regime_hits)}
    standalone = evidence.get("standalone_ic_ci")
    if _below(train) and _below(validation):
        if _above(standalone):
            return {"verdict": INCONCLUSIVE,
                    "why": "drop-one delta below zero in both slices, but standalone IC is significantly "
                           "positive (redundant, not harmful)"}
        return {"verdict": HURTS, "why": "drop-one delta CI below zero in train and validation"}
    if _above(train) and _above(validation):
        t_stat, floor = evidence.get("standalone_nw_t"), bonferroni_floor(tests)
        if t_stat is not None and t_stat > floor:
            return {"verdict": HELPS,
                    "why": f"drop-one delta CI above zero in both slices; standalone NW t {t_stat:.2f} > {floor:.2f}"}
        return {"verdict": INCONCLUSIVE,
                "why": f"delta above zero in both slices but standalone NW t below Bonferroni floor {floor:.2f}"}
    if (_above(train) and _below(validation)) or (_below(train) and _above(validation)):
        return {"verdict": INCONCLUSIVE, "why": "sign disagreement between train and validation"}
    return {"verdict": INCONCLUSIVE, "why": "drop-one interval includes zero in at least one slice"}


def live_label(delta_ci, effective_periods):
    """Interval label for live attribution, replacing the point-estimate wording. Never
    reads HURTS or HELPS below LIVE_MINIMUM_EFFECTIVE_PERIODS effective periods."""
    if effective_periods is None or effective_periods < LIVE_MINIMUM_EFFECTIVE_PERIODS:
        shown = 0 if effective_periods is None else int(effective_periods)
        return {"status": "insufficient", "label": f"Too few periods ({shown} of {LIVE_MINIMUM_EFFECTIVE_PERIODS})"}
    if _below(delta_ci):
        return {"status": "hurts", "label": "Hurts (interval below 0)"}
    if _above(delta_ci):
        return {"status": "helps", "label": "Helps (interval above 0)"}
    return {"status": "inconclusive", "label": "Inconclusive (interval spans 0)"}


def agreement(backtest_verdict, live):
    """Compare a backtest verdict with the live label's status."""
    status = (live or {}).get("status")
    if backtest_verdict == NOT_BACKTESTABLE:
        return "not_backtestable"
    if backtest_verdict in (HELPS, HURTS) and status in ("helps", "hurts"):
        return "agree" if backtest_verdict.lower() == status else "disagree"
    return "no_verdict"


def screen_summary(verdicts):
    """"k of n legs have a backtest verdict; h hurt, e help, i inconclusive." Regime-dependent
    legs count as having a verdict and are named separately."""
    n = len(verdicts)
    counts = {name: sum(1 for v in verdicts if v == name) for name in VERDICTS}
    k = n - counts[NOT_BACKTESTABLE]
    text = (f"{k} of {n} legs have a backtest verdict; {counts[HURTS]} hurt, {counts[HELPS]} help, "
            f"{counts[INCONCLUSIVE]} inconclusive")
    if counts[REGIME_DEPENDENT]:
        text += f", {counts[REGIME_DEPENDENT]} regime-dependent"
    return {"text": text + ".", "counts": counts, "with_verdict": k, "legs": n}
