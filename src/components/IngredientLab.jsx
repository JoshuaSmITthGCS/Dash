import { useState } from 'react'
import { LAB_VERDICTS, allOn, isMeasured, labResult, pointsAhead, shortDate, tone } from '../lib/trackRecord.js'

const ordering = (value) => value == null ? '–' : `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(3)}`

const SOURCES = {
  live: { label: 'Live scores', note: (source) => `${source.readings} weekly readings from ${shortDate(source.from)} to ${shortDate(source.to)}, each checked a month later. They overlap, so they are worth about ${source.independent_months} separate months.` },
  backtest: { label: 'Backtest', note: (source) => `${source.readings} months from ${source.from.slice(0, 7)} to ${source.to.slice(0, 7)}, the only backtest months with company financials.` },
}

function Verdict({ verdict }) {
  const entry = LAB_VERDICTS[verdict]
  return entry ? <span className={`tier ${entry.tone}`}>{entry.label}</span> : <span className="tier">Not measured</span>
}

/** Switch score ingredients off and see how the ranking would have done without them. */
export default function IngredientLab({ lab, error }) {
  const [source, setSource] = useState('live')
  const [mask, setMask] = useState(null)
  if (error && !lab) return <div className="card etf-state" role="alert"><strong>Ingredient lab unavailable</strong><span>{error.message}</span></div>
  if (!lab?.ingredients) return null
  const { ingredients } = lab
  const everything = allOn(ingredients)
  const active = mask ?? everything
  const data = lab.sources[source]
  const base = labResult(data, ingredients, everything)
  const result = labResult(data, ingredients, active)
  const off = ingredients.filter((item) => !(active & item.bit))
  const changed = off.some((item) => isMeasured(data, item.id))
  const names = off.map((item) => item.label.toLowerCase()).join(', ')
  const verdictText = !off.length ? 'Everything is on. Switch something off to see what it was doing.'
    : !changed ? `This source never measured ${names}, so switching it off shows nothing.`
      : !result ? 'Leave at least one measured ingredient on.'
        : result.verdict === 'hurts' ? `The ranking worked better without ${names}, by more than chance would explain.`
          : result.verdict === 'helps' ? `The ranking worked worse without ${names}, by more than chance would explain.`
            : result.verdict === 'early' ? `Too early to say what ${names} does. This source needs ${lab.clock.verdict_months_needed} separate months and has ${data.independent_months}.`
              : `The change without ${names} is small enough to be chance.`
  return (
    <section className="card report-card-section ingredient-lab" aria-labelledby="ingredient-lab-title">
      <header className="ingredient-lab-head">
        <div><h2 id="ingredient-lab-title">Ingredient lab</h2>
          <p>Switch an ingredient off to see how the ranking would have done without it. This does not change your scores.</p></div>
        <div className="lab-sources" role="group" aria-label="Which results to use">
          {Object.entries(SOURCES).filter(([key]) => lab.sources[key]).map(([key, item]) =>
            <button key={key} type="button" aria-pressed={source === key} onClick={() => setSource(key)}>{item.label}</button>)}
        </div>
      </header>
      {data && <p className="board-record-sub">{SOURCES[source].note(data)}</p>}
      <div className="lab-result" aria-live="polite">
        <div><span>Ordering</span><strong className="mono">{ordering(result?.ordering)}</strong>
          <small>{changed && result ? `${ordering(result.ordering_change)} vs everything on` : 'Above 0 means higher scores did better'}</small></div>
        <div><span>Top {lab.top_count} vs S&amp;P 500</span><strong className={`mono ${tone(result?.top)}`}>{pointsAhead(result?.top)}</strong>
          <small>{changed && result ? `${pointsAhead(result.top_change)} vs everything on` : 'Average over the next month'}</small></div>
        <div className="lab-verdict"><span>What it means</span><p>{verdictText}</p></div>
      </div>
      <div className="table-scroll"><table className="band-table lab-table">
        <thead><tr><th>Ingredient</th><th className="num">Weight</th><th className="num">Ordering without it</th><th className="num">Top {lab.top_count} without it</th><th>In the score, it</th></tr></thead>
        <tbody>{ingredients.map((item) => {
          const measured = isMeasured(data, item.id)
          const without = measured ? labResult(data, ingredients, everything & ~item.bit) : null
          return (
            <tr key={item.id}>
              <th scope="row"><label className="lab-switch"><input type="checkbox" checked={Boolean(active & item.bit)}
                onChange={() => setMask(active ^ item.bit)} /><span>{item.label}</span></label></th>
              <td className="num mono">{Math.round(item.weight * 100)}%</td>
              <td className="num mono">{without ? <>{ordering(without.ordering_change)}<small>±{(2 * without.ordering_error).toFixed(3)}</small></> : '–'}</td>
              <td className="num mono">{without ? <>{pointsAhead(without.top_change)}<small>±{(200 * without.top_error).toFixed(1)}</small></> : '–'}</td>
              <td><Verdict verdict={without?.verdict} /></td>
            </tr>
          )
        })}</tbody>
      </table></div>
      <div className="lab-foot">
        {off.length > 0 && <button type="button" className="secondary-button compact" onClick={() => setMask(null)}>Switch everything back on</button>}
        <p>Each row compares the same companies on the same dates{base ? `, starting from ${ordering(base.ordering)} with everything on` : ''}. An ingredient helps or hurts only when the change is bigger than its ± range. The older “without this ingredient” table below compares different time periods, so trust this one where they disagree.</p>
      </div>
    </section>
  )
}
