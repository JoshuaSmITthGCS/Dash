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
  'find-results.json': { since: '2026-08-24', written_on: '2026-12-29', cost: 0.002, months_needed: 6, finds: { climbing: { horizons: {
    '1m': { count: 281, ahead: -0.0031, beat_share: 0.498, verdict: 'early', verdict_from: '2027-04-02' },
    '3m': { count: 32, ahead: 0.0582, beat_share: 0.688, verdict: 'ahead' } } } } },
  'filing-changes.json': { covered: 4, waiting: 1, companies: {
    AAA: { status: 'compared', filed: '2026-11-01', share_new: 0.12, new: 1, removed: 0, rewritten: 0, first: 'Robots may misbehave.', topics: ['AI'] },
    BBB: { status: 'compared', filed: '2026-02-01', share_new: 0.02, new: 0, removed: 0, rewritten: 0, first: null, topics: [] },
    CCC: { status: 'foreign' } } },
  'filings/AAA.json': { filing: { filed: '2026-11-01', url: 'https://www.sec.gov/Archives/a' }, previous: { filed: '2025-11-01' },
    sections: { risks: { share_new: 0.12 } }, passages: { legal: ['A new suit was filed in Ohio.'] },
    risks: { count: 5, count_before: 4, new: [{ heading: 'Robots may misbehave.', text: 'They are new.', topics: ['AI'] }], removed: [], rewritten: [] } },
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
  it('says what each find did next, with a verdict only where there is one', () => {
    open('/discover')
    expect(screen.getByText('0.3 points behind')).toBeInTheDocument()
    expect(screen.getByText('5.8 points ahead')).toBeInTheDocument()
    expect(screen.getByText(/Beat the S&P 500 by more than luck/)).toBeInTheDocument()
    expect(screen.getByText('Too early to judge. The soonest is Apr 2, 2027.')).toBeInTheDocument()
  })
  it('lists annual reports and narrows them to one subject', () => {
    open('/discover?view=filings')
    expect(screen.getByRole('heading', { name: '2 companies' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /AI/ }))
    expect(screen.getByRole('link', { name: /Robots may misbehave/ })).toHaveAttribute('href', '/stock/AAA')
    expect(screen.queryByText('BBB')).toBeNull()
  })
  it('shows a company’s new risks, or why there is no comparison', () => {
    const { unmount } = open('/stock/AAA')
    expect(screen.getByText('They are new.')).toBeInTheDocument()
    expect(screen.getByText('A new suit was filed in Ohio.')).toBeInTheDocument()
    unmount()
    open('/stock/CCC')
    expect(screen.getByText(/foreign company’s annual report/)).toBeInTheDocument()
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
