import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import DiscoverRecord, { openIdeas } from './DiscoverRecord.jsx'

const horizon = (verdict) => ({ count: 30, ahead: 0.02, verdict, verdict_from: '2027-04-02' })
const find = (open, verdict = 'early') => ({ open, horizons: { '1m': horizon(verdict), '3m': horizon('early') } })
const stock = (ticker, since, own, sp500) => ({ ticker, since, return: own, sp500 })
const results = { as_of: '2026-12-29', written_on: '2026-12-29', cost: 0.002, finds: {
  insiders: find([stock('AAA', '2026-12-01', 0.1, 0.02), stock('NEW', '2026-12-29', null, null)]),
  climbing: find([stock('AAA', '2026-11-01', 0.3, 0.1), stock('BBB', '2026-12-01', -0.02, 0.02)], 'ahead'),
  slipping: find([stock('BAD', '2026-12-01', -0.5, 0)]),
} }

describe('DiscoverRecord', () => {
  it('counts a stock once, from its first idea, and leaves warnings out', () => {
    expect(openIdeas(results).map(({ ticker, since, finds }) => [ticker, since, finds.length]))
      .toEqual([['AAA', '2026-11-01', 2], ['NEW', '2026-12-29', 1], ['BBB', '2026-12-01', 1]])
  })
  it('sums up the ideas and shows each one with its verdict', () => {
    render(<MemoryRouter><DiscoverRecord results={results} /></MemoryRouter>)
    expect(screen.getByText(/across the 2 stocks in an idea now\. 50% are beating it/)).toHaveTextContent('+8.0 pts')
    expect(within(screen.getByText('Insiders are buying', { selector: 'b' }).closest('tr')).getByText('Too early to judge before Apr 2, 2027')).toBeInTheDocument()
    expect(within(screen.getByText('Scores on the way up', { selector: 'b' }).closest('tr')).getByText('Beat the S&P 500')).toBeInTheDocument()
    expect(within(screen.getByText('Scores on the way down').closest('tr')).getByText('−50.0 pts')).toBeInTheDocument()
  })
  it('stays out of the way until results exist', () => {
    const { container } = render(<MemoryRouter><DiscoverRecord results={null} /></MemoryRouter>)
    expect(container).toBeEmptyDOMElement()
  })
})
