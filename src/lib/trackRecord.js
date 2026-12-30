// Reads public/data/track-record.json, changes.json and validation/ingredient_lab.json, all
// built by pipeline/build_track_record.py. Returns there are fractions (0.031), not percents.

export const signed = (value, digits = 1) => value == null ? '–'
  : `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value * 100).toFixed(digits)}%`

export const pointsAhead = (value) => value == null ? '–'
  : `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value * 100).toFixed(1)} pts`

export const share = (value) => value == null ? '–' : `${Math.round(value * 100)}%`

export const tone = (value) => value == null || value === 0 ? '' : value > 0 ? 'pos' : 'neg'

export const shortDate = (iso) => iso
  ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  : '–'

export const fullDate = (iso) => new Date(`${iso.slice(0, 10)}T12:00:00`)
  .toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

/** Calendar days from today to a date. Zero once it has passed, or when there is no wait. */
export const daysUntil = (iso, now = new Date()) => iso
  ? Math.max(0, Math.round((new Date(`${iso}T12:00:00`) - new Date(now).setHours(12, 0, 0, 0)) / 86400000))
  : 0

export const monthName = (month) => new Date(`${month}-15T12:00:00`)
  .toLocaleDateString('en-US', { month: 'long', year: 'numeric' })

export const STAGES = {
  early: { label: 'Early', tone: 'high', meaning: 'In the first third of its window.' },
  middle: { label: 'Midway', tone: 'neutral', meaning: 'In the middle third of its window.' },
  late: { label: 'Late', tone: 'watch', meaning: 'In the last third of its window.' },
  ran: { label: 'Already ran', tone: 'watch', meaning: 'Up as much as this stock usually moves in a whole window.' },
  fell: { label: 'Fell since', tone: 'cool', meaning: 'Down as much as this stock usually moves in a whole window.' },
}

// Below this many past flags an average says more about a few stocks than about the timing.
export const ENOUGH_FLAGS = 20

/** What happened to past flags bought at this same point, in one sentence. */
export function stageHistory(board, stage) {
  const past = board?.from_stage?.[stage]
  if (!past) return 'No earlier flag reached this point yet.'
  const result = `${pointsAhead(Math.abs(past.ahead)).replace('+', '')} ${past.ahead >= 0 ? 'ahead of' : 'behind'} the S&P 500`
  const sentence = `${past.count} earlier flag${past.count === 1 ? '' : 's'} bought at this point finished ${result} on average, and ${share(past.beat_share)} beat it.`
  return past.count < ENOUGH_FLAGS ? `${sentence} That is too few to rely on.` : sentence
}

/** One list's running clocks, keyed for lookup from a table row. */
export function boardClocks(record, id) {
  const board = record?.boards?.[id]
  if (!board) return null
  return {
    board,
    open: new Map(board.open.map((flag) => [flag.ticker, flag])),
    cleared: new Set(board.cleared),
  }
}

// --- ingredient lab ---------------------------------------------------------

export const allOn = (ingredients) => ingredients.reduce((mask, item) => mask | item.bit, 0)

/** Whether a source measured an ingredient on enough companies to say anything about it. */
export const isMeasured = (source, id) => (source?.coverage?.[id] ?? 0) >= 0.25

/**
 * The published result for a set of switches. Ingredients the source never measured cannot
 * change the answer, so they are treated as on. Null when nothing measured is left.
 */
export function labResult(source, ingredients, mask) {
  if (!source) return null
  const known = ingredients.reduce((all, item) => isMeasured(source, item.id) ? all : all | item.bit, mask)
  return source.combos[String(known)] || null
}

export const LAB_VERDICTS = {
  helps: { label: 'Helps', tone: 'high' },
  hurts: { label: 'Hurts', tone: 'cool' },
  early: { label: 'Too early', tone: 'neutral' },
  unclear: { label: 'Too close to call', tone: 'neutral' },
}

// --- what changed -----------------------------------------------------------

/** Holdings with something to report, the biggest news first. Funds are not scored. */
export function holdingChanges(tickers, changes, period = 'week') {
  const since = changes?.since?.[period]
  return [...new Set((tickers || []).map((ticker) => String(ticker).toUpperCase()))]
    .map((ticker) => {
      const company = changes?.companies?.[ticker]
      if (!company) return null
      const events = company.events.filter((event) => !since || event.date >= since)
      return { ticker, score: company.score, stance: company.stance, move: company[period] || null, events }
    })
    .filter((item) => item && (item.move || item.events.length))
    .sort((left, right) => weight(right) - weight(left) || left.ticker.localeCompare(right.ticker))
}

const EVENT_WEIGHT = { crossed_80: 12, rating: 8, finished: 3, flagged: 3 }
const weight = (item) => Math.abs(item.move?.score ?? 0)
  + Math.max(0, ...item.events.map((event) => EVENT_WEIGHT[event.kind] || 0))
  + (item.move?.price == null ? 0 : Math.min(10, Math.abs(item.move.price - item.move.sp500) * 60))

const readable = (stance = '') => stance.toLowerCase().replace(/_/g, ' ')

export function eventText(event, boards) {
  const list = boards?.[event.board]?.label
  if (event.kind === 'crossed_80') return event.up ? 'Score rose above 80' : 'Score fell below 80'
  if (event.kind === 'rating') return `Rating went from ${readable(event.from)} to ${readable(event.to)}`
  if (event.kind === 'flagged') return `Joined ${list || 'a short-term list'}`
  return `Finished on ${list || 'a short-term list'}: ${signed(event.return)}, S&P 500 ${signed(event.sp500)}`
}
