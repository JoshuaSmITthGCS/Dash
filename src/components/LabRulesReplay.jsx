import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { FORMULAS } from '../lib/strategyFormulas.js'
import { backtest, picksNow, prepare, withFilings, withStops } from '../lib/strategyLab.js'
import { describe, fromParams, readSaved } from '../lib/strategyRules.js'
import { useData } from '../lib/useData'
import { shortDay } from '../lib/monthlyPicks.js'

const SPANS = [[1, '1 month'], [3, '3 months'], [12, '1 year']]
const SHOWN = 10
const points = (value) => `${value > 0 ? '+' : ''}${(value * 100).toFixed(1)}%`

/** The last ``months`` steps of a replay, with the S&P 500 over the same days. */
export function recent(result, months) {
  const end = result.values.length - 1
  if (end < months) return null
  return { change: result.values[end] / result.values[end - months] - 1,
    market: result.market[end] / result.market[end - months] - 1 }
}

/**
 * The best ready-made rule and the rules saved in this browser, replayed up to the latest prices.
 * Saved rules never leave the browser, so the data job cannot keep a day-by-day record of them.
 */
export default function LabRulesReplay() {
  const [saved] = useState(readSaved)
  const { data: monthly } = useData('monthly-picks.json')
  const top = FORMULAS.find((item) => item.id === monthly?.top_rule)
  const wanted = Boolean(top || saved.length)
  const { data: prices } = useData(wanted ? 'strategy-lab.json' : null)
  const { data: stops } = useData(wanted ? 'strategy-lab-stops.json' : null)
  const { data: filed } = useData(wanted ? 'strategy-lab-filings.json' : null)
  const rows = useMemo(() => {
    if (!prices?.tickers || !stops?.tickers || !filed?.tickers) return null
    const lab = withStops(withFilings(prepare(prices), filed), stops)
    const rules = [
      ...(top ? [{ id: top.id, kind: 'Top ready-made', name: top.name, rule: top.rule }] : []),
      ...saved.map((text) => {
        const rule = fromParams(new URLSearchParams(text))
        return { id: `saved:${text}`, kind: 'Saved', name: describe(rule), rule }
      }),
    ]
    return rules.map((row) => ({ ...row, result: backtest(lab, row.rule), picks: picksNow(lab, row.rule)?.picks ?? [] }))
      .filter((row) => row.result)
  }, [prices, stops, filed, saved, top])
  if (!wanted) return null

  return <section className="card lab-replay" aria-label="Strategy lab rules">
    <h2>Top ready-made rule and your saved rules</h2>
    <p className="board-record-sub">Recent results replayed from past prices{prices?.as_of ? `, up to ${shortDay(prices.as_of)}` : ''}. This is a backtest, not a shadow record.</p>
    {!rows ? <p className="board-record-sub" role="status">Loading the rules…</p> : <div className="table-scroll"><table className="band-table">
      <thead><tr><th>Rule</th><th>Would buy now</th>{SPANS.map(([months, label]) => <th key={months} className="num">{label}</th>)}<th className="num">A year</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.id}>
        <th scope="row">{row.name}<small className="shadow-window">{row.kind}</small></th>
        <td>{row.picks.slice(0, SHOWN).map((pick) => pick.ticker).join(', ') || 'Nothing'}{row.picks.length > SHOWN ? ` +${row.picks.length - SHOWN}` : ''}</td>
        {SPANS.map(([months]) => {
          const span = recent(row.result, months)
          return <td key={months} className="num mono">{span ? <>
            <span className={span.change >= span.market ? 'pos' : 'neg'}>{points(span.change)}</span>
            <small className="shadow-window">S&amp;P {points(span.market)}</small></> : '–'}</td>
        })}
        <td className="num mono">{points(row.result.perYear)}<small className="shadow-window">S&amp;P {points(row.result.marketPerYear)}</small></td>
      </tr>)}</tbody>
    </table></div>}
    {!saved.length && <p className="board-record-sub">No saved rules in this browser yet. Use “Save to compare” in the <Link to="/lab">Strategy lab</Link>.</p>}
  </section>
}
