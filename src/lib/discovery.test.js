import { describe, expect, it } from 'vitest'
import {
  METRICS, applyRules, bestTickers, buildCase, buildCompanies, companyOfTheDay, decodeRules, encodeRules, explainChange, figuresDisagree,
  indexedPrices, insiderTrades, metricText, metricValue, openQuestions, runFinds, sectorStanding, STARTER_SCREENS, MAP_PRESETS,
} from './discovery.js'

const row = (ticker, fields = {}) => ({ ticker, name: ticker, sector: 'Technology', score: 60, ...fields })

describe('measures', () => {
  it('converts published fractions to percent and hides meaningless multiples', () => {
    expect(metricText(row('A', { revenue_growth: 0.123 }), 'revenueGrowth')).toBe('12.3%')
    expect(metricText(row('A', { revenue_growth: -0.184 }), 'revenueGrowth')).toBe('−18.4%')
    expect(metricValue(row('A', { forward_pe: -8 }), 'forwardPe')).toBeNull()
    expect(metricText(row('A'), 'forwardPe')).toBe('–')
  })
  it('does not read cash flow yield for banks and insurers', () => {
    expect(metricValue(row('BANK', { sector: 'Financial Services', free_cash_flow_yield: 0.24 }), 'fcfYield')).toBeNull()
  })
  it('only names real measures in starter screens and map presets', () => {
    for (const screen of STARTER_SCREENS) expect(screen.rules.length).toBe(3)
    for (const preset of MAP_PRESETS) { expect(METRICS[preset.x]).toBeTruthy(); expect(METRICS[preset.y]).toBeTruthy() }
  })
})

describe('companies', () => {
  it('drops funds and unscored rows, and flags figures in mixed currencies', () => {
    const companies = buildCompanies({ screen_universe: [row('A'), row('FUND', { is_etf: true }), row('NONE', { score: null }), row('TSM', { free_cash_flow_yield: 0.578 })] }, { companies: { A: { scores: [1] } } }, null)
    expect(companies.map((item) => item.ticker)).toEqual(['A', 'TSM'])
    expect(companies[0].discovery.scores).toEqual([1])
    expect(companies[1].suspect).toBe(true)
    expect(figuresDisagree({ price_to_sales: 3, ev_to_sales: 51 })).toBe(true)
    expect(figuresDisagree({ price_to_sales: 3, ev_to_sales: 3.4 })).toBe(false)
  })
  it('reads insider trades from the pipeline note', () => {
    expect(insiderTrades({ discovery: { notes: ['2 insiders bought $0.5M on the open market, most recently 15 days ago'] } })).toEqual({ people: 2, side: 'bought', amount: '$0.5M', daysAgo: 15 })
    expect(insiderTrades({ discovery: { notes: ['Short interest fell'] } })).toBeNull()
  })
  it('names only the categories that moved the way the score did', () => {
    expect(explainChange({ discovery: { change: { score: 6, categories: { valuation: 24, growth: -9, profitability: 1.2 } } } })).toBe('Mostly because valuation rose 24 points.')
  })
})

describe('finds', () => {
  const climber = row('UP', { discovery: { change: { score: 6, categories: { valuation: 20 } } }, analyst_count: 3, score: 70 })
  it('lists matches with a reason and leaves suspect rows out', () => {
    const finds = runFinds([climber, { ...climber, ticker: 'BAD', suspect: true }], '2026-12-29')
    const climbing = finds.find((find) => find.id === 'climbing')
    expect(climbing.matches.map((match) => match.row.ticker)).toEqual(['UP'])
    expect(climbing.matches[0].why).toMatch(/^Up 6 to 70\./)
  })
  it('picks one company a day from those in two or more finds', () => {
    const finds = runFinds([climber, row('ONE', { analyst_count: 2, score: 80 })], '2026-12-29')
    expect(companyOfTheDay(finds, '2026-12-29').row.ticker).toBe('UP')
    expect(companyOfTheDay([], '2026-12-29')).toBeNull()
  })
})

describe('screens', () => {
  it('survives a round trip through a link and ignores nonsense', () => {
    const rules = [{ metric: 'fromHigh', op: 'max', value: -30.5 }, { metric: 'score', op: 'min', value: 60 }]
    expect(decodeRules(encodeRules(rules))).toEqual(rules)
    expect(decodeRules('nope.min.3~score.min.~score.over.4~constructor.min.1')).toEqual([])
  })
  it('needs every rule met, and treats a missing or suspect figure as not met', () => {
    const rows = [row('A', { score: 80 }), row('B', { score: 50 }), row('C', { score: 80, sector: 'Energy' }), row('D', { score: 90, suspect: true })]
    const rules = [{ metric: 'score', op: 'min', value: 70 }]
    expect(applyRules(rows, { rules }).map((item) => item.ticker)).toEqual(['A', 'C'])
    expect(applyRules(rows, { rules, sector: 'Energy' }).map((item) => item.ticker)).toEqual(['C'])
    expect(applyRules(rows, { rules: [{ metric: 'roic', op: 'max', value: 99 }] })).toEqual([])
  })
})

describe('peers', () => {
  const peers = Array.from({ length: 10 }, (_, index) => row(`P${index}`, { forward_pe: 10 + index, revenue_growth: index / 100 }))
  const cheap = row('ME', { forward_pe: 5, revenue_growth: -0.1 })
  it('ranks in the direction that is good', () => {
    expect(sectorStanding(cheap, [cheap, ...peers], 'forwardPe').beats).toBe(100)
    expect(sectorStanding(cheap, [cheap, ...peers.slice(0, 5)], 'forwardPe')).toBeNull()
  })
  it('argues both sides in plain direction words', () => {
    const argument = buildCase(cheap, [cheap, ...peers])
    expect(argument.for[0]).toMatch(/^Lower forward P\/E than 99%/)
    expect(argument.against[0]).toMatch(/^Lower revenue growth than 99%/)
  })
  it('always leaves the reader with a question', () => {
    expect(openQuestions(cheap)).toEqual(['Sales shrank 10%. Is that a cycle or a trend?', 'What would have to happen for you to sell it?'])
  })
})

describe('side by side', () => {
  it('marks a leader, but never a suspect row or an all-round tie', () => {
    const rows = [row('A', { forward_pe: 9 }), row('B', { forward_pe: 20 }), row('C', { forward_pe: 1, suspect: true })]
    expect([...bestTickers(rows, 'forwardPe')]).toEqual(['A'])
    expect(bestTickers(rows, 'score').size).toBe(0)
    expect(bestTickers(rows, 'beta').size).toBe(0)
  })
  it('starts every line in the first week they all have', () => {
    const a = row('A', { discovery: { prices: [10, 20, 30] } })
    const b = row('B', { discovery: { prices: [null, 5, 10] } })
    expect(indexedPrices(a, [a, b])).toEqual([null, 100, 150])
    expect(indexedPrices(b, [a, b])).toEqual([null, 100, 200])
  })
})
