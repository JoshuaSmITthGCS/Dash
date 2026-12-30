import { describe, expect, it } from 'vitest'
import { buildSceneData, shapeOf } from './sceneData.js'

const closes = Array.from({ length: 40 }, (_, index) => 100 + index)
const report = {
  research: [{ ticker: 'AAA', score: 91.4, sector: 'Energy', history: { closes } }, { ticker: 'BBB', score: 60, history: { closes: [1, 2] } }],
  screen_universe: [{ ticker: 'CCC', score: 45, sector: 'Utilities' }, { ticker: 'DDD', score: null }],
}

describe('shapeOf', () => {
  it('scales a series to 0..1 at a fixed length', () => {
    const shape = shapeOf(closes, 10)
    expect(shape).toHaveLength(10)
    expect([shape[0], shape.at(-1)]).toEqual([0, 1])
  })

  it('refuses a series with no shape rather than inventing one', () => {
    expect(shapeOf([1, 2, 3])).toBeNull()
    expect(shapeOf(Array(20).fill(5))).toBeNull()
    expect(shapeOf(null)).toBeNull()
  })
})

describe('buildSceneData', () => {
  it('draws only companies that have a price history and a score', () => {
    const scene = buildSceneData(report, null, ['CCC'])
    expect(scene.ridges.map((row) => row.ticker)).toEqual(['AAA'])
    expect(scene.stars).toEqual([
      { score: 91, sector: 'Energy', held: false }, { score: 60, sector: 'Other', held: false }, { score: 45, sector: 'Utilities', held: true },
    ])
  })

  it('never stores a balance, because the scene is written to the device', () => {
    const balances = closes.map((close) => close * 1234.5)
    const scene = buildSceneData(report, balances)
    expect(Math.max(...scene.portfolio)).toBe(1)
    expect(JSON.stringify(scene)).not.toContain('123450')
  })

  it('has nothing to draw without histories', () => {
    expect(buildSceneData({ research: [] })).toBeNull()
  })
})
