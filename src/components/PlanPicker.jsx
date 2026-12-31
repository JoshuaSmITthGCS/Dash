import { useState } from 'react'
import { useData } from '../lib/useData'
import { customPlan, planFromNow, planOptions, suggestedPlanId } from '../lib/holdingPlans.js'
import { shortDay } from '../lib/monthlyPicks.js'

/** State for the "Bought for" field. Until the reader picks, it offers the list the ticker is on. */
export function usePlanPicker({ ticker, purchaseDate, current = null }) {
  const { data: monthly } = useData('monthly-picks.json')
  const { data: swing } = useData('screens/swing.json')
  const [picked, setPicked] = useState(null)
  const [due, setDue] = useState(current?.id === 'custom' ? current.due : '')
  const options = planOptions(monthly, swing)
  const suggested = suggestedPlanId(ticker, purchaseDate, monthly)
  const id = picked ?? current?.id ?? suggested
  const plan = id === 'custom' ? customPlan(due)
    : id && id === current?.id && picked == null ? current
      : planFromNow(options.find((option) => option.id === id), purchaseDate)
  return { id, plan, options, due, setDue, setPicked, suggested: !current && picked == null && Boolean(suggested) }
}

export default function PlanPicker({ picker }) {
  const { id, plan, options, due, setDue, setPicked, suggested } = picker
  return <>
    <label className="plan-picker"><span>Bought for</span>
      <select value={id} onChange={(event) => setPicked(event.target.value)}>
        <option value="">No countdown</option>
        {['Monthly buys', 'Swing trades'].map((group) => <optgroup key={group} label={group}>
          {options.filter((option) => option.group === group).map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
        </optgroup>)}
        <option value="custom">Pick my own date</option>
      </select>
    </label>
    {id === 'custom' && <label><span>Remind me on</span><input type="date" value={due} onChange={(event) => setDue(event.target.value)} required /></label>}
    {plan && <p className="plan-picker-note" role="status">{suggested && 'It is on this month’s list. '}Countdown to {shortDay(plan.due)}.</p>}
  </>
}
