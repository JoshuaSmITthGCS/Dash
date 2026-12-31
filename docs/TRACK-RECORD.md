# Track record

What the site showed, and what happened next. This is a record of past picks, not evidence
that the score predicts returns. `docs/VALIDATION-METHODOLOGY.md` still decides that.

## Files

| File | What it holds |
| --- | --- |
| `pipeline/track_record_store/YYYY-MM-DD.json` | What each list and every score said that day. One file a day, never rewritten for past days. |
| `public/data/track-record.json` | Report card, results by score range, and one record per list. |
| `public/data/changes.json` | What moved per company over a week and a month, for the holdings feed. |
| `public/data/validation/ingredient_lab.json` | The ranking with each ingredient switched off. |

`pipeline/build_track_record.py` writes the last three on every refresh, just before
validation. The days before this shipped were seeded from the committed history of
`public/data`. Everything starts on 2026-08-24, when the current model began scoring every
company on full statements.

## Rules

- **Flag.** A pick starts the first day a company appears on a list. Entry is that day's
  price. Windows are trading days: 3, 10 and 65 for the swing lists, 21 for breakouts and
  momentum, 63 for emerging and pre-breakout.
- **Clearing.** When the window is used up the pick is finished and leaves the table, even if
  the screen still ranks it. "Show finished" brings it back into view.
- **Result.** Return over the window minus the S&P 500 over the same days, after 0.2% to buy
  and sell.
- **Report card.** Each month grades the companies that started it at 80 or above against the
  S&P 500. The month in progress is shown but not counted.
- **80+ returns.** Measured from the first day a company reached 80, after 21, 63 and 126
  trading days. A horizon stays empty until its first pick is old enough.
- **Early or late.** What buying at each point of the window did by its end. "Already ran" and
  "fell since" split picks by their move since the flag. Fewer than 20 picks is marked too few.
- **No grade** without at least 20 finished picks from 4 different weeks. Names flagged
  together move together, so a count of picks overstates the evidence.

## Ingredient lab

Switching an ingredient off reweights the others and ranks the same companies on the same
dates. "Helps" or "hurts" appears only when the change is larger than its error range.
Otherwise it says too close to call. It never changes a published score.

The older "without this ingredient" table compares different time periods, so the two can
disagree. Prefer the lab.

An ingredient gets no verdict from live scores until there are six separate months. Before
that even the error range is a rough guess.

## When the algorithm can change

The countdown reads its dates from rules that already existed, in `ingredient_lab.json` under
`clock`:

- **Try different weights:** any time, as a shadow portfolio. Up to five trials run at once
  (`MAX_CONCURRENT_RESEARCH_CANDIDATES`), because each one makes the others harder to prove.
- **First verdicts:** when the live readings add up to six separate months.
- **Live weights:** the 24-month test in `pipeline/validation/harness_freeze.json`. Changing
  the weights sooner restarts it. Update `harness_start_date` there if that happens. The date
  only ends the wait. The promotion criteria in that file still have to pass.
- **A trial replacing the live weights:** 36 months, the gate the shadow page publishes.

The shadow comparison skips a strategy that has not recorded for two weeks, so it cannot hold
back the window the others share, and it carries a holding whose price rises more than
fivefold overnight as a bad quote.

## The frozen price fault

Until this shipped, the swing and pre-breakout screens read price history from
`pipeline/data/backtest_cache`, which is pinned in early August, and appended only today's
price. Every earnings report looked one session old, "5-day" moves spanned months, and names
never aged off. Both screens now join the history downloaded in the same run
(`screen_inputs.live_entry`, `live_range`) and skip companies whose history is out of date.
The pinned cache is still what backtests read and must not be written.

Files built this way carry `"price_history": "current"`. Windows on those lists restart on
the first such day, and grades from the frozen period stay labelled until 20 newer picks finish.

`build_quality_value_screen.py` and `build_tactical_screens.py` still read the pinned cache.

## Trial weights for every score

`pipeline/build_screen_lab.py` publishes `validation/screen_lab.json` (countdowns) and one file per
score under `validation/screen_lab/`. The Live validation page lets a reader move the weights of the
main score, swing, both fast growth lists, pre-breakout, momentum, quality, earnings timeliness and
the three options lists, then save up to five trials per score in the browser.

- Windows never overlap. Prices come from the daily record of every covered company, so a company
  that fell off a list still counts.
- Trial weights reorder the companies a screen published. They cannot bring in companies the live
  weights left out.
- First verdicts need six months and at least six windows. Changing live weights needs 24 months.
  Swing and pre-breakout count from their first list built on current prices, not from 2026-09-01.
- A verdict needs a difference of three standard errors, because many weights get tried.
- A saved trial is credited only with windows that began on or after the day it was saved.
- Swing, pre-breakout and earnings timeliness lists built on the price history frozen on 2026-08-07
  are shown but never counted. Earnings timeliness was fixed after the other two.

### How periods are counted on the validation cards

The per-screen files in `public/data/validation/*_metrics.json` used to count every daily snapshot
as a monthly period, so four months of heavily overlapping readings passed the 24-period gate. They
now count one reading per calendar month. The options file already counted separate weeks.

## Themes: broadening, and whether the picks work

`pipeline/build_theme_check.py` publishes `validation/theme_check.json`. Themes have no weights to
try, so they appear on the Live validation and theme pages only for these two questions. The card
lists a theme when either answer is yes and folds the others away.

- **Broadening:** at least half of its current eligible companies beat the S&P 500 over the last 21
  sessions, and at least two more of them than over the 21 sessions before. The same companies are
  counted each time. This differs from the "broadening" trend label, which reads one day.
- **Picks doing well:** the five highest-ranked eligible names on the day each 21-session stretch
  began, equal amounts, after costs. It takes three stretches, an average ahead of the S&P 500, and
  more than half of the stretches ahead. Three stretches can still be luck.
