"""NYSE full-day holidays by rule, for dates that have not happened yet."""
from __future__ import annotations

from datetime import date, timedelta


def _nth(year, month, weekday, n):
    """The n-th given weekday of a month, or the last one when ``n`` is -1."""
    if n > 0:
        first = date(year, month, 1)
        return first + timedelta(days=(weekday - first.weekday()) % 7 + 7 * (n - 1))
    last = date(year + month // 12, month % 12 + 1, 1) - timedelta(days=1)
    return last - timedelta(days=(last.weekday() - weekday) % 7)


def _easter(year):
    a, b, c = year % 19, year // 100, year % 100
    d, e = divmod(b, 4)
    g = (8 * b + 13) // 25
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 19 * l) // 433
    month = (h + l - 7 * m + 90) // 25
    return date(year, month, (h + l - 7 * m + 33 * month + 19) % 32)


def _observed(day):
    return day + timedelta(days={5: -1, 6: 1}.get(day.weekday(), 0))


def holidays(year):
    days = {
        _nth(year, 1, 0, 3), _nth(year, 2, 0, 3), _easter(year) - timedelta(days=2),
        _nth(year, 5, 0, -1), _observed(date(year, 6, 19)), _observed(date(year, 7, 4)),
        _nth(year, 9, 0, 1), _nth(year, 11, 3, 4), _observed(date(year, 12, 25)),
    }
    new_year = date(year, 1, 1)
    if new_year.weekday() != 5:  # a Saturday New Year is not moved back into December
        days.add(_observed(new_year))
    return days


def is_session(day):
    return day.weekday() < 5 and day not in holidays(day.year)


def sessions_from(day, count):
    """The first ``count`` sessions on or after ``day``."""
    output = []
    while len(output) < count:
        if is_session(day):
            output.append(day)
        day += timedelta(days=1)
    return output


def previous_session(day):
    day -= timedelta(days=1)
    while not is_session(day):
        day -= timedelta(days=1)
    return day


def next_month(day):
    return date(day.year + day.month // 12, day.month % 12 + 1, 1)
