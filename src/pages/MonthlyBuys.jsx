import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Loading } from '../components/Bits.jsx'
import MonthlyRecord from '../components/MonthlyRecord.jsx'
import { ScreenNavigation } from './ResearchScreen.jsx'
import { useData } from '../lib/useData'
import { buyingWindow, monthName, shortDay, todayInNewYork } from '../lib/monthlyPicks.js'

const SHOWN = 12
const percent = (value) => `${(value * 100).toFixed(1)}%`
const plural = (count) => `${count} trading day${count === 1 ? '' : 's'}`

function Countdown({ state }) {
  const open = state.state === 'open'
  const headline = state.state === 'due' ? 'Due' : `${state.days}d`
  const title = open ? 'Days left to get in' : 'Next list'
  const detail = state.state === 'due' ? 'The new list appears after the next data refresh.'
    : open ? `${plural(state.days)} left, today included. The window closes ${shortDay(state.date)}.`
      : `This month’s window has closed. The next one opens ${shortDay(state.date)}.`
  return <div className={`live-tracking-countdown${open ? ' available' : ''}`} role="status">
    <div className="live-countdown-number"><span>{open ? 'Get in within' : 'Opens in'}</span><strong>{headline}</strong></div>
    <div className="live-countdown-progress">
      <span>{title}</span>
      <strong>{open ? `${monthName(state.current.month)} list is open` : 'Window closed'}</strong>
      <small>{detail}</small>
      <i role="progressbar" aria-label="Window used" aria-valuemin="0" aria-valuemax={state.total} aria-valuenow={state.used}>
        <span style={{ width: `${state.total ? state.used / state.total * 100 : 0}%` }} />
      </i>
    </div>
  </div>
}

const VERDICTS = { higher: 'Higher return', calmer: 'Smaller drops', worse: 'No better' }

function Changes({ changes }) {
  const better = changes.rows.filter((row) => row.verdict !== 'worse')
  const best = [...better].sort((a, b) => b.per_year - a.per_year)[0]
  return <section className="monthly-changes" aria-label="Would a stop loss help?">
    <h3>Would a stop loss or profit target help?</h3>
    <p className="board-record-sub">{best
      ? <>{best.label === 'No trailing stop' ? 'Not adding one. Dropping the stop did a little better. ' : 'Yes, in the test. '}The strongest change was “{best.label}”: {percent(best.per_year)} a year with a worst drop of {Math.round(best.worst_drop * 100)}%, against {percent(changes.plain.per_year)} and {Math.round(changes.plain.worst_drop * 100)}% as it is.</>
      : <>No. None of the changes below beat the idea as it is. Some fell less, but earned much less.</>}</p>
    <div className="table-scroll"><table className="band-table">
      <thead><tr><th>Change</th><th className="num">A year</th><th className="num">Since {changes.later_since}</th><th className="num">Worst drop</th><th>Result</th></tr></thead>
      <tbody>{[{ label: 'As it is', ...changes.plain }, ...changes.rows].map((row) => <tr key={row.label}>
        <th scope="row">{row.label}</th><td className="num mono">{percent(row.per_year)}</td>
        <td className="num mono">{percent(row.later_per_year)}</td><td className="num mono">{Math.round(row.worst_drop * 100)}%</td>
        <td className={row.verdict && row.verdict !== 'worse' ? 'pos' : ''}>{VERDICTS[row.verdict] ?? '–'}</td>
      </tr>)}</tbody>
    </table></div>
    <p className="board-record-sub">“Higher return” means it won over the whole test and again since {changes.later_since}. Picking the best of many tries flatters it, so the graded lists follow the idea as it is.</p>
  </section>
}

function Rule({ rule }) {
  const [all, setAll] = useState(false)
  const picks = all ? rule.picks : rule.picks.slice(0, SHOWN)
  const { tested } = rule
  return <article className="card monthly-rule" aria-label={rule.name}>
    <h2>{rule.name}</h2>
    <p className="board-record-sub">{rule.detail}</p>
    <p className="strategy-tickers">{picks.map((pick) => <Link key={pick.ticker} to={`/stock/${pick.ticker}`} title={pick.name}>{pick.ticker}</Link>)}
      {!rule.picks.length && 'Nothing matches this month.'}
      {rule.picks.length > SHOWN && <button type="button" className="strategy-link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `+${rule.picks.length - SHOWN} more`}</button>}</p>
    <dl className="analysis-quality-grid">
      <div><dt>Tested a year</dt><dd>{percent(tested.per_year)}</dd></div>
      <div><dt>Bought monthly</dt><dd>{percent(tested.monthly_per_year)}</dd></div>
      <div><dt>S&amp;P 500</dt><dd>{percent(tested.market_per_year)}</dd></div>
      <div><dt>Worst drop</dt><dd>{Math.round(tested.worst_drop * 100)}%</dd></div>
    </dl>
    {tested.fair_per_year != null && <p className="board-record-note">These figures are flattered: the rule picks only from companies that still exist today. Picking from the 500 most-traded stocks of each time, it made {percent(tested.fair_per_year)} a year.{rule.note ? ` ${rule.note}` : ''}</p>}
    {rule.trail > 0 && <p className="board-record-sub">Sell any of these that closes {Math.round(rule.trail * 100)}% under its highest close since you bought.</p>}
    {rule.hold_months > 1 && <p className="board-record-sub">The test held each list {rule.hold_months === 12 ? 'a year' : `${rule.hold_months} months`}{rule.hold_months === 12 ? ', starting in January' : ''}. “Bought monthly” re-picks every month.</p>}
    <Changes changes={rule.changes} />
  </article>
}

export default function MonthlyBuys() {
  const { data, loading, error } = useData('monthly-picks.json')
  const [today, setToday] = useState(todayInNewYork)
  const [chosen, setChosen] = useState('')
  useEffect(() => {
    const timer = window.setInterval(() => setToday(todayInNewYork()), 60000)
    return () => window.clearInterval(timer)
  }, [])
  if (loading && !data) return <><ScreenNavigation /><Loading /></>
  const state = data?.history ? buyingWindow(data, today) : null
  const rule = data?.rules?.find((item) => item.id === chosen) ?? data?.rules?.[0]
  return <><ScreenNavigation />
    <div className="page-head"><div>
      <h1 className="page-title">Monthly buys</h1>
      <p className="page-sub">What the top Strategy lab rules would buy this month. These are rules on trial, not advice.</p></div></div>
    {error || !state ? <div className="card etf-state" role="alert"><strong>Monthly buys unavailable</strong><span>{error?.message || 'No list has been published yet.'}</span></div> : <>
      <Countdown state={state} />
      <p className="board-record-note">{monthName(state.current.month)} list, made from prices up to {shortDay(state.current.signal_date)}. The test bought at the close on {shortDay(state.current.buy_date)}; the {data.entry_sessions}-day window is a limit for getting in, and buying later was not tested.{!state.current.tracked && ' This list is for reading only and is not graded.'}</p>
      <label className="monthly-select"><span>Idea</span>
        <select value={rule.id} onChange={(event) => setChosen(event.target.value)}>
          {data.rules.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
      <Rule key={rule.id} rule={rule} />
      <section className="card"><h2>How earlier lists did</h2><MonthlyRecord data={{ ...data, rules: [rule] }} /></section>
      <p className="disclaimer">These rules were picked for their high past returns, so expect less from them than the figures show. Returns since 2018 lean too high because many failed companies are missing. <Link to="/lab">Open the Strategy lab</Link>.</p>
    </>}
  </>
}
