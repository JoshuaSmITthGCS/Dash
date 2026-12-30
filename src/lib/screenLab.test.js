import index from '../../public/data/validation/screen_lab.json'
import swing from '../../public/data/validation/screen_lab/swing.json'
import {
  TRIALS_KEY, blend, compareWeights, decodeScreen, firstTrialResult, ingredientVerdict, liveWeights,
  rankMatch, readTrials, shares, topPicks, trialVerdict, windowsSince, windowsToUse, writeTrials,
} from './screenLab.js'

const ingredients = [{ id: 'a', weight: 0.5, group: null }, { id: 'b', weight: 0.5, group: null }]
const screen = { ingredients, top_count: 2, horizon_days: 14 }
// Ingredient a gets the order right, b gets it backwards.
const window = (start, end, frozen = false) => ({ start, end, frozen,
  legs: [[5, 1], [4, 2], [3, 3.5], [2, 4], [1, 5]], forward: [0.05, 0.04, 0.03, 0.02, 0.01] })

describe('screen lab', () => {
  it('reads the published files', () => {
    const data = decodeScreen(swing)
    const entry = index.screens.find((item) => item.id === 'swing')
    expect(data.latest.legs).toHaveLength(data.latest.tickers.length)
    expect(data.windows[0].legs).toHaveLength(data.windows[0].forward.length)
    expect(topPicks(data.latest, entry, liveWeights(entry.ingredients))).toHaveLength(entry.top_count)
  })

  it('reweights around missing readings, inside groups first when there are groups', () => {
    expect(blend([10, null], ingredients, { a: 0.2, b: 0.8 })).toBe(10)
    expect(blend([null, null], ingredients, { a: 1, b: 1 })).toBeNull()
    const grouped = [{ id: 'a', group: 'x' }, { id: 'b', group: 'x' }, { id: 'c', group: 'y' }]
    expect(blend([10, null, 0], grouped, { a: 0.25, b: 0.25, c: 0.5 })).toBeCloseTo(5)
  })

  it('compares trial weights with the live ones on the same windows', () => {
    const result = compareWeights([window('2026-09-01', '2026-09-15'), window('2026-09-15', '2026-09-29')], screen, { a: 1, b: 0 })
    expect(result.ordering).toBeCloseTo(1)
    expect(result.orderingChange).toBeGreaterThan(0)
    expect(result.top).toBeCloseTo(0.045)
    expect(compareWeights([], screen, { a: 1, b: 0 })).toBeNull()
    expect(compareWeights([window('2026-09-01', '2026-09-15')], screen, { a: 0, b: 0 })).toBeNull()
  })

  it('holds every verdict until the evidence is ready and beyond chance', () => {
    const strong = { orderingChange: 0.2, orderingError: 0.05 }
    expect(trialVerdict(strong, false)).toBe('early')
    expect(trialVerdict(strong, true)).toBe('better')
    expect(trialVerdict({ orderingChange: 0.2, orderingError: 0.3 }, true)).toBe('unclear')
    expect(ingredientVerdict(strong, true)).toBe('hurts')
    expect(ingredientVerdict({ orderingChange: -0.2, orderingError: 0.05 }, true)).toBe('helps')
  })

  it('credits a saved trial only with clean windows that began after it was saved', () => {
    const windows = [window('2026-09-01', '2026-09-15'), window('2026-09-15', '2026-09-29', true), window('2026-09-29', '2026-10-13')]
    expect(windowsSince(windows, '2026-09-10').map((item) => item.start)).toEqual(['2026-09-29'])
    expect(windowsToUse(windows, { verdict_ready: true })).toHaveLength(2)
    expect(windowsToUse(windows, { verdict_ready: false })).toHaveLength(3)
    expect(firstTrialResult(windows, screen, '2026-10-14')).toBe('2026-11-10')
  })

  it('keeps saved trials and ignores damaged ones', () => {
    const trial = { id: '1', screen: 'swing', name: 'Mine', savedOn: '2026-12-30', weights: { a: 1 } }
    expect(writeTrials([trial, { ...trial, weights: { a: 'x' } }])).toBe(true)
    expect(readTrials()).toEqual([trial])
    localStorage.setItem(TRIALS_KEY, 'not json')
    expect(readTrials()).toEqual([])
    localStorage.removeItem(TRIALS_KEY)
  })

  it('turns weights into shares and matches orders', () => {
    expect(shares({ a: 0.3, b: 0.1 })).toEqual({ a: expect.closeTo(0.75), b: expect.closeTo(0.25) })
    expect(shares({ a: 0, b: 0 })).toEqual({ a: 0, b: 0 })
    expect(rankMatch([1, 2, 3, 4, 5], [5, 4, 3, 2, 1])).toBeCloseTo(-1)
    expect(rankMatch([1, 1, 1, 1, 1], [5, 4, 3, 2, 1])).toBeNull()
  })
})
