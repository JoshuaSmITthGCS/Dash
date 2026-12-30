// Tries any set of weights on what each screen really recorded. Data comes from
// pipeline/build_screen_lab.py: validation/screen_lab.json and screen_lab/<id>.json.

export const TRIALS_KEY = 'valuesignal.screen-trials.v1'
export const MAX_TRIALS = 5
// Several ingredients and endless slider positions get tried here, so chance alone will produce
// a few "wins" at two standard errors. Three is the bar evaluation.py uses for the same reason.
const CLEAR_OF_NOISE = 3

const numbers = (text) => text.split(',').map((value) => value === '' ? null : Number(value))

/** Unpacks a published detail file. Each company's readings travel as one comma-separated string. */
export function decodeScreen(detail) {
  return {
    windows: detail.windows.map((item) => ({ ...item, legs: item.legs.map(numbers), forward: item.legs.length ? numbers(item.forward) : [] })),
    latest: { date: detail.latest.date, tickers: detail.latest.tickers ? detail.latest.tickers.split(',') : [], legs: detail.latest.legs.map(numbers) },
  }
}

export const liveWeights = (ingredients) => Object.fromEntries(ingredients.map((item) => [item.id, item.weight]))

/** Weights as shares of 1, whatever scale the sliders use. */
export function shares(weights) {
  const total = Object.values(weights).reduce((sum, value) => sum + value, 0)
  return Object.fromEntries(Object.entries(weights).map(([id, value]) => [id, total ? value / total : 0]))
}

/**
 * One company's score. Missing readings are left out and the rest reweighted, the way the
 * screens do it. Pre-breakout does that inside each of its three groups first.
 */
export function blend(legs, ingredients, weights) {
  const groups = new Map()
  ingredients.forEach((item, index) => {
    const weight = weights[item.id] || 0
    if (!weight) return
    const key = item.group ?? ''
    const group = groups.get(key) || { full: 0, present: 0, sum: 0 }
    group.full += weight
    if (legs[index] != null) { group.present += weight; group.sum += weight * legs[index] }
    groups.set(key, group)
  })
  let total = 0, sum = 0
  for (const group of groups.values()) {
    if (!group.present) continue
    total += group.full
    sum += group.full * group.sum / group.present
  }
  return total ? sum / total : null
}

function ranks(values) {
  const order = values.map((_, index) => index).sort((left, right) => values[left] - values[right])
  const result = new Array(values.length)
  for (let start = 0; start < order.length;) {
    let end = start
    while (end + 1 < order.length && values[order[end + 1]] === values[order[start]]) end += 1
    for (let index = start; index <= end; index += 1) result[order[index]] = (start + end) / 2
    start = end + 1
  }
  return result
}

const mean = (values) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null

/** How well one ordering matches another, from -1 to 1. */
export function rankMatch(left, right) {
  if (left.length < 5) return null
  const a = ranks(left), b = ranks(right), middle = (left.length - 1) / 2
  let cross = 0, spreadA = 0, spreadB = 0
  a.forEach((value, index) => {
    cross += (value - middle) * (b[index] - middle)
    spreadA += (value - middle) ** 2
    spreadB += (b[index] - middle) ** 2
  })
  return spreadA && spreadB ? cross / Math.sqrt(spreadA * spreadB) : null
}

const best = (scores, count) => scores.map((score, index) => ({ score, index }))
  .filter((item) => item.score != null).sort((left, right) => right.score - left.score || left.index - right.index).slice(0, count)

function windowResult(item, ingredients, weights, topCount) {
  const scores = item.legs.map((legs) => blend(legs, ingredients, weights))
  const kept = scores.flatMap((score, index) => score == null ? [] : [index])
  const top = best(scores, topCount)
  return {
    ordering: rankMatch(kept.map((index) => scores[index]), kept.map((index) => item.forward[index])),
    top: mean(top.map(({ index }) => item.forward[index])),
  }
}

function change(pairs) {
  const differences = pairs.map(([trial, live]) => trial - live)
  const average = mean(differences)
  const variance = differences.length > 1
    ? differences.reduce((sum, value) => sum + (value - average) ** 2, 0) / (differences.length - 1) : null
  return { change: average, error: variance == null ? null : CLEAR_OF_NOISE * Math.sqrt(variance / differences.length) }
}

/** Trial weights against the live ones over the same windows and companies. Null without any. */
export function compareWeights(windows, screen, weights) {
  const live = liveWeights(screen.ingredients)
  const pairs = windows.map((item) => [windowResult(item, screen.ingredients, weights, screen.top_count),
    windowResult(item, screen.ingredients, live, screen.top_count)])
    .filter(([trial, base]) => trial.ordering != null && base.ordering != null)
  if (!pairs.length) return null
  const ordering = change(pairs.map(([trial, base]) => [trial.ordering, base.ordering]))
  const top = change(pairs.map(([trial, base]) => [trial.top, base.top]))
  return {
    windows: pairs.length,
    ordering: mean(pairs.map(([trial]) => trial.ordering)), orderingChange: ordering.change, orderingError: ordering.error,
    top: mean(pairs.map(([trial]) => trial.top)), topChange: top.change, topError: top.error,
  }
}

/** Clean windows once verdicts open. Before that, everything recorded, flagged as provisional. */
export const windowsToUse = (windows, screen) => screen.verdict_ready ? windows.filter((item) => !item.frozen) : windows

/** What changing the weights did: better, worse, unclear, or early while evidence is thin. */
export function trialVerdict(result, ready) {
  if (!ready) return 'early'
  if (!result || result.orderingError == null || Math.abs(result.orderingChange) <= result.orderingError) return 'unclear'
  return result.orderingChange > 0 ? 'better' : 'worse'
}

/** An ingredient helps when leaving it out made the ordering clearly worse. */
export const ingredientVerdict = (without, ready) =>
  ({ better: 'hurts', worse: 'helps' })[trialVerdict(without, ready)] || trialVerdict(without, ready)

/** Whether the screen ever recorded this ingredient. Some are planned but have no data source. */
export const isRecorded = (data, index) => [...data.windows, data.latest].some((item) => item.legs.some((legs) => legs[index] != null))

/** The names a set of weights would put on top of the latest list. */
export const topPicks = (latest, screen, weights) =>
  best(latest.legs.map((legs) => blend(legs, screen.ingredients, weights)), screen.top_count).map(({ index }) => latest.tickers[index])

const addDays = (iso, days) => new Date(Date.parse(`${iso}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10)

/** Roughly when a trial's first window ends. Windows run back to back, so it waits for the next one. */
export function firstTrialResult(windows, screen, savedOn) {
  let start = windows.at(-1)?.end || savedOn
  while (start < savedOn) start = addDays(start, screen.horizon_days)
  return addDays(start, screen.horizon_days)
}

/** Windows that began after the trial was saved: the only ones it could not have been fitted to. */
export const windowsSince = (windows, savedOn) => windows.filter((item) => !item.frozen && item.start >= savedOn)

const isTrial = (item) => item && typeof item.id === 'string' && typeof item.screen === 'string' && typeof item.name === 'string'
  && /^\d{4}-\d{2}-\d{2}$/.test(item.savedOn) && item.weights && typeof item.weights === 'object'
  && Object.values(item.weights).every((value) => Number.isFinite(value) && value >= 0)

export function readTrials() {
  try {
    const stored = JSON.parse(localStorage.getItem(TRIALS_KEY))
    return Array.isArray(stored) ? stored.filter(isTrial) : []
  } catch { return [] }
}

/** False when the browser refused to keep them. */
export function writeTrials(trials) {
  try { localStorage.setItem(TRIALS_KEY, JSON.stringify(trials)); return true } catch { return false }
}
