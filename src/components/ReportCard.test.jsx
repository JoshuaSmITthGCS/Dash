import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import record from '../../public/data/track-record.json'
import lab from '../../public/data/validation/ingredient_lab.json'
import changes from '../../public/data/changes.json'
import { useData } from '../lib/useData.js'
import HoldingsChanges from './HoldingsChanges.jsx'
import IngredientLab from './IngredientLab.jsx'
import ReportCard from './ReportCard.jsx'

vi.mock('../lib/useData.js', async (importOriginal) => ({ ...(await importOriginal()), useData: vi.fn() }))

describe('ReportCard', () => {
  it('renders the published record with a grade per month and per list', () => {
    render(<ReportCard record={record} />)
    expect(screen.getByRole('heading', { name: 'Report card' })).toBeVisible()
    expect(document.querySelectorAll('.month-card')).toHaveLength(record.report_card.months.length)
    const lists = screen.getByRole('region', { name: 'How each short-term list did' })
    for (const board of Object.values(record.boards)) expect(within(lists).getByText(board.label)).toBeVisible()
    expect(document.body.textContent).not.toMatch(/undefined|NaN/)
  })

  it('gives a date instead of a number for a horizon that has not finished', () => {
    const scores = JSON.parse(JSON.stringify(record.scores))
    scores.bands[0].horizons['6m'].count = 0
    scores.ready_on = { '6m': '2027-02-24' }
    render(<ReportCard record={{ ...record, scores }} />)
    expect(screen.getByText('First results on Feb 24, 2027.')).toBeVisible()
  })

  it('stays quiet until the file exists', () => {
    const { container } = render(<ReportCard record={null} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('IngredientLab', () => {
  it('reruns the ranking when an ingredient is switched off and back on', () => {
    render(<IngredientLab lab={lab} />)
    expect(screen.getByText(/Everything is on/)).toBeVisible()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Valuation' }))
    expect(screen.queryByText(/Everything is on/)).toBeNull()
    expect(screen.getAllByText(/vs everything on/)).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Switch everything back on' }))
    expect(screen.getByText(/Everything is on/)).toBeVisible()
  })

  it('says so when a source never measured an ingredient', () => {
    render(<IngredientLab lab={lab} />)
    fireEvent.click(screen.getByRole('button', { name: 'Backtest' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Growth' }))
    expect(screen.getByText(/never measured growth/)).toBeVisible()
  })
})

describe('HoldingsChanges', () => {
  beforeEach(() => useData.mockImplementation((file) => ({
    data: file === 'changes.json' ? changes : record, loading: false, error: null })))

  it('lists scored holdings and counts the funds it leaves out', () => {
    const [first, second] = Object.keys(changes.companies)
    render(<MemoryRouter><HoldingsChanges tickers={[first, second, 'NOTAFUND1']} /></MemoryRouter>)
    expect(screen.getByText(first)).toBeVisible()
    expect(screen.getByText(second)).toBeVisible()
    expect(screen.getByText(/1 holding is a fund or is not scored/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Month' }))
    expect(screen.getByRole('button', { name: 'Month' })).toHaveAttribute('aria-pressed', 'true')
  })
})
