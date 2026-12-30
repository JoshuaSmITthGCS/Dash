import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import lab from '../../public/data/validation/ingredient_lab.json'
import AlgorithmClock, { ParallelPortfolios } from './AlgorithmClock.jsx'

const clock = { ...lab.clock, weights_on: '2028-09-01', first_verdict_on: '2027-03-23' }
const row = (strategy, value, extra) => ({ strategy, ...extra,
  aligned: { net_return: value, max_drawdown: -5, observations: 79, window_start: '2026-08-21', window_end: '2026-12-29' } })

describe('AlgorithmClock', () => {
  afterEach(() => vi.useRealTimers())

  it('counts down to the first verdicts and to changing the weights', () => {
    vi.useFakeTimers({ now: new Date('2027-03-13T09:00:00') })
    render(<AlgorithmClock clock={clock} />)
    expect(screen.getByText('10 days')).toBeVisible()
    expect(screen.getByText('538 days')).toBeVisible()
    expect(screen.getByText('Sep 1, 2028')).toBeVisible()
  })

  it('says ready once the date has passed', () => {
    vi.useFakeTimers({ now: new Date('2028-09-02T09:00:00') })
    render(<AlgorithmClock clock={{ ...clock, first_verdict_on: null }} />)
    expect(screen.getAllByText('Ready now')).toHaveLength(3)
  })
})

describe('ParallelPortfolios', () => {
  it('compares portfolios with the S&P 500 and names the ones that stopped', () => {
    const report = { strategies: [row('Existing production model', -5.7), row('SPY benchmark', -4.1),
      row(clock.trials[0].strategy, -9.4),
      { strategy: 'Combined model', net_return: -36, stalled_since: '2026-11-21' }] }
    render(<MemoryRouter><ParallelPortfolios report={report} clock={clock} /></MemoryRouter>)
    const live = screen.getByText('Your current weights').closest('tr')
    expect(within(live).getByText('−1.6 pts')).toBeVisible()
    expect(within(screen.getByText('Trial weights A').closest('tr')).getByText('Trial')).toBeVisible()
    expect(screen.getByText(/Combined stopped recording on Nov 21, 2026/)).toBeVisible()
  })
})
