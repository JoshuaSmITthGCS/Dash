import { describe, expect, it } from 'vitest'
import { FORMULAS } from './strategyFormulas.js'
import { BUILDER_RULE, COST, againstRandom, backtest, pick, prepare, schedule, usesFilings, withFilings, worstDrop } from './strategyLab.js'
import { fromParams, toParams } from './strategyRules.js'

const LENGTH = 40 // January 2018 to April 2021
const at = (index) => ({ year: 2018 + Math.floor(index / 12), month: index % 12 + 1 })
const stamp = (index, date) => `${at(index).year}-${String(at(index).month).padStart(2, '0')}-${date}`
const steady = (rate, start = 100) => Array.from({ length: LENGTH }, (_, i) => start * (1 + rate) ** i)
const company = (close, extra = {}) => ({
  name: 'Co', sector: 'Technology', close: [0, close], next: [0, close.map(() => 0)],
  traded: [0, close.map((_, i) => i % 500 + 1)], last: close[close.length - 1], ...extra,
})

function panel(tickers, market = steady(0)) {
  return prepare({
    as_of: '2021-05-20', months: Array.from({ length: LENGTH }, (_, i) => stamp(i, '28')),
    trade_days: Array.from({ length: LENGTH }, (_, i) => stamp(i + 1, '01')),
    pool_from: 0, score_from: 20, score_model_changed: '2026-08-24', coverage: {},
    market: { close: market, next: market.map(() => 0), above_200: market.map(() => 1), golden: market.map(() => 1), last: market[market.length - 1] },
    tickers,
  })
}

describe('strategy lab', () => {
  it('sells a stop at the first daily close through it', () => {
    const lab = panel({ FALL: company(steady(0)) })
    const stopped = { ...lab, lows: { FALL: { 11: [-500, -2500, -4000] } } }
    const [period] = backtest(stopped, { count: 1, lookback: 6, from: 0, stop: 0.2 }).periods
    expect(period.picks[0].change).toBeCloseTo(-0.25, 6)
    expect(period.change).toBeCloseTo((1 - COST) * 0.75 * (1 - COST) - 1, 6)
  })

  it('trails the best month-end and takes profit at a month-end', () => {
    const rise = steady(0).map((_, i) => i <= 11 ? 100 : i === 12 ? 160 : 160)
    const lab = panel({ UP: company(rise) })
    const trailed = { ...lab, lows: { UP: { 13: [-3000] } } }
    const trail = backtest(trailed, { count: 1, lookback: 6, from: 0, trail: 0.25 }).periods[0].picks[0]
    expect(trail.change).toBeCloseTo(1.6 * 0.7 - 1, 6)
    const take = backtest(lab, { count: 1, lookback: 6, from: 0, take: 0.5 }).periods[0].picks[0]
    expect(take.change).toBeCloseTo(0.6, 6)
  })

  it('ranks and filters on what was filed, and skips companies with no figure', () => {
    const filled = (value) => [0, Array(LENGTH).fill(value)]
    const lab = withFilings(panel({ A: company(steady(0)), B: company(steady(0)), C: company(steady(0)), D: company(steady(0)) }), {
      tickers: {
        A: { ey: filled(100), ebitev: filled(100), roic: filled(100), shares: filled(-30) },
        B: { ey: filled(-20), ebitev: filled(300), roic: filled(900), shares: filled(10) },
        C: { ey: filled(200), ebitev: filled(200), roic: filled(800), shares: filled(-80) },
      },
    })
    const names = (rule) => pick(lab, 20, { sort: 'cheap', count: 9, pool: 'traded500', need: 'none', ...rule }).map((item) => item.ticker)
    expect(names()).toEqual(['C', 'A', 'B'])
    expect(names({ sort: 'buyback' })).toEqual(['C', 'A'])
    expect(names({ sort: 'magic' }).sort()).toEqual(['A', 'B', 'C'])
    expect(names({ sort: 'magic', count: 2 })[0]).not.toBe('A')
    expect(names({ sort: 'biggest', need: 'profitable' })).toEqual([])
    expect(names({ sort: 'everything', need: 'profitable' })).toEqual(['A', 'C'])
    expect(usesFilings({ sort: 'winners', need: 'none' })).toBe(false)
    expect(usesFilings({ sort: 'winners', need: 'growing' })).toBe(true)
  })

  it('opens with a trailing stop and take profit, and remembers when they are turned off', () => {
    expect(fromParams(new URLSearchParams())).toEqual(BUILDER_RULE)
    const off = toParams({ ...BUILDER_RULE, trail: 0, take: 0 })
    expect(fromParams(off)).toMatchObject({ trail: 0, take: 0 })
    expect(fromParams(new URLSearchParams('count=3'))).toMatchObject({ trail: 0, take: 0 })
  })

  it('ranks on the signal close and pays the next session price', () => {
    const next = steady(0).map((_, i) => i === 11 ? 1000 : 0) // up 10% before the first buy
    const lab = panel({ UP: company(steady(0.05), { next: [0, next] }), FLAT: company(steady(0)) })
    const result = backtest(lab, { count: 1, lookback: 6, from: 0, start: 1 })
    expect(result.periods[0].start).toBe('2019-01-01')
    expect(result.periods[0].picks[0].ticker).toBe('UP')
    expect(result.periods[0].picks[0].change).toBeCloseTo(1.05 ** 12 / 1.1 - 1, 6)
  })

  it('never reads a price after the signal', () => {
    const crash = steady(0.05).map((value, i) => i > 11 ? value / 10 : value)
    const lab = panel({ UP: company(crash), FLAT: company(steady(0)) })
    expect(pick(lab, 11, { sort: 'winners', lookback: 11, skip: 0, count: 1, pool: 'traded500' })[0].ticker).toBe('UP')
  })

  it('charges for every trade and nothing for holding still', () => {
    const lab = panel({ FLAT: company(steady(0)) })
    expect(backtest(lab, { count: 1, lookback: 6, from: 0 }).final).toBeCloseTo(10000 * (1 - COST), 6)
  })

  it('sells after a fall and sits in cash until the next purchase', () => {
    const close = steady(0.01).map((value, i) => i < 12 ? value : i === 14 ? 60 : 30)
    const lab = panel({ FALL: company(close) })
    const [period] = backtest(lab, { count: 1, lookback: 6, from: 0, stop: 0.3 }).periods
    expect(period.picks[0].stopped).toBeTruthy()
    expect(period.picks[0].change).toBeGreaterThan(-0.75)
    expect(period.change).toBeCloseTo((1 - COST) ** 2 * (1 + period.picks[0].change) - 1, 6)
  })

  it('holds a company whose prices stopped at its last price and says so', () => {
    const lab = panel({ GONE: company(steady(0.02).slice(0, 15), { last: undefined }) })
    const [period] = backtest(lab, { count: 1, lookback: 6, from: 0 }).periods
    expect(period.picks[0].lost).toBeTruthy()
  })

  it('counts a three-year hold from the first purchase', () => {
    const lab = panel({ FLAT: company(steady(0)) })
    expect(schedule(lab, { sort: 'biggest', hold: 36, start: 1, from: 0 })).toEqual([11])
    expect(schedule(lab, { sort: 'biggest', hold: 12, start: 1, from: 0 })).toEqual([11, 23, 35])
  })

  it('keeps a five-month hold five months apart', () => {
    const lab = panel({ FLAT: company(steady(0)) })
    expect(schedule(lab, { sort: 'biggest', hold: 5, start: 1, from: 0 })).toEqual([11, 16, 21, 26, 31, 36])
  })

  it('gives a rule that picks at random no credit for luck', () => {
    const tickers = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`T${i}`, company(steady(0.01))]))
    const lab = panel(tickers)
    const result = backtest(lab, { count: 5, lookback: 6, from: 0 })
    const luck = againstRandom(lab, result, 20)
    expect(luck.typical).toBeCloseTo(result.perYear, 2)
    expect(againstRandom(lab, result, 20)).toEqual(luck)
  })

  it('measures the deepest fall from a high', () => {
    expect(worstDrop([100, 200, 50, 120])).toBe(-0.75)
  })

  it('keeps every listed rule the same through a link', () => {
    for (const { rule } of FORMULAS.filter((item) => !item.rule.tickers && !item.rule.index)) {
      expect(fromParams(toParams(rule))).toMatchObject(rule)
    }
    expect(fromParams(new URLSearchParams('count=999&sort=nope&stop=5'))).toMatchObject({ count: 5, sort: 'winners', stop: 0 })
    expect(fromParams(new URLSearchParams('count=17&stop=0.12&hold=5'))).toMatchObject({ count: 17, stop: 0.12, hold: 5 })
  })
})
