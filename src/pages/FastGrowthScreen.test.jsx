import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import FastGrowthScreen from './FastGrowthScreen'
import { useData } from '../lib/useData'

vi.mock('../lib/useData', async (importOriginal) => ({ ...(await importOriginal()), useData: vi.fn() }))

const breakoutQualifyingRow = (overrides = {}) => ({
  ticker: 'UP', name: 'Up Inc', sector: 'Technology', score: 70, stance: 'Buy',
  is_etf: false, price: 110.0,
  technical_detail: { return_5d: 4.0, return_20d: 6.0, volume_ratio_60d: 1.5 },
  fundamental_detail: {},
  history: { closes: [100, 102, 104, 106, 108, 110] },
  ...overrides,
})

const emergingQualifyingRow = (overrides = {}) => ({
  ticker: 'EARLY', name: 'Early Inc', sector: 'Health Care', score: 65, stance: 'Buy',
  is_etf: false, price: 55.0,
  technical_detail: { return_5d: 1.0, relative_strength_20d: 3.0 },
  fundamental_detail: { revenue_growth: 0.15, operating_margin_trend: 0.02 },
  history: { closes: [50, 51, 52, 53, 54, 55] },
  ...overrides,
})

const renderScreen = () => render(<MemoryRouter><FastGrowthScreen /></MemoryRouter>)

const flag = (ticker, overrides = {}) => ({
  ticker, since: '2026-09-10', price: 100, elapsed: 4, left: 17, ends: '2026-10-05',
  return: 0.1, sp500: 0.02, typical: 0.2, stage: 'early', ...overrides,
})
const board = (overrides = {}) => ({
  label: 'Fast growth: breakouts', window: 21, frozen_prices: false,
  finished: { count: 220, average: -0.046, sp500: -0.017, ahead: -0.029, median_ahead: -0.03, beat_share: 0.42 },
  grade: { grade: 'F', points: 22 }, from_stage: { early: { count: 220, ahead: -0.02, beat_share: 0.46 } },
  open: [], cleared: [], recent: [], ...overrides,
})
const serve = (report, boards = {}) => useData.mockImplementation((file) => ({
  data: file === 'track-record.json'
    ? { since: '2026-08-24', boards: { breakout: board(), emerging: board(), ...boards } } : report,
  loading: false, error: null,
}))

describe('FastGrowthScreen track record', () => {
  it('shows the countdown, the return since flagged and how past flags did from here', () => {
    serve({ research: [breakoutQualifyingRow()] }, { breakout: board({ open: [flag('UP')] }) })
    renderScreen()
    const row = screen.getByText('UP', { selector: 'b' }).closest('tr')
    expect(within(row).getByText('17 days')).toBeVisible()
    expect(within(row).getByText('ends Oct 5')).toBeVisible()
    expect(within(row).getByText('+10.0%')).toBeVisible()
    expect(within(row).getByText('S&P +2.0%, since Sep 10')).toBeVisible()
    expect(within(row).getByText('Early')).toBeVisible()
    expect(within(row).getByText('from here: −2.0 pts')).toBeVisible()
  })

  it('leads with how finished picks turned out', () => {
    serve({ research: [breakoutQualifyingRow()] })
    renderScreen()
    const record = screen.getByRole('region', { name: /breakouts track record/ })
    expect(within(record).getByLabelText('Grade F, 22 out of 100')).toBeVisible()
    expect(record).toHaveTextContent('220 picks finished their 21-day window since Aug 24')
    expect(record).toHaveTextContent('Is it still a good time to get in?')
  })

  it('shows a dash for a name outside the tracked picks', () => {
    serve({ research: [breakoutQualifyingRow()] })
    renderScreen()
    const row = screen.getByText('UP', { selector: 'b' }).closest('tr')
    expect(within(row).getByTitle(/no clock is running/)).toHaveTextContent('–')
  })

  it('reads the emerging list on its own tab', () => {
    serve({ research: [emergingQualifyingRow()] },
      { emerging: board({ open: [flag('EARLY', { left: 1, return: null, sp500: null })] }) })
    renderScreen()
    fireEvent.change(screen.getByRole('combobox', { name: /screen/i }), { target: { value: 'emerging' } })
    expect(screen.getByText('1 day')).toBeVisible()
    expect(screen.getByText('No new price')).toBeVisible()
  })

  it('shows the same facts on the mobile card', () => {
    window.matchMedia = vi.fn().mockImplementation((query) => ({
      matches: true, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }))
    serve({ research: [breakoutQualifyingRow()] }, { breakout: board({ open: [flag('UP')] }) })
    renderScreen()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByText('17 days')).toBeInTheDocument()
  })
})
