import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Loading } from '../components/Bits'
import DataTable from '../components/DataTable.jsx'
import GrowthChart from '../components/GrowthChart.jsx'
import { ScreenNavigation } from './ResearchScreen.jsx'
import { useData } from '../lib/useData'
import {
  COST, DEFAULT_RULE, POOLS, SORTS, START_VALUE, againstRandom, backtest, otherStarts, picksNow, prepare,
} from '../lib/strategyLab.js'
import { FORMULAS, GROUPS, NOT_TESTED } from '../lib/strategyFormulas.js'
import { CHOICES, MONTHS, TRENDS, describe, editable, fromParams, span, toParams } from '../lib/strategyRules.js'

const SAVED_KEY = 'dash:strategy-lab-saved'
const money = (value) => `$${Math.round(value).toLocaleString('en-US')}`
const pct = (value, digits = 1) => value == null ? '–' : `${(value * 100).toFixed(digits)}%`
const points = (value, digits = 1) => {
  const text = (value * 100).toFixed(digits)
  return Number(text) === 0 ? (0).toFixed(digits) : `${value > 0 ? '+' : ''}${text}`
}
const signed = (value, digits = 1) => value == null ? '–' : `${points(value, digits)}%`
const tone = (value) => value > 0 ? 'pos' : value < 0 ? 'neg' : ''
const day = (value) => new Date(`${value}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

const readSaved = () => {
  try {
    const rows = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]')
    return Array.isArray(rows) ? rows.filter((query) => typeof query === 'string') : []
  } catch { return [] }
}

function Choice({ label, value, options, onChange, disabled, format = (option) => option }) {
  return <label>{label}
    <select value={value} disabled={disabled} onChange={(event) => onChange(options.find((option) => String(option) === event.target.value))}>
      {options.map((option) => <option key={option} value={option}>{format(option)}</option>)}
    </select>
  </label>
}

function Builder({ rule, onChange, scoreYear }) {
  const set = (key) => (value) => onChange({ ...rule, [key]: value })
  const usesReturns = SORTS[rule.sort].lookback
  const usesScores = rule.sort === 'score' || rule.minScore > 0
  return <div className="strategy-form">
    <fieldset><legend>What to buy</legend>
      <Choice label="Pick by" value={rule.sort} options={CHOICES.sort} onChange={set('sort')} format={(key) => SORTS[key].label} />
      {(usesReturns || rule.sectors > 0) && <Choice label="Measured over" value={rule.lookback} options={CHOICES.lookback} onChange={set('lookback')} format={(months) => `Last ${span(months)}`} />}
      {rule.sort !== 'everything' && <Choice label="How many" value={rule.count} options={CHOICES.count} onChange={set('count')} format={(count) => `${count} ${count === 1 ? 'stock' : 'stocks'}`} />}
      <Choice label="Choose from" value={rule.pool} options={CHOICES.pool} onChange={set('pool')} format={(key) => POOLS[key].short} />
      <Choice label="Score" value={rule.minScore} options={CHOICES.minScore} onChange={set('minScore')} format={(score) => score ? `${score} or more` : 'Any'} />
      <Choice label="Sectors" value={rule.sectors} options={CHOICES.sectors} onChange={set('sectors')} format={(count) => count ? `Top ${count} rising` : 'All'} />
    </fieldset>
    <fieldset><legend>When to buy and sell</legend>
      <Choice label="Hold for" value={rule.hold} options={CHOICES.hold} onChange={set('hold')} format={span} />
      {rule.hold > 1 && <Choice label="Buy at the start of" value={rule.start} options={CHOICES.start} onChange={set('start')} format={(month) => MONTHS[month - 1]} />}
      <Choice label="Sell early if it falls" value={rule.stop} options={CHOICES.stop} onChange={set('stop')} format={(stop) => stop ? `${Math.round(stop * 100)}%` : 'Never'} />
      <Choice label="Move to cash" value={rule.trend} options={CHOICES.trend} onChange={set('trend')} format={(key) => TRENDS[key]} />
      <Choice label="Start in" value={usesScores ? Math.max(rule.from, scoreYear) : rule.from} options={CHOICES.from.filter((year) => !usesScores || year >= scoreYear)} onChange={set('from')} />
      {usesReturns && rule.lookback > 1 && <label className="lab-switch"><input type="checkbox" checked={rule.skip === 1}
        onChange={(event) => set('skip')(event.target.checked ? 1 : 0)} /><span>Ignore the latest month</span></label>}
    </fieldset>
  </div>
}

function Starts({ rows, chosen }) {
  const most = Math.max(0.01, ...rows.map((row) => Math.abs(row?.ahead ?? 0)))
  const ahead = rows.filter((row) => row?.ahead > 0).length
  return <div className="strategy-starts">
    <h3>If you had started in a different month</h3>
    <p>Points a year ahead of or behind the S&amp;P 500. It was ahead from {ahead} of 12 starting months.</p>
    <ol>{rows.map((row, index) => <li key={MONTHS[index]} aria-current={index + 1 === chosen ? 'true' : undefined}
      title={row ? `${MONTHS[index]}: ${signed(row.perYear)} a year` : undefined}>
      <span className="strategy-bar"><i className={row?.ahead >= 0 ? 'up' : 'down'} style={{ height: `${Math.abs(row?.ahead ?? 0) / most * 50}%` }} /></span>
      <b className="mono">{row ? points(row.ahead, 0) : '–'}</b>
      <small>{MONTHS[index].slice(0, 3)}</small>
    </li>)}</ol>
  </div>
}

function Warnings({ result, lab }) {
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

function Result({ lab, rule, title, onSave, saved }) {
  const result = useMemo(() => backtest(lab, rule), [lab, rule])
  const luck = useMemo(() => result && againstRandom(lab, result), [lab, result])
  const starts = useMemo(() => result && otherStarts(lab, rule), [lab, result, rule])
  const now = useMemo(() => picksNow(lab, rule), [lab, rule])
  if (!result) return <p className="board-record-note">There is no history for this combination. Try an earlier start year.</p>
  const ahead = result.perYear - result.marketPerYear
  return <>
    <div className="strategy-headline" aria-live="polite">
      <h2>{title}</h2>
      <p>{money(START_VALUE)} on {day(result.dates[0])} became <b>{money(result.final)}</b> by {day(lab.asOf)}. The S&amp;P 500 turned it into <b>{money(result.marketFinal)}</b>.</p>
      {onSave && <button type="button" className="secondary-button" onClick={onSave} disabled={saved}>{saved ? 'Saved below' : 'Save to compare'}</button>}
    </div>
    <dl className="strategy-stats">
      <div><dt>Return a year</dt><dd>{pct(result.perYear)}</dd><small className={tone(ahead)}>{points(ahead)} points vs S&amp;P 500</small></div>
      <div><dt>Worst drop</dt><dd>{pct(result.drop, 0)}</dd><small>S&amp;P 500: {pct(result.marketDrop, 0)}</small></div>
      <div><dt>Years ahead</dt><dd>{result.beat} of {result.byYear.length}</dd><small>Calendar years vs S&amp;P 500</small></div>
      <div><dt>Against random picks</dt><dd>{luck ? `Beat ${pct(luck.beaten, 0)}` : '–'}</dd><small>{luck ? `of ${luck.runs} random picks from the same list` : 'No random version of this rule'}</small></div>
    </dl>
    <Warnings result={result} lab={lab} />
    <GrowthChart title={`Growth of ${money(START_VALUE)}`} dates={result.dates} height={280}
      series={[
        { label: 'This rule', values: result.values, color: 'var(--series-stock)', emphasis: true },
        { label: 'S&P 500', values: result.market, color: 'var(--series-benchmark)' },
      ]} />
    <div className="strategy-split">
      <div className="table-scroll"><h3>Year by year</h3><table className="band-table">
        <thead><tr><th>Year</th><th className="num">This rule</th><th className="num">S&amp;P 500</th></tr></thead>
        <tbody>{result.byYear.map((row) => <tr key={row.year}><th scope="row">{row.year}{row.partial && <small>Part year</small>}</th>
          <td className={`num mono ${tone(row.change)}`}>{signed(row.change)}</td><td className="num mono">{signed(row.market)}</td></tr>)}</tbody>
      </table></div>
      <div>
        {starts && <Starts rows={starts} chosen={rule.start ?? DEFAULT_RULE.start} />}
        {now && editable(rule) && <div className="strategy-now"><h3>What it picks today</h3>
          <p>Based on prices at the end of {day(now.date)}. This is what the rule says, not a recommendation.</p>
          <p className="strategy-tickers">{now.picks.slice(0, 20).map((company) => <span key={company.ticker} title={company.name}>{company.ticker}</span>)}
            {now.picks.length > 20 && <span>+{now.picks.length - 20}</span>}{!now.picks.length && 'Nothing matches today.'}</p></div>}
      </div>
    </div>
    <details><summary>See every purchase</summary><Purchases result={result} /></details>
  </>
}

/** Works through the list one rule at a time so the page stays usable while it runs. */
function useResults(lab, rows) {
  const [results, setResults] = useState({})
  const done = useRef(new Map())
  useEffect(() => {
    if (!lab) return undefined
    let timer
    const next = () => {
      const row = rows.find((item) => !done.current.has(item.id))
      if (!row) return
      const result = backtest(lab, row.rule)
      done.current.set(row.id, result && {
        perYear: result.perYear, marketPerYear: result.marketPerYear, ahead: result.perYear - result.marketPerYear,
        drop: result.drop, beat: result.beat, years: result.byYear.length, start: result.dates[0],
        luck: againstRandom(lab, result)?.beaten ?? null,
      })
      setResults(Object.fromEntries(done.current))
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

export default function StrategyLab() {
  const { data, loading, error } = useData('strategy-lab.json')
  const [params, setParams] = useSearchParams()
  const [saved, setSaved] = useState(readSaved)
  const top = useRef(null)
  const lab = useMemo(() => data?.tickers ? prepare(data) : null, [data])
  const query = params.toString()
  const fixed = FORMULAS.find((item) => item.id === params.get('rule') && !editable(item.rule))
  const rule = useMemo(() => fixed ? fixed.rule : fromParams(new URLSearchParams(query)), [fixed, query])
  const shown = useDeferredValue(rule)

  const change = (next) => setParams(toParams(next), { replace: true })
  const open = useMemo(() => (row) => {
    setParams(editable(row.rule) ? toParams({ ...DEFAULT_RULE, ...row.rule }) : { rule: row.id })
    top.current?.scrollIntoView({ block: 'start' })
  }, [setParams])
  const store = (next) => {
    setSaved(next)
    try { localStorage.setItem(SAVED_KEY, JSON.stringify(next)) } catch { /* private browsing */ }
  }
  const savedRows = useMemo(() => saved.map((text) => {
    const item = fromParams(new URLSearchParams(text))
    return { id: `saved:${text}`, text, rule: item, name: describe(item), detail: `Since ${item.from}, from ${POOLS[item.pool].label.toLowerCase()}` }
  }), [saved])
  const everything = useMemo(() => [...savedRows, ...FORMULAS], [savedRows])
  const results = useResults(lab, everything)
  const withResult = (row) => ({ ...row, result: results[row.id] })
  const finished = FORMULAS.filter((item) => results[item.id])
  const winners = finished.filter((item) => results[item.id].ahead > 0).length

  if (loading && !data) return <Loading />
  const key = toParams(rule).toString()
  const preset = FORMULAS.find((item) => editable(item.rule) && toParams({ ...DEFAULT_RULE, ...item.rule }).toString() === key)
  return <><ScreenNavigation />
    <div className="page-head" ref={top}><div>
      <h1 className="page-title">Strategy lab</h1>
      <p className="page-sub">Make a buying rule and see how it would have done, or start from one of the {FORMULAS.length} below.</p></div></div>
    {error || !lab ? <div className="card etf-state" role="alert"><strong>Strategy lab unavailable</strong><span>{error?.message || 'The price history has not been published yet.'}</span></div> : <div className="strategy-lab">
      <section className="card strategy-builder" aria-label="Your rule">
        {fixed ? <div className="strategy-fixed"><p>{fixed.detail}.</p>
          <button type="button" className="secondary-button" onClick={() => change(DEFAULT_RULE)}>Build your own rule</button></div>
          : <Builder rule={rule} onChange={change} scoreYear={Number(lab.dates[lab.scoreFrom].slice(0, 4))} />}
      </section>
      <section className="card strategy-result" aria-label="Result" aria-busy={shown !== rule}>
        <Result lab={lab} rule={shown} title={fixed?.name ?? preset?.name ?? describe(shown)}
          onSave={fixed ? null : () => store([key, ...saved])} saved={saved.includes(key)} />
      </section>
      {savedRows.length > 0 && <section aria-labelledby="strategy-saved"><h2 id="strategy-saved" className="section-title">Saved on this device</h2>
        <FormulaTable rows={savedRows.map(withResult)} onOpen={open} onRemove={(row) => store(saved.filter((text) => text !== row.text))} /></section>}
      <section aria-labelledby="strategy-list"><h2 id="strategy-list" className="section-title">Compare the rules</h2>
        <p className="backtest-group-note" role="status">{finished.length < FORMULAS.length ? `Running ${finished.length} of ${FORMULAS.length}…`
          : `${winners} of ${FORMULAS.length} beat the S&P 500 over their own dates. When you try this many, some win by luck, so the best row is not the best bet.`}</p>
        {Object.entries(GROUPS).map(([group, title]) => <div className="strategy-group" key={group}><h3>{title}</h3>
          <FormulaTable rows={FORMULAS.filter((item) => item.group === group).map(withResult)} onOpen={open} /></div>)}
      </section>
      <section className="card strategy-method"><h2>How the test works</h2><ul>
        <li>Each rule looks at month-end prices and buys the next trading day. Every trade costs {(COST * 100).toFixed(1)}%. Dividends are included and taxes are not. Worst drop is measured month to month, so the real low was deeper.</li>
        <li>Cash earns nothing. Early sales are only checked at month-end, so a real stop order would have sold at different prices.</li>
        <li>The list is the 500 most-traded US stocks at the time, not the S&amp;P 500, because the index’s past members are not on file. Results will differ from claims about the index.</li>
        <li>Prices cover {data.coverage.companies.toLocaleString()} companies since 2016, including {data.coverage.stopped} that have since stopped trading or lost coverage. Some companies that failed or were bought are missing, so results lean too high.</li>
        {data.coverage.not_collected > 0 && <li>{data.coverage.not_collected} large companies that still trade, such as Spotify and Cloudflare, have no history on file yet. No rule could buy them.</li>}
        <li>Almost all of this was one long rise led by big technology companies. A rule that won here may not win next.</li>
      </ul>
      <details><summary>Rules that could not be tested</summary><dl>{NOT_TESTED.map(([name, reason]) => <div key={name}><dt>{name}</dt><dd>{reason}</dd></div>)}</dl></details>
      </section>
    </div>}
  </>
}
