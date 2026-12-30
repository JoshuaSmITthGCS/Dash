import { Link } from 'react-router-dom'
import { daysUntil, fullDate, tone } from '../lib/trackRecord.js'

const TRIAL_NAME = 'Reweighted composite A (Round 7 proposal)'
const NAMES = {
  'Existing production model': ['Your current weights', 'The top 20 scores on the site'],
  [TRIAL_NAME]: ['Trial weights A', 'Only valuation, profitability, financial health and price behavior'],
  'Structural + tactical model': ['Structural and tactical', 'Company quality plus timing'],
  'Momentum sleeve': ['Momentum', 'The momentum list'],
  'Quality-value sleeve': ['Quality and value', 'Good companies at lower prices'],
  'Swing signals only': ['Swing', 'The swing list'],
  'Political + institutional trades only': ['Politicians and big funds', 'What they disclosed buying'],
  'Combined model': ['Combined', 'Companies on three lists at once'],
  'SPY benchmark': ['S&P 500', 'The benchmark'],
  'Equal-weight eligible universe': ['Every covered company', 'Equal amounts of each'],
}
const nameOf = (strategy) => NAMES[strategy] || [strategy, '']
const percent = (value) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(1)}`

function Countdown({ title, date, done, needed, children }) {
  const left = daysUntil(date)
  return (
    <article>
      <h3>{title}</h3>
      {left > 0
        ? <><strong className="mono">{left.toLocaleString('en-US')} day{left === 1 ? '' : 's'}</strong><small>{fullDate(date)}</small></>
        : <strong>Ready now</strong>}
      <div className="time-left-track" role="progressbar" aria-label={title} aria-valuemin={0} aria-valuemax={needed} aria-valuenow={done}>
        <span style={{ width: `${Math.min(100, done / needed * 100)}%` }} /></div>
      <small>{done} of {needed} months collected</small>
      <p>{children}</p>
    </article>
  )
}

/** When the hurts-or-helps evidence is enough to act on. Dates come from rules set in advance. */
export default function AlgorithmClock({ clock }) {
  if (!clock) return null
  const open = clock.trial_slots - clock.trials.length
  return (
    <section className="card report-card-section" aria-labelledby="algorithm-clock-title">
      <h2 id="algorithm-clock-title">When you can change the algorithm</h2>
      <p>These dates come from rules written down before the results came in, so one lucky month cannot decide.</p>
      <div className="horizon-grid clock-grid">
        <article>
          <h3>Try different weights</h3>
          <strong>Ready now</strong>
          <small>{open} of {clock.trial_slots} trial slots open</small>
          <p>A trial runs next to the live score as a parallel portfolio. Your scores stay the same.</p>
        </article>
        <Countdown title="First helps or hurts verdicts" date={clock.first_verdict_on} done={clock.verdict_months_done} needed={clock.verdict_months_needed}>
          The lab below starts calling ingredients, if the difference is bigger than chance. Use it to choose what to try.
        </Countdown>
        <Countdown title="Change the live weights" date={clock.weights_on} done={clock.months_done} needed={clock.months_needed}>
          The current weights finish their test, and a replacement still has to beat them. Changing them sooner restarts the {clock.months_needed} months.
        </Countdown>
      </div>
    </section>
  )
}

/** Portfolios that follow each strategy on paper, over the days they all share. */
export function ParallelPortfolios({ report, clock }) {
  const market = report?.strategies?.find((row) => row.strategy === 'SPY benchmark')?.aligned
  if (!market) return null
  const rows = report.strategies.filter((row) => row.aligned?.net_return != null)
    .sort((left, right) => right.aligned.net_return - left.aligned.net_return)
  const stopped = report.strategies.filter((row) => row.stalled_since)
  const trials = new Map((clock?.trials || []).map((trial) => [trial.strategy, trial]))
  return (
    <section className="card report-card-section" aria-labelledby="parallel-title">
      <h2 id="parallel-title">Parallel portfolios</h2>
      <p>Paper portfolios running side by side. Same {market.observations} trading days for all of them, {fullDate(market.window_start)} to {fullDate(market.window_end)}, after trading costs. That is too short to pick a winner.</p>
      <div className="table-scroll"><table className="band-table list-grades">
        <thead><tr><th>Portfolio</th><th className="num">Return</th><th className="num">vs S&amp;P</th><th className="num optional">Worst drop</th></tr></thead>
        <tbody>{rows.map((row) => {
          const [name, detail] = nameOf(row.strategy)
          const ahead = row.aligned.net_return - market.net_return
          const trial = trials.get(row.strategy)
          return (
            <tr key={row.strategy} className={row.strategy === 'Existing production model' ? 'is-total' : undefined}>
              <th scope="row">{name}{trial && <span className="chip">Trial</span>}<small>{detail}</small>
                {trial && <small>{trial.months_done} of {trial.months_needed} months. Earliest it could replace the live weights: {fullDate(trial.ready_on)}</small>}</th>
              <td className="num mono">{percent(row.aligned.net_return)}%</td>
              <td className="num">{row.strategy === 'SPY benchmark' ? '–' : <b className={`mono ${tone(ahead)}`}>{percent(ahead)} pts</b>}</td>
              <td className="num mono optional">{percent(row.aligned.max_drawdown)}%</td>
            </tr>
          )
        })}</tbody>
      </table></div>
      <p>Quality and value, structural and tactical, and swing were picked using price histories that stopped on August 7.</p>
      {stopped.map((row) => <p key={row.strategy}>{nameOf(row.strategy)[0]} stopped recording on {fullDate(row.stalled_since)} and is left out.</p>)}
      <p><Link to="/screens/shadow">Full shadow portfolio results</Link></p>
    </section>
  )
}
