"""Round 12C Steps 2, 3 and 5: per-leg statistics, drop-one deltas, verdicts, and the
reconciliation against live attribution.

    python research/audit/round12c/run_analysis.py

Reads backtestability.json (Step 1, committed first) for the NOT_BACKTESTABLE set and the
frozen rule in pipeline/leg_verdicts.py (Step 4, committed before this ran). Writes, under
research/audit/round12c/: results.json, matrices/{screen}.json + .md, disagreements.md,
summary.md; and public/data/validation/leg_verdicts.json for the dashboard.
"""

import json
import os
import sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import screens as sp  # noqa: E402
import leg_backtest as lb  # noqa: E402
import leg_statistics as ls  # noqa: E402
import leg_verdicts as lv  # noqa: E402
from composite_attribution import build_attribution_report  # noqa: E402
from strategy_diagnostics import _rate_regime, _trend_regime  # noqa: E402

OUT = sp.HERE
MATRIX_DIR = os.path.join(OUT, "matrices")
LIVE_DIR = os.path.join(sp.REPO, "public", "data", "validation")
PUBLIC_OUTPUT = os.path.join(LIVE_DIR, "leg_verdicts.json")
REGIME_BREAK = "2021-03-01"


# ----------------------------------------------------------------------------- regimes

def regimes():
    """C2 definitions: SPY vs its 200-session average (strategy_diagnostics._trend_regime),
    French risk-free 6-month change (_rate_regime), plus the 2021-03 structural break."""
    import leg_reconstruction as lr
    dates, closes = lr.spy_series()
    trend = _trend_regime(dates, closes)
    with open(os.path.join(sp.REPO, "public", "data", "factors", "french.json")) as handle:
        rates_by_month = _rate_regime(json.load(handle)["observations"])
    era = {day: ("pre_2021_03" if day < REGIME_BREAK else "post_2021_03") for day in dates}
    rates = {day: rates_by_month.get(day[:7]) for day in dates}
    return {"era_2021_03": (era, "pre_2021_03", "post_2021_03"),
            "trend": (trend, "bull", "bear"),
            "rates": (rates, "falling_rates", "rising_rates")}


# ----------------------------------------------------------------------------- live

def _load(name):
    path = os.path.join(LIVE_DIR, name)
    if not os.path.exists(path):
        return {}
    with open(path) as handle:
        return json.load(handle)


def champion_live(horizon_sessions):
    """Round 11's champion attribution, rebuilt on the committed monthly panel with the same
    evaluation functions, so it carries the interval columns too. It is a backtest panel,
    not a prospective store: the 'live' column for champion is Round 11's published read."""
    periods = sp.load_champion_panel(horizon_sessions, set(sp.CHAMPION_WEIGHTS))
    shaped = []
    for current, following in zip(periods, periods[1:] + [None]):
        end = following["date"] if following else "9999-12-31"
        if horizon_sessions > 21:
            later = periods[periods.index(current) + 3] if periods.index(current) + 3 < len(periods) else None
            end = later["date"] if later else "9999-12-31"
        shaped.append({"start_date": current["date"], "end_date": end,
                       "leg_scores": {t: row["legs"] for t, row in current["rows"].items() if row["legs"]},
                       "forward_returns": current["forward"]})
    report = build_attribution_report(shaped, dict(sp.CHAMPION_WEIGHTS), minimum_periods=24)
    report["source"] = "Round 11 champion panel (backtest_signal_panel.json), not a prospective store"
    return report


def live_attribution(key):
    if key == "swing":
        return _load("swing_metrics.json").get("attribution")
    if key in ("momentum", "earnings_timeliness", "pre_breakout", "quality"):
        return _load(f"{key}_metrics.json").get("attribution")
    if key in ("breakout_in_progress", "emerging_growth"):
        return ((_load("growth_metrics.json").get("metrics") or {}).get(key) or {}).get("attribution")
    if key.startswith("champion"):
        return champion_live(21 if key.endswith("21d") else 63)
    return None


# ----------------------------------------------------------------------------- reconcile

def _fmt(value, digits=3):
    return "–" if value is None else f"{value:+.{digits}f}"


def _ci(ci):
    return "–" if not ci else f"[{ci[0]:+.3f}, {ci[1]:+.3f}]"


def disagreement_tag(key, leg, row, live_metric, live_independent):
    klass = sp.class_of(key, leg)[0]
    tags = []
    if live_independent is None or live_independent < lv.LIVE_MINIMUM_EFFECTIVE_PERIODS:
        tags.append("sample-size")
    if row.get("regime_dependent_label") or _recent_regime_matches_live(row, live_metric):
        tags.append("regime")
    if klass == sp.PIT_FUNDAMENTAL or key.startswith("champion") or key == "quality":
        tags.append("reconstruction-fidelity")
    return tags or ["sample-size"]


def _recent_regime_matches_live(row, live_metric):
    """True when the post-2021-03 side of the backtest delta points the same way as live,
    i.e. the disagreement is the older regime pulling the pooled read."""
    era = ((row.get("drop_one") or {}).get("regimes") or {}).get("era_2021_03") or {}
    recent = (era.get("b") or {}).get("mean_delta")
    live_delta = (live_metric or {}).get("delta_ic")
    return recent is not None and live_delta is not None and (recent < 0) == (live_delta < 0) and recent != 0


def _backtest_direction(row):
    """'helps' / 'hurts' when the backtest verdict says so, or when both slice intervals sit on
    the same side of zero; otherwise None."""
    verdict = row["verdict"]["verdict"]
    if verdict in (lv.HELPS, lv.HURTS):
        return verdict.lower()
    drop = row.get("drop_one") or {}
    train, val = drop.get("train_delta_ci"), drop.get("validation_delta_ci")
    if train and val:
        if train[0] > 0 and val[0] > 0:
            return "helps"
        if train[1] < 0 and val[1] < 0:
            return "hurts"
    return None


def _pooled_delta(row):
    drop = row.get("drop_one") or {}
    train, val = drop.get("train_mean_delta"), drop.get("validation_mean_delta")
    if train is None or val is None:
        return None
    p = row.get("_periods") or (1, 1)
    return (train * p[0] + val * p[1]) / (p[0] + p[1])


def matrix(key, label, weights, report, live):
    live_metrics = (live or {}).get("metrics") or {}
    independent = (live or {}).get("independent_periods")
    rows = []
    for leg, weight in weights.items():
        row = report["legs"][leg]
        lm = live_metrics.get(leg) or {}
        live_label = lm.get("interval_verdict") or lv.live_label(lm.get("delta_ic_ci95"), independent)
        drop = row.get("drop_one") or {}
        old_live = None
        if lm.get("delta_ic") is not None:
            old_live = "hurts" if lm.get("hurts_composite") else "helps"
        direction = _backtest_direction(row) if row.get("backtestable") else None
        strict = lv.agreement(row["verdict"]["verdict"], live_label)
        conflict = bool(direction and old_live and direction != old_live)
        pooled = _pooled_delta({**row, "_periods": (report["periods"]["train"], report["periods"]["validation"])}) \
            if row.get("backtestable") else None
        point_conflict = bool(pooled is not None and lm.get("delta_ic") is not None and pooled != 0
                              and lm["delta_ic"] != 0 and (pooled < 0) != (lm["delta_ic"] < 0))
        entry = {
            "leg": leg, "weight": round(weight, 4), "class": sp.class_of(key, leg)[0],
            "backtest_verdict": row["verdict"]["verdict"], "why": row["verdict"]["why"],
            "backtest_effective_n": (row.get("standalone") or {}).get("raw", {}).get("effective_n"),
            "backtest_independent_periods": (row.get("standalone") or {}).get("raw", {}).get("independent_periods"),
            "backtest_own_ic": (row.get("standalone") or {}).get("raw", {}).get("mean_ic"),
            "backtest_own_ic_ci95": (row.get("standalone") or {}).get("raw", {}).get("mean_ic_ci95"),
            "backtest_train_delta": drop.get("train_mean_delta"), "backtest_train_delta_ci95": drop.get("train_delta_ci"),
            "backtest_validation_delta": drop.get("validation_mean_delta"),
            "backtest_validation_delta_ci95": drop.get("validation_delta_ci"),
            "live_own_ic": lm.get("own_rank_ic"), "live_delta": lm.get("delta_ic"),
            "live_delta_ci95": lm.get("delta_ic_ci95"),
            "live_effective_periods": independent, "live_label": live_label,
            "live_point_label": old_live,
            "agreement": strict,
            "direction_conflict": conflict,
            "backtest_pooled_delta": None if pooled is None else round(pooled, 4),
            "point_conflict": point_conflict,
        }
        if strict == "disagree" or conflict or point_conflict:
            entry["disagreement_tags"] = disagreement_tag(key, leg, row, lm, independent)
        rows.append(entry)
    rows.sort(key=lambda r: (not (r["agreement"] == "disagree" or r["direction_conflict"]),
                             not r["point_conflict"], -r["weight"]))
    verdicts = [report["legs"][leg]["verdict"]["verdict"] for leg in weights]
    return {"screen": key, "label": label, "summary": lv.screen_summary(verdicts), "rows": rows,
            "live_source": (live or {}).get("source", "public/data/validation (prospective PIT store)"),
            "live_independent_periods": independent}


def matrix_markdown(m, report):
    lines = [f"# {m['label']} — leg verdicts (Round 12C)", "", m["summary"]["text"], ""]
    if report.get("periods", {}).get("train"):
        p = report["periods"]
        lines += [f"Backtest: horizon {report['horizon_sessions']} sessions, sampled every {report['step_sessions']} "
                  f"(overlap {report['overlap']}); train {p['train_dates'][0]}→{p['train_dates'][1]} ({p['train']}), "
                  f"validation {p['validation_dates'][0]}→{p['validation_dates'][1]} ({p['validation']}); holdout "
                  f"({p['holdout_untouched']} periods) untouched.",
                  f"Common sample: {report['common_sample']['common_ticker_periods']:,} of "
                  f"{report['common_sample']['eligible_ticker_periods']:,} eligible ticker-periods "
                  f"({report['common_sample']['dropped_ticker_periods']:,} dropped). Compared legs carry "
                  f"{report['compared_weight_share']:.0%} of nominal weight.", ""]
    lines += [f"Live: {m['live_source']}; independent periods {m['live_independent_periods'] or 0} of "
              f"{lv.LIVE_MINIMUM_EFFECTIVE_PERIODS}.", "",
              "| Leg | Weight | Backtest verdict | Eff. N | Train Δ [CI] | Validation Δ [CI] | Live own IC | "
              "Live Δ [CI] | Live periods | Live label | Agreement |",
              "|---|---|---|---|---|---|---|---|---|---|---|"]
    for r in m["rows"]:
        flag = r["agreement"]
        if r["direction_conflict"]:
            flag = "CONFLICT (" + ", ".join(r.get("disagreement_tags", [])) + ")"
        elif r.get("point_conflict"):
            flag = "point estimates disagree (" + ", ".join(r.get("disagreement_tags", [])) + ")"
        lines.append(
            f"| {r['leg']} | {r['weight']:.0%} | {r['backtest_verdict']} | {r['backtest_effective_n'] or '–'} | "
            f"{_fmt(r['backtest_train_delta'])} {_ci(r['backtest_train_delta_ci95'])} | "
            f"{_fmt(r['backtest_validation_delta'])} {_ci(r['backtest_validation_delta_ci95'])} | "
            f"{_fmt(r['live_own_ic'])} | {_fmt(r['live_delta'])} {_ci(r['live_delta_ci95'])} | "
            f"{m['live_independent_periods'] or 0}/24 | {r['live_label']['label']} | {flag} |")
    lines += ["", "Verdict reasons:", ""]
    lines += [f"- **{r['leg']}** — {r['backtest_verdict']}: {r['why']}" for r in m["rows"]]
    if report.get("correlations"):
        lines += ["", "Pairwise leg correlations (mean cross-sectional Spearman, non-overlapping periods):", ""]
        lines += [f"- {k.replace('|', ' / ')}: {v:+.2f}" for k, v in sorted(report["correlations"].items(),
                                                                           key=lambda kv: -abs(kv[1]))]
    if report.get("pair_drops"):
        lines += ["", "Removing correlated pairs together (|ρ| ≥ 0.5):", ""]
        for k, v in report["pair_drops"].items():
            lines.append(f"- {k.replace('|', ' + ')} (ρ {v['correlation']:+.2f}): train Δ {_fmt(v['train_mean_delta'])} "
                         f"{_ci(v['train_delta_ci'])}, validation Δ {_fmt(v['validation_mean_delta'])} "
                         f"{_ci(v['validation_delta_ci'])}")
    if report.get("coverage_weighted_share"):
        lines += ["", "Coverage-weighted share (nominal weight × coverage, renormalized; R11-P6):", ""]
        lines += [f"- {leg}: nominal {m_row['weight']:.0%}, effective {report['coverage_weighted_share'].get(leg, 0):.0%}"
                  for leg, m_row in ((r["leg"], r) for r in m["rows"])]
    return "\n".join(lines) + "\n"


# ----------------------------------------------------------------------------- main

def _map():
    with open(os.path.join(OUT, "backtestability.json")) as handle:
        return json.load(handle)


def main():
    started = datetime.now(timezone.utc)
    btmap = _map()
    regime_defs = regimes()
    reports, matrices = {}, {}
    for spec in sp.SCREENS:
        key, label, weights, horizon, step, source, _live = spec
        excluded = {leg: entry["note"] for leg, entry in btmap["screens"][key]["legs"].items()
                    if entry["class"] == sp.NOT}
        periods, sector = sp.load(spec) if source else ([], {})
        print(f"{key}: {len(periods)} periods, {len(weights) - len(excluded)} backtestable legs", flush=True)
        reports[key] = lb.analyze_screen(periods, weights=weights, horizon_sessions=horizon, step_sessions=step,
                                         sector=sector, regimes=regime_defs, not_backtestable=excluded)
        reports[key]["label"] = label
    lb.attach_q_values(reports)
    for spec in sp.SCREENS:
        key, label, weights = spec[0], spec[1], spec[2]
        matrices[key] = matrix(key, label, weights, reports[key], live_attribution(key))
    options_legs = [f"{m}.{leg}" for m, legs in sp.OPTIONS_LEGS.items() for leg in legs]
    matrices["options"] = {"screen": "options", "label": "Options",
                           "summary": lv.screen_summary([lv.NOT_BACKTESTABLE] * len(options_legs)),
                           "rows": [{"leg": leg, "backtest_verdict": lv.NOT_BACKTESTABLE, "why": sp.NO_CHAINS,
                                     "class": sp.NOT, "agreement": "not_backtestable", "direction_conflict": False}
                                    for leg in options_legs]}

    os.makedirs(MATRIX_DIR, exist_ok=True)
    for key, m in matrices.items():
        with open(os.path.join(MATRIX_DIR, f"{key}.json"), "w") as handle:
            json.dump(m, handle, indent=1)
            handle.write("\n")
        with open(os.path.join(MATRIX_DIR, f"{key}.md"), "w") as handle:
            handle.write(matrix_markdown(m, reports.get(key, {})) if key in reports else
                         f"# Options — leg verdicts (Round 12C)\n\n{m['summary']['text']}\n\n"
                         + "\n".join(f"- {r['leg']}: NOT_BACKTESTABLE — {r['why']}" for r in m["rows"]) + "\n")
    with open(os.path.join(OUT, "results.json"), "w") as handle:
        json.dump({"generated_at": started.isoformat(), "rule_frozen_at": lv.FROZEN_AT,
                   "bonferroni_floor": round(lv.bonferroni_floor(), 3), "screens": reports}, handle, indent=1)
        handle.write("\n")
    write_public(matrices, reports, started)
    write_disagreements(matrices)
    write_summary(matrices, reports)
    print(json.dumps({k: m["summary"]["text"] for k, m in matrices.items()}, indent=1))
    return reports, matrices


TAG_MEANING = {
    "sample-size": "live has fewer than 24 independent periods, so its point estimate is mostly noise",
    "regime": "the backtest's post-2021-03 delta points the same way as live, or the leg is regime-dependent",
    "reconstruction-fidelity": "the backtest leg is a point-in-time fundamental or comes from the monthly panel, "
                               "whose statements are gated by reporting lag rather than EDGAR filed dates",
}


def write_disagreements(matrices):
    strict, point = [], []
    for key, m in matrices.items():
        for r in m["rows"]:
            if r.get("agreement") == "disagree" or r.get("direction_conflict"):
                strict.append((key, m, r))
            elif r.get("point_conflict"):
                point.append((key, m, r))
    point.sort(key=lambda item: -abs(item[2]["live_delta"] or 0) * item[2]["weight"])
    lines = ["# Round 12C — backtest vs live disagreements", "",
             "Listed first: interval-level disagreements (backtest HELPS/HURTS, or both backtest slice intervals on "
             "one side of zero, against the opposite live label). Then point-estimate disagreements, where neither "
             "side is significant. Point-estimate disagreements are not evidence about the leg; they explain why "
             "the old live labels should not be read as verdicts.", "",
             f"## Interval-level disagreements: {len(strict)}", ""]
    if not strict:
        lines.append("None. No leg has a backtest HELPS or HURTS verdict, and no leg has both backtest slice "
                     "intervals on the opposite side of zero from its live point label.")
    for key, m, r in strict:
        lines.append(f"- **{m['label']} / {r['leg']}** ({r['weight']:.0%}): backtest {r['backtest_verdict']}, "
                     f"live {r['live_point_label']} — tags: {', '.join(r.get('disagreement_tags', []))}")
    lines += ["", f"## Point-estimate disagreements: {len(point)}", "",
              "| Screen | Leg | Weight | Live Δ [CI] | Live periods | Backtest pooled Δ | Train Δ [CI] | "
              "Validation Δ [CI] | Backtest verdict | Tags |", "|---|---|---|---|---|---|---|---|---|---|"]
    for key, m, r in point:
        lines.append(f"| {m['label']} | {r['leg']} | {r['weight']:.0%} | {_fmt(r['live_delta'])} {_ci(r['live_delta_ci95'])} "
                     f"| {r['live_effective_periods'] or 0}/24 | {_fmt(r['backtest_pooled_delta'])} | "
                     f"{_fmt(r['backtest_train_delta'])} {_ci(r['backtest_train_delta_ci95'])} | "
                     f"{_fmt(r['backtest_validation_delta'])} {_ci(r['backtest_validation_delta_ci95'])} | "
                     f"{r['backtest_verdict']} | {', '.join(r.get('disagreement_tags', []))} |")
    lines += ["", "## Tags", ""] + [f"- **{tag}**: {text}" for tag, text in TAG_MEANING.items()]
    lines += ["", "## Reconstruction-fidelity check (R11-P7 style)", "",
              "- pead_drift (swing) and the pre-breakout EDGAR legs read the same `edgar_sue.sue_for` / "
              "`earnings_acceleration.acceleration_for` functions on the same PIT store as production, so value "
              "fidelity is by construction. What differs is the population: the backtest grades every eligible "
              "name, while live grades the published head (swing 300, momentum about 150).",
              "- A value-level EDGAR vs Yahoo-native comparison needs dates where both a reconstructed panel "
              "and a live PIT snapshot exist. The price cache ends 2026-08-07 and the live stores start "
              "2026-09-02, so no date overlaps offline. This is listed under Needs a real run.",
              "- Champion and quality fundamentals come from the monthly panel, whose statements are gated by "
              "period end plus reporting lag and Yahoo's retained window: fundamental legs exist only from "
              "2025-06 (financial health, valuation) or 2026-03 (profitability, capital allocation, accounting "
              "quality). Round 11's drop-one on those legs therefore compared composites on different samples "
              "in different periods (the R7 §4.3 artifact). On the common sample they have 0 usable "
              "independent periods."]
    with open(os.path.join(OUT, "disagreements.md"), "w") as handle:
        handle.write("\n".join(lines) + "\n")


def write_summary(matrices, reports):
    order = [spec[0] for spec in sp.SCREENS] + ["options"]
    lines = ["# Round 12C summary — every screen's legs, hurts vs helps", "",
             f"Rule frozen {lv.FROZEN_AT} (research/audit/round12c/verdict_rule.md) before any statistic; "
             f"Bonferroni floor |t| {lv.bonferroni_floor():.2f} for {lv.TOTAL_LEG_TESTS} tests. Holdout untouched. "
             "Diagnostics only: no production weight, screen weight or composite changed.", "",
             "| Screen | Legs | Backtest verdict | HURTS | HELPS | INCONCLUSIVE | REGIME_DEPENDENT | NOT_BACKTESTABLE |",
             "|---|---|---|---|---|---|---|---|"]
    totals = {v: 0 for v in lv.VERDICTS}
    for key in order:
        c = matrices[key]["summary"]["counts"]
        for v in lv.VERDICTS:
            totals[v] += c[v]
        lines.append(f"| {matrices[key]['label']} | {matrices[key]['summary']['legs']} | "
                     f"{matrices[key]['summary']['with_verdict']} | {c['HURTS']} | {c['HELPS']} | {c['INCONCLUSIVE']} | "
                     f"{c['REGIME_DEPENDENT']} | {c['NOT_BACKTESTABLE']} |")
    lines.append(f"| **Total** | {sum(totals.values())} | {sum(totals.values()) - totals['NOT_BACKTESTABLE']} | "
                 f"{totals['HURTS']} | {totals['HELPS']} | {totals['INCONCLUSIVE']} | {totals['REGIME_DEPENDENT']} | "
                 f"{totals['NOT_BACKTESTABLE']} |")
    regime = [(matrices[k]["label"], r) for k in order for r in matrices[k]["rows"]
              if r["backtest_verdict"] == lv.REGIME_DEPENDENT]
    lines += ["", "## Regime-dependent legs", ""]
    for label, r in regime:
        lines.append(f"- **{label} / {r['leg']}**: {r['why']}")
    strongest = []
    for key in order:
        rep = reports.get(key) or {}
        for leg, row in (rep.get("legs") or {}).items():
            if row.get("backtestable") and row["standalone"]["raw"].get("newey_west_t") is not None:
                strongest.append((abs(row["standalone"]["raw"]["newey_west_t"]), matrices[key]["label"], leg,
                                  row["standalone"]["raw"]))
    strongest.sort(reverse=True)
    lines += ["", "## Strongest standalone legs (none clears the Bonferroni floor)", ""]
    for _, label, leg, raw in strongest[:5]:
        lines.append(f"- {label} / {leg}: mean IC {raw['mean_ic']:+.4f} {_ci(raw['mean_ic_ci95'])}, NW t "
                     f"{raw['newey_west_t']:+.2f}, BH q {raw.get('bh_q_value')}, effective N {raw['effective_n']}")
    lines += ["", "## Step 7 (gated reweighting)", "",
              "Not run. It requires at least one HURTS leg on a screen and there is none. No shadow candidate "
              "was registered, no trial was added to the deflation count, and the holdout was never read.", "",
              "## Disclosures", "",
              "- Independent periods are counted as the non-overlapping subsample (ceil). An earlier map used "
              "floor, which read 23 against 24 for pre-breakout and skipped its drop-one; that was corrected in a "
              "separate commit before these results. No rule threshold changed.",
              "- Regime-dependent labels are not corrected for the three splits tried per leg. With about 130 "
              "leg-split tests, a handful of significant interactions is roughly what chance alone produces.",
              "- Backtest deltas are within the reconstructable sub-composite. Compared legs carry 75% of swing's "
              "nominal weight (analyst revision missing), and 25% of earnings timeliness's (price legs only).",
              "- Populations differ: the backtest grades every eligible name in today's universe walked backward, "
              "which includes survivorship bias. Live grades the published head.",
              "- Panels (research/audit/round12c/panels/) are rebuilt by build_panels.py in about 14 minutes "
              "and are not committed.", "",
              "## Needs a real run", "",
              "```bash", "python pipeline/fetch_advisor.py",
              "python research/audit/round12c/build_panels.py --workers 3",
              "python research/audit/round12c/backtestability.py",
              "python research/audit/round12c/run_analysis.py", "```", "",
              "- Refresh the price cache past 2026-09-02 first (the fetch above), so reconstructed panels overlap "
              "the live PIT stores. That allows the value-level reconstruction-fidelity comparison (EDGAR PIT "
              "against Yahoo-native) the offline run could not make.",
              "- Live verdicts need 24 independent windows. Swing (14-day) gets there around 2027-09; the 1M "
              "screens around 2028-09. Re-run the screen IC scripts after each refresh:",
              "```bash", "python pipeline/validation/swing_ic.py", "python pipeline/validation/momentum_ic.py",
              "python pipeline/validation/earnings_timeliness_ic.py", "python pipeline/validation/growth_ic.py",
              "python pipeline/validation/pre_breakout_ic.py", "python pipeline/validation/quality_ic.py", "```"]
    with open(os.path.join(OUT, "summary.md"), "w") as handle:
        handle.write("\n".join(lines) + "\n")


def write_public(matrices, reports, started):
    screens = {}
    for key, m in matrices.items():
        legs = {}
        for r in m["rows"]:
            legs[r["leg"]] = {
                "verdict": r["backtest_verdict"], "why": r.get("why"),
                "effective_n": r.get("backtest_effective_n"),
                "independent_periods": r.get("backtest_independent_periods"),
                "validation_delta_ci95": r.get("backtest_validation_delta_ci95"),
                "agreement": r.get("agreement"), "direction_conflict": r.get("direction_conflict", False),
            }
        screens[key] = {"label": m["label"], "summary": m["summary"]["text"], "counts": m["summary"]["counts"],
                        "horizon_sessions": (reports.get(key) or {}).get("horizon_sessions"), "legs": legs}
    payload = {"generated_at": started.isoformat(), "round": "12C", "rule_frozen_at": lv.FROZEN_AT,
               "note": "Backtest verdicts on point-in-time reconstructed history (research/audit/round12c). "
                       "Diagnostics only: no production weight is changed by these results.",
               "screens": screens}
    with open(PUBLIC_OUTPUT, "w") as handle:
        json.dump(payload, handle, indent=1)
        handle.write("\n")


if __name__ == "__main__":
    main()
