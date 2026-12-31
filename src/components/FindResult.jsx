import { plural, shortDay } from '../lib/discovery.js'

const HORIZONS = [['1m', 'After 1 month'], ['3m', 'After 3 months']]
const VERDICTS = {
  ahead: 'Beat the S&P 500 by more than luck explains',
  behind: 'Trailed the S&P 500 by more than luck explains',
  unclear: 'No clear difference from the S&P 500',
}

/** `value` is a gap between two returns, both published as fractions. */
export function gapText(value) {
  const points = Math.round(Math.abs(value) * 1000) / 10
  return points ? `${points.toFixed(1)} points ${value > 0 ? 'ahead' : 'behind'}` : 'Level'
}

/** What companies did after they entered a find, from public/data/find-results.json. */
export default function FindResult({ result }) {
  const rows = HORIZONS.map(([key, label]) => ({ key, label, ...result?.horizons?.[key] })).filter((row) => row.count > 0)
  if (!rows.length) return <div className="find-result"><h4>Did it work?</h4><p>No company has been in this find long enough to measure.</p></div>
  const settled = rows.filter((row) => row.verdict !== 'early')
  const waiting = rows.find((row) => row.verdict === 'early')
  return <div className="find-result">
    <h4>Did it work?</h4>
    <dl>{rows.map((row) => <div key={row.key}><dt>{row.label}<small>{plural(row.count, 'result')}</small></dt>
      <dd>{gapText(row.ahead)}<small>{Math.round(row.beat_share * 100)}% beat the S&P 500</small></dd></div>)}</dl>
    {settled.map((row) => <p key={row.key}><strong>{row.label}:</strong> {VERDICTS[row.verdict]}.</p>)}
    {waiting && <p>Too early to judge{waiting.verdict_from ? `. The soonest is ${shortDay(waiting.verdict_from, true)}` : ''}.</p>}
  </div>
}
