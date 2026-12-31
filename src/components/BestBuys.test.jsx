import { readFileSync } from 'node:fs'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BestBuys from './BestBuys.jsx'
import { bestBuys, cautions, crowding, eraNote, pastRecord, plan, reasons, testedReturn } from '../lib/bestBuys.js'
import { everyStart, pickFacts } from '../lib/strategyLab.js'
import { shownList } from '../lib/monthlyPicks.js'
import { useData } from '../lib/useData.js'

vi.mock('../lib/useData.js', () => ({ useData: vi.fn() }))

const facts = { months: 12, skipped: 1, gain: 2.72, last_month: -0.21, swing: 86, under_high: 43, checks: 8, profitable: true, sales: 0.4 }

describe('best buys sentences', () => {
  it('gives reasons and warnings from the figures, and drops what is missing', () => {
    expect(reasons(facts, '2026-11-30')).toEqual(['Up 272% in the 11 months to the end of October', 'Profitable, with sales up 40% in a year', 'Passes 8 of 9 financial health checks'])
    expect(cautions(facts)).toEqual(['it fell 21% in the last month', 'its price swings are large'])
    expect(reasons({ months: 6, skipped: 0, gain: 0.5, checks: null, profitable: null, sales: null }, '2026-11-30')).toEqual(['Up 50% in 6 months'])
    expect(cautions({ last_month: null, swing: null, sales: null, profitable: null })).toEqual([])
  })

  it('names the months to buy and sell, across a year end', () => {
    expect(plan('2026-12', { months: 3, rule: {} })).toBe('Buy at the start of December, sell at the start of March.')
    expect(plan('2026-12', { months: 1, rule: { trail: 0.2 } })).toMatch(/sell at the start of January, or sooner if it closes 20% under/)
    expect(plan('2026-12', { months: 3, rule: { stop: 0.1, take: 3 } })).toMatch(/closes 10% under what you paid or is up 300% at the start of a month\.$/)
  })

  it('warns when a list leans on one sector', () => {
    const energy = { sector: 'Energy' }
    expect(crowding([energy, energy, energy, { sector: 'Technology' }])).toMatch(/^3 of the 4 are Energy/)
    expect(crowding([energy, energy, { sector: 'Technology' }, { sector: 'Healthcare' }])).toBeNull()
    expect(crowding([energy, energy])).toBe('Only 2 companies, so one bad pick hurts a lot. Both are Energy companies, so they may fall together.')
  })

  it('puts the figure without hindsight beside the tested return', () => {
    expect(testedReturn({ tested: { per_year: 0.93, market_per_year: 0.136, fair_per_year: 0.61 } }))
      .toBe('It made 93% a year in the test, against 14% for the S&P 500, but 61% when it could not know which companies would survive.')
    const split = { after: { per_year: 1.13, market_per_year: 0.136 }, before: { per_year: 0.06, market_per_year: 0.087 }, since: '2006-01-03' }
    expect(eraNote({ tested: { ...split, crash: { change: -0.6, market: -0.34 } } }))
      .toBe('Before 2018 it made 6% a year against 9% for the S&P 500, and since then 113% against 14%. In 2008 it lost 60%, against 34% for the index.')
    expect(eraNote({ tested: { ...split, before: null, since: '2012-07-02', crash: null } })).toBe('Its test starts in 2012, so it has never been through a crash like 2008.')
    expect(eraNote({ tested: { per_year: 0.9 } })).toBe('')
  })

  it('states the past record with its losses', () => {
    expect(pastRecord({ lists: 100, beat: 60, lost: 30, typical: 0.05, typical_market: -0.01, worst: -0.4 }, 3))
      .toBe('Of 100 past lists held 3 months, 60 beat the S&P 500 and 30 lost money. The typical list made +5.0%, against −1.0% for the index. The worst lost 40%.')
  })
})

describe('list figures', () => {
  const months = 6
  const company = { ticker: 'A', name: 'A', sector: 'X', lastSeen: months, close: [10, 11, 12, 13, 14, 15], buy: [10, 11, 12, 13, 14, 15],
    mark: [10, 11, 12, 13, 14, 15, 16], vol: Array(months).fill(20), high: Array(months).fill(5), traded: Array(months).fill(1),
    facts: { fscore: Array(months).fill(8), ey: Array(months).fill(40), sales: Array(months).fill(52) } }

  it('reads a pick at its own month-end', () => {
    expect(pickFacts(company, 3, { lookback: 2, skip: 1 })).toEqual({ months: 2, skipped: 1, gain: 0.0909, last_month: 0.0833, swing: 20, under_high: 5, checks: 8, profitable: true, sales: 0.052 })
    expect(pickFacts(company, 1, { lookback: 3 }).gain).toBeNull()
  })

  it('counts each finished list once, whichever month it started', () => {
    const dates = ['2026-01-02', '2026-02-02', '2026-03-02', '2026-04-01', '2026-05-01', '2026-06-01', '2026-06-30']
    const lab = { length: months, companies: [company], dates, asOf: dates.at(-1), poolFrom: 0, scoreFrom: 0, trends: {}, market: [100, 100, 100, 100, 100, 100, 100] }
    const result = everyStart(lab, { sort: 'winners', lookback: 1, count: 1, hold: 2 })
    // Bought in months 1 to 3 and held two months. Lists bought in 4 and 5 have not finished.
    expect(result).toMatchObject({ lists: 3, beat: 3, lost: 0, typical_market: 0 })
  })
})

describe('BestBuys', () => {
  const published = JSON.parse(readFileSync('public/data/monthly-picks.json', 'utf8'))
  beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-30T17:00:00Z') }))
  afterEach(() => vi.useRealTimers())
  const show = (data, props) => { useData.mockReturnValue({ data, loading: false }); render(<MemoryRouter><BestBuys {...props} /></MemoryRouter>) }

  it('shows each hold length from the published file with a reason for every pick', () => {
    show(published)
    const lists = bestBuys(shownList(published))
    expect(lists.map((list) => list.id)).toEqual(['1m', '3m', '6m', 'momentum'])
    for (const list of lists) {
      fireEvent.click(screen.getByRole('button', { name: list.tab }))
      for (const pick of list.rule.picks) {
        const card = screen.getAllByRole('link').find((link) => link.getAttribute('href') === `/stock/${pick.ticker}`).closest('li')
        expect(within(card).getAllByRole('listitem').length).toBeGreaterThan(0)
      }
    }
  })

  it('shows today’s score and copes with a file that has no such lists yet', () => {
    const pick = bestBuys(shownList(published))[0].rule.picks[0]
    show(published, { companies: [{ ticker: pick.ticker, score: 61.6 }] })
    expect(screen.getByText(/Score today 62/)).toBeInTheDocument()
    show({ ...published, upcoming: null, rules: published.rules.map((rule) => ({ ...rule, horizon: undefined })) })
    expect(screen.getByText(/appear after the next monthly refresh/)).toBeInTheDocument()
  })
})
