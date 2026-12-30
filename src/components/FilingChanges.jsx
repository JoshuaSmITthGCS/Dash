import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import CompanyLogo from './CompanyLogo.jsx'
import { Loading } from './Bits.jsx'
import { plural, shortDay } from '../lib/discovery.js'
import { useData } from '../lib/useData.js'

const SORTS = {
  newest: ['Newest filing', (left, right) => right.filing.filed.localeCompare(left.filing.filed)],
  risks: ['Most new risks', (left, right) => right.filing.new - left.filing.new],
  wording: ['Most rewritten', (left, right) => right.filing.share_new - left.filing.share_new],
}
const PAGE = 30

/** Every compared annual report, and which subjects companies newly warn about. */
export default function FilingChanges({ companies, held, watched }) {
  const { data: index, loading } = useData('filing-changes.json')
  const [topic, setTopic] = useState('')
  const [sort, setSort] = useState('newest')
  const [mine, setMine] = useState(false)
  const [limit, setLimit] = useState(PAGE)
  const rows = useMemo(() => companies.map((row) => ({ row, filing: index?.companies?.[row.ticker] }))
    .filter(({ filing }) => filing?.status === 'compared'), [companies, index])
  const topics = useMemo(() => {
    const counts = new Map()
    for (const { filing } of rows) for (const name of filing.topics) counts.set(name, (counts.get(name) || 0) + 1)
    return [...counts].sort((left, right) => right[1] - left[1])
  }, [rows])
  if (loading) return <Loading />
  if (!rows.length) return <div className="report-empty-state"><h2>No annual reports compared yet</h2><p>They are read from the SEC every three days, and the first ones will appear here.</p></div>
  const shown = rows.filter(({ row, filing }) => (!topic || filing.topics.includes(topic)) && (!mine || held.has(row.ticker) || watched.has(row.ticker)))
    .sort((left, right) => SORTS[sort][1](left, right) || right.row.score - left.row.score)
  const most = topics[0]?.[1]
  return <>
    <p className="page-sub">What companies changed in their latest annual report, against the year before. {rows.length} compared so far{index.waiting ? `, ${index.waiting} still to read` : ''}.</p>
    {topics.length > 0 && <section className="glass topic-card" aria-labelledby="topic-title"><h2 id="topic-title">What companies newly warn about</h2>
      <p>Companies that added a risk on each subject. Pick one to see who.</p>
      <ul>{topics.map(([name, count]) => <li key={name}><button type="button" aria-pressed={topic === name} onClick={() => { setTopic(topic === name ? '' : name); setLimit(PAGE) }}>
        <span>{name}</span><i aria-hidden="true"><b style={{ width: `${(count / most) * 100}%` }} /></i><strong>{count}</strong></button></li>)}</ul></section>}
    <div className="find-bar">
      <h2>{plural(shown.length, 'company', 'companies')}{topic && ` with a new risk on: ${topic}`}</h2>
      <div className="filing-controls"><label>Sort by <select value={sort} onChange={(event) => setSort(event.target.value)}>{Object.entries(SORTS).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}</select></label>
        {(held.size > 0 || watched.size > 0) && <button type="button" className={`tab${mine ? ' active' : ''}`} aria-pressed={mine} onClick={() => setMine(!mine)}>Only stocks I own or watch</button>}</div>
    </div>
    {shown.length ? <ul className="filing-list glass">{shown.slice(0, limit).map(({ row, filing }) => <li key={row.ticker}><Link to={`/stock/${row.ticker}`}>
      <CompanyLogo company={row} size={32} />
      <span><strong>{row.ticker} <small>{row.name}</small></strong>
        <span>{filing.first ? `New: ${filing.first}` : 'No new risk added.'}</span>
        <small>{filing.new} new, {filing.removed} dropped, {filing.rewritten} rewritten. {Math.round(filing.share_new * 100)}% new wording in the risks. Filed {shortDay(filing.filed, true)}.</small></span>
    </Link></li>)}</ul> : <p className="muted-copy">None of these match.</p>}
    {shown.length > limit && <button type="button" className="text-button" onClick={() => setLimit(limit + PAGE)}>Show more</button>}
  </>
}
