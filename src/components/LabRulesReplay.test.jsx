import { readFileSync } from 'node:fs'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import LabRulesReplay, { recent } from './LabRulesReplay.jsx'
import { SAVED_KEY } from '../lib/strategyRules.js'
import { useData } from '../lib/useData'

vi.mock('../lib/useData', () => ({ useData: vi.fn() }))

const read = (name) => JSON.parse(readFileSync(`public/data/${name}`, 'utf8'))

describe('LabRulesReplay', () => {
  afterEach(() => localStorage.clear())

  it('reads the last months of a replay', () => {
    expect(recent({ values: [1, 2, 3], market: [1, 1, 2] }, 1)).toEqual({ change: 0.5, market: 1 })
    expect(recent({ values: [1, 2], market: [1, 1] }, 3)).toBeNull()
  })

  it('shows the top ready-made rule and every saved rule', () => {
    localStorage.setItem(SAVED_KEY, JSON.stringify(['count=3', 'count=10']))
    const files = Object.fromEntries(['monthly-picks.json', 'strategy-lab.json', 'strategy-lab-stops.json', 'strategy-lab-filings.json',
      'strategy-lab-early.json', 'strategy-lab-early-stops.json', 'strategy-lab-early-filings.json']
      .map((name) => [name, read(name)]))
    useData.mockImplementation((path) => ({ data: files[path] }))
    render(<MemoryRouter><LabRulesReplay /></MemoryRouter>)
    expect(screen.getByText('Top ready-made')).toBeInTheDocument()
    expect(screen.getAllByText('Saved')).toHaveLength(2)
  })
})
