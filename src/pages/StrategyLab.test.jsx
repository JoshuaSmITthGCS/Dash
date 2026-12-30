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
const read = (file) => JSON.parse(readFileSync(`public/data/${file}`, 'utf8'))
const data = read('strategy-lab.json')
const stops = read('strategy-lab-stops.json')
const filings = read('strategy-lab-filings.json')
const files = (file) => ({ data: file === 'strategy-lab-stops.json' ? stops : file === 'strategy-lab-filings.json' ? filings : file ? data : null, loading: false, error: null })
const open = (path = '/lab') => render(<MemoryRouter initialEntries={[path]}><StrategyLab /></MemoryRouter>)

describe('StrategyLab', () => {
  beforeEach(() => { localStorage.clear(); useData.mockReset(); useData.mockImplementation(files) })

  it('reruns when the rule changes', async () => {
    open('/lab?count=5')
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
    expect(within(screen.getByRole('region', { name: 'Result' })).getByRole('button', { name: 'Saved' })).toBeDisabled()
    expect(JSON.parse(localStorage.getItem('dash:strategy-lab-saved'))).toEqual(['count=3&trail=0&take=0'])
  })

  it('keeps the less used blocks folded until asked, unless one is set', () => {
    open('/lab?sectors=3')
    expect(screen.getByLabelText('Rising sectors')).toBeInTheDocument()
    expect(screen.queryByLabelText('Start in')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /More blocks/ }))
    expect(screen.getByLabelText('Start in')).toBeInTheDocument()
  })

  it('puts a tapped number on a block', async () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: '20' }))
    expect(screen.getByRole('button', { name: '20' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getAllByRole('button', { name: 'Put 20 here' })[0])
    await waitFor(() => expect(screen.getByLabelText('How many')).toHaveValue(20))
  })

  it('opens with the researched exits, and can turn them off', async () => {
    open()
    expect(screen.getByLabelText('Trailing stop')).toHaveValue(20)
    expect(screen.getByLabelText('Take profit')).toHaveValue(300)
    fireEvent.click(screen.getByRole('button', { name: 'Turn both off' }))
    await waitFor(() => expect(screen.getByLabelText('Trailing stop')).toHaveValue(null))
    expect(screen.getByLabelText('Take profit')).toHaveValue(null)
  })

  it('downloads filing numbers only for rules that read them', async () => {
    localStorage.setItem('dash:strategy-lab-layout', JSON.stringify({ shown: ['chart'] }))
    open('/lab?count=5')
    expect(useData).not.toHaveBeenCalledWith('strategy-lab-filings.json')
    fireEvent.change(screen.getByLabelText('Only companies'), { target: { value: 'profitable' } })
    await waitFor(() => expect(useData).toHaveBeenCalledWith('strategy-lab-filings.json'))
  })

  it('downloads daily prices only for rules with a stop', async () => {
    localStorage.setItem('dash:strategy-lab-layout', JSON.stringify({ shown: ['chart'] }))
    open('/lab?count=5')
    expect(useData).not.toHaveBeenCalledWith('strategy-lab-stops.json')
    fireEvent.change(screen.getByLabelText('Stop loss'), { target: { value: '15' } })
    await waitFor(() => expect(useData).toHaveBeenCalledWith('strategy-lab-stops.json'))
    expect(screen.getByText(/A sudden gap sells well below the stop/)).toBeInTheDocument()
  })

  it('runs the rule once for each number in the sweep', () => {
    open()
    const sweep = screen.getByRole('region', { name: 'Try several numbers' })
    fireEvent.click(within(sweep).getByRole('button', { name: 'Remove 1' }))
    expect(within(sweep).queryByRole('button', { name: '1 stock' })).toBeNull()
    expect(within(sweep).getByRole('button', { name: '10 stocks' })).toBeInTheDocument()
  })

  it('hides, adds and reorders blocks and remembers it', () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Hide Year by year' }))
    fireEvent.click(screen.getByRole('button', { name: '+ Every purchase' }))
    fireEvent.click(screen.getByRole('button', { name: 'Move Every purchase up' }))
    expect(JSON.parse(localStorage.getItem('dash:strategy-lab-layout')).shown)
      .toEqual(['chart', 'sweep', 'purchases', 'compare'])
  })

  it('explains itself when there is no data', () => {
    useData.mockReturnValue({ data: null, loading: false, error: new Error('Not found') })
    open()
    expect(screen.getByRole('alert')).toHaveTextContent('Strategy lab unavailable')
  })
})
