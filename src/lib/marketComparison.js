/**
 * Your holdings beside the S&P 500.
 *
 * Both sides are always measured between the same two closes. The holdings line reprices what you
 * own today, so it answers "how have these companies done", not "what did my account do"; the
 * `sameMoneyInMarket` figure is the one that starts from the days you bought.
 */
import { benchmarkCloseOn, portfolioVsBenchmark } from './portfolioPerformance.js'
import { cleanSeries, periodStartDate } from './indexReturns.js'

export const VERSUS_PERIODS = [
  { key: '1D', label: 'Latest day', phrase: 'on the latest trading day' },
  { key: '1M', label: 'Month', phrase: 'over the past month' },
  { key: '3M', label: '3 months', phrase: 'over the past three months' },
  { key: 'YTD', label: 'This year', phrase: 'this year' },
  { key: '1Y', label: '12 months', phrase: 'over the past 12 months' },
]

const DAY_MS = 86400000
// The gap a start date may fall into (a long weekend) before the history is too short to use.
const MAX_START_GAP_DAYS = 7

function lastIndexOnOrBefore(dates, date) {
  let index = dates.length - 1
  while (index >= 0 && dates[index] > date) index -= 1
  return index
}

/** One row per period that both histories cover, each with the two lines behind it. */
export function versusMarket(series, history) {
  const market = cleanSeries(history?.dates, history?.closes)
  if (!market || !(series?.dates?.length > 1)) return null
  const closes = new Map(market.dates.map((date, index) => [date, market.values[index]]))
  const mine = series.dates.map((date, index) => ({ date, value: series.values[index], close: closes.get(date) }))
    .filter((row) => row.value > 0 && row.close > 0)
  if (mine.length < 2) return null
  const dates = mine.map((row) => row.date)
  const asOf = dates.at(-1)
  const periods = VERSUS_PERIODS.map((period) => {
    const start = periodStartDate(period.key, asOf, dates)
    const from = start ? lastIndexOnOrBefore(dates, start) : -1
    if (from < 0 || from >= dates.length - 1 || Date.parse(start) - Date.parse(dates[from]) > MAX_START_GAP_DAYS * DAY_MS) return null
    const rows = mine.slice(from)
    const first = rows[0]
    const last = rows.at(-1)
    const you = (last.value / first.value - 1) * 100
    const index = (last.close / first.close - 1) * 100
    return {
      ...period, you, market: index, difference: you - index, dates: rows.map((row) => row.date),
      yourValues: rows.map((row) => row.value), marketValues: rows.map((row) => first.value * row.close / first.close),
    }
  }).filter(Boolean)
  return periods.length ? { asOf, periods } : null
}

/** What the money you put into each holding would be worth had it bought the index that day. */
export function sameMoneyInMarket(positions, history) {
  const usable = (positions || []).filter((row) => row.shares > 0 && row.costBasis > 0 && Number.isFinite(row.currentValue))
  const result = portfolioVsBenchmark(usable, history)
  return result && { ...result, total: usable.length }
}

/**
 * The index beside a portfolio chart, on the chart's own dates and from its first value.
 * The index has one close a day, so an intraday chart gets one point at the end of each day and
 * gaps between; the caller draws straight across them. A single-day chart has nothing to compare.
 */
export function marketLineFor(chart, history) {
  const { dates, values } = chart || {}
  if (!(dates?.length > 1) || !(values?.[0] > 0) || !history?.dates?.length) return null
  const days = dates.map((date) => String(date).slice(0, 10))
  if (days[0] === days.at(-1)) return null
  const intraday = String(dates[0]).length > 10
  const dayBefore = new Date(Date.parse(days[0]) - DAY_MS).toISOString().slice(0, 10)
  const base = benchmarkCloseOn(history, intraday ? dayBefore : days[0])
  if (!base) return null
  const closes = new Map(history.dates.map((date, index) => [date, history.closes[index]]))
  const line = dates.map((_, index) => {
    if (index === 0) return values[0]
    const close = days[index] !== days[index + 1] ? closes.get(days[index]) : null
    return close > 0 ? values[0] * close / base : null
  })
  const drawn = line.filter((value) => value != null)
  return drawn.length > 1 ? { values: line, returnPct: (drawn.at(-1) / values[0] - 1) * 100 } : null
}

/** The index as a chart series, or nothing when the range has no comparison. */
export const marketSeries = (market) => market ? [{ label: 'S&P 500', values: market.values, color: 'var(--series-benchmark)', dashPattern: '5 4', bridge: true }] : []

export const points = (value) => `${Math.abs(value).toFixed(Math.abs(value) < 1 ? 2 : 1)} point${Math.abs(value).toFixed(1) === '1.0' ? '' : 's'}`
export const signedPoints = (value) => `${value < 0 ? '−' : '+'}${points(value)}`
export const isTie = (difference) => Math.abs(difference) < 0.05

/** The result as a headline would put it. */
export function versusHeadline(period) {
  if (isTie(period.difference)) return `You and the S&P 500 are level ${period.phrase}`
  return period.difference > 0 ? `You lead the S&P 500 ${period.phrase}` : `The S&P 500 leads you ${period.phrase}`
}
