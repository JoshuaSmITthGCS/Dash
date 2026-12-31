import { useState } from 'react'
import { Link } from 'react-router-dom'
import MonthlyCountdown from './MonthlyCountdown.jsx'
import { bestBuys, cautions, crowding, eraNote, pastRecord, testedReturn, plan, reasons } from '../lib/bestBuys.js'
import { shortName } from '../lib/edition.js'
import { buyingWindow, earlyNote, monthName, shortDay, shownList, useToday } from '../lib/monthlyPicks.js'
import { useData } from '../lib/useData.js'

const TITLE = 'best-buys-title'

function Pick({ pick, others, score, signalDate }) {
  const against = cautions(pick.facts)
  return <li>
    <h3><Link to={`/stock/${pick.ticker}`}>{shortName(pick.name)}</Link></h3>
    <p className="best-buy-meta">{pick.ticker}{pick.sector && `, ${pick.sector}`}{Number.isFinite(score) && `. Score today ${Math.round(score)}`}</p>
    <ul>{reasons(pick.facts, signalDate).map((reason) => <li key={reason}>{reason}</li>)}</ul>
    {against.length > 0 && <p className="best-buy-watch"><strong>Watch out:</strong> {against.join(', and ')}.</p>}
    {others.length > 0 && <p className="best-buy-meta">Also on: {others.join(', ')}</p>}
  </li>
}

/** This month's buys for each length of hold, and why each company was picked. */
export default function BestBuys({ companies = [] }) {
  const { data, loading } = useData('monthly-picks.json')
  const today = useToday()
  const [chosen, setChosen] = useState('1m')
  const current = data?.history?.length ? shownList(data) : null
  const lists = bestBuys(current)
  if (!lists.length) return <section className="best-buys" aria-labelledby={TITLE}><h2 id={TITLE}>Best buys of the month</h2>
    <p role="status">{loading ? 'Loading…' : 'The lists appear after the next monthly refresh.'}</p></section>
  const state = buyingWindow(data, today)
  const list = lists.find((item) => item.id === chosen) ?? lists[0]
  const { rule } = list
  const crowded = crowding(rule.picks)
  const scores = new Map(companies.map((row) => [row.ticker, row.score]))
  return <section className="best-buys" aria-labelledby={TITLE}>
    <header>
      <div>
        <h2 id={TITLE}>Best buys for {monthName(current.month).split(' ')[0]}</h2>
        <p>What the highest-returning Strategy lab rule for each hold would buy. These are rules on trial, not advice.</p>
        <div className="best-buys-tabs" role="group" aria-label="How long to hold">
          {lists.map((item) => <button key={item.id} type="button" aria-pressed={item.id === list.id} onClick={() => setChosen(item.id)}>{item.tab}</button>)}
        </div>
      </div>
      <MonthlyCountdown state={state} list={current} />
    </header>
    <p className="best-buys-rule"><strong>{list.title}: {rule.says ?? `${rule.detail}.`}</strong> {plan(current.month, list)} {testedReturn(rule)} {eraNote(rule)}{!current.early && state.state !== 'open' && ' This list is too late to follow, so wait for the next one.'}</p>
    {current.early && <p className="best-buys-early">{earlyNote(current)}</p>}
    {rule.picks.length ? <ol className="best-buys-picks">{rule.picks.map((pick) => <Pick key={pick.ticker} pick={pick} score={scores.get(pick.ticker)} signalDate={current.signal_date}
      others={lists.filter((item) => item !== list && item.rule.picks.some((other) => other.ticker === pick.ticker)).map((item) => item.tab)} />)}</ol>
      : <p>Nothing matches this month.</p>}
    <footer>
      {crowded && <p className="best-buys-crowded">{crowded}</p>}
      <p>{pastRecord(rule.every_start, rule.hold_months)} These figures are flattered: many companies that failed are missing, and the rules were chosen after seeing the results.</p>
      <p>Reasons use prices and filings up to {shortDay(current.signal_date)}. <Link to="/screens/monthly">See the tests and past lists</Link></p>
    </footer>
  </section>
}
