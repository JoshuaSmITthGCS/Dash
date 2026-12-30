import { Link } from 'react-router-dom'
import { useData } from '../lib/useData.js'
import { eventText, fullDate, shortDate } from '../lib/trackRecord.js'
import { briefsFrom, fromTheArchives, marketListings, neighbors, pageFor, PAGES, SECTIONS } from '../lib/edition.js'

const signed = (value) => value == null ? '–' : `${value < 0 ? '−' : '+'}${Math.abs(value).toFixed(2)}`
const tone = (value) => value == null ? undefined : value >= 0 ? 'positive' : 'negative'

/** The front page story in columns, each paragraph pointing at the page it continues on. */
export function FrontStory({ paragraphs }) {
  if (!paragraphs.length) return null
  return <div className="front-story">{paragraphs.map(({ text, to, page }) => <p key={to}>{text} <Link to={to} className="jump-line">Continued on {page?.number || page?.title}</Link></p>)}</div>
}

/** The contents box: one page per line, across every section. */
export function InsideIndex() {
  return <nav className="inside-index" aria-label="Inside this edition">
    <h2>Inside</h2>
    <dl>{Object.entries(SECTIONS).filter(([id]) => id !== 'A').map(([id, name]) => <div key={id}>
      <dt><b>{id}</b> {name}</dt>
      <dd>{PAGES.filter((page) => page.section === id).slice(0, 4).map((page) => <Link key={page.path} to={page.path}><span>{page.title}</span><i>{page.number}</i></Link>)}</dd>
    </div>)}</dl>
  </nav>
}

function MoverTable({ title, rows }) {
  return <table><caption>{title}</caption>
    <thead><tr><th scope="col"><span className="sr-only">Company</span></th><th scope="col">Price</th><th scope="col">Day</th></tr></thead>
    <tbody>{rows.map((row) => <tr key={row.ticker}><th scope="row"><Link to={`/search?q=${encodeURIComponent(row.ticker)}`} title={row.name}>{row.name}</Link></th>
      <td>{row.price == null ? '–' : row.price.toFixed(2)}</td><td className={tone(row.pct)}>{signed(row.pct)}</td></tr>)}</tbody>
  </table>
}

/** The listings page: indexes, the day's biggest moves, and the archive box, in small type. */
export function MarketListings({ movers }) {
  const { data } = useData('benchmark-report.json')
  const rows = marketListings(data?.histories)
  const archive = fromTheArchives(data?.histories?.SPY)
  const count = Math.min(7, Math.floor(movers.length / 2))
  return <section className="listings" aria-labelledby="listings-title">
    <header><h2 id="listings-title">Market listings</h2><p>{rows[0] ? `Closing prices, ${fullDate(rows[0].end)}. All changes in percent.` : 'Index prices are loading.'}</p></header>
    <div className="listings-columns">
      <table><caption>Indexes</caption>
        <thead><tr><th scope="col"><span className="sr-only">Index</span></th><th scope="col">Day</th><th scope="col">Month</th><th scope="col">Year</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.symbol}><th scope="row">{row.name}</th>{[row.day, row.month, row.year].map((value, index) => <td key={index} className={tone(value)}>{signed(value)}</td>)}</tr>)}</tbody>
      </table>
      {count > 0 && <MoverTable title="Biggest gains" rows={movers.slice(0, count)} />}
      {count > 0 && <MoverTable title="Biggest falls" rows={movers.slice(-count).reverse()} />}
      {archive.length > 0 && <aside className="archive-box"><h3>From the archives</h3><p>$1,000 put in the S&P 500 on this date would now be:</p>
        <dl>{archive.map((row) => <div key={row.year}><dt>In {row.year}</dt><dd>${Math.round(row.value).toLocaleString('en-US')}</dd></div>)}</dl></aside>}
    </div>
    <p className="listings-note">Indexes are measured with the funds that track them, dividends included. Gains and falls cover the companies with full research.</p>
  </section>
}

/** Short items: the latest score and rating changes. */
export function NewsBriefs({ names }) {
  const { data } = useData('changes.json')
  const { data: record } = useData('track-record.json')
  const { date, items } = briefsFrom(data, names)
  return <section className="briefs" aria-labelledby="briefs-title">
    <header><h2 id="briefs-title">In brief</h2>{date && <p>Research changes, {shortDate(date)}</p>}</header>
    {items.length ? <ul>{items.map(({ ticker, name, score, event }) => <li key={ticker}><Link to={`/search?q=${encodeURIComponent(ticker)}`}><b>{name}.</b></Link> {eventText(event, record?.boards)}.{Number.isFinite(score) && ` It now scores ${Math.round(score)}.`}</li>)}</ul>
      : <p>No research changes to report.</p>}
  </section>
}

/** The foot of every page: where you are, and the pages either side. */
export function PageTurn({ pathname }) {
  const page = pageFor(pathname)
  if (!page) return null
  const { previous, next } = neighbors(page)
  return <nav className="page-turn" aria-label="Turn the page">
    {previous ? <Link to={previous.path}><small>Back to {previous.number}</small>{previous.title}</Link> : <span />}
    <p><b>{page.number}</b>{SECTIONS[page.section]}</p>
    {next ? <Link to={next.path}><small>Turn to {next.number}</small>{next.title}</Link> : <Link to="/"><small>Back to A1</small>Front page</Link>}
  </nav>
}
