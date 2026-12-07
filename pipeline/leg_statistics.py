"""Overlap-honest statistics for rank-IC series (Round 12 WO-12.1).

Every prospective and backtest IC report in this pipeline used to count one observation per
start date. When start dates are sampled more often than the forward horizon - daily snapshots
against a 30-day return, weekly rebalances against a 63-day return - consecutive observations
share most of their forward window and are not independent. Counting them as if they were
inflates every t-statistic by roughly sqrt(horizon / sampling step), which is how 46 "periods"
of momentum attribution turned out to be about three independent months (Round 12,
pipeline/validation/screen_challengers.py).

This module supplies the corrections the rest of Round 12 reads:

  * ``non_overlapping``: the subsample spaced at least one horizon apart, the only series a
    plain t-statistic or a hit rate can be computed on honestly.
  * ``newey_west_t``: the t-statistic on the *full* overlapping series with a Bartlett-kernel
    long-run variance (lags = overlap), which uses every observation without pretending they
    are independent.
  * ``effective_n``: how many independent observations the full series is worth, n times the
    ratio of naive to long-run variance.
  * ``block_bootstrap_ci`` / ``paired_block_bootstrap_ci``: circular moving-block bootstrap
    intervals with block length at least the overlap, for the mean, for ICIR, and for the
    period-by-period difference between two composites scored on the same periods.
  * ``wilson_interval``, ``bonferroni_t_floor``, ``benjamini_hochberg``: the interval on a hit
    rate and the two multiple-testing corrections a many-leg verdict table needs.

Pure functions, standard library only, deterministic given a seed.
"""

from __future__ import annotations

import math
import random
from statistics import NormalDist

_NORMAL = NormalDist()


def _clean(series):
    return [float(value) for value in series if value is not None and math.isfinite(float(value))]


def overlap_stride(horizon_sessions, step_sessions):
    """How many consecutive start dates share part of one forward window: ceil(h / step)."""
    if not step_sessions or step_sessions <= 0:
        raise ValueError("step_sessions must be positive")
    return max(1, math.ceil(horizon_sessions / step_sessions))


def non_overlapping(series, stride, offset=0):
    """Every ``stride``-th value starting at ``offset``. Spaced one horizon apart, so no two
    kept observations share any forward-return day."""
    return list(series[offset::max(1, int(stride))])


def _autocovariance(values, mean, lag):
    n = len(values)
    return sum((values[i] - mean) * (values[i - lag] - mean) for i in range(lag, n)) / n


def long_run_variance(values, lags):
    """Newey-West (Bartlett kernel) long-run variance of a mean-zero-able series."""
    n = len(values)
    if n < 2:
        return None
    mean = sum(values) / n
    lags = max(0, min(int(lags), n - 1))
    variance = _autocovariance(values, mean, 0)
    for lag in range(1, lags + 1):
        variance += 2 * (1 - lag / (lags + 1)) * _autocovariance(values, mean, lag)
    return max(variance, 0.0)


def default_lags(n, overlap=1):
    """At least the overlap minus one (the MA order overlapping returns induce), and at least
    the Newey-West (1994) plug-in floor(4 (n/100)^(2/9))."""
    plug_in = int(math.floor(4 * (max(n, 1) / 100) ** (2 / 9)))
    return max(overlap - 1, plug_in, 0)


def newey_west_t(series, lags=None, overlap=1):
    values = _clean(series)
    n = len(values)
    if n < 3:
        return None
    lags = default_lags(n, overlap) if lags is None else lags
    variance = long_run_variance(values, lags)
    if not variance:
        return None
    return (sum(values) / n) / math.sqrt(variance / n)


def effective_n(series, lags=None, overlap=1):
    """Independent-observation equivalent of the series: n x (naive variance / long-run
    variance), clipped to [1, n]. Positive autocorrelation (overlap) shrinks it."""
    values = _clean(series)
    n = len(values)
    if n < 3:
        return float(n)
    lags = default_lags(n, overlap) if lags is None else lags
    naive = long_run_variance(values, 0)
    long_run = long_run_variance(values, lags)
    if not naive or not long_run:
        return float(n)
    return max(1.0, min(float(n), n * naive / long_run))


def _mean(values):
    return sum(values) / len(values) if values else None


def _icir(values, periods_per_year):
    if len(values) < 2:
        return None
    mean = _mean(values)
    variance = sum((value - mean) ** 2 for value in values) / (len(values) - 1)
    return mean / math.sqrt(variance) * math.sqrt(periods_per_year) if variance > 0 else None


def _block_resample(values, block, rng):
    n = len(values)
    out = []
    while len(out) < n:
        start = rng.randrange(n)
        out.extend(values[(start + offset) % n] for offset in range(block))
    return out[:n]


def block_bootstrap_ci(series, statistic, *, block, samples=2000, seed=0, level=0.95):
    """Circular moving-block bootstrap percentile interval for ``statistic(values)``."""
    values = _clean(series)
    if len(values) < 3:
        return None
    rng = random.Random(seed)
    block = max(1, min(int(block), len(values)))
    draws = []
    for _ in range(samples):
        value = statistic(_block_resample(values, block, rng))
        if value is not None and math.isfinite(value):
            draws.append(value)
    if len(draws) < samples * 0.5:
        return None
    draws.sort()
    tail = (1 - level) / 2
    lower = draws[int(math.floor(tail * (len(draws) - 1)))]
    upper = draws[int(math.ceil((1 - tail) * (len(draws) - 1)))]
    return [round(lower, 4), round(upper, 4)]


def paired_block_bootstrap_ci(first, second, *, block, samples=2000, seed=0, level=0.95):
    """Interval on mean(first - second) where both series are aligned period by period.
    Pairs with either side missing are dropped together, so both composites are always
    compared on the same periods."""
    pairs = [(a, b) for a, b in zip(first, second) if a is not None and b is not None]
    differences = [a - b for a, b in pairs]
    return block_bootstrap_ci(differences, _mean, block=block, samples=samples, seed=seed, level=level)


def two_sample_block_bootstrap_ci(first, second, *, block, samples=2000, seed=0, level=0.95):
    """Interval on mean(first) - mean(second) for two separate series (for example the same
    leg's delta in two regimes). Each side is block-resampled on its own."""
    a, b = _clean(first), _clean(second)
    if len(a) < 3 or len(b) < 3:
        return None
    rng = random.Random(seed)
    draws = []
    for _ in range(samples):
        ra = _block_resample(a, max(1, min(int(block), len(a))), rng)
        rb = _block_resample(b, max(1, min(int(block), len(b))), rng)
        draws.append(_mean(ra) - _mean(rb))
    draws.sort()
    tail = (1 - level) / 2
    return [round(draws[int(math.floor(tail * (samples - 1)))], 4),
            round(draws[int(math.ceil((1 - tail) * (samples - 1)))], 4)]


def wilson_interval(successes, trials, level=0.95):
    if not trials:
        return None
    z = _NORMAL.inv_cdf(1 - (1 - level) / 2)
    phat = successes / trials
    denominator = 1 + z * z / trials
    centre = (phat + z * z / (2 * trials)) / denominator
    half = z * math.sqrt(phat * (1 - phat) / trials + z * z / (4 * trials * trials)) / denominator
    return [round(centre - half, 4), round(centre + half, 4)]


def two_sided_p(t_stat):
    if t_stat is None:
        return None
    return 2 * (1 - _NORMAL.cdf(abs(t_stat)))


def bonferroni_t_floor(tests, alpha=0.05):
    """Two-sided |t| a single test must clear for the family of ``tests`` to hold at alpha."""
    return _NORMAL.inv_cdf(1 - alpha / (2 * max(1, tests)))


def benjamini_hochberg(pvalues):
    """BH-adjusted q-values, same order as input; None passes through as None."""
    indexed = [(p, i) for i, p in enumerate(pvalues) if p is not None]
    m = len(indexed)
    q = [None] * len(pvalues)
    running = 1.0
    for rank, (p, i) in reversed(list(enumerate(sorted(indexed), start=1))):
        running = min(running, p * m / rank)
        q[i] = round(min(1.0, running), 6)
    return q


def ic_statistics(series, *, overlap, periods_per_year, samples=2000, seed=0):
    """Everything a leg verdict needs from one period-ordered IC series sampled at a step
    shorter than (or equal to) its horizon.

    ``overlap`` = ceil(horizon / sampling step). ``periods_per_year`` is in *independent*
    periods (252 / horizon sessions), so ICIR reads on the same scale whatever the sampling.
    """
    values = [value for value in series if value is not None]
    independent = _clean(non_overlapping(series, overlap))
    independent = [value for value in independent]
    n_independent = len(independent)
    nw_t = newey_west_t(values, overlap=overlap)
    hits = sum(1 for value in independent if value > 0)
    simple_t = None
    if n_independent >= 3:
        mean = _mean(independent)
        sd = math.sqrt(sum((v - mean) ** 2 for v in independent) / (n_independent - 1))
        simple_t = mean / (sd / math.sqrt(n_independent)) if sd > 0 else None
    block = max(overlap, 1)
    return {
        "observations": len(values),
        "independent_periods": n_independent,
        "effective_n": round(effective_n(values, overlap=overlap), 1) if values else 0,
        "mean_ic": round(_mean(values), 4) if values else None,
        "mean_ic_independent": round(_mean(independent), 4) if independent else None,
        "newey_west_t": round(nw_t, 3) if nw_t is not None else None,
        "independent_t": round(simple_t, 3) if simple_t is not None else None,
        "p_value": round(two_sided_p(nw_t), 6) if nw_t is not None else None,
        "mean_ic_ci95": block_bootstrap_ci(values, _mean, block=block, samples=samples, seed=seed),
        "icir": (round(_icir(independent, periods_per_year), 3)
                 if _icir(independent, periods_per_year) is not None else None),
        "icir_ci95": block_bootstrap_ci(independent, lambda v: _icir(v, periods_per_year),
                                        block=1, samples=samples, seed=seed),
        "hit_rate": round(hits / n_independent, 3) if n_independent else None,
        "hit_rate_ci95": wilson_interval(hits, n_independent),
    }
