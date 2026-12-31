import { Link } from 'react-router-dom'
import { useData } from '../lib/useData.js'
import { pointsAhead, shortDate, tone } from '../lib/trackRecord.js'

const BREADTH = {
  broadening: { label: 'Broadening', tone: 'high' },
  steady: { label: 'Not changing', tone: 'neutral' },
  narrowing: { label: 'Narrowing', tone: 'cool' },
}
const PICKS = {
  ahead: { label: 'Doing well', tone: 'high' },
  behind: { label: 'Not ahead', tone: 'cool' },
  early: { label: 'Too early', tone: 'neutral' },
}

export const isBroadening = (theme) => theme.breadth?.label === 'broadening'
export const picksDoingWell = (theme) => theme.picks?.label === 'ahead'
const merit = (theme) => (isBroadening(theme) ? 1 : 0) + (picksDoingWell(theme) ? 1 : 0)
const byMerit = (left, right) => merit(right) - merit(left)
  || (right.picks?.ahead ?? -Infinity) - (left.picks?.ahead ?? -Infinity) || left.name.localeCompare(right.name)

function Rows({ themes, onThemePage }) {
  return (
    <div className="table-scroll"><table className="band-table theme-check-table">
      <thead><tr><th>Theme</th><th>Companies beating the S&amp;P 500</th><th>Its top picks</th></tr></thead>
      <tbody>{themes.map((theme) => {
        const { breadth, picks } = theme
        const target = `#theme-${theme.id}`
        return (
          <tr key={theme.id}>
            <th scope="row">{onThemePage ? <a href={target}>{theme.name}</a> : <Link to={`/screens/themes${target}`}>{theme.name}</Link>}
              <small>Now: {theme.current_picks.join(', ') || 'no picks'}</small></th>
            <td>{breadth ? <><span className={`tier ${BREADTH[breadth.label].tone}`}>{BREADTH[breadth.label].label}</span>
              <small>{breadth.points.map((point) => point.ahead).join(', then ')} of {breadth.members}</small></>
              : <small>Too few companies to say</small>}</td>
            <td>{picks ? <><span className={`tier ${PICKS[picks.label].tone}`}>{PICKS[picks.label].label}</span>
              <small><b className={`mono ${tone(picks.ahead)}`}>{pointsAhead(picks.ahead)}</b> a month vs S&amp;P, ahead in {picks.won} of {picks.stretches.length}</small></>
              : <small>No results yet</small>}</td>
          </tr>
        )
      })}</tbody>
    </table></div>
  )
}

/** Themes that are spreading to more of their companies, or whose picks beat the market. */
export default function ThemeCheck({ onThemePage = false }) {
  const { data } = useData('validation/theme_check.json')
  if (!Array.isArray(data?.themes) || !data.pick_count) return null
  const themes = [...data.themes].sort(byMerit)
  const included = themes.filter(merit)
  const rest = themes.filter((theme) => !merit(theme))
  const first = themes.find((theme) => theme.breadth)?.breadth.points.length
  return (
    <section className="card report-card-section" aria-labelledby="theme-check-title">
      <h2 id="theme-check-title">Which themes are working</h2>
      <p>Only themes that are broadening or whose picks are doing well make this list. {first ? `The counts cover the last ${first} months, oldest first, through ${shortDate(data.as_of)}.` : ''}</p>
      {included.length ? <Rows themes={included} onThemePage={onThemePage} /> : <p>No theme passes either check right now.</p>}
      {rest.length > 0 && <details><summary>{rest.length} themes that pass neither check</summary><Rows themes={rest} onThemePage={onThemePage} /></details>}
      <p>Broadening means at least half of a theme&apos;s companies beat the S&amp;P 500 last month, and at least two more than the month before. Picks are the top {data.pick_count} names on the day each month began, after trading costs. A few months can be luck, so this does not predict what happens next.</p>
    </section>
  )
}
