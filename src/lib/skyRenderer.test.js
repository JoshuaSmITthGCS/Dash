import { describe, expect, it } from 'vitest'
import { ridgeClearance, ridgeHeight, ridgePixels } from './skyRenderer.js'
import { skyHour } from './skyMood.js'

describe('sky geometry', () => {
  it('stands higher where the price was higher', () => {
    expect(ridgeHeight([0, 1], 1)).toBeGreaterThan(ridgeHeight([0, 1], 0))
    expect(ridgeHeight([0, 1], 2)).toBe(ridgeHeight([0, 1], 1))
  })

  it('lifts a label over rising land and not over falling land', () => {
    expect(ridgeClearance([0, 1], 0.2, 0.2)).toBeGreaterThan(0)
    expect(ridgeClearance([1, 0], 0.2, 0.2)).toBe(0)
  })

  it('draws rolling land rather than a flat line before any data arrives', () => {
    expect(new Set(ridgePixels([])).size).toBeGreaterThan(20)
  })

  it('uses the real hour unless a time of day is pinned', () => {
    expect(skyHour('now', new Date(2026, 0, 1, 9, 30))).toBe(9.5)
    expect(skyHour('night', new Date(2026, 0, 1, 9, 30))).toBe(22)
  })
})
