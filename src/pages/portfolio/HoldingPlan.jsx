import { MobileSheet } from '../../components/MobileSheet.jsx'
import PlanPicker, { usePlanPicker } from '../../components/PlanPicker.jsx'
import { useData } from '../../lib/useData'
import { shortDay } from '../../lib/monthlyPicks.js'
import { planCalendarFile, planStatus, renewedPlan } from '../../lib/holdingPlans.js'

const tradingDays = (count) => `${count} trading day${count === 1 ? '' : 's'}`

/** The countdown on one holding, or the button that starts one. */
export function PlanClock({ position, monthly, forms }) {
  const status = planStatus(position, monthly)
  if (!status) return <button type="button" className="text-button plan-start" onClick={() => forms.setPlanningId(position.id)}>Set a countdown</button>
  const { plan, days, total, used, due, date, onList } = status
  const renewed = due && renewedPlan(plan)
  return <div className={`plan-clock${due ? ' is-due' : ''}`}>
    <button type="button" onClick={() => forms.setPlanningId(position.id)} aria-label={`${position.ticker} countdown: ${due ? 'due now' : `${tradingDays(days)} left, ${date}`}. Change`}>
      <strong>{due ? 'Due' : `${days}d`}</strong>
      <span><b>{due ? `Time was up ${date}` : `Sell or renew ${date}`}</b><small>{plan.label}</small></span>
    </button>
    <i aria-hidden="true"><span style={{ width: `${used / total * 100}%` }} /></i>
    {due && onList != null && <p>{onList ? 'Still on the new list.' : 'Not on the new list.'}</p>}
    {renewed && <button type="button" className="text-button" onClick={() => forms.savePlan(position, renewed)}>Keep it, restart the countdown</button>}
  </div>
}

/** One line above the grid: what is due, or what comes next. */
export function PlanSummary({ positions }) {
  const { data: monthly } = useData('monthly-picks.json')
  const rows = positions.map((position) => ({ ticker: position.ticker, status: planStatus(position, monthly) }))
    .filter((row) => row.status).sort((a, b) => a.status.plan.due.localeCompare(b.status.plan.due))
  if (!rows.length) return null
  const due = rows.filter((row) => row.status.due)
  const next = rows.filter((row) => row.status.plan.due === rows[0].status.plan.due)
  const names = (list) => [...new Set(list.map((row) => row.ticker))].join(', ')
  return <p className={`plan-summary${due.length ? ' is-due' : ''}`} role="status">
    {due.length ? <><strong>Due now: {names(due)}.</strong> Sell, or keep and restart the countdown.</>
      : <><strong>Next up: {names(next)}</strong> in {tradingDays(next[0].status.days)}, {next[0].status.date}.</>}
  </p>
}

export function PlanSheet({ position, forms }) {
  const picker = usePlanPicker({ ticker: position.ticker, purchaseDate: position.purchaseDate, current: position.plan })
  const close = () => forms.setPlanningId(null)
  const incomplete = Boolean(picker.id) && !picker.plan
  const download = () => {
    const url = URL.createObjectURL(new Blob([planCalendarFile({ ...position, plan: picker.plan })], { type: 'text/calendar' }))
    const link = Object.assign(document.createElement('a'), { href: url, download: `${position.ticker}-${picker.plan.due}.ics` })
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return <MobileSheet open title={`${position.ticker} countdown`} onClose={close} className="holding-edit-sheet">
    <div className="holding-edit-form"><PlanPicker picker={picker} /></div>
    {picker.plan && <button type="button" className="text-button" onClick={download}>Add {shortDay(picker.plan.due)} to my calendar</button>}
    <div className="holding-edit-sheet-actions">
      <button type="button" className="secondary-button" onClick={close}>Cancel</button>
      <button type="button" className="primary-button" disabled={incomplete} onClick={() => forms.savePlan(position, picker.plan)}>Save</button>
    </div>
  </MobileSheet>
}
