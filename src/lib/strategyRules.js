// The blocks a rule is built from, and turning a rule into words, into a link, and back again.
import { BUILDER_RULE, DEFAULT_RULE, NEEDS, POOLS, SORTS } from './strategyLab.js'

export const SAVED_KEY = 'dash:strategy-lab-saved'

/** Rules saved in this browser with “Save to compare”, each as its address query. */
export function readSaved() {
  try {
    const rows = JSON.parse(localStorage.getItem(SAVED_KEY))
    return Array.isArray(rows) ? rows.filter((query) => typeof query === 'string') : []
  } catch { return [] }
}

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December']

export const TRENDS = {
  none: 'Never',
  above200: 'S&P under 200-day average',
  golden: 'S&P 50-day under 200-day',
  winter: 'May to October',
}

export const span = (months) => months === 1 ? '1 month' : months % 12 ? `${months} months`
  : months === 12 ? '1 year' : `${months / 12} years`

const percent = { unit: '%', scale: 100 }

/**
 * One block per setting. A number block takes any whole number from ``min`` to ``max``, so it can
 * be typed, or dropped on from the number tray. ``scale`` turns what is shown into what is stored.
 */
export const BLOCKS = {
  sort: { label: 'Pick by', options: Object.keys(SORTS), show: (key) => SORTS[key].label },
  count: { label: 'How many', min: 1, max: 100, unit: ' stocks' },
  lookback: { label: 'Measured over', min: 1, max: 36, unit: ' months' },
  hold: { label: 'Hold for', min: 1, max: 36, unit: ' months' },
  start: { label: 'Buy at the start of', options: MONTHS.map((_, index) => index + 1), show: (month) => MONTHS[month - 1] },
  stop: { label: 'Stop loss', min: 0, max: 90, off: 'Off', ...percent },
  trail: { label: 'Trailing stop', min: 0, max: 90, off: 'Off', ...percent },
  take: { label: 'Take profit', min: 0, max: 500, off: 'Off', ...percent },
  minScore: { label: 'Lowest score', min: 0, max: 95, off: 'Any', unit: ' or more' },
  sectors: { label: 'Rising sectors', min: 0, max: 11, off: 'All', unit: ' strongest' },
  need: { label: 'Only companies', options: Object.keys(NEEDS), show: (key) => NEEDS[key].label },
  pool: { label: 'Choose from', options: Object.keys(POOLS), show: (key) => POOLS[key].short },
  trend: { label: 'Move to cash', options: Object.keys(TRENDS), show: (key) => TRENDS[key] },
  from: { label: 'Start in', min: 2006, max: 2035 },
  skip: { label: 'Latest month', options: [0, 1], show: (value) => value ? 'Ignored' : 'Counted' },
}

export const NUMBERS = [1, 3, 5, 10, 12, 15, 20, 25, 30, 50, 70, 300]

export const toShown = (key, value) => BLOCKS[key].scale ? Math.round(value * BLOCKS[key].scale) : value

/** The stored value for a number on a block, or null when the block cannot take it. */
export function fromShown(key, number) {
  const block = BLOCKS[key]
  if (block.options || !Number.isInteger(number) || number < block.min || number > block.max) return null
  return block.scale ? number / block.scale : number
}

export const shownText = (key, value) => {
  const block = BLOCKS[key]
  if (block.options) return block.show(value)
  const number = toShown(key, value)
  if (block.off && number === 0) return block.off
  if (key === 'count' && number === 1) return '1 stock'
  if (block.unit === ' months') return span(number)
  return `${number}${block.unit || ''}`
}

/** A rule the blocks can show. Fixed lists and fund rules can only be run from the table. */
export const editable = (rule) => !rule.tickers && !rule.index

/**
 * Put a rule in the address bar. Only what differs from the plain rule is written, except the two
 * exits the builder fills in itself, so turning one off survives a reload.
 */
export function toParams(rule) {
  const params = new URLSearchParams()
  for (const key of Object.keys(BLOCKS)) {
    const always = key === 'trail' || key === 'take'
    if (rule[key] !== undefined && (always || rule[key] !== DEFAULT_RULE[key])) params.set(key, rule[key])
  }
  return params
}

/** Read a rule from the address bar. Anything a block cannot hold falls back to the default. */
export function fromParams(params) {
  // An address with no settings is a fresh visit.
  const rule = Object.keys(BLOCKS).some((key) => params.has(key)) ? { ...DEFAULT_RULE } : { ...BUILDER_RULE }
  for (const [key, block] of Object.entries(BLOCKS)) {
    const text = params.get(key)
    if (text === null) continue
    const value = block.options
      ? block.options.find((option) => String(option) === text)
      : fromShown(key, block.scale ? Math.round(Number(text) * block.scale) : Number(text))
    if (value !== undefined && value !== null) rule[key] = value
  }
  return rule
}

const SORT_WORDS = {
  winners: (rule) => `with the biggest gain over ${span(rule.lookback)}`,
  losers: (rule) => `with the biggest loss over ${span(rule.lookback)}`,
  floor: () => 'closest to their 52-week low',
  high: () => 'closest to their 52-week high',
  score: () => 'with the highest score',
  steady: (rule) => `with the most gain per swing over ${span(rule.lookback)}`,
  dip: (rule) => `furthest off their high but up over ${span(rule.lookback)}`,
  calm: () => 'with the smallest price swings',
  biggest: () => 'that are the biggest companies',
  everything: () => '',
  sales: () => 'with the fastest sales growth',
  profit: () => 'with the fastest profit growth',
  cheap: () => 'that are cheapest on earnings',
  cash: () => 'with the most free cash per dollar of price',
  quality: () => 'with the best return on capital',
  margin: () => 'with the widest operating margins',
  magic: () => 'that are cheap and earn well on their capital',
  fscore: () => 'with the strongest books',
  dividend: () => 'with the highest dividends',
  buyback: () => 'that bought back the most shares',
  lowdebt: () => 'with the least debt',
  reaction: () => 'that rose most on their last earnings report',
}

const NEED_WORDS = {
  profitable: 'that are profitable', growing: 'with growing sales', dividend: 'that pay a dividend',
  buyback: 'buying back shares', lowdebt: 'with little debt', strong: 'with an F-score of 7 or more',
  beat: 'that rose on their last report',
}

export function describe(rule) {
  const what = rule.sort === 'everything' ? 'every stock' : rule.count === 1 ? 'the 1 stock' : `the ${rule.count} stocks`
  const parts = [`Buy ${what} ${SORT_WORDS[rule.sort](rule)}`.trim()]
  if (NEED_WORDS[rule.need]) parts.push(`only ones ${NEED_WORDS[rule.need]}`)
  if (rule.minScore) parts.push(`scoring ${rule.minScore} or more`)
  if (rule.sectors) parts.push(`from the ${rule.sectors === 1 ? 'strongest sector' : `${rule.sectors} strongest sectors`}`)
  const when = rule.hold === 1 ? 'every month'
    : rule.hold < 12 ? `every ${rule.hold} months` : `at the start of ${MONTHS[rule.start - 1]}, hold for ${span(rule.hold)}`
  const exits = [rule.stop && `${toShown('stop', rule.stop)}% stop loss`, rule.trail && `${toShown('trail', rule.trail)}% trailing stop`,
    rule.take && `take profit at ${toShown('take', rule.take)}%`].filter(Boolean)
  return `${parts.join(', ')}, ${when}${exits.length ? `, with a ${exits.join(' and ')}` : ''}.`
}
