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
