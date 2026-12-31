import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Loading } from '../components/Bits.jsx'
import CompanyLogo from '../components/CompanyLogo.jsx'
import Icon from '../components/Icons.jsx'
import { PriceChart, ScoreChart } from '../components/HistoryCharts.jsx'
import { METRICS, METRIC_GROUPS, bestTickers, indexedPrices, metricText, metricValue } from '../lib/discovery.js'
import { useCompanies } from '../lib/useCompanies.js'

const MAX = 4

function AddCompany({ companies, chosen, onAdd }) {
  const [query, setQuery] = useState('')
  const wanted = query.trim().toLowerCase()
  const options = wanted ? companies.filter((row) => !chosen.includes(row.ticker) && (row.ticker.toLowerCase().startsWith(wanted) || row.name.toLowerCase().includes(wanted)))
    .sort((a, b) => Number(b.ticker.toLowerCase() === wanted) - Number(a.ticker.toLowerCase() === wanted) || Number(b.ticker.toLowerCase().startsWith(wanted)) - Number(a.ticker.toLowerCase().startsWith(wanted)) || b.score - a.score).slice(0, 6) : []
  const add = (ticker) => { onAdd(ticker); setQuery('') }
  return <form className="compare-add" onSubmit={(event) => { event.preventDefault(); if (options[0]) add(options[0].ticker) }}>
    <label className="global-search-input"><Icon name="search" size={20} /><span className="sr-only">Add a company</span>
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Add a company by name or ticker" autoComplete="off" /></label>
    {wanted && <ul>{options.map((row) => <li key={row.ticker}><button type="button" onClick={() => add(row.ticker)}><CompanyLogo company={row} size={28} /><strong>{row.ticker}</strong><span>{row.name}</span></button></li>)}{!options.length && <li><p>No company matches “{query.trim()}”.</p></li>}</ul>}
  </form>
}

export default function Compare() {
  const { companies, discovery, loading } = useCompanies()
  const [params, setParams] = useSearchParams()
  const code = params.get('t') || ''
  const rows = useMemo(() => [...new Set(code.toUpperCase().split(','))].map((ticker) => companies.find((row) => row.ticker === ticker)).filter(Boolean).slice(0, MAX), [code, companies])
  const chosen = rows.map((row) => row.ticker)
  const put = (tickers) => setParams((current) => {
    const next = new URLSearchParams(current)
    if (tickers.length) next.set('t', tickers.join(',')); else next.delete('t')
    return next
  }, { replace: true })
  if (loading) return <Loading />
  const lead = rows[0]
  const rivals = lead ? companies.filter((row) => row.industry && row.industry === lead.industry && !chosen.includes(row.ticker)).sort((a, b) => (metricValue(b, 'marketCap') || 0) - (metricValue(a, 'marketCap') || 0)).slice(0, 5) : []
  return <div className="compare-page">
    <header className="page-head"><div><h1 className="page-title">Compare</h1><p className="page-sub">Put up to four companies side by side.</p></div></header>
    {rows.length < MAX && <AddCompany companies={companies} chosen={chosen} onAdd={(ticker) => put([...chosen, ticker])} />}
    {rivals.length > 0 && rows.length < MAX && <div className="explorer-presets"><span>Same industry</span>{rivals.map((row) => <button type="button" className="tab" key={row.ticker} title={row.name} onClick={() => put([...chosen, row.ticker])}><Icon name="plus" size={13} /> {row.ticker}</button>)}</div>}
    {!rows.length && <div className="report-empty-state"><h2>Pick a company to start</h2><p>Or begin with a matchup people argue about.</p><div className="explorer-presets">
      {[['KO', 'PEP'], ['NVDA', 'AMD', 'AVGO'], ['V', 'MA'], ['HD', 'LOW']].filter((set) => set.every((ticker) => companies.some((row) => row.ticker === ticker))).map((set) => <button type="button" className="tab" key={set.join()} onClick={() => put(set)}>{set.join(' vs ')}</button>)}</div></div>}
    {rows.length > 0 && <>
      {rows.length > 1 && discovery && <div className="stock-pair">
        <section className="glass"><h2>$100 in each since late August</h2><PriceChart dates={discovery.dates} items={rows.map((row) => ({ label: row.ticker, values: indexedPrices(row, rows) }))} format={(value) => `$${value.toFixed(0)}`} /></section>
        <section className="glass"><h2>Research score by week</h2><ScoreChart dates={discovery.dates} items={rows.map((row) => ({ label: row.ticker, values: row.discovery?.scores || [] }))} /></section>
      </div>}
      <section className="glass compare-table" tabIndex={0} aria-label="Comparison table">
        <table><caption className="sr-only">Measures side by side. The strongest value in each row is marked.</caption>
          <thead><tr><th scope="col">Measure</th>{rows.map((row) => <th scope="col" key={row.ticker}><div><CompanyLogo company={row} size={32} /><Link to={`/stock/${row.ticker}`}><strong>{row.ticker}</strong><small>{row.name}</small></Link>
            <button type="button" className="icon-button" aria-label={`Remove ${row.ticker}`} onClick={() => put(chosen.filter((ticker) => ticker !== row.ticker))}><Icon name="close" size={14} /></button></div>{row.suspect && <small className="figure-flag">Check figures</small>}</th>)}</tr></thead>
          {METRIC_GROUPS.map((group) => <tbody key={group}><tr><th scope="rowgroup" colSpan={rows.length + 1}>{group}</th></tr>
            {Object.entries(METRICS).filter(([key, metric]) => metric.group === group && rows.some((row) => metricValue(row, key) != null)).map(([key, metric]) => {
              const best = bestTickers(rows, key)
              return <tr key={key}><th scope="row">{metric.label}{metric.hint && <small>{metric.hint}</small>}</th>{rows.map((row) => <td key={row.ticker} className={best.has(row.ticker) ? 'best' : undefined}>{metricText(row, key)}{best.has(row.ticker) && <span className="sr-only"> strongest</span>}</td>)}</tr>
            })}</tbody>)}
        </table>
      </section>
      {rows.length > 1 && <p className="muted-copy">The strongest value in each row is highlighted. Companies in different sectors can differ for reasons that have nothing to do with quality.</p>}
    </>}
  </div>
}
