# Strategy lab

`/lab` tests buying rules on past prices. It answers "what would this have done", not "will this
work". `docs/VALIDATION-METHODOLOGY.md` still decides what changes the score.

## Files

| File | What it holds |
| --- | --- |
| `pipeline/data/strategy_lab/seed.json.gz` | Month-end prices, ranks and scores up to July 2026. Rebuilt only by `--seed`, or when a new company's history arrives. |
| `pipeline/data/strategy_lab/monthly_gap_fill.json` | Month-end closes for 20 large companies whose daily prices were never collected. |
| `pipeline/config/strategy_lab_sectors.json` | Sectors for companies outside today's universe, and the companies still to collect. |
| `public/data/strategy-lab.json` | The seed plus every month since. All the page reads unless a rule has a stop. |
| `public/data/strategy-lab-stops.json` | Each new daily low after a purchase date. Downloaded only for stop and trailing-stop rules. |
| `src/lib/strategyLab.js` | The backtest engine. Runs in the browser. |
| `src/lib/strategyFormulas.js` | The listed rules, with each source's own claim. Add a rule here. |
| `src/lib/strategyRules.js` | The blocks, their limits, and the link format. Add a setting here. |
| `src/lib/useDrag.js` | Dragging with a mouse or finger, for numbers and page blocks. |

The refresh runs `pipeline/build_strategy_lab.py --collect`, which publishes at most once a week.
It downloads prices for actively traded companies the site does not score, because their history
otherwise ends in August 2026. The first run also collects the companies on `collect_history` and
rebuilds the seed, so past results will shift slightly.

## How a test runs

- **Signal and trade.** A rule reads the last close of a month and trades at the next session's
  close. The 20 gap-fill companies trade at the month-end close itself.
- **Cost.** 0.1% each way. No taxes. Dividends are in the prices. Cash earns nothing.
- **List.** The 500 stocks with the highest median dollar volume over the previous 63 sessions, ranked
  on that date. Past S&P 500 members are not on file, so this is not the index.
- **Size.** Price times the share count filed by that date, ranked inside the list.
- **Rising sectors.** The median member's return over the lookback. Sector labels are today's.
- **Stop loss** sells at the first daily close at or under the price paid less the stop. A **trailing
  stop** is measured from the best month-end since buying. A gap sells below the stop. The 20
  gap-fill companies have no daily prices, so theirs are checked at month-end.
- **Take profit and cash switches** are checked at month-end only.
- **Re-picking** resets the price paid, so a monthly rule's stop is measured from the last re-pick.
- **Random check.** 200 portfolios of the same size, bought from the same list on the same days.
  Rules that use scores are compared with scored companies only.

## What makes results too good

- Prices of most companies that failed or were bought before 2025 are missing.
- Scores before August 2026 were replayed for companies that exist today, so score rules never
  meet a failure. They start in August 2021, and the model changed on 2026-08-24.
- 2018 to 2026 was one long rise led by large technology companies.
- Dozens of rules on one decade will produce winners by chance. The page says so beside the table.
