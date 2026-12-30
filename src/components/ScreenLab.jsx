import { useMemo, useState } from 'react'
import { useData } from '../lib/useData.js'
import { LAB_VERDICTS, daysUntil, fullDate, pointsAhead, signed, tone } from '../lib/trackRecord.js'
import {
  MAX_TRIALS, compareWeights, decodeScreen, firstTrialResult, ingredientVerdict, isRecorded, liveWeights,
  readTrials, shares, topPicks, trialVerdict, windowsSince, windowsToUse, writeTrials,
} from '../lib/screenLab.js'

const ordering = (value) => value == null ? '–' : `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(3)}`
const percent = (value) => `${(value * 100).toFixed(value > 0 && value < 0.1 ? 1 : 0)}%`
const today = () => new Date().toLocaleDateString('en-CA')
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

function Until({ date, ready }) {
  if (ready) return <b>Ready now</b>
  if (!date) return <>Not started<small>Waiting for a clean list</small></>
  const left = daysUntil(date)
  return <><b className="mono">{left > 0 ? plural(left, 'day') : 'Any day now'}</b><small>{fullDate(date)}</small></>
}

function Countdowns({ screens, selected, onSelect }) {
  return (
    <div className="table-scroll"><table className="band-table screen-clocks">
      <thead><tr><th>Score</th><th className="num optional">Results in</th><th className="num">First verdicts</th><th className="num">Change live weights</th></tr></thead>
      <tbody>{screens.map((screen) => (
        <tr key={screen.id} className={screen.id === selected ? 'is-total' : undefined}>
          <th scope="row"><button type="button" aria-pressed={screen.id === selected} onClick={() => onSelect(screen.id)}>{screen.label}</button></th>
          <td className="num optional"><span className="mono">{screen.windows} of {screen.windows_needed}</span><small>{screen.horizon_days} days each</small></td>
          <td className="num"><Until date={screen.verdict_on} ready={screen.verdict_ready} /></td>
          <td className="num"><Until date={screen.weights_on} ready={screen.weights_on != null && daysUntil(screen.weights_on) === 0 && screen.verdict_ready} /></td>
        </tr>
      ))}</tbody>
    </table></div>
  )
}

function SavedTrials({ trials, screen, windows, onLoad, onRemove }) {
  return (
    <div className="saved-trials">
      <h3>Your saved trials</h3>
      <p>Only results from after you saved a trial count for it, because you could not have picked the weights to fit them.</p>
      <ul>{trials.map((trial) => {
        const result = compareWeights(windowsSince(windows, trial.savedOn), screen, trial.weights)
        return (
          <li key={trial.id}>
            <div><b>{trial.name}</b><small>Saved {fullDate(trial.savedOn)}</small></div>
            <p>{result
              ? <>{plural(result.windows, 'result')} so far: top {screen.top_count} {pointsAhead(result.topChange)} vs the live weights</>
              : <>First result around {fullDate(firstTrialResult(windows, screen, trial.savedOn))}</>}</p>
            <div className="trial-actions">
              <button type="button" className="secondary-button compact" onClick={() => onLoad(trial)} aria-label={`Load ${trial.name}`}>Load</button>
              <button type="button" className="secondary-button compact" onClick={() => onRemove(trial.id)} aria-label={`Delete ${trial.name}`}>Delete</button>
            </div>
          </li>
        )
      })}</ul>
    </div>
  )
}

function Workbench({ screen, detail }) {
  const data = useMemo(() => decodeScreen(detail), [detail])
  const [draft, setDraft] = useState(null)
  const [name, setName] = useState('')
  const [trials, setTrials] = useState(readTrials)
  const [notice, setNotice] = useState('')
  const { ingredients, top_count: topCount, verdict_ready: ready } = screen
  const live = useMemo(() => liveWeights(ingredients), [ingredients])
  const weights = draft || live
  const share = shares(weights)
  const windows = useMemo(() => windowsToUse(data.windows, screen), [data, screen])
  const frozen = windows.filter((item) => item.frozen).length
  const nothingOn = !Object.values(weights).some(Boolean)
  const result = useMemo(() => compareWeights(windows, screen, weights), [windows, screen, weights])
  const without = useMemo(() => Object.fromEntries(ingredients.map((item) =>
    [item.id, compareWeights(windows, screen, { ...live, [item.id]: 0 })])), [windows, screen, live, ingredients])
  const livePicks = useMemo(() => new Set(topPicks(data.latest, screen, live)), [data, screen, live])
  const picks = topPicks(data.latest, screen, weights)
  const mine = trials.filter((trial) => trial.screen === screen.id)
  const verdict = trialVerdict(result, ready)

  const store = (next, message) => {
    const kept = writeTrials(next)
    setTrials(next)
    setNotice(kept ? message : 'This browser would not save it, so it will be gone when you leave.')
  }
  const save = (event) => {
    event.preventDefault()
    const label = name.trim() || `Trial ${mine.length + 1}`
    store([...trials, { id: `${screen.id}-${Date.now()}`, screen: screen.id, name: label, weights: share, savedOn: today() }], `Saved ${label}.`)
    setName('')
  }

  const meaning = nothingOn ? 'Give at least one ingredient some weight.'
    : !result ? 'No finished results yet, so there is nothing to compare. The list below still shows what these weights would pick today.'
      : !draft ? 'These are the live weights. Move a slider to try your own.'
        : verdict === 'early' ? `Too early to say. This rests on ${plural(result.windows, 'result')}, so treat it as a guess to test, not a win.`
          : verdict === 'unclear' ? 'The difference from the live weights is small enough to be chance.'
            : `Your weights ordered companies ${verdict} than the live ones, by more than chance would explain. You picked them after seeing these results, so save the trial and see if it holds.`

  return (
    <>
      {frozen > 0 && <p className="board-record-note">{frozen === windows.length ? 'All' : `${frozen} of the ${windows.length}`} results below come from lists built on prices that stopped on August 7. They show how the sliders work but do not count toward a verdict.</p>}
      <div className="lab-result" aria-live="polite">
        <div><span>Ordering</span><strong className="mono">{ordering(result?.ordering)}</strong>
          <small>{draft && result ? `${ordering(result.orderingChange)} vs live weights` : 'Above 0 means higher scores did better'}</small></div>
        <div><span>Top {topCount}, average return</span><strong className={`mono ${tone(result?.top)}`}>{signed(result?.top)}</strong>
          <small>{draft && result ? `${pointsAhead(result.topChange)} vs live weights` : result ? `Over ${plural(result.windows, 'result')}, before costs` : 'No results yet'}</small></div>
        <div className="lab-verdict"><span>What it means</span><p>{meaning}</p></div>
      </div>

      <div className="table-scroll"><table className="band-table weight-table">
        <thead><tr><th>Ingredient</th><th>Your weight</th><th className="num optional">Live</th><th className="num optional">Ordering without it</th><th>In the score, it</th></tr></thead>
        <tbody>{ingredients.map((item, index) => {
          const recorded = isRecorded(data, index)
          const alone = without[item.id]
          const badge = LAB_VERDICTS[ingredientVerdict(alone, ready)]
          return (
            <tr key={item.id}>
              <th scope="row"><label htmlFor={`weight-${screen.id}-${item.id}`}>{item.label}</label></th>
              <td><span className="weight-slider"><input id={`weight-${screen.id}-${item.id}`} type="range" min="0" max="100" step="1" disabled={!recorded}
                value={Math.round(weights[item.id] * 100)} aria-valuetext={percent(share[item.id])}
                onChange={(event) => { setNotice(''); setDraft({ ...weights, [item.id]: Number(event.target.value) / 100 }) }} />
              <output className="mono">{percent(share[item.id])}</output></span></td>
              <td className="num mono optional">{percent(item.weight)}</td>
              <td className="num mono optional">{recorded && alone ? <>{ordering(alone.orderingChange)}{alone.orderingError != null && <small>±{alone.orderingError.toFixed(3)}</small>}</> : '–'}</td>
              <td>{recorded ? <span className={`tier ${badge.tone}`}>{badge.label}</span> : <span className="tier">Not recorded</span>}</td>
            </tr>
          )
        })}</tbody>
      </table></div>

      {!nothingOn && <div className="trial-picks">
        <h3>Top {topCount} on {fullDate(data.latest.date)} with {draft ? 'your' : 'the live'} weights</h3>
        <ul>{picks.map((ticker) => <li key={ticker} className={livePicks.has(ticker) ? undefined : 'is-new'}>{ticker}{!livePicks.has(ticker) && <span className="sr-only"> (new)</span>}</li>)}</ul>
        {draft && <p>{picks.some((ticker) => !livePicks.has(ticker)) ? 'Highlighted names are not in the live top list.' : 'Same names as the live weights.'} Your weights reorder the companies this screen already published.</p>}
      </div>}

      {draft && !nothingOn && <form className="trial-form" onSubmit={save}>
        <label htmlFor="trial-name">Name this trial</label>
        <input id="trial-name" value={name} maxLength={40} placeholder={`Trial ${mine.length + 1}`} onChange={(event) => setName(event.target.value)} />
        <button type="submit" className="primary-button compact" disabled={mine.length >= MAX_TRIALS}>Save and track it</button>
        <button type="button" className="secondary-button compact" onClick={() => setDraft(null)}>Back to live weights</button>
        <p>{mine.length >= MAX_TRIALS ? `You have ${MAX_TRIALS} trials here. Delete one to save another. The more you try, the more likely one wins by luck.` : 'Saved in this browser only. Your live scores do not change.'}</p>
      </form>}
      <p role="status" className="trial-notice">{notice}</p>
      {mine.length > 0 && <SavedTrials trials={mine} screen={screen} windows={data.windows}
        onLoad={(trial) => { setDraft({ ...live, ...trial.weights }); setNotice(`Loaded ${trial.name}.`) }}
        onRemove={(id) => store(trials.filter((trial) => trial.id !== id), 'Trial deleted.')} />}
    </>
  )
}

function ScreenDetail({ screen }) {
  const { data, error } = useData(`validation/screen_lab/${screen.id}.json`)
  if (data) return <Workbench screen={screen} detail={data} />
  return error ? <p role="alert">Could not load this score. {error.message}</p> : <p>Loading…</p>
}

/** Countdown and custom weights for the main score and every weighted screen. */
export default function ScreenLab() {
  const { data: index, error } = useData('validation/screen_lab.json')
  const [selected, setSelected] = useState('swing')
  const screen = index?.screens?.find((item) => item.id === selected) || index?.screens?.[0]
  if (error && !index) return <div className="card etf-state" role="alert"><strong>Trial weights unavailable</strong><span>{error.message}</span></div>
  if (!screen) return null
  return (
    <section className="card report-card-section" aria-labelledby="screen-lab-title">
      <h2 id="screen-lab-title">Trial weights for every score</h2>
      <p>Pick a score, move its weights, and save a trial to see how it does from here. Verdicts wait for six months of results that do not overlap. Live weights wait for 24 months.</p>
      <Countdowns screens={index.screens} selected={screen.id} onSelect={setSelected} />
      <h3 className="screen-lab-name">{screen.label}</h3>
      <ScreenDetail key={screen.id} screen={screen} />
      <p>Themes are not here because they are graded on three separate readings, not one weighted score.</p>
    </section>
  )
}
