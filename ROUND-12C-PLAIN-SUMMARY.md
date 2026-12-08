# Round 12C, in plain words

## The one-line answer
**None of the metrics is proven to hurt or help.** So nothing was removed and no weights changed.

## What I did
1. Rebuilt 9 years of history (2017–2026) for every screen, using only what was known on each date.
2. Tested every metric: does the screen predict better with it or without it?
3. Wrote the pass/fail rule **before** looking at any results, so I couldn't fudge it.

## What I found
- **82 metrics in total.**
- **0 proven to hurt. 0 proven to help.**
- **40 unclear.** The results swing both ways, so it's noise.
- **4 only work in some market conditions**, for example only after March 2021. These could be luck.
- **38 can't be tested on the past.** The old data doesn't exist: analyst estimates, options, insider trades.

## Why the dashboard said "Hurts composite"
- The live data is only about 3 months old.
- That's only **3 to 6 real data points** per screen. You need **24** to trust a result.
- So the old "Hurts" labels were reading noise.

## What changed on the dashboard
- The "Hurts composite" / "Earns its weight" labels are **gone**.
- Each metric now says **"Too few periods (6 of 24)"** until there's enough data.
- Each metric also shows its test result on past data.

## What you need to do
- **Nothing right now.**
- **Around Sept 2027:** the swing screen will have enough live data to judge.
- **Around Sept 2028:** momentum and the other 1-month screens.
- **Optional:** run a full data refresh to unlock one extra check that couldn't run offline.

## Status
- Pushed to branch `claude/great-dirac-ufypr9`.
- Tests: 4 failures, all of which were broken before this work and are unrelated.
- Full details: `research/audit/round12c/summary.md`
