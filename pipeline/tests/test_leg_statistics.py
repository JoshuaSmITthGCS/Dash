import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

import leg_statistics as ls  # noqa: E402


def _overlapping_noise(n, overlap, seed=1):
    """A pure-noise IC series built the way overlapping forward windows build one: each value
    is the mean of ``overlap`` consecutive independent shocks, so neighbours share most of
    their information and the true mean is zero."""
    rng = random.Random(seed)
    shocks = [rng.gauss(0, 0.1) for _ in range(n + overlap)]
    return [sum(shocks[i:i + overlap]) / overlap for i in range(n)]


def test_overlap_shrinks_effective_n_toward_independent_count():
    series = _overlapping_noise(400, overlap=6)
    n_eff = ls.effective_n(series, overlap=6)
    assert n_eff < 400 / 2.5
    assert len(ls.non_overlapping(series, 6)) == 67


def test_newey_west_t_is_smaller_than_naive_t_under_overlap():
    rng = random.Random(3)
    shocks = [rng.gauss(0.01, 0.1) for _ in range(306)]
    series = [sum(shocks[i:i + 6]) / 6 for i in range(300)]
    mean = sum(series) / len(series)
    sd = (sum((v - mean) ** 2 for v in series) / (len(series) - 1)) ** 0.5
    naive_t = mean / (sd / len(series) ** 0.5)
    assert abs(ls.newey_west_t(series, overlap=6)) < abs(naive_t) * 0.7


def test_noise_series_rarely_clears_bonferroni_when_overlap_is_corrected():
    floor = ls.bonferroni_t_floor(80)
    breaches = sum(1 for seed in range(200)
                   if abs(ls.newey_west_t(_overlapping_noise(250, 6, seed), overlap=6)) >= floor)
    assert breaches <= 4


def test_wilson_interval_contains_proportion_and_handles_edges():
    low, high = ls.wilson_interval(7, 10)
    assert low < 0.7 < high
    assert ls.wilson_interval(0, 5)[0] == 0
    assert ls.wilson_interval(0, 0) is None


def test_benjamini_hochberg_is_monotone_and_order_preserving():
    q = ls.benjamini_hochberg([0.01, 0.04, None, 0.03, 0.5])
    assert q[2] is None
    assert q[0] <= q[3] <= q[1] <= q[4]
    assert all(value <= 1 for value in q if value is not None)


def test_bootstrap_interval_contains_true_mean_for_strong_signal():
    rng = random.Random(5)
    series = [0.05 + rng.gauss(0, 0.05) for _ in range(200)]
    low, high = ls.block_bootstrap_ci(series, lambda v: sum(v) / len(v), block=3)
    assert low < 0.05 < high and low > 0


def test_paired_bootstrap_drops_missing_pairs_together():
    first = [0.1, None, 0.2, 0.15, 0.12, 0.11]
    second = [0.0, 0.3, None, 0.05, 0.02, 0.01]
    interval = ls.paired_block_bootstrap_ci(first, second, block=1)
    assert interval[0] > 0


def test_ic_statistics_reports_effective_n_next_to_every_number():
    stats = ls.ic_statistics(_overlapping_noise(120, 4), overlap=4, periods_per_year=12)
    assert stats["independent_periods"] == 30
    assert stats["effective_n"] <= stats["observations"]
    assert stats["mean_ic_ci95"][0] < stats["mean_ic_ci95"][1]
