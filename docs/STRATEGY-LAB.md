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
| `public/data/strategy-lab-filings.json` | What SEC filings and earnings releases said at each month-end. Downloaded only for rules that use them. |
| `pipeline/strategy_lab_filings.py` | Builds that file from `pipeline/data/pit/`. |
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

## Company figures

Sales and profit growth, earnings and free cash yield, return on capital, operating margin, debt,
dividends, buybacks and Piotroski's nine checks come from the point-in-time SEC store. A figure
counts from the day it was filed. A full-year figure is accepted for up to 460 days after the
period ended and anything else for 200. "Jumped on its last report" is the move from the last
close before an 8-K earnings release to the next close, kept for 100 days.

Roughly 450 of the 500 most traded companies have an earnings figure and fewer have the others.
Tesla, Exxon and many banks and foreign filers have no readable figure, so these rules cannot pick
them. "Cheap and high quality" leaves out banks, utilities and property companies.

Not testable yet: congress trades, 13F holdings, insider buying, analyst estimates, news sentiment
and options, because the dated history on file is too short.

## Default exits

The builder opens with a 20% trailing stop and a 300% take profit. Listed rules keep their own.

- Trailing stop: Snorrason and Yusupov (2009) tested 5% to 55% on OMX Stockholm 30 stocks, 1998 to
  2009, and found 15% to 20% trailing stops did best
  ([summary](https://www.quant-investing.com/blog/truths-about-stop-losses-that-nobody-wants-to-believe)).
  Han, Zhou and Zhu found a monthly 15% stop tamed momentum crashes, 1926 to 2013
  ([paper](https://smallake.kr/wp-content/uploads/2017/03/SSRN-id2407199.pdf)). Both rebalance
  monthly or quarterly.
- Take profit: a 2010 to 2025 backtest found no meaningful gain at any level, and mostly extra
  trading under 200% ([backtest](https://thealphaengineer.substack.com/p/take-profit-rules-backtest)).
  It is not peer reviewed. 300% rarely sells anything.

On the data here the 20% trailing stop hurts one-year holds badly. Last year's top 5 made 35.7% a
year from 2018 without it and 1.7% with it, because a stopped holding sits in cash until January.

## What makes results too good

- Prices of most companies that failed or were bought before 2025 are missing.
- Scores before August 2026 were replayed for companies that exist today, so score rules never
  meet a failure. They start in August 2021, and the model changed on 2026-08-24.
- Company figures and especially report dates are thinner for companies that later stopped trading.
- 2018 to 2026 was one long rise led by large technology companies.
- Dozens of rules on one decade will produce winners by chance. The page says so beside the table.

## Monthly buys

`/screens/monthly` follows the rules in `pipeline/config/monthly_picks.json`, highest tested return first.
`pipeline/build_monthly_picks.py` makes a list on the first refresh of a month from prices up to the
month before, using the same engine as `/lab` (`scripts/monthly-picks.mjs`), and never rewrites it.

- The test buys at the first session's close. The page counts down a five-session window as a limit
  for getting in; buying later in it was not tested.
- Lists are graded from January 2027. The December 2026 list was made after its month began, so it
  is shown for reading only.
- Results appear on the page, on Live validation, and in Shadow portfolios. The shadow records sit
  outside the shared comparison window and take no research-candidate slot.
- Stop loss, trailing stop, take profit and market filter variants are shown beside each rule. They
  are for information: graded lists follow the rule as written.
- The rules were chosen for their past returns, so those returns overstate what to expect.
- The default rule (top 3 by 6-month gain, 20% trailing stop) picks from companies that still exist,
  so its past is flattered, and one GameStop trade in January 2021 is much of its total. Its graded
  lists apply the trailing stop to daily closes; the shadow record does not.

## Best buys on Home

Each tab of the Best buys card shows the rule with the highest tested yearly return for that hold (1, 3
or 6 months). Momentum is the best monthly rule that buys the
biggest gains of the last three months or less. `scripts/monthly-picks.mjs` ranks every
rule on `/lab` plus the ones in `pipeline/config/monthly_picks.json` each time it makes a list, so a
tab can change rule from month to month. The Monthly buys page is sorted the same way.

- Josh asked for this on 2026-12-31. The highest past return is partly luck, and rules that pick from
  every company on file know which ones survived. The card shows the return without that beside it.
- Rules saved in a browser are not seen by the data job. The `saved-` rules are ones Josh pasted in.
- Rules tested from later than 2018 are left out, because their years are not comparable.
- An early look at next month's list is published under `upcoming` from three sessions before it opens
  (`early_sessions`). It is redone each refresh, never graded, and replaced by the final list.
- Each list keeps its rules' names and exits under `about`, so a replaced rule keeps its record.
- All four lists lean on past gains, so they can fall together.
- `every_start` counts every past list over its full hold, whichever month it was bought in. Lists held
  longer than a month overlap, so 100 of them are not 100 separate tests.
- `facts` on each pick are the figures from the signal date. `src/lib/bestBuys.js` turns them into the
  reasons and warnings on the card.
