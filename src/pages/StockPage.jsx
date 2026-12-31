import { useMemo } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Loading } from '../components/Bits.jsx'
import AnnualReport from '../components/AnnualReport.jsx'
import CompanyLogo from '../components/CompanyLogo.jsx'
import Icon from '../components/Icons.jsx'
import ScoreGauge from '../components/ScoreGauge.jsx'
import WatchlistToggleButton from '../components/WatchlistToggleButton.jsx'
import { PriceChart, ScoreChart } from '../components/HistoryCharts.jsx'
import {
  METRICS, buildCase, disclosedBuyers, explainChange, finite, insiderTrades, metricText, metricValue, openQuestions, plural, sectorStanding, shortDay,
} from '../lib/discovery.js'
import { useCompanies, useMyTickers } from '../lib/useCompanies.js'
import { useDeviceStore } from '../lib/deviceStore.js'

const STANDINGS = ['valuation', 'profitability', 'health', 'growthScore', 'fcfYield', 'forwardPe', 'revenueGrowth', 'roic', 'netDebt', 'return252']
const FACTS = ['marketCap', 'forwardPe', 'fcfYield', 'revenueGrowth', 'operatingMargin', 'dividend', 'return60', 'fromHigh']
const usd = (value) => value.toLocaleString('en-US', { style: 'currency', currency: 'USD' })

function Notes({ ticker }) {
  const [note, setNote] = useDeviceStore(`valuesignal.note.${ticker}`, '')
  return <section className="glass stock-notes">
    <h2><label htmlFor="stock-note">Your notes</label></h2>
    <textarea id="stock-note" rows={5} value={note} placeholder="Why would you own it? What would change your mind?" onChange={(event) => setNote(event.target.value)} />
    <p>Saved as you type, in this browser only.</p>
  </section>
}

function MoveList({ title, pairs, companies }) {
  const names = new Map(companies.map((row) => [row.ticker, row.name]))
  const known = pairs.filter(([ticker]) => names.has(ticker))
  if (!known.length) return null
  return <div><h3>{title}</h3><ul>{known.map(([ticker, strength]) => <li key={ticker}><Link to={`/stock/${ticker}`}><strong>{ticker}</strong><span>{names.get(ticker)}</span><b>{strength.toFixed(2).replace('-', '−')}</b></Link></li>)}</ul></div>
}

function BuyersCard({ row }) {
  const trade = insiderTrades(row)
  const inside = row.inside
  const buyers = disclosedBuyers(row)
  const short = metricValue(row, 'shortInterest')
  const facts = [
    trade && ['Company insiders', `${plural(trade.people, 'person', 'people')} ${trade.side} ${trade.amount} on the open market, latest ${plural(trade.daysAgo, 'day')} ago`],
    inside?.members_buying > 0 && ['Congress', `${plural(inside.members_buying, 'member')} disclosed buying${finite(inside.days_since_latest_disclosure) ? `, latest filing ${plural(inside.days_since_latest_disclosure, 'day')} ago` : ''}`],
    (inside?.managers_added > 0 || inside?.managers_dropped > 0) && ['Fund managers', `${inside.managers_added} added, ${inside.managers_dropped} dropped in the latest quarterly filings`],
    short != null && ['Short sellers', `${metricText(row, 'shortInterest')} of shares are sold short`],
    row.analyst_count > 0 && ['Analysts', `${row.analyst_count} covering it${metricValue(row, 'targetUpside') == null ? '' : `, average target ${metricText(row, 'targetUpside')} from the price`}`],
  ].filter(Boolean)
  return <section className="glass"><h2>Who is buying and betting</h2>
    {facts.length ? <dl className="stock-facts-list">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl> : <p>No disclosed trades or short interest on file.</p>}
    {!buyers.length && facts.length > 0 && <p className="muted-copy">No recent insider, Congress, or fund manager buying was found.</p>}
  </section>
}

function Expectations({ row }) {
  const implied = metricValue(row, 'impliedGrowth')
  const growth = metricValue(row, 'revenueGrowth')
  return <section className="glass"><h2>What the price assumes</h2>
    {implied == null ? <p>{row.sector === 'Financial Services' ? 'This reading does not work for banks and insurers, because their cash flow tracks deposits and claims.' : 'It cannot be worked out here, usually because the company is not producing free cash flow.'}</p> : <>
      <div className="assume-pair"><div><b>{metricText(row, 'impliedGrowth')}</b><span>yearly cash flow growth the price needs, for good</span></div>
        <div><b>{metricText(row, 'revenueGrowth')}</b><span>sales growth it reported over the last year</span></div></div>
      <p>{growth == null ? 'Sales growth is not published for this company.' : implied <= growth
        ? 'The business is growing faster than the price needs. The open question is how long that lasts.'
        : 'The price needs more growth than the business is showing now.'}</p>
      {finite(row.discovery?.discount_rate) && <p className="muted-copy">Assumes investors want {(row.discovery.discount_rate * 100).toFixed(1)}% a year. A heavy spending year makes the needed growth look higher.</p>}
    </>}
  </section>
}

function StockResearch({ row, companies, found, discovery }) {
  const { held, watched } = useMyTickers()
  const argument = useMemo(() => (row.suspect ? { for: [], against: [] } : buildCase(row, companies)), [row, companies])
  const standings = useMemo(() => STANDINGS.map((key) => sectorStanding(row, companies, key)).filter(Boolean), [row, companies])
  const finds = found.get(row.ticker) || []
  const history = row.discovery
  const change = history?.change
  const rulesChanged = discovery?.settings_changes?.at(-1)
  const firstWeek = discovery?.dates?.[0]
  return <article className="stock-page">
    <header className="stock-page-head">
      <CompanyLogo company={row} size={64} />
      <div><h1 className="page-title">{row.ticker}</h1><p className="page-sub">{row.name.replace(/\.$/, '')}. {row.industry && row.industry !== row.sector ? `${row.industry}, ${row.sector}` : row.sector}.
        {held.has(row.ticker) ? ' You own it.' : watched.has(row.ticker) ? ' You are watching it.' : ''}</p></div>
      <div className="stock-page-price">{finite(row.price) && <strong>{usd(row.price)}</strong>}<span>{metricText(row, 'return60')} in 60 days</span></div>
      <div className="page-actions"><WatchlistToggleButton stock={row} /><Link className="secondary-button" to={`/compare?t=${row.ticker}`}><Icon name="plus" size={16} /> Compare</Link></div>
    </header>

    {row.suspect && <p className="figure-warning" role="note"><strong>Check these figures.</strong> This company’s published ratios contradict each other, often because its accounts and its US shares are in different currencies. The score and the cheapness numbers may be wrong.</p>}

    <div className="stock-top">
      <section className="glass stock-gauge" aria-label="Research score"><ScoreGauge score={row.score} available label="Research score" />
        {change && change.score !== 0 && <p><strong>{metricText(row, 'scoreChange')} since {shortDay(discovery.changed_from)}.</strong> {explainChange(row)}</p>}</section>
      <section className="glass stock-case"><h2>The case for</h2>{argument.for.length ? <ul className="case-for">{argument.for.map((line) => <li key={line}>{line}</li>)}</ul> : <p>{row.suspect ? 'Left blank, because the figures it would rest on contradict each other.' : 'Nothing stands out above its sector.'}</p>}</section>
      <section className="glass stock-case"><h2>The case against</h2>{argument.against.length ? <ul className="case-against">{argument.against.map((line) => <li key={line}>{line}</li>)}</ul> : <p>{row.suspect ? 'Left blank, because the figures it would rest on contradict each other.' : 'Nothing stands out below its sector.'}</p>}</section>
    </div>

    <dl className="glass stock-facts">{FACTS.map((key) => <div key={key}><dt>{METRICS[key].label}</dt><dd>{metricText(row, key)}</dd></div>)}</dl>

    {finds.length > 0 && <section className="glass"><h2>Why it shows up in Discover</h2><ul className="stock-finds">{finds.map((find) => <li key={find.id} data-warning={find.warning || undefined}><strong>{find.title}</strong><span>{find.why}</span><small>{find.catch}</small></li>)}</ul></section>}

    {row.theme_exposure?.length > 0 && <section className="glass"><h2>Themes it is tied to</h2><p>{row.theme_exposure.map((theme) => `${theme.display_name} (${Math.round(theme.theme_exposure_score)} of 100)`).join(', ')}. <Link className="full-page-link" to="/screens/themes">See every theme</Link></p></section>}

    {history && <div className="stock-pair">
      <section className="glass"><h2>Score by week</h2><ScoreChart dates={discovery.dates} items={[{ label: row.ticker, values: history.scores }]}
        caption={rulesChanged > firstWeek ? `The scoring rules last changed on ${shortDay(rulesChanged)}, so earlier scores are not directly comparable.` : undefined} /></section>
      <section className="glass"><h2>Price by week</h2><PriceChart dates={discovery.dates} items={[{ label: row.ticker, values: history.prices }]} format={usd} /></section>
    </div>}

    <div className="stock-pair">
      <Expectations row={row} />
      <BuyersCard row={row} />
    </div>

    <div className="stock-pair">
      <section className="glass"><h2>Against its sector</h2>
        {standings.length ? <><p>Share of {row.sector} companies it beats on each measure.</p>
          <ul className="standing-list">{standings.map((item) => <li key={item.key}><span>{METRICS[item.key].label}<small>{METRICS[item.key].format(item.value)}, middle {METRICS[item.key].format(item.median)}</small></span>
            <i aria-hidden="true"><b style={{ width: `${item.beats}%` }} /></i><strong>{Math.round(item.beats)}%</strong></li>)}</ul></> : <p>Too few peers to compare.</p>}
      </section>
      <section className="glass"><h2>What moves with it</h2>
        {history?.moves && (history.moves.with.length || history.moves.against.length) ? <><p>Based on daily price moves since late August. 1.00 means in step, 0 means unrelated.</p>
          <div className="move-lists"><MoveList title="Moves together" pairs={history.moves.with} companies={companies} /><MoveList title="Moves opposite" pairs={history.moves.against} companies={companies} /></div></> : <p>Not enough shared price history yet.</p>}
      </section>
    </div>

    <AnnualReport ticker={row.ticker} />

    <div className="stock-pair">
      <section className="glass"><h2>Questions to answer first</h2><ul className="question-list">{openQuestions(row).map((question) => <li key={question}>{question}</li>)}</ul></section>
      <Notes key={row.ticker} ticker={row.ticker} />
    </div>
    <p className="muted-copy">Research to read, not advice to buy or sell. Figures as of {shortDay(discovery?.as_of)}.</p>
  </article>
}

export default function StockPage() {
  const ticker = String(useParams().ticker || '').toUpperCase()
  const { companies, found, discovery, loading } = useCompanies()
  const row = companies.find((item) => item.ticker === ticker)
  if (loading) return <Loading />
  if (!row) return <div className="report-empty-state"><h1>No research on {ticker}</h1><p>It may be a fund, or a company outside the ones scored here.</p><Link className="primary-button" to="/search">Search companies</Link></div>
  return <StockResearch key={ticker} row={row} companies={companies} found={found} discovery={discovery} />
}
