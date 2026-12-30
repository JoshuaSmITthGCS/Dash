import { readFileSync } from 'node:fs'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import StrategyLab from './StrategyLab.jsx'
import { useData } from '../lib/useData'

vi.mock('../lib/useData', () => ({ useData: vi.fn() }))
vi.mock('../lib/strategyLab.js', async (original) => {
  const actual = await original()
  return { ...actual, againstRandom: (lab, result) => actual.againstRandom(lab, result, 4) }
})
const data = JSON.parse(readFileSync('public/data/strategy-lab.json', 'utf8'))
const open = (path = '/lab') => render(<MemoryRouter initialEntries={[path]}><StrategyLab /></MemoryRouter>)

describe('StrategyLab', () => {
  beforeEach(() => { localStorage.clear(); useData.mockReturnValue({ data, loading: false, error: null }) })

  it('reruns when the rule changes', async () => {
    open()
    const result = screen.getByRole('region', { name: 'Result' })
    expect(within(result).getByRole('heading', { level: 2 })).toHaveTextContent('Last year’s top 5')
    fireEvent.change(screen.getByLabelText('How many'), { target: { value: '10' } })
    await waitFor(() => expect(within(result).getByRole('heading', { level: 2 })).toHaveTextContent('Last year’s top 10'))
  })

  it('says why score results are too kind', () => {
    open('/lab?sort=floor&minScore=70&count=10')
    expect(screen.getByText(/only companies still around today have them/)).toBeInTheDocument()
  })

  it('opens a rule the form cannot show', () => {
    open('/lab?rule=mag7')
    expect(screen.getByRole('heading', { name: 'Just the Magnificent 7' })).toBeInTheDocument()
    expect(screen.queryByLabelText('How many')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Build your own rule' }))
    expect(screen.getByLabelText('How many')).toBeInTheDocument()
  })

  it('saves a rule on this device', () => {
    open('/lab?count=3')
    fireEvent.click(screen.getByRole('button', { name: 'Save to compare' }))
    expect(screen.getByRole('heading', { name: 'Saved on this device' })).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem('dash:strategy-lab-saved'))).toEqual(['count=3'])
  })

  it('explains itself when there is no data', () => {
    useData.mockReturnValue({ data: null, loading: false, error: new Error('Not found') })
    open()
    expect(screen.getByRole('alert')).toHaveTextContent('Strategy lab unavailable')
  })
})
