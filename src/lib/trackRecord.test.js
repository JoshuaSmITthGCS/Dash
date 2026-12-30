import changes from '../../public/data/changes.json'
import lab from '../../public/data/validation/ingredient_lab.json'
import { allOn, eventText, holdingChanges, isMeasured, labResult, pointsAhead, signed, stageHistory } from './trackRecord.js'

describe('formatting', () => {
  it('signs values and never prints a missing one as zero', () => {
    expect(signed(0.0314)).toBe('+3.1%')
    expect(signed(-0.05)).toBe('−5.0%')
    expect(signed(null)).toBe('–')
    expect(pointsAhead(-0.029)).toBe('−2.9 pts')
  })
})

describe('stageHistory', () => {
  const board = { from_stage: { early: { count: 220, ahead: -0.02, beat_share: 0.46 }, ran: { count: 7, ahead: 0.05, beat_share: 0.7 } } }
  it('says which side of the index earlier flags landed on', () => {
    expect(stageHistory(board, 'early')).toBe('220 earlier flags bought at this point finished 2.0 pts behind the S&P 500 on average, and 46% beat it.')
  })
  it('warns when there are too few to rely on', () => {
    expect(stageHistory(board, 'ran')).toMatch(/too few to rely on/)
    expect(stageHistory(board, 'fell')).toMatch(/No earlier flag/)
  })
})

describe('ingredient lab', () => {
  const everything = allOn(lab.ingredients)
  it('finds a published result for every switch a source measured', () => {
    for (const source of Object.values(lab.sources)) {
      for (const item of lab.ingredients.filter(({ id }) => isMeasured(source, id))) {
        expect(labResult(source, lab.ingredients, everything & ~item.bit)).toBeTruthy()
      }
    }
  })
  it('gives the same answer whether an unmeasured ingredient is on or off', () => {
    const source = lab.sources.backtest
    const item = lab.ingredients.find(({ id }) => !isMeasured(source, id))
    expect(labResult(source, lab.ingredients, everything & ~item.bit)).toBe(labResult(source, lab.ingredients, everything))
  })
  it('has no result once nothing measured is left on', () => {
    expect(labResult(lab.sources.live, lab.ingredients, 0)).toBeNull()
  })
})

describe('holdingChanges', () => {
  const data = { since: { week: '2026-12-18', month: '2026-11-27' }, companies: {
    BIG: { score: 82, stance: 'X', week: { score: 9, price: 0.1, sp500: 0.01, why: [] }, events: [{ date: '2026-12-22', kind: 'crossed_80', up: true }] },
    OLD: { score: 60, stance: 'X', week: { score: 0.2, price: 0, sp500: 0, why: [] }, month: { score: -5, price: 0, sp500: 0, why: [] }, events: [{ date: '2026-12-01', kind: 'rating', from: 'A', to: 'B' }] },
  } }
  it('puts the biggest news first and leaves out funds', () => {
    expect(holdingChanges(['old', 'VTI', 'BIG', 'BIG'], data).map((item) => item.ticker)).toEqual(['BIG', 'OLD'])
  })
  it('only shows events inside the chosen period', () => {
    expect(holdingChanges(['OLD'], data, 'week')[0].events).toEqual([])
    expect(holdingChanges(['OLD'], data, 'month')[0].events).toHaveLength(1)
  })
  it('can word every kind of published event', () => {
    const kinds = new Set()
    for (const company of Object.values(changes.companies)) for (const event of company.events) {
      kinds.add(event.kind)
      expect(eventText(event, {})).not.toMatch(/undefined|NaN/)
    }
    expect(kinds.size).toBeGreaterThan(2)
  })
})
