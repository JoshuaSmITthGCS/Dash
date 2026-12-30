// Turning a rule into words, into a link, and back again.
import { DEFAULT_RULE, POOLS, SORTS } from './strategyLab.js'

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December']

export const TRENDS = {
  none: 'Never',
  above200: 'When the S&P 500 is under its 200-day average',
  golden: 'When its 50-day average is under its 200-day',
  winter: 'May to October',
}

export const CHOICES = {
  sort: Object.keys(SORTS),
  lookback: [1, 3, 6, 12, 24, 36],
  skip: [0, 1],
  count: [1, 3, 5, 9, 10, 15, 20, 35, 50],
  pool: Object.keys(POOLS),
  minScore: [0, 60, 70, 75, 80],
  sectors: [0, 1, 2, 3, 5],
  start: MONTHS.map((_, index) => index + 1),
  hold: [1, 3, 6, 12, 24, 36],
  trend: Object.keys(TRENDS),
  stop: [0, 0.1, 0.2, 0.3, 0.35, 0.5],
  from: [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026],
}

export const span = (months) => months === 1 ? '1 month' : months % 12 ? `${months} months`
  : months === 12 ? '1 year' : `${months / 12} years`

/** A rule the form can show. Fixed lists and fund rules can only be run from the table. */
export const editable = (rule) => !rule.tickers && !rule.index

/** Put a rule in the address bar. Only what differs from the default is written. */
export function toParams(rule) {
  const params = new URLSearchParams()
  for (const key of Object.keys(CHOICES)) {
    if (rule[key] !== undefined && rule[key] !== DEFAULT_RULE[key]) params.set(key, rule[key])
  }
  return params
}

/** Read a rule from the address bar. Anything not on the menus falls back to the default. */
export function fromParams(params) {
  const rule = { ...DEFAULT_RULE }
  for (const [key, options] of Object.entries(CHOICES)) {
    const match = options.find((option) => String(option) === params.get(key))
    if (match !== undefined) rule[key] = match
  }
  return rule
}

const SORT_WORDS = {
  winners: (rule) => `with the biggest gain over ${span(rule.lookback)}`,
  losers: (rule) => `with the biggest loss over ${span(rule.lookback)}`,
  floor: () => 'closest to their 52-week low',
  high: () => 'closest to their 52-week high',
  score: () => 'with the highest score',
  calm: () => 'with the smallest price swings',
  biggest: () => 'that are the biggest companies',
  everything: () => '',
}

export function describe(rule) {
  const many = rule.sort === 'everything'
  const what = many ? 'every stock' : rule.count === 1 ? 'the 1 stock' : `the ${rule.count} stocks`
  const parts = [`Buy ${what} ${SORT_WORDS[rule.sort](rule)}`.trim()]
  if (rule.minScore) parts.push(`scoring ${rule.minScore} or more`)
  if (rule.sectors) parts.push(`from the ${rule.sectors === 1 ? 'strongest sector' : `${rule.sectors} strongest sectors`}`)
  const when = rule.hold === 1 ? 'every month'
    : rule.hold < 12 ? `every ${rule.hold} months` : `at the start of ${MONTHS[rule.start - 1]}, hold for ${span(rule.hold)}`
  return `${parts.join(', ')}, ${when}.`
}
