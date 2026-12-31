import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { briefsFrom, dayAgainstMarket, editionName, fromTheArchives, frontStory, issueNumber, marketListings, neighbors, pageFor, PAGES, shortName } from './edition.js'

const money = (value) => `$${value.toFixed(2)}`

describe('page numbers', () => {
  it('lists only routes the app serves, each once', () => {
    const app = readFileSync('src/App.jsx', 'utf8')
    for (const page of PAGES) expect(app, page.path).toContain(`path="${page.path}"`)
    expect(new Set(PAGES.map((page) => page.path)).size).toBe(PAGES.length)
  })
  it('numbers a page by section and falls back to the page it sits under', () => {
    expect(pageFor('/')).toMatchObject({ number: 'A1' })
    expect(pageFor('/portfolio/performance/')).toMatchObject({ number: 'B2', section: 'B' })
    expect(pageFor('/research/something')).toMatchObject({ number: 'C1' })
    expect(pageFor('/nowhere')).toBeNull()
  })
  it('turns to the pages either side', () => {
    expect(neighbors(pageFor('/'))).toMatchObject({ next: { path: '/portfolio' } })
    expect(neighbors(pageFor('/')).previous).toBeUndefined()
    expect(neighbors(PAGES.at(-1)).next).toBeUndefined()
  })
})

describe('edition line', () => {
  it('counts issues from the first day of live tracking', () => {
    expect(issueNumber(new Date(2026, 6, 20, 9))).toBe(1)
    expect(issueNumber(new Date(2026, 6, 21, 23))).toBe(2)
  })
  it('names the edition', () => {
    expect(editionName(new Date(2026, 11, 30, 8))).toBe('Morning edition')
    expect(editionName(new Date(2026, 11, 30, 19))).toBe('Evening edition')
    expect(editionName(new Date(2027, 0, 2, 8))).toBe('Weekend edition')
  })
})

describe('front page sentences', () => {
  it('sets the day beside the index', () => {
    expect(dayAgainstMarket(-0.39, -0.31)).toBe('The S&P 500 fell 0.31%, so you trailed it by 0.08 points.')
    expect(dayAgainstMarket(1, -0.5)).toBe('The S&P 500 fell 0.50%, so you beat it by 1.5 points.')
    expect(dayAgainstMarket(1, null)).toBeNull()
  })
  it('says so when everything moved the same way', () => {
    const down = frontStory({ money, moves: [{ name: 'A', pct: -0.1, dollars: -5 }, { name: 'B', pct: -2, dollars: -50 }] })
    expect(down).toHaveLength(1)
    expect(down[0].text).toBe('Every one of your holdings fell. A held up best, down 0.10%, and B fell the most, down 2.00%. In dollars, B cost you the most, $50.00.')
    const mixed = frontStory({ money, moves: [{ name: 'A', pct: 1, dollars: 5 }, { name: 'B', pct: -2, dollars: -50 }] })
    expect(mixed[0].text).toContain('A had the best day of your holdings and B the worst.')
  })
  it('drops what it has no figures for', () => { expect(frontStory({ money })).toEqual([]) })
  it('shortens names without leaving half a word', () => {
    expect(shortName('Taiwan Semiconductor Manufactur')).toBe('Taiwan Semiconductor')
    expect(shortName('ExxonMobil Holdings Corporation')).toBe('ExxonMobil Holdings')
    expect(shortName('Apple Inc.')).toBe('Apple')
    expect(shortName('The Cigna Group')).toBe('Cigna')
    expect(shortName('The Travelers Companies, Inc.')).toBe('The Travelers Companies')
  })
})

describe('listings and briefs', () => {
  const history = { dates: ['2025-12-29', '2026-11-27', '2026-12-28', '2026-12-29'], closes: [100, 110, 120, 126] }
  it('measures day, month and year from closes', () => {
    const [row] = marketListings({ SPY: history })
    expect(row.day).toBeCloseTo(5)
    expect(row.month).toBeCloseTo((126 / 110 - 1) * 100)
    expect(row.year).toBeCloseTo(26)
  })
  it('only looks back as far as the prices go', () => {
    const archive = fromTheArchives(history)
    expect(archive).toHaveLength(1)
    expect(archive[0].year).toBe('2025')
    expect(archive[0].value).toBeCloseTo(1260)
  })
  it('takes turns between kinds of change on the latest day', () => {
    const event = (kind, date = '2026-12-29') => ({ events: [{ kind, date }], score: 80 })
    const { date, items } = briefsFrom({ companies: { A: event('crossed_80'), B: event('crossed_80'), C: event('rating'), D: event('rating', '2026-12-28') } }, new Map([['A', 'A'], ['B', 'B'], ['C', 'C'], ['D', 'D']]))
    expect(date).toBe('2026-12-29')
    expect(items.map((item) => item.ticker)).toEqual(['A', 'C', 'B'])
  })
})
