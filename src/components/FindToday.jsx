import { Link } from 'react-router-dom'
import CompanyLogo from './CompanyLogo.jsx'
import Sparkline from './Sparkline.jsx'

/** The company of the day and the finds that put it there. */
export default function FindToday({ pick, className = '', children }) {
  const { row, reasons } = pick
  const prices = (row.discovery?.prices || []).filter((price) => price != null)
  return <section className={`find-today ${className}`} aria-labelledby="find-today-title">
    <header><h2 id="find-today-title">Worth a look today</h2>{children}</header>
    <Link className="find-today-company" to={`/stock/${row.ticker}`}>
      <CompanyLogo company={row} size={48} />
      <span><strong>{row.ticker}</strong><small>{row.name}</small></span>
      <b>{Math.round(row.score)}<small> score</small></b>
    </Link>
    {prices.length > 2 && <Sparkline values={prices} height={64} className="signal-sparkline" label={`${row.ticker} weekly price since late August`} />}
    <ul>{reasons.slice(0, 3).map((reason) => <li key={reason.id}><strong>{reason.title}.</strong> {reason.why}{/[.?]$/.test(reason.why) ? '' : '.'}</li>)}</ul>
  </section>
}
