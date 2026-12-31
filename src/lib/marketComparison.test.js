import { describe, expect, it } from 'vitest'
import { marketLineFor, sameMoneyInMarket, versusHeadline, versusMarket } from './marketComparison.js'

const dates = ['2025-12-31', '2026-11-30', '2026-12-28', '2026-12-29']
const history = { dates, closes: [100, 105, 108, 110] }

describe('versusMarket', () => {
  it('measures both sides between the same closes', () => {
    const { asOf, periods } = versusMarket({ dates, values: [1000, 1100, 1150, 1200] }, history)
    expect(asOf).toBe('2026-12-29')
    const year = periods.find((row) => row.key === 'YTD')
    expect(year.you).toBeCloseTo(20)
    expect(year.market).toBeCloseTo(10)
    expect(year.difference).toBeCloseTo(10)
    expect(year.marketValues.at(-1)).toBeCloseTo(1100)
    expect(versusHeadline(year)).toBe('You lead the S&P 500 this year')
  })
  it('leaves out a period that starts before the history, or far from a close', () => {
    const { periods } = versusMarket({ dates: dates.slice(1), values: [1100, 1150, 1200] }, history)
    expect(periods.map((row) => row.key)).toEqual(['1D'])
  })
  it('needs two shared days', () => {
    expect(versusMarket({ dates: ['2026-12-30', '2026-12-31'], values: [1, 2] }, history)).toBeNull()
    expect(versusMarket(null, history)).toBeNull()
  })
})

describe('marketLineFor', () => {
  it('starts a daily chart from the portfolio value', () => {
    const line = marketLineFor({ dates, values: [1000, 1, 1, 1] }, history)
    expect(line.values.map(Math.round)).toEqual([1000, 1050, 1080, 1100])
    expect(line.returnPct).toBeCloseTo(10)
  })
  it('places one close at the end of each day on an intraday chart, from the close before it', () => {
    const line = marketLineFor({ dates: ['2026-12-28T15:00:00Z', '2026-12-28T20:00:00Z', '2026-12-29T15:00:00Z', '2026-12-29T20:00:00Z'], values: [1000, 1, 1, 1] }, history)
    expect(line.values.map((value) => value && Math.round(value))).toEqual([1000, 1029, null, 1048])
  })
  it('has nothing to say inside one day', () => {
    expect(marketLineFor({ dates: ['2026-12-29T15:00:00Z', '2026-12-29T20:00:00Z'], values: [1, 2] }, history)).toBeNull()
  })
})

it('puts the same money in the index on the same days', () => {
  const result = sameMoneyInMarket([
    { ticker: 'A', shares: 10, costBasis: 100, currentValue: 1300, purchaseDate: '2025-12-31' },
    { ticker: 'B', shares: 1, costBasis: 100, currentValue: 90 },
  ], history)
  expect(result).toMatchObject({ comparable: 1, total: 2, invested: 1000, holdingsValue: 1300 })
  expect(result.benchmarkValue).toBeCloseTo(1100)
})
