import { describe, expect, it } from 'vitest'
import { earliest, eras, prepare, DEFAULT_RULE } from './strategyLab.js'
import { joinFilings, joinPrices, joinStops } from './strategyLabEarly.js'

const market = (close, last) => ({ close, next: close.map(() => 0), above_200: close.map(() => 1), golden: close.map(() => 1), ...(last ? { last } : {}) })
const newer = () => ({
  as_of: '2016-12-30', months: ['2016-08-31', '2016-09-30', '2016-10-31', '2016-11-30'],
  trade_days: ['2016-09-01', '2016-10-03', '2016-11-01', '2016-12-01'], pool_from: 3, score_from: 2,
  market: market([200, 202, 204, 206], 208), coverage: {},
  tickers: {
    KEPT: { name: 'Kept', sector: 'Energy', close: [0, [50, 55, 60, 66]], next: [0, [0, 0, 0, 0]], traded: [3, [7]], last: 70 },
    LATE: { name: 'Late', sector: null, close: [2, [30, 33]], next: [2, [0, 0]], last: 31 },
  },
})
// Three months before the newer file and three beside it. KEPT is on twice the newer price scale.
const early = {
  months: ['2016-05-31', '2016-06-30', '2016-07-29', '2016-08-31', '2016-09-30', '2016-10-31'],
  trade_days: ['2016-06-01', '2016-07-01', '2016-08-01', '2016-09-01', '2016-10-03', '2016-11-01'],
  joins_at: 3, pool_from: 1, ranks_to: 5, facts_from: { ey: 2 }, market: market([90, 95, 98, 100, 101, 102]),
  tickers: {
    KEPT: { name: 'Old name', sector: null, close: [0, [80, 88, 96, 100, 111, 120]], next: [0, [5, 5, 5, 5, 5, 5]], traded: [1, [3, 3, 3, 4, 4]] },
    GONE: { name: 'Gone', sector: 'Energy', close: [0, [10, 11, 12, 13, 14, 15]], next: [0, [0, 0, 0, 0, 0, 0]], traded: [1, [1, 1, 1, 1, 1]] },
  },
}

describe('joining the early years', () => {
  const data = joinPrices(newer(), early)

  it('puts old prices on the newer scale and keeps the newer ones', () => {
    expect(data.months).toHaveLength(7)
    expect(data.tickers.KEPT).toMatchObject({ name: 'Kept', close: [0, [40, 44, 48, 50, 55, 60, 66]], next: [0, [5, 5, 5, 0, 0, 0, 0]], traded: [1, [3, 3, 3, 4, 4, 7]] })
    expect(data.tickers.LATE.close).toEqual([5, [30, 33]])
    expect(data.market.close).toEqual([180, 190, 196, 200, 202, 204, 206])
    expect(data).toMatchObject({ pool_from: 1, score_from: 5, value_from: 6 })
  })

  it('keeps a company that is gone today until its prices end', () => {
    const lab = prepare(data)
    expect(lab.byTicker.get('GONE').lastSeen).toBe(5)
    expect(lab.byTicker.get('KEPT').lastSeen).toBe(lab.length)
  })

  it('makes a rule wait for the figures it reads', () => {
    const lab = prepare(data)
    const first = (rule) => earliest(lab, { ...DEFAULT_RULE, sort: 'everything', ...rule })
    expect(first({})).toBe(1)
    expect(first({ need: 'profitable' })).toBe(2)
    expect(first({ sort: 'cheap' })).toBe(6)
  })

  it('adds the early filings and lows, but no lows for a company priced monthly since', () => {
    const filed = joinFilings({ months: 4, tickers: { KEPT: { ey: [0, [9, 9, 9, 9]] } } }, { tickers: { KEPT: { ey: [2, [1, 1]] }, GONE: { ey: [3, [2]] } } }, data)
    expect(filed.tickers.KEPT.ey).toEqual([2, [1, 9, 9, 9, 9]])
    const stops = joinStops({ tickers: { LATE: { 3: [-5] } } }, { tickers: { KEPT: { 1: [-2] }, GONE: { 4: [-3] } } }, data)
    expect(stops.tickers).toEqual({ GONE: { 4: [-3] }, LATE: { 6: [-5] } })
  })

  it('leaves the newer file alone when the two do not meet', () => {
    const alone = newer()
    expect(joinPrices(alone, null)).toBe(alone)
    expect(joinPrices(alone, { ...early, joins_at: 2 })).toBe(alone)
  })
})

it('splits a result at 2018 and reads 2008', () => {
  const result = { dates: ['2007-01-03', '2008-01-02', '2018-01-02', '2019-01-02'], values: [100, 100, 200, 300], market: [100, 100, 100, 110],
    byYear: [{ year: '2008', change: -0.5, market: -0.4 }] }
  const { before, after, crash } = eras(result)
  expect(before.perYear).toBeCloseTo(2 ** (1 / 11) - 1, 4)
  expect(after.perYear).toBeCloseTo(0.5, 3)
  expect(crash).toEqual({ change: -0.5, market: -0.4 })
  expect(eras({ ...result, dates: ['2018-02-01', '2018-05-01', '2018-09-04', '2019-03-01'], byYear: [] })).toMatchObject({ before: null, crash: null })
})
