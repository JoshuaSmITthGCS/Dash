import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Loading } from '../components/Bits.jsx'
import CompanyLogo from '../components/CompanyLogo.jsx'
import FindToday from '../components/FindToday.jsx'
import Icon from '../components/Icons.jsx'
import StockExplorer from '../components/StockExplorer.jsx'
import { companyOfTheDay, plural } from '../lib/discovery.js'
import { useCompanies, useMyTickers } from '../lib/useCompanies.js'
import { localDay } from '../lib/deviceStore.js'

const FIRST = 4

function FindCard({ find, matches, held, watched }) {
  const [open, setOpen] = useState(false)
  const shown = open ? matches.slice(0, 40) : matches.slice(0, FIRST)
  return <section className="find-card glass" aria-labelledby={`find-${find.id}`}>
    <header><h3 id={`find-${find.id}`}>{find.title}</h3><b aria-label={plural(matches.length, 'company', 'companies')}>{matches.length}</b></header>
    <p>{find.lead}</p>
    <ul>{shown.map(({ row, why }) => <li key={row.ticker}><Link to={`/stock/${row.ticker}`}>
      <CompanyLogo company={row} size={32} />
      <span><strong>{row.ticker} <small>{row.name}</small>{held.has(row.ticker) ? <em>Yours</em> : watched.has(row.ticker) && <em>Watching</em>}</strong><span>{why}</span></span>
    </Link></li>)}</ul>
    {matches.length > FIRST && <button type="button" className="text-button" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? 'Show fewer' : `Show ${matches.length > 40 ? 'the top 40' : `all ${matches.length}`}`}</button>}
    <p className="find-catch"><strong>The catch:</strong> {find.catch}</p>
  </section>
}

function Finds({ finds, companies, held, watched }) {
  const [mine, setMine] = useState(false)
  const pick = useMemo(() => companyOfTheDay(finds, localDay()), [finds])
  const isMine = (ticker) => held.has(ticker) || watched.has(ticker)
  const shown = finds.map((find) => ({ find, matches: mine ? find.matches.filter(({ row }) => isMine(row.ticker)) : find.matches }))
    .filter(({ matches }) => matches.length)
  const ideas = shown.filter(({ find }) => !find.warning)
  const warnings = shown.filter(({ find }) => find.warning)
  const grid = (items) => <div className="find-grid">{items.map((item) => <FindCard key={item.find.id} {...item} held={held} watched={watched} />)}</div>
  return <>
    {pick && !mine && <FindToday pick={pick} className="tile find-today--wide"><Link to={`/stock/${pick.row.ticker}`}>Read the research</Link></FindToday>}
    <div className="find-bar">
      <p>Patterns checked across {companies.length} companies. They are places to start reading, and have not been tested against later returns.</p>
      {(held.size > 0 || watched.size > 0) && <button type="button" className={`tab${mine ? ' active' : ''}`} aria-pressed={mine} onClick={() => setMine(!mine)}>Only stocks I own or watch</button>}
    </div>
    {ideas.length > 0 && <><h2 className="find-heading">Ideas to look into</h2>{grid(ideas)}</>}
    {warnings.length > 0 && <><h2 className="find-heading">Be careful with these</h2>{grid(warnings)}</>}
    {!shown.length && <div className="report-empty-state"><h2>Nothing matches right now</h2><p>None of your stocks fit a pattern in the latest data.</p></div>}
  </>
}

export default function Discover() {
  const { companies, finds, loading } = useCompanies()
  const { held, watched } = useMyTickers()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const exploring = params.get('view') === 'explore'
  const show = (view) => setParams((current) => {
    const next = new URLSearchParams(current)
    if (view) next.set('view', view); else next.delete('view')
    return next
  }, { replace: true })
  // Drawn from companies that match an idea, so a surprise always has a reason attached.
  const surprise = () => {
    const pool = [...new Set(finds.filter((find) => !find.warning).flatMap((find) => find.matches.map(({ row }) => row.ticker)))]
    if (pool.length) navigate(`/stock/${pool[Math.floor(Math.random() * pool.length)]}`)
  }
  if (loading) return <Loading />
  if (!companies.length) return <div className="report-empty-state"><h1>Discover is waiting for data</h1><p>The latest research file did not load. Refresh the page to try again.</p></div>
  return <div className="discover-page">
    <header className="page-head"><div><h1 className="page-title">Discover</h1>
      <p className="page-sub">Companies doing something unusual, and a map for finding your own.</p></div>
      <div className="page-actions"><button type="button" className="secondary-button" onClick={surprise}><Icon name="shuffle" size={17} /> Surprise me</button></div></header>
    <div className="tabs" role="group" aria-label="Discover view">
      <button type="button" className={`tab${exploring ? '' : ' active'}`} aria-pressed={!exploring} onClick={() => show(null)}>Finds</button>
      <button type="button" className={`tab${exploring ? ' active' : ''}`} aria-pressed={exploring} onClick={() => show('explore')}>Map and screens</button>
    </div>
    {exploring ? <StockExplorer companies={companies} held={held} /> : <Finds finds={finds} companies={companies} held={held} watched={watched} />}
  </div>
}
