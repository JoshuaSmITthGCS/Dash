import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { addTradingDays, customPlan, isTradingDay, marketHolidays, planAlert, planCalendarFile, planFor, planFromNow, planOptions, planStatus, renewedPlan, suggestedPlanId, tradingDaysBetween } from './holdingPlans.js'
import { moveTone } from './moveTone.js'

const monthly = {
  rules: [{ id: 'a', name: 'Top 3', hold_months: 1 }, { id: 'b', name: 'Worst 35', hold_months: 12 }],
  history: [{ month: '2026-12', picks: { a: ['MRNA'], b: ['NKE', 'MRNA'] } }],
}
const swing = { tiers: { F: { label: '3-day swing', target_hold_sessions: 3 } } }
const [top3, worst, fast] = planOptions(monthly, swing)

describe('trading days', () => {
  it('knows the published NYSE holidays for 2026 and 2027', () => {
    expect([...marketHolidays(2026)]).toEqual(['2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25'])
    expect([...marketHolidays(2027)]).toEqual(['2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24'])
    expect(marketHolidays(2028).has('2027-12-31')).toBe(false)
  })

  it('agrees with the calendar the monthly lists publish', () => {
    const { calendar } = JSON.parse(readFileSync('public/data/monthly-picks.json', 'utf8'))
    expect(calendar.every(isTradingDay)).toBe(true)
    expect(tradingDaysBetween(calendar[0], calendar.at(-1))).toBe(calendar.length - 1)
  })

  it('counts over weekends and holidays', () => {
    expect(tradingDaysBetween('2026-12-30', '2027-01-04')).toBe(2)
    expect(addTradingDays('2026-12-30', 3)).toBe('2027-01-05')
  })
})

describe('holding plans', () => {
  it('ends a monthly buy when a new list opens, and a swing after its sessions', () => {
    expect(planFor(top3, '2026-12-03').due).toBe('2027-01-04')
    expect(planFor(worst, '2026-12-03').due).toBe('2027-12-01')
    expect(planFor(fast, '2026-12-30').due).toBe('2027-01-05')
    expect(planFor(top3, '')).toBeNull()
  })

  it('counts an old or undated holding from today, so it is never due the moment it is set', () => {
    expect(planFromNow(top3, '2025-01-02', '2026-12-30').due).toBe('2027-01-04')
    expect(planFromNow(fast, null, '2026-12-30').due).toBe('2027-01-05')
    expect(planFromNow(fast, '2026-12-28', '2026-12-30').due).toBe('2026-12-31')
  })

  it('offers the list a ticker is on, only for its own month', () => {
    expect(suggestedPlanId('mrna', '2026-12-30', monthly)).toBe('a')
    expect(suggestedPlanId('MRNA', '2026-11-30', monthly)).toBe('')
  })

  it('counts down, then says if the holding is on the new list', () => {
    const position = { id: 'x', ticker: 'MRNA', purchaseDate: '2026-12-03', plan: planFor(top3, '2026-12-03') }
    expect(planStatus(position, monthly, '2026-12-30')).toMatchObject({ days: 2, due: false, date: 'Jan 4', onList: null })
    expect(planStatus(position, monthly, '2027-01-04')).toMatchObject({ days: 0, due: true, onList: null })
    const january = { ...monthly, history: [...monthly.history, { month: '2027-01', picks: { a: ['APP'] } }] }
    expect(planStatus(position, january, '2027-01-04').onList).toBe(false)
    expect(renewedPlan(position.plan, '2027-01-04')).toMatchObject({ since: '2027-01-04', due: '2027-02-01' })
    expect(renewedPlan(customPlan('2027-01-04'))).toBeNull()
    expect(planStatus({ ticker: 'A' }, monthly)).toBeNull()
  })

  it('writes one alert per date and a calendar entry on that day', () => {
    const position = { id: 'MRNA-1', ticker: 'MRNA', plan: planFor(top3, '2026-12-03') }
    expect(planAlert(position)).toMatchObject({ id: 'plan-MRNA-1-2027-01-04', url: '/portfolio' })
    expect(planCalendarFile(position)).toContain('DTSTART;VALUE=DATE:20270104\r\nDTEND;VALUE=DATE:20270105')
  })
})

describe('moveTone', () => {
  it('deepens with the size of the move and is gray without one', () => {
    expect([-4, -2, -0.5, 0, 0.5, 2, 4, null].map((pct) => moveTone(pct).id)).toEqual(['down-3', 'down-2', 'down-1', 'flat', 'up-1', 'up-2', 'up-3', 'flat'])
  })
})
