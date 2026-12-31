// Backtest engine behind /lab. Pure functions over public/data/strategy-lab.json, which holds one
// row per company per month-end (see pipeline/build_strategy_lab.py).
//
// Timing: a rule looks at the last close of a month and trades at the next session's close. The
// portfolio is only valued on those trade days, so every return runs from one trade day to another.

export const COST = 0.001 // each way, on the dollars traded
export const START_VALUE = 10000
const RANDOM_RUNS = 200

export const POOLS = {
  traded500: { label: '500 most-traded stocks at the time', short: '500 most traded' },
  traded100: { label: '100 most-traded stocks at the time', short: '100 most traded' },
  today: { label: 'Every company on file (uses hindsight)', short: 'Every company on file', hindsight: true },
}

export const SORTS = {
  winners: { label: 'Biggest gain', lookback: true },
  losers: { label: 'Biggest loss', lookback: true },
  floor: { label: 'Near 52-week low' },
  high: { label: 'Near 52-week high' },
  score: { label: 'Highest score', score: true },
  steady: { label: 'Most gain per swing', lookback: true },
  dip: { label: 'Dip in an uptrend', lookback: true },
  calm: { label: 'Smallest price swings' },
  biggest: { label: 'Biggest company' },
  everything: { label: 'Buy all of them' },
  sales: { label: 'Fastest sales growth', facts: true },
  profit: { label: 'Fastest profit growth', facts: true },
  cheap: { label: 'Cheapest on earnings', facts: true },
  cash: { label: 'Most free cash per dollar', facts: true },
  quality: { label: 'Best return on capital', facts: true },
  margin: { label: 'Widest operating margin', facts: true },
  magic: { label: 'Cheap and high quality', facts: true },
  fscore: { label: 'Strongest books (F-score)', facts: true },
  dividend: { label: 'Highest dividend', facts: true },
  buyback: { label: 'Most shares bought back', facts: true },
  lowdebt: { label: 'Least debt', facts: true },
  reaction: { label: 'Jumped on its last report', facts: true },
}

/** Filters on what a company had filed. A company with no figure does not pass. */
export const NEEDS = {
  none: { label: 'Anything' },
  profitable: { label: 'Profitable', key: 'ey', passes: (value) => value > 0 },
  growing: { label: 'Sales growing', key: 'sales', passes: (value) => value > 0 },
  dividend: { label: 'Pays a dividend', key: 'div', passes: (value) => value > 0 },
  buyback: { label: 'Buying back shares', key: 'shares', passes: (value) => value < 0 },
  lowdebt: { label: 'Debt under half of equity', key: 'debt', passes: (value) => value < 50 },
  strong: { label: 'F-score 7 or more', key: 'fscore', passes: (value) => value >= 7 },
  beat: { label: 'Rose on its last report', key: 'react', passes: (value) => value > 0 },
}

/** Does a rule read the filing numbers, which are a separate download? */
export const usesFilings = (rule) => Boolean(SORTS[rule.sort]?.facts) || Boolean(rule.need && rule.need !== 'none')

export const DEFAULT_RULE = {
  sort: 'winners', lookback: 12, skip: 0, count: 5, pool: 'traded500', minScore: 0, sectors: 0,
  hold: 12, start: 1, trend: 'none', stop: 0, trail: 0, take: 0, from: 2006, need: 'none',
}

// What the builder opens with. The trailing stop and take profit levels come from published tests,
// see docs/STRATEGY-LAB.md. The listed rules keep their own exits.
export const BUILDER_RULE = { ...DEFAULT_RULE, trail: 0.2, take: 3 }

export const hasStop = (rule) => Boolean(rule.stop || rule.trail)

/** Add the daily lows, so stops sell at the close that broke them instead of at month-end. */
export const withStops = (lab, stops) => ({ ...lab, lows: stops.tickers })

const FILING_SORTS = { sales: 'sales', profit: 'profit', cheap: 'ey', cash: 'fcf', quality: 'roic', margin: 'margin',
  fscore: 'fscore', dividend: 'div', buyback: 'shares', lowdebt: 'debt', reaction: 'react' }
// Rankings that compare a company's figures with its size, which is only right in the newer prices.
const BY_PRICE = new Set(['cheap', 'cash', 'magic', 'dividend', 'biggest'])
// Banks, utilities and property companies are left out of "cheap and high quality", as its author does.
const NO_MAGIC = new Set(['Financial Services', 'Utilities', 'Real Estate'])

const dense = (packed, length) => {
  const output = new Array(length).fill(null)
  if (packed) packed[1].forEach((value, index) => { output[packed[0] + index] = value })
  return output
}

/** Add the filing numbers some rules read. */
export function withFilings(lab, filed) {
  const companies = lab.companies.map((company) => {
    const item = filed.tickers[company.ticker]
    const facts = item && Object.fromEntries(Object.entries(item).map(([key, packed]) => [key, dense(packed, lab.length)]))
    return { ...company, facts }
  })
  return { ...lab, filed: true, companies, byTicker: new Map(companies.map((company) => [company.ticker, company])) }
}

/** Unpack the published file into per-company arrays, one slot per month plus today. */
export function prepare(data) {
  const length = data.months.length
  const companies = Object.entries(data.tickers).map(([ticker, item]) => {
    const close = dense(item.close, length)
    const next = dense(item.next, length)
    const buy = close.map((value, i) => value == null || next[i] == null ? null : value * (1 + next[i] / 1e4))
    // What a holding is worth on each trade day. A stock that stopped trading stays at its last price.
    const mark = []
    let known = null
    let lastSeen = -1
    for (let i = 0; i < length; i += 1) {
      if (buy[i] ?? close[i]) { known = buy[i] ?? close[i]; lastSeen = i }
      mark.push(known)
    }
    if (item.last) lastSeen = length
    mark.push(item.last ?? known)
    return {
      ticker, name: item.name, sector: item.sector, close, buy, mark, lastSeen,
      low: dense(item.low, length), high: dense(item.high, length), vol: dense(item.vol, length),
      traded: dense(item.traded, length), size: dense(item.size, length), score: dense(item.score, length),
    }
  })
  const { market } = data
  return {
    asOf: data.as_of, length, companies, months: data.months,
    dates: [...data.trade_days, data.as_of],
    market: [...market.close.map((value, i) => value * (1 + market.next[i] / 1e4)), market.last],
    trends: { above200: market.above_200, golden: market.golden },
    poolFrom: data.pool_from, scoreFrom: data.score_from, factsFrom: data.facts_from ?? {}, valueFrom: data.value_from ?? 0,
    scoreModelChanged: data.score_model_changed, coverage: data.coverage,
    byTicker: new Map(companies.map((company) => [company.ticker, company])),
  }
}

const gain = (company, month, lookback, skip = 0) => {
  const start = company.close[month - lookback]
  const end = company.close[month - skip]
  return start && end ? end / start - 1 : null
}

const SORT_VALUES = {
  winners: (company, month, rule) => gain(company, month, rule.lookback, rule.skip),
  losers: (company, month, rule) => { const value = gain(company, month, rule.lookback, rule.skip); return value == null ? null : -value },
  floor: (company, month) => company.low[month] == null ? null : -company.low[month],
  high: (company, month) => company.high[month] == null ? null : -company.high[month],
  score: (company, month) => company.score[month],
  steady: (company, month, rule) => {
    const value = gain(company, month, rule.lookback, rule.skip)
    return value == null || !company.vol[month] ? null : value / company.vol[month]
  },
  // Down furthest from its 52-week high, among those still up over the lookback.
  dip: (company, month, rule) => {
    const value = gain(company, month, rule.lookback, rule.skip)
    return value > 0 ? company.high[month] ?? null : null
  },
  calm: (company, month) => company.vol[month] == null ? null : -company.vol[month],
  biggest: (company, month) => company.size[month] == null ? null : -company.size[month],
  everything: () => 0,
  ...Object.fromEntries(Object.entries(FILING_SORTS).map(([sort, key]) => [sort, (company, month) => {
    const value = company.facts?.[key]?.[month]
    if (value == null) return null
    // Fewer shares and less debt are better, and only real payers and real buyers count.
    if (sort === 'buyback') return value < 0 ? -value : null
    if (sort === 'dividend') return value > 0 ? value : null
    return sort === 'lowdebt' ? -value : value
  }])),
  // Ranked in ``pick``: the value here only says the company can be ranked.
  magic: (company, month) => NO_MAGIC.has(company.sector) || company.facts?.ebitev?.[month] == null
    || company.facts?.roic?.[month] == null ? null : 0,
}

/** Sum of each company's place on earnings yield and on return on capital, lowest sum first. */
function magicRank(rows, month) {
  const score = new Map(rows.map((row) => [row, 0]))
  for (const key of ['ebitev', 'roic']) {
    [...rows].sort((a, b) => b.company.facts[key][month] - a.company.facts[key][month])
      .forEach((row, place) => score.set(row, score.get(row) - place))
  }
  return rows.map((row) => ({ ...row, value: score.get(row) }))
}

const passes = (company, month, need) => {
  const filter = NEEDS[need]
  if (!filter?.key) return true
  const value = company.facts?.[filter.key]?.[month]
  return value != null && filter.passes(value)
}

const inPool = (company, month, pool) => {
  if (company.buy[month] == null) return false
  if (pool === 'today') return company.lastSeen === company.close.length
  const rank = company.traded[month]
  return rank != null && rank <= (pool === 'traded100' ? 100 : 500)
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/** The strongest sectors at a month-end, by the median member's return over the lookback. */
export function risingSectors(lab, month, rule) {
  const groups = new Map()
  for (const company of lab.companies) {
    if (!company.sector || !inPool(company, month, rule.pool)) continue
    const value = gain(company, month, rule.lookback || 12)
    if (value == null) continue
    if (!groups.has(company.sector)) groups.set(company.sector, [])
    groups.get(company.sector).push(value)
  }
  return [...groups].filter(([, values]) => values.length >= 5)
    .map(([sector, values]) => ({ sector, value: median(values) }))
    .sort((a, b) => b.value - a.value).slice(0, rule.sectors)
}

function candidates(lab, month, rule) {
  if (rule.tickers) return rule.tickers.map((ticker) => lab.byTicker.get(ticker)).filter((company) => company?.buy[month] != null)
  return lab.companies.filter((company) => inPool(company, month, rule.pool)
    && (!rule.minScore || company.score[month] >= rule.minScore) && passes(company, month, rule.need))
}

/** The companies a rule buys at a month-end, best first. Uses nothing later than that close. */
export function pick(lab, month, rule) {
  const value = SORT_VALUES[rule.tickers ? 'everything' : rule.sort]
  let rows = candidates(lab, month, rule)
    .map((company) => ({ company, value: value(company, month, rule) }))
    .filter((row) => row.value != null)
  if (rule.sort === 'magic' && !rule.tickers) rows = magicRank(rows, month)
  const ranked = rows.sort((a, b) => b.value - a.value || (a.company.traded[month] ?? 999) - (b.company.traded[month] ?? 999))
    .map((row) => row.company)
  const count = rule.tickers || rule.sort === 'everything' ? Infinity : rule.count
  if (!rule.sectors) return ranked.slice(0, count)
  const sectors = risingSectors(lab, month, rule)
  const each = Math.ceil(count / Math.max(1, sectors.length))
  return sectors.flatMap(({ sector }) => ranked.filter((company) => company.sector === sector).slice(0, each))
    .slice(0, count)
}

/** First month-end a rule has enough history for. */
export function earliest(lab, rule) {
  let first = lab.poolFrom
  if (SORTS[rule.sort]?.lookback || rule.sectors) first = Math.max(first, rule.lookback || 12)
  if (['floor', 'high', 'calm', 'steady', 'dip'].includes(rule.sort)) first = Math.max(first, 11)
  // A company's figures can only be read once it filed them in a readable form, from about 2011.
  for (const key of [FILING_SORTS[rule.sort], NEEDS[rule.need]?.key]) if (key) first = Math.max(first, lab.factsFrom?.[key] ?? 0)
  if (BY_PRICE.has(rule.sort)) first = Math.max(first, lab.valueFrom ?? 0)
  if (rule.sort === 'score' || rule.minScore) first = Math.max(first, lab.scoreFrom ?? lab.length)
  return first
}

/** Month-end indexes at which a rule re-picks. ``start`` is the month it buys in, 1 for January. */
export function schedule(lab, rule) {
  const first = earliest(lab, rule)
  const signals = []
  let origin = null // holds longer than a year count from the first buy
  for (let i = first; i < lab.length; i += 1) {
    const buyMonth = Number(lab.dates[i].slice(5, 7))
    const buyYear = Number(lab.dates[i].slice(0, 4))
    if (rule.from && buyYear < rule.from) continue
    if (origin === null) {
      // The first buy waits for its month. A hold that fits evenly into a year can start on any of its months.
      const cycle = 12 % rule.hold === 0 ? rule.hold : 12
      if (((buyMonth - rule.start) % cycle + cycle) % cycle !== 0) continue
      origin = i
    }
    if ((i - origin) % rule.hold === 0) signals.push(i)
  }
  return signals
}

const inMarket = (lab, month, rule) => {
  if (rule.trend === 'above200') return lab.trends.above200[month] !== 0
  if (rule.trend === 'golden') return lab.trends.golden[month] !== 0
  if (rule.trend === 'winter') { // hold November to April
    const buyMonth = Number(lab.dates[month].slice(5, 7))
    return buyMonth >= 11 || buyMonth <= 4
  }
  return true
}

/**
 * Where a stop sells a holding between trade days ``month`` and ``month + 1``, or null. The price
 * is the first daily close at or under the stop. Without daily prices the month-end stands in.
 */
function stopPrice(lab, row, month, level) {
  const paid = row.company.mark[month]
  if (paid <= level) return paid
  const daily = lab.lows?.[row.company.ticker]
  if (!daily) return row.company.mark[month + 1] <= level ? row.company.mark[month + 1] : null
  const low = daily[month]?.find((move) => paid * (1 + move / 1e4) <= level)
  return low === undefined ? null : paid * (1 + low / 1e4)
}

/**
 * Run a portfolio over a schedule. ``choose(month)`` returns the companies to hold in equal
 * amounts. Returns the value on every trade day from the first buy to today.
 */
export function simulate(lab, signals, choose, rule = {}) {
  if (!signals.length) return null
  const isSignal = new Set(signals)
  const first = signals[0]
  const values = [START_VALUE]
  const periods = []
  let holdings = [] // { company, value, entry, peak }
  let cash = START_VALUE
  let invested = false
  for (let month = first; month < lab.length; month += 1) {
    const active = inMarket(lab, month, rule)
    if (isSignal.has(month)) {
      const picks = choose(month)
      const total = cash + holdings.reduce((sum, row) => sum + row.value, 0)
      const target = picks.length ? total / picks.length : 0
      // Only what is really held counts as already owned, so a switch from cash pays for every buy.
      const before = new Map(invested ? holdings.map((row) => [row.company.ticker, row.value]) : [])
      let traded = 0
      if (active) for (const company of picks) { traded += Math.abs(target - (before.get(company.ticker) || 0)); before.delete(company.ticker) }
      for (const value of before.values()) traded += value
      const fee = traded * COST
      const share = picks.length ? (total - fee) / picks.length : 0
      holdings = picks.map((company) => ({ company, value: share, entry: company.mark[month], peak: company.mark[month] }))
      cash = picks.length ? 0 : total - fee
      periods.push({ month, picks: holdings.map((row) => ({ company: row.company, entry: row.entry, exit: null })) })
      invested = active && picks.length > 0
    }
    if (active !== invested && holdings.length && !isSignal.has(month)) {
      for (const row of holdings) row.value *= 1 - COST
      invested = active
    }
    if (active) {
      for (const row of holdings) {
        const paid = row.company.mark[month]
        const level = Math.max(rule.stop ? row.entry * (1 - rule.stop) : 0, rule.trail ? row.peak * (1 - rule.trail) : 0)
        let exit = level > 0 ? stopPrice(lab, row, month, level) : null
        const end = row.company.mark[month + 1]
        if (exit === null && rule.take && end / row.entry - 1 >= rule.take) exit = end
        if (exit === null) {
          row.value *= end / paid
          row.peak = Math.max(row.peak, end)
          continue
        }
        cash += row.value * (exit / paid) * (1 - COST)
        const record = periods[periods.length - 1].picks.find((item) => item.company === row.company)
        record.exit = exit
        record.stopped = lab.dates[month + 1]
        row.sold = true
      }
      holdings = holdings.filter((row) => !row.sold)
    }
    values.push(cash + holdings.reduce((sum, row) => sum + row.value, 0))
  }
  periods.forEach((period, index) => {
    const end = signals[index + 1] ?? lab.length
    period.end = end
    period.start = lab.dates[period.month]
    period.stop = lab.dates[end]
    period.open = end === lab.length
    period.change = values[end - first] / values[period.month - first] - 1
    period.market = lab.market[end] / lab.market[period.month] - 1
    period.picks = period.picks.map(({ company, entry, exit, stopped }) => ({
      ticker: company.ticker, name: company.name, sector: company.sector, stopped,
      change: (exit ?? company.mark[end]) / entry - 1,
      lost: company.lastSeen < end ? lab.dates[company.lastSeen] : null,
    }))
  })
  return { first, values, periods }
}

const yearsBetween = (from, to) => (new Date(to) - new Date(from)) / (365.25 * 864e5)
export const yearly = (growth, years) => growth > 0 && years > 0 ? growth ** (1 / years) - 1 : growth > 0 ? null : -1

export function worstDrop(values) {
  let peak = -Infinity
  let worst = 0
  for (const value of values) { peak = Math.max(peak, value); worst = Math.min(worst, value / peak - 1) }
  return worst
}

/** Return per calendar year, from the first trade day of one January to the next. */
export function calendarYears(lab, first, values) {
  const rows = []
  let start = first
  for (let i = first + 1; i <= lab.length; i += 1) {
    const newYear = i < lab.length && lab.dates[i].slice(5, 7) === '01'
    if (!newYear && i !== lab.length) continue
    if (i > start) {
      const year = lab.dates[start].slice(0, 4)
      rows.push({ year, change: values[i - first] / values[start - first] - 1,
        market: lab.market[i] / lab.market[start] - 1,
        partial: lab.dates[start].slice(5, 7) !== '01' })
    }
    start = i
  }
  return rows
}

function summarise(lab, run) {
  const years = yearsBetween(lab.dates[run.first], lab.asOf)
  const market = lab.market.slice(run.first).map((value) => START_VALUE * value / lab.market[run.first])
  const byYear = calendarYears(lab, run.first, run.values)
  const final = run.values[run.values.length - 1]
  const marketFinal = market[market.length - 1]
  return {
    ...run, dates: lab.dates.slice(run.first), market, years, byYear, final, marketFinal,
    perYear: yearly(final / START_VALUE, years), marketPerYear: yearly(marketFinal / START_VALUE, years),
    drop: worstDrop(run.values), marketDrop: worstDrop(market),
    beat: byYear.filter((row) => row.change > row.market).length,
    lost: run.periods.reduce((sum, period) => sum + period.picks.filter((item) => item.lost).length, 0),
    picksMade: run.periods.reduce((sum, period) => sum + period.picks.length, 0),
  }
}

/** Run one rule and compare it with the S&P 500 over the same days. */
export function backtest(lab, input) {
  const rule = { ...DEFAULT_RULE, ...input }
  if (rule.index) {
    const signals = schedule(lab, { ...rule, sort: 'everything', minScore: 0, sectors: 0 }).slice(0, 1)
    const index = { ticker: 'S&P 500', name: 'S&P 500 fund', sector: null, close: lab.market, mark: lab.market, lastSeen: lab.length }
    const run = simulate(lab, signals, () => [index], rule)
    return run && { rule, ...summarise(lab, run) }
  }
  const run = simulate(lab, schedule(lab, rule), (month) => pick(lab, month, rule), rule)
  return run && { rule, ...summarise(lab, run) }
}

// A rule found on the years since 2018 has never met the ones before, so the two are shown apart.
export const ERA_SPLIT = 2018

/** The yearly return before and since 2018, and what 2008 did, where the test covers them. */
export function eras(result, split = ERA_SPLIT) {
  const cut = result.dates.findIndex((date) => date >= String(split))
  const over = (from, to) => {
    const years = yearsBetween(result.dates[from], result.dates[to])
    return years < 0.95 ? null : { since: result.dates[from], perYear: yearly(result.values[to] / result.values[from], years),
      marketPerYear: yearly(result.market[to] / result.market[from], years) }
  }
  const crash = result.byYear.find((row) => row.year === '2008' && !row.partial)
  return { before: cut > 0 ? over(0, cut) : null, after: cut >= 0 ? over(cut, result.dates.length - 1) : null,
    crash: crash ? { change: crash.change, market: crash.market } : null }
}

// Small seeded generator, so the same experiment always meets the same random portfolios.
function seeded(seed) {
  let state = seed
  return () => {
    state = (state + 0x6D2B79F5) | 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * The luck check: the same number of companies, bought from the same pool on the same days, but
 * drawn at random. It shares every bias in the data with the rule, so it is the fairer yardstick.
 */
export function againstRandom(lab, result, runs = RANDOM_RUNS) {
  const { rule } = result
  if (rule.index || rule.tickers || rule.sort === 'everything') return null
  const signals = schedule(lab, rule)
  // Only companies that still exist today have scores, so a score rule is judged against scored ones.
  const scored = rule.sort === 'score' || rule.minScore > 0
  // Likewise a filing rule is judged against companies that had the figure it reads.
  const figures = [SORTS[rule.sort]?.facts && (FILING_SORTS[rule.sort] ?? 'ebitev'), NEEDS[rule.need]?.key].filter(Boolean)
  const pools = new Map(signals.map((month) => [month,
    lab.companies.filter((company) => inPool(company, month, rule.pool) && (!scored || company.score[month] != null)
      && figures.every((key) => company.facts?.[key]?.[month] != null))]))
  const sizes = new Map(result.periods.map((period) => [period.month, period.picks.length]))
  const random = seeded(20261230)
  const finals = []
  for (let run = 0; run < runs; run += 1) {
    const { values } = simulate(lab, signals, (month) => {
      const pool = pools.get(month)
      const chosen = new Set()
      const wanted = Math.min(sizes.get(month) ?? rule.count, pool.length)
      while (chosen.size < wanted) chosen.add(pool[Math.floor(random() * pool.length)])
      return [...chosen]
    }, rule)
    finals.push(values[values.length - 1])
  }
  finals.sort((a, b) => a - b)
  return {
    runs, beaten: finals.filter((value) => value < result.final).length / runs,
    typical: yearly(median(finals) / START_VALUE, result.years),
    beatMarket: finals.filter((value) => value > result.marketFinal).length / runs,
  }
}

/** The same yearly rule started in each of the twelve months. */
export function otherStarts(lab, input) {
  const rule = { ...DEFAULT_RULE, ...input }
  if (rule.hold !== 12 || rule.index) return null
  return Array.from({ length: 12 }, (_, index) => {
    const result = backtest(lab, { ...rule, start: index + 1 })
    return result && { start: index + 1, ahead: result.perYear - result.marketPerYear, perYear: result.perYear }
  })
}

/** What the rule would buy on the newest finished month-end. */
export function picksNow(lab, input) {
  const rule = { ...DEFAULT_RULE, ...input }
  const month = lab.length - 1
  if (rule.index) return null
  return { date: lab.months[month], picks: pick(lab, month, rule) }
}

// Below: what the Best buys card on Home needs, worked out when a list is made.

const round = (value) => value == null || !Number.isFinite(value) ? null : Number(value.toFixed(4))

/** The figures behind a pick, all from the month-end it was picked on. Gains are fractions. */
export function pickFacts(company, month, rule) {
  const gain = (from, to = 0) => {
    const start = company.close[month - from]
    const end = company.close[month - to]
    return start && end ? round(end / start - 1) : null
  }
  const fact = (key) => company.facts?.[key]?.[month] ?? null
  const lookback = rule.lookback ?? DEFAULT_RULE.lookback
  return {
    months: lookback, skipped: rule.skip ?? 0, gain: gain(lookback, rule.skip ?? 0), last_month: gain(1),
    swing: company.vol[month], under_high: company.high[month],
    checks: fact('fscore'), profitable: fact('ey') == null ? null : fact('ey') > 0,
    sales: fact('sales') == null ? null : round(fact('sales') / 1000),
  }
}

/**
 * How every past list did over its full holding period, whichever month it was bought in. The
 * plain backtest only sees the lists of one starting month, which is few for a six-month hold.
 */
export function everyStart(lab, input) {
  const hold = input.hold ?? DEFAULT_RULE.hold
  const periods = Array.from({ length: hold }, (_, index) => backtest(lab, { ...input, start: index + 1 }))
    .flatMap((result) => result?.periods ?? [])
    .filter((period) => !period.open && period.picks.length)
  if (!periods.length) return null
  const typical = (key) => round(median(periods.map((period) => period[key])))
  return {
    lists: periods.length, beat: periods.filter((period) => period.change > period.market).length,
    lost: periods.filter((period) => period.change < 0).length,
    typical: typical('change'), typical_market: typical('market'), worst: round(Math.min(...periods.map((period) => period.change))),
  }
}
