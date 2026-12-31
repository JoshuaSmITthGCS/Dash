import { monthName, shortDay } from '../lib/monthlyPicks.js'

const plural = (count) => `${count} trading day${count === 1 ? '' : 's'}`

/** Days left to buy this month's lists, or the days until the next ones. */
export default function MonthlyCountdown({ state, list }) {
  const open = state.state === 'open'
  const headline = state.state === 'due' ? 'Due' : `${state.days}d`
  const title = open ? 'Days left to get in' : 'Next list'
  const detail = state.state === 'due' ? 'The new list appears after the next data refresh.'
    : open ? `${plural(state.days)} left, today included. The window closes ${shortDay(state.date)}.`
      : `${list?.early ? 'Buying' : 'This month’s window has closed. The next one'} opens ${shortDay(state.date)}.`
  return <div className={`live-tracking-countdown${open ? ' available' : ''}`} role="status">
    <div className="live-countdown-number"><span>{open ? 'Get in within' : 'Opens in'}</span><strong>{headline}</strong></div>
    <div className="live-countdown-progress">
      <span>{title}</span>
      <strong>{open ? `${monthName(state.current.month)} list is open` : list?.early ? `${monthName(list.month)}, early look` : 'Window closed'}</strong>
      <small>{detail}</small>
      <i role="progressbar" aria-label="Window used" aria-valuemin="0" aria-valuemax={state.total} aria-valuenow={state.used}>
        <span style={{ width: `${state.total ? state.used / state.total * 100 : 0}%` }} />
      </i>
    </div>
  </div>
}
