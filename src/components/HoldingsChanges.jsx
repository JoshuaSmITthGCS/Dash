import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useData } from '../lib/useData.js'
import { eventText, holdingChanges, shortDate, signed, tone } from '../lib/trackRecord.js'

const LEG_NAMES = {
  valuation: 'valuation', profitability: 'profitability', financial_health: 'financial health',
  growth: 'growth', capital_allocation: 'use of cash', accounting_quality: 'accounting quality',
  market_behavior: 'price behavior', news_sentiment: 'news',
}
const points = (value) => `${value > 0 ? '+' : '−'}${Math.abs(value).toFixed(1)}`

function why(moves) {
  return moves.slice(0, 2).map(([leg, change]) => `${LEG_NAMES[leg] || leg} ${change > 0 ? 'up' : 'down'} ${Math.abs(change).toFixed(0)}`).join(', ')
}

function ChangeRow({ item, boards }) {
  const { move } = item
  return (
    <li>
      <div className="change-head"><b>{item.ticker}</b>
        <span className="mono">{item.score}{move && Math.abs(move.score) >= 0.1 ? <em className={tone(move.score)}> {points(move.score)}</em> : null}</span></div>
      <div className="change-body">
        {item.events.slice(0, 2).map((event) => <p key={`${event.kind}-${event.board || ''}-${event.date}`}><strong>{eventText(event, boards)}</strong> <small>{shortDate(event.date)}</small></p>)}
        {move && Math.abs(move.score) >= 1 && move.why.length > 0 && <p>Score moved on {why(move.why)}.</p>}
        {move && Math.abs(move.score) >= 1 && !move.why.length && !item.events.length && <p>Several small moves, no single cause.</p>}
        {!item.events.length && (!move || Math.abs(move.score) < 1) && <p>Score barely moved.</p>}
      </div>
      <div className="change-price"><b className={`mono ${tone(move?.price)}`}>{signed(move?.price)}</b><small>S&amp;P {signed(move?.sp500)}</small></div>
    </li>
  )
}

/** What moved for the companies you own. ``compact`` is the Home card. */
export default function HoldingsChanges({ tickers, compact = false }) {
  const [period, setPeriod] = useState('week')
  const [all, setAll] = useState(false)
  const { data, loading, error } = useData('changes.json')
  const { data: record } = useData('track-record.json')
  const items = holdingChanges(tickers, data, period)
  const limit = compact ? 4 : all ? items.length : 8
  const missing = new Set(tickers.map((ticker) => ticker.toUpperCase())).size - items.length
  return (
    <section className={`card holdings-changes${compact ? ' is-compact' : ''}`} aria-labelledby="holdings-changes-title">
      <header>
        <div><h2 id="holdings-changes-title">What changed in your holdings</h2>
          {data && <small>Since {shortDate(data.since[period])}, through {shortDate(data.as_of)}</small>}</div>
        <div className="lab-sources" role="group" aria-label="Period">
          {[['week', 'Week'], ['month', 'Month']].map(([key, label]) =>
            <button key={key} type="button" aria-pressed={period === key} onClick={() => setPeriod(key)}>{label}</button>)}
        </div>
      </header>
      {loading ? <p>Loading…</p> : !data ? <p role="alert">Changes are unavailable. {error?.message}</p>
        : !items.length ? <p>None of your holdings is a scored company, so there is nothing to compare.</p>
          : <ul>{items.slice(0, limit).map((item) => <ChangeRow key={item.ticker} item={item} boards={record?.boards} />)}</ul>}
      {compact
        ? items.length > limit && <Link to="/portfolio">See all {items.length} →</Link>
        : <footer>
          {items.length > 8 && <button type="button" className="secondary-button compact" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${items.length}`}</button>}
          {data && missing > 0 && <small>{missing} holding{missing === 1 ? ' is a fund or is' : 's are funds or are'} not scored.</small>}
        </footer>}
    </section>
  )
}
