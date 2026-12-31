import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Loading } from '../components/Bits'
import DataTable from '../components/DataTable.jsx'
import GrowthChart from '../components/GrowthChart.jsx'
import { ScreenNavigation } from './ResearchScreen.jsx'
import { useLab } from '../lib/useLab.js'
import { useDrag } from '../lib/useDrag.js'
import {
  BUILDER_RULE, COST, DEFAULT_RULE, POOLS, SORTS, START_VALUE, againstRandom, backtest, eras, hasStop, otherStarts, picksNow, usesFilings,
} from '../lib/strategyLab.js'
import { FORMULAS, GROUPS, NOT_TESTED } from '../lib/strategyFormulas.js'
import {
  BLOCKS, MONTHS, NUMBERS, describe, editable, fromParams, fromShown, shownText, toParams, toShown,
  SAVED_KEY, readSaved,
} from '../lib/strategyRules.js'

const LAYOUT_KEY = 'dash:strategy-lab-layout'
const MODULES = {
  chart: 'Growth chart', sweep: 'Try several numbers', compare: 'Ready-made rules', years: 'Year by year',
  starts: 'Start month', picks: 'What it picks today', purchases: 'Every purchase',
}
const DEFAULT_LAYOUT = {
  shown: ['chart', 'sweep', 'compare', 'years'],
  sweep: { key: 'count', values: { count: [1, 3, 5, 10, 20], hold: [1, 3, 6, 12], stop: [0, 10, 20, 30], trail: [0, 15, 20, 25],
    take: [0, 50, 100, 300], lookback: [3, 6, 12, 24], minScore: [0, 60, 70, 80], sectors: [0, 1, 3, 5] } },
}
const SWEEPS = Object.keys(DEFAULT_LAYOUT.sweep.values)
const money = (value) => `$${Math.round(value).toLocaleString('en-US')}`
const pct = (value, digits = 1) => value == null ? '–' : `${(value * 100).toFixed(digits)}%`
const points = (value, digits = 1) => {
  const text = (value * 100).toFixed(digits)
  return Number(text) === 0 ? (0).toFixed(digits) : `${value > 0 ? '+' : ''}${text}`
}
const signed = (value, digits = 1) => value == null ? '–' : `${points(value, digits)}%`
const tone = (value) => value > 0 ? 'pos' : value < 0 ? 'neg' : ''
const day = (value) => new Date(`${value}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

const readStored = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback } catch { return fallback }
}
const store = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* private browsing */ }
}
const readLayout = () => {
  const saved = readStored(LAYOUT_KEY, {})
  const shown = Array.isArray(saved.shown) ? saved.shown.filter((id) => id in MODULES) : DEFAULT_LAYOUT.shown
  const values = Object.fromEntries(SWEEPS.map((key) => {
    const list = saved.sweep?.values?.[key]
    return [key, Array.isArray(list) ? list.filter((number) => fromShown(key, number) !== null) : DEFAULT_LAYOUT.sweep.values[key]]
  }))
  return { shown, sweep: { key: SWEEPS.includes(saved.sweep?.key) ? saved.sweep.key : 'count', values } }
}

/** A number typed into a block. It only takes effect once the block can hold it. */
function NumberInput({ id, label, value, onChange }) {
  const [text, setText] = useState(null)
  const shown = BLOCKS[id].off && value === 0 ? '' : String(value)
  return <input type="number" inputMode="numeric" aria-label={label} min={BLOCKS[id].min} max={BLOCKS[id].max}
    placeholder={BLOCKS[id].off} value={text ?? shown}
    onBlur={() => setText(null)}
    onChange={(event) => {
      setText(event.target.value)
      const number = event.target.value === '' ? 0 : Number(event.target.value)
      if (fromShown(id, number) !== null) onChange(fromShown(id, number))
    }} />
}

function Block({ id, rule, onChange, held, armed, over, onPlace }) {
  const block = BLOCKS[id]
  const fits = held != null && fromShown(id, held) !== null
  const value = block.options ? rule[id] : toShown(id, rule[id])
  return <div className={`strategy-block${held != null ? fits ? ' can-drop' : ' no-drop' : ''}${over === `block:${id}` && fits ? ' is-over' : ''}`}
    data-drop={`block:${id}`}>
    <span className="strategy-block-label">{block.label}</span>
    {block.options
      ? <select aria-label={block.label} value={value} onChange={(event) => onChange(id, block.options.find((option) => String(option) === event.target.value))}>
        {block.options.map((option) => <option key={option} value={option}>{block.show(option)}</option>)}
      </select>
      : <NumberInput id={id} label={block.label} value={value} onChange={(next) => onChange(id, next)} />}
    {!block.options && <small>{shownText(id, rule[id])}</small>}
    {fits && armed && <button type="button" className="strategy-place" onClick={() => onPlace(id)}>Put {held} here</button>}
  </div>
}

const CORE = ['sort', 'count', 'need', 'hold', 'stop', 'trail', 'take']

const blocksFor = (rule, more) => ['sort', 'count', 'need', 'hold', 'stop', 'trail', 'take', 'lookback', 'minScore', 'sectors', 'pool', 'start', 'trend', 'from', 'skip']
  .filter((id) => {
    if (!CORE.includes(id) && !more && rule[id] === DEFAULT_RULE[id]) return false
    if (id === 'count') return rule.sort !== 'everything'
    if (id === 'lookback') return Boolean(SORTS[rule.sort].lookback) || rule.sectors > 0
    if (id === 'skip') return Boolean(SORTS[rule.sort].lookback) && rule.lookback > 1
    return id !== 'start' || rule.hold > 1
  })

function Tray({ numbers, held, bind, onAdd }) {
  const [text, setText] = useState('')
  return <div className="strategy-tray">
    <p>Drag a number onto a block, or tap a number and then the block.</p>
    <div className="strategy-chips">
      {numbers.map((number) => <button type="button" key={number} className="strategy-chip" aria-pressed={held === number} {...bind(number)}>{number}</button>)}
      <form onSubmit={(event) => {
        event.preventDefault()
        const number = Number(text)
        if (text && Number.isInteger(number) && number >= 0 && number <= 2030) onAdd(number)
        setText('')
      }}><input type="number" inputMode="numeric" aria-label="Add your own number" placeholder="Other" value={text} onChange={(event) => setText(event.target.value)} />
        <button type="submit" className="secondary-button">Add</button></form>
    </div>
  </div>
}

function Starts({ rows, chosen }) {
  const most = Math.max(0.01, ...rows.map((row) => Math.abs(row?.ahead ?? 0)))
  const ahead = rows.filter((row) => row?.ahead > 0).length
  return <div className="strategy-starts">
    <p>Points a year ahead of or behind the S&amp;P 500. It was ahead from {ahead} of 12 starting months.</p>
    <ol>{rows.map((row, index) => <li key={MONTHS[index]} aria-current={index + 1 === chosen ? 'true' : undefined}
      title={row ? `${MONTHS[index]}: ${signed(row.perYear)} a year` : undefined}>
      <span className="strategy-bar"><i className={row?.ahead >= 0 ? 'up' : 'down'} style={{ height: `${Math.abs(row?.ahead ?? 0) / most * 50}%` }} /></span>
      <b className="mono">{row ? points(row.ahead, 0) : '–'}</b>
      <small>{MONTHS[index].slice(0, 3)}</small>
    </li>)}</ol>
  </div>
}

function Warnings({ result, lab, noDaily }) {
  const { rule } = result
  const scored = rule.sort === 'score' || rule.minScore > 0
  const best = [...result.byYear].sort((a, b) => b.change - a.change)
  const fallsBehindWithout = (count) => {
    const rest = result.byYear.filter((row) => !best.slice(0, count).includes(row))
    return rest.length > 1 && rest.reduce((total, row) => total * (1 + row.change), 1) < rest.reduce((total, row) => total * (1 + row.market), 1)
  }
  const carriedBy = result.final <= result.marketFinal ? 0 : fallsBehindWithout(1) ? 1 : fallsBehindWithout(2) ? 2 : 0
  const notes = []
  if (scored) notes.push(`Scores go back to ${lab.dates[lab.scoreFrom].slice(0, 4)}, and only companies still around today have them, so failures are missing. The scoring model also changed on ${day(lab.scoreModelChanged)}.`)
  if (rule.pool === 'today') notes.push('This list only has companies that are still around today. Failures are missing, which makes results look better than they were.')
  if (rule.sort === 'losers' || rule.sort === 'floor') notes.push('Beaten-down stocks are the ones most likely to go bust, and some of those are missing here. Expect worse in real life.')
  if (carriedBy) {
    const years = best.slice(0, carriedBy).map((row) => row.year).sort().join(' and ')
    notes.push(`${carriedBy === 1 ? 'One year' : 'Two years'} did the work. Without ${years}, this rule falls behind the S&P 500.`)
  }
  if (hasStop(rule)) notes.push(noDaily
    ? 'Daily prices could not load, so stops are only checked at month-end.'
    : 'A stop sells at the first daily close through it. A sudden gap sells well below the stop. Twenty companies, including Tesla, only have month-end prices.')
  if (rule.take) notes.push('Take profit is only checked at month-end.')
  if (usesFilings(rule)) notes.push('Company figures come from SEC filings and only count once filed. Some companies have none that can be read, including Tesla, Exxon and many banks and foreign firms, so this rule could not pick them.')
  if (rule.sort === 'reaction' || rule.need === 'beat') notes.push('Report dates are missing for nearly every company that later stopped trading, so this result is too kind.')
  if (result.dates[0] < '2017') notes.push('Prices before 2017 leave out companies that failed or were bought before November 2017, such as Lehman Brothers. The early years, 2008 above all, look better than they were.')
  if (result.lost) notes.push(`${result.lost} of ${result.picksMade.toLocaleString()} picks stopped having prices on file before they were sold. They are held at their last price.`)
  if (result.years < 3) notes.push('This is under three years of results. Treat it as a story, not evidence.')
  if (!notes.length) return null
  return <ul className="strategy-notes">{notes.map((note) => <li key={note}>{note}</li>)}</ul>
}

function Purchases({ result }) {
  const shown = 12
  return <div className="table-scroll"><table className="band-table strategy-years">
    <thead><tr><th>Bought</th><th className="num">Return</th><th className="num">S&amp;P 500</th><th>What it held</th></tr></thead>
    <tbody>{[...result.periods].reverse().slice(0, 36).map((period) => <tr key={period.month}>
      <th scope="row">{day(period.start)}{period.open && <small>Still open</small>}</th>
      <td className={`num mono ${tone(period.change)}`}>{signed(period.change)}</td>
      <td className="num mono">{signed(period.market)}</td>
      <td className="strategy-held">{period.picks.length ? [...period.picks].sort((a, b) => b.change - a.change).slice(0, shown).map((item) =>
        <span key={item.ticker} title={item.name}><b>{item.ticker}</b> <i className={tone(item.change)}>{signed(item.change, 0)}</i>{item.stopped ? ' sold early' : item.lost ? ' prices end' : ''}</span>)
        : 'Nothing matched, so it held cash'}
        {period.picks.length > shown && <span>and {period.picks.length - shown} more</span>}</td>
    </tr>)}</tbody>
  </table>{result.periods.length > 36 && <p className="board-record-sub">Showing the latest 36 of {result.periods.length} purchases.</p>}</div>
}

function Summary({ lab, result, title, onSave, saved, noDaily }) {
  const luck = useMemo(() => againstRandom(lab, result), [lab, result])
  const ahead = result.perYear - result.marketPerYear
  const { before, after, crash } = eras(result)
  return <>
    <div className="strategy-headline" aria-live="polite">
      <h2>{title}</h2>
      <p>{money(START_VALUE)} on {day(result.dates[0])} became <b>{money(result.final)}</b> by {day(lab.asOf)}. The S&amp;P 500 turned it into <b>{money(result.marketFinal)}</b>.</p>
      {before && after && <p>Before 2018 it made {pct(before.perYear)} a year against {pct(before.marketPerYear)} for the S&amp;P 500. Since then it made {pct(after.perYear)} against {pct(after.marketPerYear)}.{crash && <> In 2008 it returned {signed(crash.change, 0)} against {signed(crash.market, 0)}.</>}</p>}
      {onSave && <button type="button" className="secondary-button" onClick={onSave} disabled={saved}>{saved ? 'Saved' : 'Save to compare'}</button>}
    </div>
    <dl className="strategy-stats">
      <div><dt>Return a year</dt><dd>{pct(result.perYear)}</dd><small className={tone(ahead)}>{points(ahead)} points vs S&amp;P 500</small></div>
      <div><dt>Worst drop</dt><dd>{pct(result.drop, 0)}</dd><small>S&amp;P 500: {pct(result.marketDrop, 0)}</small></div>
      <div><dt>Years ahead</dt><dd>{result.beat} of {result.byYear.length}</dd><small>Calendar years vs S&amp;P 500</small></div>
      <div><dt>Against random picks</dt><dd>{luck ? `Beat ${pct(luck.beaten, 0)}` : '–'}</dd><small>{luck ? `of ${luck.runs} random picks from the same list` : 'No random version of this rule'}</small></div>
    </dl>
    <Warnings result={result} lab={lab} noDaily={noDaily} />
  </>
}

function Sweep({ lab, rule, sweep, onChange, onPick, over, held }) {
  const values = sweep.values[sweep.key]
  const rows = useMemo(() => values.map((number) => {
    const next = { ...rule, [sweep.key]: fromShown(sweep.key, number) }
    const result = backtest(lab, next)
    return { number, next, result }
  }), [lab, rule, sweep.key, values])
  const best = Math.max(...rows.map((row) => row.result?.perYear ?? -Infinity))
  const setValues = (list) => onChange({ ...sweep, values: { ...sweep.values, [sweep.key]: list } })
  const fits = held != null && fromShown(sweep.key, held) !== null
  return <div className={`strategy-sweep${over === 'sweep' && fits ? ' is-over' : ''}`} data-drop="sweep">
    <div className="strategy-sweep-head">
      <label>Change<select aria-label="Setting to change" value={sweep.key} onChange={(event) => onChange({ ...sweep, key: event.target.value })}>
        {SWEEPS.map((key) => <option key={key} value={key}>{BLOCKS[key].label}</option>)}</select></label>
      <p>Your rule, run once for each number. Drop more numbers here.</p>
      {fits && !values.includes(held) && <button type="button" className="strategy-place" onClick={() => setValues([...values, held].slice(-8))}>Add {held}</button>}
    </div>
    <div className="table-scroll"><table className="band-table">
      <thead><tr><th>{BLOCKS[sweep.key].label}</th><th className="num">A year</th><th className="num">vs S&amp;P</th><th className="num">Worst drop</th><th><span className="sr-only">Remove</span></th></tr></thead>
      <tbody>{rows.map(({ number, next, result }) => <tr key={number} className={result?.perYear === best && rows.length > 1 ? 'is-total' : undefined}>
        <th scope="row"><button type="button" className="strategy-link" onClick={() => onPick(next)}>{shownText(sweep.key, fromShown(sweep.key, number))}</button></th>
        <td className="num mono">{result ? pct(result.perYear) : '–'}</td>
        <td className={`num mono ${result ? tone(result.perYear - result.marketPerYear) : ''}`}>{result ? points(result.perYear - result.marketPerYear) : '–'}</td>
        <td className="num mono">{result ? pct(result.drop, 0) : '–'}</td>
        <td className="num"><button type="button" className="strategy-x" aria-label={`Remove ${number}`} onClick={() => setValues(values.filter((item) => item !== number))}>×</button></td>
      </tr>)}</tbody>
    </table></div>
    {!rows.length && <p className="board-record-sub">Drop a number here to start.</p>}
  </div>
}

function Picks({ lab, rule }) {
  const now = useMemo(() => picksNow(lab, rule), [lab, rule])
  if (!now || !editable(rule)) return <p className="board-record-sub">This rule always holds the same thing.</p>
  return <div className="strategy-now"><p>Based on prices at the end of {day(now.date)}. This is what the rule says, not a recommendation.</p>
    <p className="strategy-tickers">{now.picks.slice(0, 20).map((company) => <span key={company.ticker} title={company.name}>{company.ticker}</span>)}
      {now.picks.length > 20 && <span>+{now.picks.length - 20}</span>}{!now.picks.length && 'Nothing matches today.'}</p></div>
}

function StartsModule({ lab, rule }) {
  const rows = useMemo(() => otherStarts(lab, rule), [lab, rule])
  return rows ? <Starts rows={rows} chosen={rule.start} /> : <p className="board-record-sub">Only for rules held for one year.</p>
}

/** Works through the list one rule at a time so the page stays usable while it runs. */
function useResults(lab, rows) {
  const [results, setResults] = useState({})
  const cache = useRef({ lab: null, map: new Map() })
  useEffect(() => {
    if (!lab) return undefined
    if (cache.current.lab !== lab) cache.current = { lab, map: new Map() }
    const done = cache.current.map
    let timer
    const next = () => {
      const row = rows.find((item) => !done.has(item.id))
      if (!row) return
      const result = backtest(lab, row.rule)
      done.set(row.id, result && {
        perYear: result.perYear, marketPerYear: result.marketPerYear, ahead: result.perYear - result.marketPerYear,
        drop: result.drop, beat: result.beat, years: result.byYear.length, start: result.dates[0],
        luck: againstRandom(lab, result)?.beaten ?? null,
      })
      setResults(Object.fromEntries(done))
      timer = setTimeout(next, 0)
    }
    timer = setTimeout(next, 60)
    return () => clearTimeout(timer)
  }, [lab, rows])
  return results
}

const formulaColumns = (onOpen, onRemove) => [
  { key: 'name', label: 'Rule', rowHeader: true, cell: (row) => <span className="strategy-rule"><button type="button" onClick={() => onOpen(row)}>{row.name}</button><small>{row.detail}</small></span> },
  { key: 'perYear', label: 'Return a year', numeric: true, sortValue: (row) => row.result?.perYear, cell: (row) => row.result ? pct(row.result.perYear) : '…' },
  { key: 'ahead', label: 'vs S&P 500', numeric: true, sortValue: (row) => row.result?.ahead,
    cell: (row) => row.result ? <span className={tone(row.result.ahead)}>{points(row.result.ahead)} pts</span> : '…' },
  { key: 'beat', label: 'Years ahead', numeric: true, sortValue: (row) => row.result && row.result.beat / row.result.years, cell: (row) => row.result ? `${row.result.beat} of ${row.result.years}` : '…' },
  { key: 'drop', label: 'Worst drop', numeric: true, sortValue: (row) => row.result?.drop, cell: (row) => row.result ? pct(row.result.drop, 0) : '…' },
  { key: 'luck', label: 'Beat random', numeric: true, hint: 'Share of 200 random portfolios from the same list that it beat', sortValue: (row) => row.result?.luck,
    cell: (row) => row.result?.luck == null ? '–' : pct(row.result.luck, 0) },
  { key: 'start', label: 'Since', numeric: true, sortValue: (row) => row.result?.start, cell: (row) => row.result?.start.slice(0, 4) ?? '…' },
  onRemove
    ? { key: 'remove', label: '', sortable: false, cell: (row) => <button type="button" className="text-button" onClick={() => onRemove(row)} aria-label={`Remove ${row.name}`}>Remove</button> }
    : { key: 'claim', label: 'What the source claims', sortable: false, cell: (row) => row.claim
      ? <span className="strategy-claim">{row.claim} {row.source && <a href={row.source} target="_blank" rel="noreferrer">Source</a>}</span> : '–' },
]

function FormulaTable({ rows, onOpen, onRemove }) {
  const claims = rows.some((row) => row.claim)
  const columns = useMemo(() => formulaColumns(onOpen, onRemove).filter((column) => column.key !== 'claim' || claims), [onOpen, onRemove, claims])
  return <DataTable className="strategy-table" columns={columns} rows={rows} getKey={(row) => row.id}
    mobile={{ titleColumn: 'name', title: (row) => row.name, subtitle: (row) => row.detail, variant: 'strategy-card',
      fields: columns.filter((column) => ['perYear', 'ahead', 'drop', 'luck'].includes(column.key)).map((column) => ({ label: column.label, value: column.cell })),
      footer: (row) => <span className="strategy-card-foot"><button type="button" className="secondary-button" onClick={() => onOpen(row)}>Open this rule</button>
        {onRemove && <button type="button" className="text-button" onClick={() => onRemove(row)}>Remove</button>}
        {row.claim && <small>Source claims: {row.claim}</small>}</span> }} />
}

const groupRows = (group, savedRows) => group === 'saved' ? savedRows : FORMULAS.filter((item) => item.group === group)

function Compare({ lab, group, savedRows, onGroup, onOpen, onRemove }) {
  const tabs = [...(savedRows.length ? [['saved', 'Saved']] : []), ...Object.entries(GROUPS)]
  const rows = useMemo(() => groupRows(group, savedRows), [group, savedRows])
  const results = useResults(lab, rows)
  const finished = rows.filter((item) => results[item.id])
  const winners = finished.filter((item) => results[item.id].ahead > 0).length
  return <>
    <div className="strategy-tabs" role="group" aria-label="Rule groups">{tabs.map(([id, title]) =>
      <button type="button" key={id} aria-pressed={id === group} onClick={() => onGroup(id)}>{title}</button>)}</div>
    <p className="board-record-sub" role="status">{finished.length < rows.length ? `Running ${finished.length} of ${rows.length}…`
      : `${winners} of ${rows.length} here beat the S&P 500 over their own dates. With ${FORMULAS.length} rules tried, some win by luck.`}</p>
    <FormulaTable rows={rows.map((row) => ({ ...row, result: results[row.id] }))} onOpen={onOpen} onRemove={group === 'saved' ? onRemove : undefined} />
  </>
}

export default function StrategyLab() {
  const [params, setParams] = useSearchParams()
  const [saved, setSaved] = useState(readSaved)
  const [layout, setLayout] = useState(readLayout)
  const [held, setHeld] = useState(null)
  const [extra, setExtra] = useState([])
  const [tab, setTab] = useState('mine')
  const [more, setMore] = useState(false)
  const top = useRef(null)
  const query = params.toString()
  const fixed = FORMULAS.find((item) => item.id === params.get('rule') && !editable(item.rule))
  const rule = useMemo(() => fixed ? { ...DEFAULT_RULE, ...fixed.rule } : fromParams(new URLSearchParams(query)), [fixed, query])
  const shown = useDeferredValue(rule)

  const savedRows = useMemo(() => saved.map((text) => {
    const item = fromParams(new URLSearchParams(text))
    return { id: `saved:${text}`, text, rule: item, name: describe(item), detail: `Since ${item.from}, from ${POOLS[item.pool].label.toLowerCase()}` }
  }), [saved])

  // The daily lows are only downloaded once something on screen has a stop.
  const sweepStops = layout.shown.includes('sweep') && ['stop', 'trail'].includes(layout.sweep.key)
  const group = tab === 'saved' && !saved.length ? 'mine' : tab
  const ruleStops = hasStop(shown) || sweepStops
  const ruleFiled = usesFilings(shown)
  const tableRows = layout.shown.includes('compare') ? groupRows(group, savedRows) : []
  const tableStops = tableRows.some((row) => hasStop(row.rule))
  const tableFiled = tableRows.some((row) => usesFilings(row.rule))
  const needStops = ruleStops || tableStops
  const needFiled = ruleFiled || tableFiled
  const { data, lab, loading, error, ...files } = useLab({ stops: needStops, filings: needFiled })
  const noStops = !files.stopsReady
  const noFiled = !files.filingsReady
  // The rule on screen only waits for what it reads itself; the table waits for what its rows read.
  const waiting = (ruleStops && noStops) || (ruleFiled && noFiled)
  const tableWaiting = (tableStops && noStops) || (tableFiled && noFiled)

  const update = (next) => { setLayout(next); store(LAYOUT_KEY, next) }
  const change = (next) => setParams(toParams(next), { replace: true })
  const setBlock = (id, value) => change({ ...rule, [id]: value })
  const drop = (payload, target) => {
    if (typeof payload === 'string') {
      const [kind, id] = target.split(':')
      if (kind === 'module' && id !== payload) {
        const rest = layout.shown.filter((item) => item !== payload)
        rest.splice(layout.shown.indexOf(id), 0, payload)
        update({ ...layout, shown: rest })
      }
      return
    }
    setHeld(null)
    if (target === 'sweep') {
      const { key, values } = layout.sweep
      if (fromShown(key, payload) !== null && !values[key].includes(payload)) {
        update({ ...layout, sweep: { key, values: { ...values, [key]: [...values[key], payload].slice(-8) } } })
      }
      return
    }
    const id = target.split(':')[1]
    if (!fixed && BLOCKS[id] && fromShown(id, payload) !== null) setBlock(id, fromShown(id, payload))
  }
  const { drag, bind } = useDrag(drop, (payload) => { if (typeof payload === 'number') setHeld((now) => now === payload ? null : payload) })
  const carried = typeof drag?.payload === 'number' ? drag.payload : held

  const open = useMemo(() => (row) => {
    setParams(editable(row.rule) ? toParams({ ...DEFAULT_RULE, ...row.rule }) : { rule: row.id })
    top.current?.scrollIntoView?.({ block: 'start' })
  }, [setParams])
  const keep = (next) => { setSaved(next); store(SAVED_KEY, next) }
  const move = (id, by) => {
    const order = [...layout.shown]
    const from = order.indexOf(id)
    order.splice(from, 1)
    order.splice(Math.max(0, Math.min(order.length, from + by)), 0, id)
    update({ ...layout, shown: order })
  }
  const result = useMemo(() => lab && !waiting ? backtest(lab, shown) : null, [lab, shown, waiting])

  if (loading) return <Loading />
  const key = toParams(rule).toString()
  const preset = FORMULAS.find((item) => editable(item.rule) && toParams({ ...DEFAULT_RULE, ...item.rule }).toString() === key)

  const body = (id) => {
    if ((id === 'compare' ? tableWaiting : waiting) && id !== 'picks') return <p className="board-record-sub" role="status">Loading more data for this rule…</p>
    if (id === 'sweep') return fixed ? <p className="board-record-sub">Build your own rule to try numbers on it.</p>
      : <Sweep lab={lab} rule={shown} sweep={layout.sweep} held={carried} over={drag?.over} onPick={change} onChange={(sweep) => update({ ...layout, sweep })} />
    if (id === 'compare') return <Compare lab={lab} group={group} savedRows={savedRows} onGroup={setTab} onOpen={open} onRemove={(row) => keep(saved.filter((text) => text !== row.text))} />
    if (id === 'picks') return <Picks lab={lab} rule={shown} />
    if (!result) return <p className="board-record-sub">No history for this combination. Try an earlier start year.</p>
    if (id === 'chart') return <GrowthChart dates={result.dates} height={260} series={[
      { label: 'This rule', values: result.values, color: 'var(--series-stock)', emphasis: true },
      { label: 'S&P 500', values: result.market, color: 'var(--series-benchmark)' },
    ]} />
    if (id === 'years') return <div className="table-scroll"><table className="band-table">
      <thead><tr><th>Year</th><th className="num">This rule</th><th className="num">S&amp;P 500</th></tr></thead>
      <tbody>{result.byYear.map((row) => <tr key={row.year}><th scope="row">{row.year}{row.partial && <small>Part year</small>}</th>
        <td className={`num mono ${tone(row.change)}`}>{signed(row.change)}</td><td className="num mono">{signed(row.market)}</td></tr>)}</tbody>
    </table></div>
    if (id === 'starts') return <StartsModule lab={lab} rule={shown} />
    return <Purchases result={result} />
  }

  return <><ScreenNavigation />
    <div className="page-head" ref={top}><div>
      <h1 className="page-title">Strategy lab</h1>
      <p className="page-sub">Build a buying rule from blocks and see what it would have done.</p></div></div>
    {error || !lab ? <div className="card etf-state" role="alert"><strong>Strategy lab unavailable</strong><span>{error?.message || 'The price history has not been published yet.'}</span></div> : <div className="strategy-lab">
      <section className="card strategy-builder" aria-label="Your rule">
        {fixed ? <div className="strategy-fixed"><p>{fixed.detail}.</p>
          <button type="button" className="secondary-button" onClick={() => change(BUILDER_RULE)}>Build your own rule</button></div>
          : <>
            <Tray numbers={[...new Set([...NUMBERS, ...extra])].sort((a, b) => a - b)} held={held} bind={bind}
              onAdd={(number) => { setExtra((list) => [...list, number]); setHeld(number) }} />
            <div className="strategy-blocks">{blocksFor(rule, more).map((id) =>
              <Block key={id} id={id} rule={rule} onChange={setBlock} held={carried} armed={held != null} over={drag?.over} onPlace={(block) => drop(held, `block:${block}`)} />)}</div>
            <button type="button" className="strategy-link" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Fewer blocks' : 'More blocks: sectors, score, lookback, month and more'}</button>
            <p className="board-record-sub">New rules start with a 20% trailing stop and a 300% take profit, taken from published tests. On the data here the trailing stop has cost far more than it saved when holding for a year.</p>
            {(rule.trail > 0 || rule.take > 0) && <button type="button" className="strategy-link" onClick={() => change({ ...rule, trail: 0, take: 0 })}>Turn both off</button>}
          </>}
      </section>
      <section className="card strategy-result" aria-label="Result" aria-busy={shown !== rule || waiting}>
        {waiting ? <p role="status">Loading more data for this rule…</p>
          : result ? <Summary lab={lab} result={result} title={fixed?.name ?? preset?.name ?? describe(shown)} noDaily={files.stopsFailed}
            onSave={fixed ? null : () => keep([key, ...saved])} saved={saved.includes(key)} />
          : <p className="board-record-note">There is no history for this combination. Try an earlier start year.</p>}
      </section>
      {layout.shown.map((id, index) => <section key={id} data-drop={`module:${id}`} aria-labelledby={`lab-${id}`}
        className={`card strategy-module strategy-module-${id}${drag?.over === `module:${id}` && typeof drag.payload === 'string' ? ' is-over' : ''}`}>
        <header>
          <h2 id={`lab-${id}`}>{MODULES[id]}</h2>
          <button type="button" className="strategy-grip" aria-label={`Drag ${MODULES[id]}`} {...bind(id)}>⠿</button>
          <button type="button" className="strategy-x" aria-label={`Move ${MODULES[id]} up`} disabled={index === 0} onClick={() => move(id, -1)}>↑</button>
          <button type="button" className="strategy-x" aria-label={`Move ${MODULES[id]} down`} disabled={index === layout.shown.length - 1} onClick={() => move(id, 1)}>↓</button>
          <button type="button" className="strategy-x" aria-label={`Hide ${MODULES[id]}`} onClick={() => update({ ...layout, shown: layout.shown.filter((item) => item !== id) })}>×</button>
        </header>
        {body(id)}
      </section>)}
      {Object.keys(MODULES).some((id) => !layout.shown.includes(id)) && <div className="strategy-add" role="group" aria-label="Add a block">
        <span>Add a block</span>{Object.entries(MODULES).filter(([id]) => !layout.shown.includes(id)).map(([id, title]) =>
          <button type="button" key={id} className="secondary-button" onClick={() => update({ ...layout, shown: [...layout.shown, id] })}>+ {title}</button>)}
      </div>}
      <details className="card strategy-method"><summary>How the test works and what it cannot tell you</summary><ul>
        <li>Each rule looks at month-end prices and buys the next trading day. Every trade costs {(COST * 100).toFixed(1)}%. Dividends are included and taxes are not. Worst drop is measured month to month, so the real low was deeper.</li>
        <li>Cash earns nothing. A stop or trailing stop sells at the first daily close through it. A trailing stop follows the best month-end. Take profit and the cash switch are only checked at month-end.</li>
        <li>The 20% trailing stop comes from a Swedish large-company study (1998 to 2009) that found 15% to 20% worked best. Studies disagree on whether stops help returns at all. Tests of take profit levels found little benefit below several hundred percent, so 300% rarely sells anything.</li>
        <li>Company figures are what SEC filings said on each date. A company with no readable figure is left out of rules that use it.</li>
        <li>The list is the 500 most-traded US stocks at the time, not the S&amp;P 500, because the index’s past members are not on file. Results will differ from claims about the index.</li>
        <li>Prices cover {data.coverage.companies.toLocaleString()} companies since August 2016, including {data.coverage.stopped} that have since stopped trading or lost coverage. Some companies that failed or were bought are missing, so results lean too high.</li>
        {data.joined_at !== undefined && <li>Prices from 2005 to 2016 come from a public set of US stocks that were still listed in November 2017. Companies that had disappeared by then, such as Lehman Brothers, are not in it. Company filings can be read from about 2011, and rules that rank by size or by value start in 2017.</li>}
        {data.coverage.not_collected > 0 && <li>{data.coverage.not_collected} large companies that still trade, such as Spotify and Cloudflare, have no history on file yet. No rule could buy them.</li>}
        <li>Since 2009 this was mostly one long rise led by big technology companies. A rule that won here may not win next.</li>
      </ul>
      <h3>Rules that could not be tested</h3><dl>{NOT_TESTED.map(([name, reason]) => <div key={name}><dt>{name}</dt><dd>{reason}</dd></div>)}</dl>
      </details>
    </div>}
    {drag && <span className="strategy-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden="true">{typeof drag.payload === 'number' ? drag.payload : MODULES[drag.payload]}</span>}
  </>
}
