import { monthName, shortDay } from '../lib/monthlyPicks.js'

const MARKS = [['now', 'So far'], ['1m', '1 month'], ['3m', '3 months'], ['6m', '6 months'], ['12m', '1 year']]
const points = (value) => `${value > 0 ? '+' : ''}${(value * 100).toFixed(1)}%`

/** How each month's list has done since it was bought, against the S&P 500 over the same days. */
export default function MonthlyRecord({ data, only }) {
  const graded = data.history.filter((entry) => entry.tracked).flatMap((entry) => Object.keys(entry.results)
    .filter((id) => (!only || id === only) && entry.results[id]?.now)
    .map((id) => ({ entry, results: entry.results[id],
      rule: { id, name: entry.about?.[id]?.name ?? data.rules.find((rule) => rule.id === id)?.name ?? id } }))).reverse()
  if (!graded.length) return <p className="board-record-note">No graded results yet. The first list that counts is bought on {shortDay(data.tracking_starts)}, {data.tracking_starts.slice(0, 4)}.</p>
  return <div className="table-scroll"><table className="band-table">
    <thead><tr><th>List</th><th>Rule</th>{MARKS.map(([key, label]) => <th key={key} className="num">{label}</th>)}</tr></thead>
    <tbody>{graded.map(({ entry, rule, results }) => <tr key={`${entry.month}:${rule.id}`}>
      <th scope="row">{monthName(entry.month)}</th><td>{rule.name}</td>
      {MARKS.map(([key]) => <td key={key} className="num mono">{results[key]
        ? <><span className={results[key].return >= results[key].market ? 'pos' : 'neg'}>{points(results[key].return)}</span><small className="shadow-window">S&amp;P {points(results[key].market)}</small></>
        : '–'}</td>)}
    </tr>)}</tbody>
  </table></div>
}
