import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Compare from './Compare.jsx'
import Discover from './Discover.jsx'
import StockPage from './StockPage.jsx'

const universe = ['AAA', 'BBB', 'CCC', 'DDD'].map((ticker, index) => ({
  ticker, name: `${ticker} Inc.`, sector: 'Technology', industry: 'Software', score: 60 + index * 5, price: 10, forward_pe: 10 + index,
  analyst_count: 3, revenue_growth: 0.1, fundamental_categories: { valuation: 20 * (index + 1), profitability: 70 },
}))
const files = {
  'report.json': { screen_universe: universe },
  'discovery.json': { as_of: '2026-12-29', dates: ['2026-12-19', '2026-12-26'], settings_changes: [], changed_from: '2026-12-05',
    companies: Object.fromEntries(universe.map((row) => [row.ticker, { scores: [60, 66], prices: [10, 11], change: { score: 6, categories: { valuation: 9 } } }])) },
}
vi.mock('../lib/useData.js', () => ({ useData: (file) => ({ data: files[file] || null, loading: false }) }))
vi.mock('../lib/FirebaseAuthContext.jsx', () => ({ useAuth: () => ({ currentUser: { uid: 'x' } }) }))
vi.mock('../lib/useFirebasePortfolio.js', () => ({ useFirebasePortfolio: () => ({ positions: [{ ticker: 'BBB' }] }) }))
vi.mock('../lib/useWatchlist.js', () => ({ useWatchlist: () => ({ items: [], isWatched: () => false }) }))

const open = (path) => render(<MemoryRouter initialEntries={[path]}><Routes>
  <Route path="/discover" element={<Discover />} /><Route path="/stock/:ticker" element={<StockPage />} /><Route path="/compare" element={<Compare />} />
</Routes></MemoryRouter>)

describe('discovery pages', () => {
  beforeEach(() => localStorage.clear())
  it('lists finds with reasons and narrows to the reader’s own stocks', () => {
    open('/discover')
    expect(screen.getByRole('heading', { name: 'Scores on the way up' })).toBeInTheDocument()
    expect(screen.getAllByText('AAA').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: /own or watch/ }))
    expect(screen.queryByText('AAA')).toBeNull()
    expect(screen.getAllByText('BBB').length).toBeGreaterThan(0)
  })
  it('opens a shared screen, edits it, and saves it in the browser', () => {
    open('/discover?view=explore&rules=score.min.70')
    expect(screen.getByRole('heading', { name: '2 companies match' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Value for rule 1'), { target: { value: '75' } })
    expect(screen.getByRole('heading', { name: '1 company matches' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Name this screen'), { target: { value: 'Top' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(JSON.parse(localStorage.getItem('valuesignal.saved-screens'))).toEqual([{ name: 'Top', code: 'score.min.75', sector: '' }])
    fireEvent.click(screen.getByRole('button', { name: 'List' }))
    expect(screen.getByRole('table')).toBeInTheDocument()
  })
  it('shows one company and keeps its note', () => {
    const { unmount } = open('/stock/bbb')
    expect(screen.getByRole('heading', { level: 1, name: 'BBB' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Your notes'), { target: { value: 'Watch margins' } })
    unmount()
    open('/stock/BBB')
    expect(screen.getByLabelText('Your notes')).toHaveValue('Watch margins')
  })
  it('explains an unknown ticker', () => {
    open('/stock/ZZZZ')
    expect(screen.getByRole('heading', { name: 'No research on ZZZZ' })).toBeInTheDocument()
  })
  it('compares, adds, and removes companies', () => {
    open('/compare?t=AAA,ZZZZ')
    fireEvent.change(screen.getByLabelText('Add a company'), { target: { value: 'ccc' } })
    fireEvent.click(screen.getByRole('button', { name: /CCC Inc/ }))
    expect(screen.getAllByRole('columnheader', { name: /Inc\./ })).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Remove AAA' }))
    expect(screen.getAllByRole('columnheader', { name: /Inc\./ })).toHaveLength(1)
  })
})
