import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import DataTable from './DataTable.jsx'
import Icon from './Icons.jsx'
import StockMap from './StockMap.jsx'
import {
  METRICS, METRIC_GROUPS, MAP_PRESETS, STARTER_SCREENS, applyRules, decodeRules, encodeRules, metricText, metricValue, plural,
} from '../lib/discovery.js'
import { useDeviceStore } from '../lib/deviceStore.js'

const MAX_RULES = 8
const MAX_SAVED = 12
const known = (key, fallback) => (Object.hasOwn(METRICS, key || '') ? key : fallback)

function MetricSelect({ label, value, onChange }) {
  return <label><span>{label}</span><select value={value} onChange={(event) => onChange(event.target.value)}>
    {METRIC_GROUPS.map((group) => <optgroup key={group} label={group}>
      {Object.entries(METRICS).filter(([, metric]) => metric.group === group).map(([key, metric]) => <option key={key} value={key}>{metric.label}</option>)}
    </optgroup>)}
  </select></label>
}

const toDraft = (rules) => rules.map((rule) => ({ ...rule, value: String(rule.value) }))
const fromDraft = (draft) => draft.filter((rule) => rule.value.trim() !== '' && Number.isFinite(Number(rule.value)))
  .map((rule) => ({ ...rule, value: Number(rule.value) }))

/** Build a screen from plain rules and see the matches on a map or in a table. */
export default function StockExplorer({ companies, held }) {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const [draft, setDraft] = useState(() => toDraft(decodeRules(params.get('rules'))))
  const [saved, setSaved] = useDeviceStore('valuesignal.saved-screens', [])
  const [name, setName] = useState('')
  const [copied, setCopied] = useState(false)
  const sectors = useMemo(() => [...new Set(companies.map((row) => row.sector))].sort(), [companies])
  const sector = sectors.includes(params.get('sector')) ? params.get('sector') : ''
  const x = known(params.get('x'), MAP_PRESETS[0].x)
  const y = known(params.get('y'), MAP_PRESETS[0].y)
  const asList = params.get('as') === 'list'

  const put = (changes) => setParams((current) => {
    const next = new URLSearchParams(current)
    for (const [key, value] of Object.entries(changes)) { if (value) next.set(key, value); else next.delete(key) }
    return next
  }, { replace: true })
  const change = (next) => { setDraft(next); put({ rules: encodeRules(fromDraft(next)) }) }
  const edit = (index, part) => change(draft.map((rule, at) => (at === index ? { ...rule, ...part } : rule)))
  const load = (screen) => {
    const rules = screen.rules || decodeRules(screen.code)
    setDraft(toDraft(rules))
    put({ rules: encodeRules(rules), sector: screen.sector || '' })
  }

  const rules = useMemo(() => fromDraft(draft), [draft])
  const matches = useMemo(() => applyRules(companies, { rules, sector }), [companies, rules, sector])
  const filtered = rules.length > 0 || Boolean(sector)
  const leftOut = rules.length ? companies.filter((row) => row.suspect && (!sector || row.sector === sector)).length : 0
  const code = encodeRules(rules)
  const isSaved = saved.some((screen) => screen.code === code && (screen.sector || '') === sector)
  const save = (event) => {
    event.preventDefault()
    const title = name.trim().slice(0, 40)
    if (!title) return
    setSaved([{ name: title, code, sector }, ...saved.filter((screen) => screen.name !== title)].slice(0, MAX_SAVED))
    setName('')
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(window.location.href); setCopied(true); window.setTimeout(() => setCopied(false), 2000) } catch { /* the address bar holds the same link */ }
  }

  const listed = [...new Set(['score', ...rules.map((rule) => rule.metric), x, y])]
  const columns = [
    { key: 'ticker', label: 'Company', rowHeader: true, defaultSortDir: 'asc', cell: (row) => <Link to={`/stock/${row.ticker}`}><strong>{row.ticker}</strong> {row.name}{row.suspect && <small className="figure-flag"> Check figures</small>}</Link> },
    { key: 'sector', label: 'Sector', defaultSortDir: 'asc' },
    ...listed.map((key) => ({ key, label: METRICS[key].label, numeric: true, sortValue: (row) => metricValue(row, key), cell: (row) => metricText(row, key) })),
  ]

  return <div className="explorer">
    <section className="glass explorer-rules" aria-labelledby="screen-title">
      <h2 id="screen-title">Build a screen</h2>
      <div className="explorer-presets"><span>Start from</span>{STARTER_SCREENS.map((screen) => <button type="button" className="tab" key={screen.name} onClick={() => load(screen)}>{screen.name}</button>)}</div>
      {saved.length > 0 && <div className="explorer-presets"><span>Saved</span>{saved.map((screen) => <span className="saved-screen" key={screen.name}>
        <button type="button" className="tab" onClick={() => load(screen)}>{screen.name}</button>
        <button type="button" className="icon-button" aria-label={`Remove saved screen ${screen.name}`} onClick={() => setSaved(saved.filter((item) => item !== screen))}><Icon name="close" size={14} /></button>
      </span>)}</div>}
      <div className="rule-list">
        {draft.map((rule, index) => <div className="rule-row" key={index}>
          <MetricSelect label={`Rule ${index + 1}`} value={rule.metric} onChange={(metric) => edit(index, { metric })} />
          <label><span className="sr-only">Direction for rule {index + 1}</span><select value={rule.op} onChange={(event) => edit(index, { op: event.target.value })}><option value="min">at least</option><option value="max">at most</option></select></label>
          <label><span className="sr-only">Value for rule {index + 1}</span><input type="number" step="any" value={rule.value} placeholder="Number" onChange={(event) => edit(index, { value: event.target.value })} /></label>
          <button type="button" className="icon-button" aria-label={`Remove rule ${index + 1}`} onClick={() => change(draft.filter((_, at) => at !== index))}><Icon name="close" size={16} /></button>
        </div>)}
        <div className="rule-foot">
          {draft.length < MAX_RULES && <button type="button" className="secondary-button" onClick={() => setDraft([...draft, { metric: 'score', op: 'min', value: '' }])}><Icon name="plus" size={16} /> Add a rule</button>}
          <label><span className="sr-only">Sector</span><select value={sector} onChange={(event) => put({ sector: event.target.value })}><option value="">Every sector</option>{sectors.map((item) => <option key={item}>{item}</option>)}</select></label>
          {filtered && <button type="button" className="text-button" onClick={() => { setDraft([]); put({ rules: '', sector: '' }) }}>Clear</button>}
        </div>
      </div>
      {filtered && <div className="rule-foot">
        {isSaved ? <span className="saved-note">Saved in this browser</span> : <form className="save-screen" onSubmit={save}>
          <label><span className="sr-only">Name this screen</span><input value={name} maxLength={40} placeholder="Name this screen" onChange={(event) => setName(event.target.value)} /></label>
          <button className="secondary-button" disabled={!name.trim()}>Save</button></form>}
        <button type="button" className="text-button" onClick={copy}>{copied ? 'Link copied' : 'Copy link'}</button>
      </div>}
    </section>

    <section className="glass explorer-results" aria-labelledby="results-title">
      <header>
        <h2 id="results-title" aria-live="polite">{filtered ? `${plural(matches.length, 'company matches', 'companies match')}` : `All ${companies.length} companies`}</h2>
        <div className="tabs" role="group" aria-label="Show results as">
          <button type="button" className={`tab${asList ? '' : ' active'}`} aria-pressed={!asList} onClick={() => put({ as: '' })}>Map</button>
          <button type="button" className={`tab${asList ? ' active' : ''}`} aria-pressed={asList} onClick={() => put({ as: 'list' })}>List</button>
        </div>
      </header>
      {leftOut > 0 && <p className="muted-copy">{plural(leftOut, 'company is', 'companies are')} left out because the published figures contradict each other.</p>}
      {asList ? <DataTable key={listed.join()} columns={columns} rows={matches} defaultSort={{ key: 'score', dir: 'desc' }} caption="Companies matching your screen"
        mobile={{ titleColumn: 'ticker', title: (row) => <Link to={`/stock/${row.ticker}`}>{row.ticker}</Link>, subtitle: (row) => row.name }}
        empty={<p>No company meets every rule. Loosen one and try again.</p>} /> : <>
        <div className="map-controls">
          <MetricSelect label="Across" value={x} onChange={(key) => put({ x: key })} />
          <MetricSelect label="Up" value={y} onChange={(key) => put({ y: key })} />
          <div className="explorer-presets">{MAP_PRESETS.map((preset) => <button type="button" className={`tab${preset.x === x && preset.y === y ? ' active' : ''}`} aria-pressed={preset.x === x && preset.y === y} key={preset.name} onClick={() => put({ x: preset.x, y: preset.y })}>{preset.name}</button>)}</div>
        </div>
        <StockMap companies={companies} matches={filtered ? matches : null} xKey={x} yKey={y} held={held} onOpen={(row) => navigate(`/stock/${row.ticker}`)} />
        <p className="map-key">{filtered && <span className="match">Matches your screen</span>}{held.size > 0 && <span className="mine">You own it</span>}{filtered && <span>Every other company</span>} A bigger dot is a bigger company. Extreme values sit at the edge.</p>
        {(METRICS[x].hint || METRICS[y].hint) && <p className="map-key">Valuation score: higher means cheaper.</p>}
      </>}
    </section>
  </div>
}
