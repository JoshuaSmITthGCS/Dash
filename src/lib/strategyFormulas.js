// The rules listed on /lab. Claims and sources come from Josh's own list of viral formulas and are
// the sources' figures, not checked here. ``rule`` is what src/lib/strategyLab.js runs.

const TRADERS = 'https://tradersagency.com/blog/one-stock-a-year-strategy-1000-to-1-16-million'
const ASHOKA = 'https://ashokainvestmentsclub.substack.com/p/can-you-beat-the-market-by-buying'
const RICH2FIRE = 'https://rich2fire.com/tools/sp500-momentum-backtest'
const QUIET = 'https://github.com/thequietearth/backtester/blob/main/docs/results.md'

export const GROUPS = {
  mine: 'Your ideas',
  winners: 'Buy last year’s winners',
  losers: 'Buy the losers',
  size: 'Buy the biggest',
  exits: 'Stop losses and exits',
  other: 'Other simple rules',
}

export const FORMULAS = [
  { id: 'floor-score', group: 'mine', name: 'High scores near their floor', detail: '10 stocks scoring 70+ that are closest to their 52-week low, every January',
    rule: { sort: 'floor', count: 10, minScore: 70 } },
  { id: 'floor-score-quarter', group: 'mine', name: 'High scores near their floor, re-picked quarterly', detail: 'Same rule, new list every three months',
    rule: { sort: 'floor', count: 10, minScore: 70, hold: 3, from: 2022 } },
  { id: 'floor', group: 'mine', name: 'Near the floor, any score', detail: '10 stocks closest to their 52-week low, every January',
    rule: { sort: 'floor', count: 10 } },
  { id: 'top-score', group: 'mine', name: 'Highest scores', detail: 'The 10 best scores, every January',
    rule: { sort: 'score', count: 10 } },
  { id: 'floor-score-any', group: 'mine', name: 'High scores near their floor, any size', detail: 'Same as the first rule, but small companies count too',
    rule: { sort: 'floor', count: 10, minScore: 70, pool: 'today' } },
  { id: 'top-score-any', group: 'mine', name: 'Highest scores, any size', detail: 'The 10 best scores, small companies included',
    rule: { sort: 'score', count: 10, pool: 'today' } },
  { id: 'sector-leaders', group: 'mine', name: 'Rising sectors, top stocks', detail: 'The 3 strongest sectors of the last year, top 3 stocks in each, January to January',
    rule: { sort: 'winners', count: 9, sectors: 3 } },
  { id: 'sector-leaders-half', group: 'mine', name: 'Rising sectors, last 6 months', detail: 'Same rule, judged on the last six months',
    rule: { sort: 'winners', count: 9, sectors: 3, lookback: 6 } },
  { id: 'sector-scores', group: 'mine', name: 'Rising sectors, best scores', detail: 'The 3 strongest sectors, the 3 highest scores in each',
    rule: { sort: 'score', count: 9, sectors: 3 } },
  { id: 'momentum', group: 'mine', name: 'Classic momentum, monthly', detail: '20 biggest gains over 12 months, ignoring the latest month, re-picked monthly',
    rule: { sort: 'winners', count: 20, skip: 1, hold: 1 } },
  { id: 'momentum-trend', group: 'mine', name: 'Momentum with a safety switch', detail: 'Same, but in cash while the S&P 500 is under its 200-day average',
    rule: { sort: 'winners', count: 20, skip: 1, hold: 1, trend: 'above200' } },

  { id: 'top1', group: 'winners', name: 'Last year’s #1 stock', detail: 'One stock, every January', rule: { count: 1 },
    claim: '$100 to $176,114 since 2012; down 77% from 2006 to 2015', source: ASHOKA },
  { id: 'top1-stop35', group: 'winners', name: 'Last year’s #1, sell if it drops 35%', detail: 'Sold at the first daily close through the stop', rule: { count: 1, stop: 0.35 },
    claim: '$100 to about $1.51M over 30 years', source: ASHOKA },
  { id: 'top1-stop30', group: 'winners', name: 'Last year’s #1, sell if it drops 30%', detail: 'Sold at the first daily close through the stop', rule: { count: 1, stop: 0.3 },
    claim: '$1,000 to $1.16M, 2006–2026', source: TRADERS },
  { id: 'top3', group: 'winners', name: 'Last year’s top 3', detail: 'Every January', rule: { count: 3 }, claim: 'About 26% a year', source: TRADERS },
  { id: 'top5', group: 'winners', name: 'Last year’s top 5', detail: 'Every January', rule: { count: 5 },
    claim: '13.3% a year over 25 years, against 8.8%', source: `${RICH2FIRE}/top-5-concentrated-winners` },
  { id: 'top10', group: 'winners', name: 'Last year’s top 10', detail: 'Every January', rule: { count: 10 },
    claim: '10.8% a year over 20 years, against 11.0%', source: `${RICH2FIRE}/top-10-stocks-20-years` },
  { id: 'top15', group: 'winners', name: 'Last year’s top 15', detail: 'Every January', rule: { count: 15 } },
  { id: 'top20', group: 'winners', name: 'Last year’s top 20', detail: 'Every January', rule: { count: 20 },
    claim: 'Top 5 to 20 averaged 9.6% a year, against 10.4%', source: 'https://www.wealthfront.com/blog/burt-alex-letter-winter-2025/' },
  { id: 'top10-quarter', group: 'winners', name: 'Top 10, re-picked every quarter', detail: 'Among the 100 most traded', rule: { count: 10, hold: 3, pool: 'traded100' },
    claim: '23% a year, 2016–2026', source: 'https://backtestsnotsignals.substack.com/p/cross-sectional-momentum-on-the-s' },
  { id: 'top20-month', group: 'winners', name: 'Top 20, re-picked every month', detail: 'Last 12 months', rule: { count: 20, hold: 1 },
    claim: '12.4% a year, against 13.9%', source: 'https://github.com/DaniPro22/momentum-sp500-backtest' },
  { id: 'top3-90', group: 'winners', name: 'Top 3 of the last 3 months, monthly', detail: 'Among the 100 most traded', rule: { count: 3, hold: 1, lookback: 3, pool: 'traded100' },
    claim: '25.6% a year on the Nasdaq-100, against 9.7%', source: 'https://mohit-sharma-website.pages.dev/blogs/nasdaq100-momentum-strategy' },
  { id: 'two-years-3', group: 'winners', name: 'Top 3 of the last two years', detail: 'Every January', rule: { count: 3, lookback: 24 } },
  { id: 'two-years-5', group: 'winners', name: 'Top 5 of the last two years', detail: 'Every January', rule: { count: 5, lookback: 24 } },
  { id: 'two-years-10', group: 'winners', name: 'Top 10 of the last two years', detail: 'Every January', rule: { count: 10, lookback: 24 },
    claim: 'About even with the market', source: 'https://setup4alpha.substack.com/p/best-momentum-indicator-backtest' },

  { id: 'top5-stop10', group: 'exits', name: 'Top 5 with a 10% stop loss', detail: 'Last year’s winners, sold at the first close 10% under the price paid', rule: { count: 5, stop: 0.1 } },
  { id: 'top5-stop20', group: 'exits', name: 'Top 5 with a 20% stop loss', detail: 'Same, with a 20% stop', rule: { count: 5, stop: 0.2 } },
  { id: 'top5-trail25', group: 'exits', name: 'Top 5 with a 25% trailing stop', detail: 'Sold 25% under its best month-end', rule: { count: 5, trail: 0.25 } },
  { id: 'top10-take50', group: 'exits', name: 'Top 10, take profit at 50%', detail: 'Sold at a month-end once up half', rule: { count: 10, take: 0.5 } },
  { id: 'sectors-stop20', group: 'exits', name: 'Rising sectors with a 20% stop', detail: 'Your sector rule, with a stop loss', rule: { count: 9, sectors: 3, stop: 0.2 } },
  { id: 'momentum-stop15', group: 'exits', name: 'Momentum with a 15% stop', detail: '20 winners each month, each with a stop', rule: { count: 20, skip: 1, hold: 1, stop: 0.15 } },
  { id: 'floor-score-stop20', group: 'exits', name: 'High scores near floor, 20% stop', detail: 'Your floor rule, with a stop loss', rule: { sort: 'floor', count: 10, minScore: 70, stop: 0.2 } },

  { id: 'steady10', group: 'other', name: 'Most gain per swing', detail: '10 stocks with big gains and smaller swings, quarterly', rule: { sort: 'steady', count: 10, hold: 3 } },
  { id: 'dip10', group: 'other', name: 'Buy the dip in winners', detail: '10 furthest off their high but up over a year, quarterly', rule: { sort: 'dip', count: 10, hold: 3 } },
  { id: 'top50-6m', group: 'winners', name: 'Top 50 of the last 6 months', detail: 'Re-picked every 6 months', rule: { count: 50, lookback: 6, hold: 6 } },

  { id: 'worst1', group: 'losers', name: 'Last year’s worst stock', detail: 'Every January', rule: { sort: 'losers', count: 1 }, claim: 'Lost 22% a year, 1999–2025', source: QUIET },
  { id: 'worst10', group: 'losers', name: 'Last year’s worst 10', detail: 'Every January', rule: { sort: 'losers', count: 10 }, claim: '5.1% a year, against 8.4%', source: QUIET },
  { id: 'worst35', group: 'losers', name: 'Worst 35 of the last three years', detail: 'Held three years', rule: { sort: 'losers', count: 35, lookback: 36, hold: 36 },
    claim: 'Beat the market by 19.6 points per three years', source: 'https://alphaarchitect.com/2015/01/quantitative-momentum-research-long-term-return-reversal/' },

  { id: 'biggest1', group: 'size', name: 'Only the biggest company', detail: 'Checked every January', rule: { sort: 'biggest', count: 1 },
    claim: '26.9% average year, about 1981–2023', source: 'https://redlib.belloworld.it/r/ValueInvesting/comments/1f5l3bn/update_what_if_you_had_just_bought_the_highest' },
  { id: 'biggest10', group: 'size', name: 'The 10 biggest companies', detail: 'Re-picked every January', rule: { sort: 'biggest', count: 10 },
    claim: 'Trailed the other 490 by 2.4% a year since 1957', source: 'https://firstlinks.com.au/history-suggests-magnificent-seven-headed-fall' },
  { id: 'mag7', group: 'size', name: 'Just the Magnificent 7', detail: 'Hindsight: the group was named in 2023', hindsight: true,
    rule: { tickers: ['AAPL', 'MSFT', 'GOOGL', 'AMZN', 'NVDA', 'META', 'TSLA'] }, claim: '48.3% in 2024', source: 'https://www.dimensional.com/ca-fr/insights/mag-7-gravity' },

  { id: 'equal', group: 'other', name: 'Equal amounts of all 500', detail: 'Re-balanced every January', rule: { sort: 'everything' }, claim: '9.9% a year, against 8.4%', source: QUIET },
  { id: 'calm50', group: 'other', name: 'The 50 calmest stocks', detail: 'Smallest price swings, every January', rule: { sort: 'calm', count: 50 }, claim: '8.8% a year, against 8.4%', source: QUIET },
  { id: 'high20', group: 'other', name: 'Stocks at a 52-week high', detail: '20 closest to it, monthly', rule: { sort: 'high', count: 20, hold: 1 },
    claim: '6.4% a year, against 14.7%', source: 'https://finlab.finance/en/blog/52-week-high-stocks-backtest' },
  { id: 'sectors3', group: 'other', name: 'Top 3 sectors of the last 3 months', detail: 'Every stock in them, monthly', rule: { sort: 'everything', sectors: 3, lookback: 3, hold: 1 },
    claim: 'Beat buy and hold about 70% of the time', source: 'https://chartschool.stockcharts.com/table-of-contents/trading-strategies-and-models/trading-strategies/fabers-sector-rotation-trading-strategy.md' },
  { id: 'sell-may', group: 'other', name: 'Sell in May, back in November', detail: 'S&P 500 fund, cash in between', rule: { index: true, trend: 'winter' },
    claim: '7.0% a year, against 10.5%', source: 'https://www.lambdafin.com/articles/sell-in-may-backtest' },
  { id: 'golden', group: 'other', name: 'Golden cross', detail: 'S&P 500 fund while its 50-day average is above its 200-day, checked monthly', rule: { index: true, trend: 'golden' },
    claim: '8.4% a year, the same as the index', source: QUIET },
]

// On the list but not runnable from the prices on file, with the reason.
export const NOT_TESTED = [
  ['Dogs of the Dow, Small Dogs, Dow 4', 'Dividend history is missing for 3M and Walgreens, two of the worst Dogs. Leaving them out would flatter the rule.'],
  ['Magic Formula', 'Needs ten years of dated company financials for every stock.'],
  ['Congress, Pelosi and Cramer copies', 'Needs dated trade disclosures. Political trades has its own backtest.'],
  ['Best workplaces, hedge fund favorites', 'Needs each year’s published list.'],
  ['Stock splits, stocks kicked out of an index', 'Needs a dated list of announcements.'],
  ['Overnight only, 3x funds, 9 Sig', 'Needs daily opens or fund prices from before the funds existed.'],
  ['Last year’s best industries', 'Needs dated industry groups. The sector rules above are the closest.'],
]
