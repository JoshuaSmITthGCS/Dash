import { readFileSync } from 'node:fs'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import MonthlyBuys from './MonthlyBuys.jsx'
import MonthlyRecord from '../components/MonthlyRecord.jsx'
import { buyingWindow, shownList } from '../lib/monthlyPicks.js'
import { useData } from '../lib/useData'

vi.mock('../lib/useData', () => ({ useData: vi.fn() }))

const data = {
  entry_sessions: 2, tracking_starts: '2027-01-04', window: ['2026-12-01', '2026-12-02'], next_window: ['2027-01-04', '2027-01-05'],
  calendar: ['2026-12-01', '2026-12-02', '2026-12-30', '2026-12-31', '2027-01-04', '2027-01-05'],
  rules: [{ id: 'a', name: 'Rule A', detail: 'Five stocks', hold_months: 12, picks: [{ ticker: 'ABC', name: 'Abc Co' }],
    tested: { per_year: 0.3, monthly_per_year: 0.2, market_per_year: 0.13, worst_drop: -0.4 },
    changes: { plain: { per_year: 0.3, later_per_year: 0.25, worst_drop: -0.4 }, later_since: 2022,
      rows: [{ label: 'Stop loss 10% under cost', per_year: 0.35, later_per_year: 0.3, worst_drop: -0.3, verdict: 'higher' }] } }],
  history: [{ month: '2026-12', signal_date: '2026-11-30', buy_date: '2026-12-01', tracked: false, picks: { a: ['ABC'] }, results: {} }],
}

describe('buying window', () => {
  it('counts the days left to get in, today included', () => {
    expect(buyingWindow(data, '2026-12-01')).toMatchObject({ state: 'open', days: 2 })
    expect(buyingWindow(data, '2026-12-02')).toMatchObject({ state: 'open', days: 1 })
  })

  it('counts down to the next window once closed, then says a list is due', () => {
    expect(buyingWindow(data, '2026-12-30')).toMatchObject({ state: 'closed', days: 2, date: '2027-01-04' })
    expect(buyingWindow(data, '2027-01-04')).toMatchObject({ state: 'due' })
  })
})

describe('MonthlyBuys', () => {
  afterEach(() => vi.useRealTimers())

  it('shows the picks, the countdown and that the first list is not graded', () => {
    vi.useFakeTimers({ now: new Date('2026-12-30T17:00:00Z') })
    useData.mockReturnValue({ data, loading: false, error: null })
    render(<MemoryRouter><MonthlyBuys /></MemoryRouter>)
    expect(screen.getByRole('link', { name: 'ABC' })).toHaveAttribute('href', '/stock/ABC')
    expect(screen.getByText(/The strongest change was “Stop loss 10% under cost”/)).toBeInTheDocument()
    expect(screen.getByText('2d')).toBeInTheDocument()
    expect(screen.getByText(/is not graded/)).toBeInTheDocument()
    expect(screen.getByText(/No graded results yet/)).toBeInTheDocument()
  })

  it('rolls over to the early look at next month', () => {
    vi.useFakeTimers({ now: new Date('2026-12-30T17:00:00Z') })
    const upcoming = { month: '2027-01', signal_date: '2026-12-29', buy_date: '2027-01-04', rules: [{ ...data.rules[0], id: 'b', name: 'Rule B', picks: [{ ticker: 'NEW', name: 'New Co' }] }] }
    useData.mockReturnValue({ data: { ...data, upcoming }, loading: false, error: null })
    render(<MemoryRouter><MonthlyBuys /></MemoryRouter>)
    expect(screen.getByRole('link', { name: 'NEW' })).toBeInTheDocument()
    expect(screen.getByText('January 2027, early look')).toBeInTheDocument()
    expect(screen.getByText(/It can change until the last close before January/)).toBeInTheDocument()
  })

  it('grades a tracked list against the S&P 500', () => {
    const history = [{ ...data.history[0], month: '2027-01', tracked: true, results: { a: { now: { return: 0.05, market: 0.01 } } } }]
    render(<MonthlyRecord data={{ ...data, history }} />)
    expect(screen.getByText('+5.0%')).toBeInTheDocument()
    expect(screen.getByText('S&P +1.0%')).toBeInTheDocument()
  })

  it('works with the published file', () => {
    const published = JSON.parse(readFileSync('public/data/monthly-picks.json', 'utf8'))
    useData.mockReturnValue({ data: published, loading: false, error: null })
    render(<MemoryRouter><MonthlyBuys /></MemoryRouter>)
    expect(screen.getAllByRole('option')).toHaveLength(shownList(published).rules.length)
    expect(screen.getByRole('combobox', { name: 'Idea' })).toHaveValue([...shownList(published).rules].sort((a, b) => b.tested.per_year - a.tested.per_year)[0].id)
    fireEvent.change(screen.getByRole('combobox', { name: 'Idea' }), { target: { value: shownList(published).rules[2].id } })
    expect(screen.getByRole('article', { name: shownList(published).rules[2].name })).toBeInTheDocument()
  })
})
