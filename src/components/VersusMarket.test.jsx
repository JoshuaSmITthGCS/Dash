import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import VersusMarket from './VersusMarket.jsx'
import { versusMarket } from '../lib/marketComparison.js'

const dates = ['2025-12-31', '2026-11-30', '2026-12-28', '2026-12-29']
const history = { dates, closes: [100, 105, 108, 110] }
const money = (value) => `$${Math.round(value)}`

it('leads with this year and follows the period that is chosen', () => {
  render(<VersusMarket result={versusMarket({ dates, values: [1000, 1100, 1210, 1200] }, history)} history={history} money={money} positions={[]} />)
  expect(screen.getByRole('heading', { name: 'You lead the S&P 500 this year' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Latest day' }))
  expect(screen.getByRole('heading', { name: 'The S&P 500 leads you on the latest trading day' })).toBeTruthy()
})
it('explains itself when there is nothing to compare', () => {
  render(<VersusMarket result={null} history={history} money={money} positions={[]} />)
  expect(screen.getByText(/appears once your holdings/)).toBeTruthy()
})
