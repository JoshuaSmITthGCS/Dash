import { describe, expect, it } from 'vitest'
import { isNight, moodFor, weatherFor } from './skyMood.js'
import { ridgePixels } from './skyRenderer.js'

describe('moodFor', () => {
  it('clears as the day improves, storms as it worsens, and stays in range', () => {
    const moods = [-9, -2, -1, 0, 1, 9].map(moodFor)
    expect(moods).toEqual([...moods].sort((a, b) => a - b))
    expect([moods[0], moods.at(-1)]).toEqual([-1, 1])
  })

  it('treats an unknown day as a flat one, never as a loss', () => {
    expect(moodFor(null)).toBe(moodFor(0))
    expect(moodFor(undefined)).toBe(moodFor(0))
    expect(weatherFor(null, 12)).toBe('Light cloud')
  })
})

describe('weatherFor', () => {
  it('names the day, and names the best days differently at night', () => {
    expect([2, 0.9, 0, -0.6, -1.4, -3].map((pct) => weatherFor(pct, 12)))
      .toEqual(['Clear skies', 'Fair weather', 'Light cloud', 'Clouding over', 'Rain', 'Storm'])
    expect(weatherFor(2, 22)).toBe('Northern lights')
    expect([3, 12, 22].map(isNight)).toEqual([true, false, true])
  })
})

describe('ridgePixels', () => {
  it('scales each shape to a full row and copes with having none', () => {
    const pixels = ridgePixels([[0, 1]])
    expect([pixels[0], pixels[255], pixels.length]).toEqual([0, 255, 1024])
    expect(ridgePixels([]).every((value) => value > 0)).toBe(true)
  })
})
