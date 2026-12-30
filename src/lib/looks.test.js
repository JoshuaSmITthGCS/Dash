import { describe, expect, it } from 'vitest'
import { contrast, decodeLook, DEFAULT_LOOK, encodeLook, lookTokens, matchesLook, PALETTES, PRESET_LOOKS, sanitizeLook } from './looks.js'

const SURFACES = ['--surface-canvas-bg', '--surface-card-bg', '--surface-shelf-bg', '--surface-raised-bg', '--surface-sheet-bg']
const INKS = ['--text-primary', '--text-secondary', '--text-tertiary', '--text-faint', '--accent', '--positive', '--negative', '--warning']

describe('looks', () => {
  const cases = Object.keys(PALETTES).flatMap((palette) => ['dark', 'light'].map((mode) => [palette, mode]))

  it.each(cases)('keeps %s/%s text at AA on every surface', (palette, mode) => {
    // Extreme custom accents included: the picker accepts anything.
    for (const accent of [null, '#000000', '#ffffff', '#ffff00', '#0000ff', '#808080']) {
      const tokens = lookTokens({ palette, mode, accent })
      for (const ink of INKS) for (const surface of SURFACES) {
        expect(contrast(tokens[ink], tokens[surface]), `${ink} on ${surface}, accent ${accent}`).toBeGreaterThanOrEqual(4.5)
      }
      expect(contrast(tokens['--accent-ink'], tokens['--accent'])).toBeGreaterThanOrEqual(4.5)
      expect(contrast(tokens['--tile-ink'], tokens['--tile-bg'])).toBeGreaterThanOrEqual(4.5)
      expect(contrast(tokens['--pill-positive-ink'], tokens['--positive'])).toBeGreaterThanOrEqual(4.5)
      expect(contrast(tokens['--pill-negative-ink'], tokens['--negative'])).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('round-trips a look code and rejects junk', () => {
    const look = { ...DEFAULT_LOOK, palette: 'ember', backdropStrength: 60 }
    expect(decodeLook(encodeLook(look))).toEqual(look)
    expect(decodeLook('hello')).toBeNull()
    expect(decodeLook('VS1.%%%')).toBeNull()
  })

  it('drops unknown values from a pasted look', () => {
    expect(sanitizeLook({ palette: 'nope', customAccent: 'red;}', backdropStrength: 900, glass: 'clear', extra: 1 }))
      .toEqual({ backdropStrength: 100, glass: 'clear' })
  })

  it('ships distinct, complete presets', () => {
    for (const preset of PRESET_LOOKS) {
      expect(sanitizeLook(preset.look)).toEqual(preset.look)
      expect(PRESET_LOOKS.filter((other) => matchesLook(preset.look, other.look))).toHaveLength(1)
    }
  })
})
