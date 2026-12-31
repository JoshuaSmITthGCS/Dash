import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PlanClock, PlanSheet, PlanSummary } from './HoldingPlan.jsx'

const monthly = { rules: [{ id: 'a', name: 'Top 3', hold_months: 1 }], history: [{ month: '2026-12', picks: { a: ['MRNA'] } }] }
vi.mock('../../lib/useData', () => ({ useData: (path) => ({ data: path === 'monthly-picks.json' ? monthly : null }) }))

const plan = { id: 'a', label: 'Top 3', months: 1, sessions: null, since: '2026-12-03', due: '2027-01-04' }
const held = { id: 'MRNA-1', ticker: 'MRNA', purchaseDate: '2026-12-03' }
const forms = () => ({ setPlanningId: vi.fn(), savePlan: vi.fn() })

describe('holding countdown', () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-30T17:00:00Z') }))
  afterEach(() => vi.useRealTimers())

  it('offers the monthly list the stock is on and saves its date', () => {
    const actions = forms()
    render(<PlanSheet position={held} forms={actions} />)
    expect(screen.getByLabelText('Bought for')).toHaveValue('a')
    fireEvent.click(screen.getByText('Save'))
    expect(actions.savePlan).toHaveBeenCalledWith(held, plan)
  })

  it('counts down, then turns due and can be restarted', () => {
    const actions = forms()
    const position = { ...held, plan }
    const { rerender } = render(<><PlanSummary positions={[position]} /><PlanClock position={position} monthly={monthly} forms={actions} /></>)
    expect(screen.getByText('2d')).toBeInTheDocument()
    expect(screen.getByText(/in 2 trading days, Jan 4/)).toBeInTheDocument()
    vi.setSystemTime(new Date('2027-01-04T17:00:00Z'))
    rerender(<><PlanSummary positions={[{ ...position }]} /><PlanClock position={{ ...position }} monthly={monthly} forms={actions} /></>)
    expect(screen.getByText('Due now: MRNA.')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Keep it, restart the countdown'))
    expect(actions.savePlan.mock.calls[0][1]).toMatchObject({ due: '2027-02-01' })
  })
})
