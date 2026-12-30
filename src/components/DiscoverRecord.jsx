import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import DataTable from './DataTable.jsx'
import { FINDS, plural, shortDay } from '../lib/discovery.js'
import { pointsAhead, share, signed, tone } from '../lib/trackRecord.js'

const VERDICTS = { ahead: 'Beat the S&P 500', behind: 'Trailed the S&P 500', unclear: 'No clear difference' }
const mean = (values) => (values.length ? values.reduce((total, value) => total + value, 0) / values.length : null)
const gap = (stock) => stock.return - stock.sp500
const measured = (stocks) => stocks.filter((stock) => stock.return != null)

/** Each company once, from the day it entered the first of the ideas it is still in. */
export function openIdeas(results) {
  const stocks = new Map()
  for (const find of FINDS.filter((item) => !item.warning)) {
    for (const stock of results?.finds?.[find.id]?.open || []) {
      const known = stocks.get(stock.ticker)
      const finds = [...(known?.finds || []), find.title]
      stocks.set(stock.ticker, { ...(known && known.since <= stock.since ? known : stock), finds })
    }
  }
  return [...stocks.values()]
}

function Gap({ value, note }) {
  return <td className="num"><b className={`mono ${tone(value)}`}>{pointsAhead(value)}</b><small>{note}</small></td>
}

function FindRow({ find, result }) {
  const now = measured(result.open)
  const judged = ['3m', '1m'].map((key) => result.horizons[key]).find((item) => item.verdict !== 'early')
  return <tr><td><b>{find.title}</b><small>{judged ? VERDICTS[judged.verdict] : `Too early to judge${result.horizons['1m'].verdict_from ? ` before ${shortDay(result.horizons['1m'].verdict_from, true)}` : ''}`}</small></td>
    <Gap value={mean(now.map(gap))} note={plural(result.open.length, 'stock')} />
    {['1m', '3m'].map((key) => <Gap key={key} value={result.horizons[key].ahead} note={plural(result.horizons[key].count, 'result')} />)}</tr>
}

function FindTable({ label, finds, results }) {
  return <div className="table-scroll"><table className="band-table">
    <thead><tr><th>{label}</th><th className="num">So far</th><th className="num">After 1 month</th><th className="num">After 3 months</th></tr></thead>
    <tbody>{finds.map((find) => <FindRow key={find.id} find={find} result={results.finds[find.id]} />)}</tbody>
  </table></div>
}

const COLUMNS = [
  { key: 'ticker', label: 'Company', rowHeader: true, defaultSortDir: 'asc', cell: (row) => <Link to={`/stock/${row.ticker}`}><b>{row.ticker}</b></Link> },
  { key: 'finds', label: 'Ideas it matches', sortable: false, cell: (row) => row.finds.join(', ') },
  { key: 'since', label: 'Since', cell: (row) => shortDay(row.since) },
  { key: 'return', label: 'Return', numeric: true, cell: (row) => <span className="mono">{signed(row.return)}</span> },
  { key: 'gap', label: 'vs S&P', numeric: true, cell: (row) => <b className={`mono ${tone(row.gap)}`}>{pointsAhead(row.gap)}</b> },
]

/** How stocks in the Discover finds are doing, from public/data/find-results.json. */
export default function DiscoverRecord({ results, error }) {
  const stocks = useMemo(() => measured(openIdeas(results)).map((stock) => ({ ...stock, gap: gap(stock) })), [results])
  if (!results?.finds) return error ? <section className="card etf-state" role="alert"><strong>Discover results unavailable</strong><span>{error.message}</span></section> : null
  const listed = FINDS.filter((find) => results.finds[find.id])
  const average = mean(stocks.map((stock) => stock.gap))
  const ahead = mean(stocks.map((stock) => Number(stock.gap > 0)))
  return <section className="card report-card-section discover-record" aria-labelledby="discover-record-title">
    <header className="report-card-head"><div><h2 id="discover-record-title">Are the Discover ideas working?</h2>
      <p>Average return minus the S&P 500’s over the same days, through {shortDay(results.as_of, true)}. <Link className="full-page-link" to="/discover">See the ideas</Link></p></div></header>
    {average != null && <p className="discover-record-sum"><b className={tone(average)}>{pointsAhead(average)}</b> against the S&P 500 so far, on average, across the {plural(stocks.length, 'stock')} in an idea now. {share(ahead)} are beating it.</p>}
    <FindTable label="Ideas to look into" finds={listed.filter((find) => !find.warning)} results={results} />
    <FindTable label="Be careful with these" finds={listed.filter((find) => find.warning)} results={results} />
    <p className="muted-copy">“So far” covers each stock in a find now, from the day it entered. It is not a fair test, because a stock leaves once it stops matching, sometimes because it went up. The 1 and 3 month columns count every stock that entered, less a {(results.cost * 100).toFixed(1)}% trading cost. The rules were written on {shortDay(results.written_on, true)}, so results that started earlier are a look back.</p>
    {stocks.length > 0 && <details><summary>Every stock in an idea now</summary>
      <DataTable rows={stocks} columns={COLUMNS} defaultSort={{ key: 'gap', dir: 'desc' }} className="research-table"
        mobile={{ variant: 'visual', title: (row) => <Link to={`/stock/${row.ticker}`}>{row.ticker}</Link>, subtitle: (row) => `${row.finds.join(', ')}, since ${shortDay(row.since)}`,
          fields: [{ label: 'Return', value: (row) => signed(row.return) }, { label: 'vs S&P', value: (row) => pointsAhead(row.gap) }] }} /></details>}
  </section>
}
