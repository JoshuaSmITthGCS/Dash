// The sentences on Home's Best buys card. The lists are the Monthly buys rules that
// scripts/monthly-picks.mjs gave a ``horizon``, the highest tested return for each hold. Every figure is from the day they were made.

export const HORIZONS = [
  { id: '1m', tab: '1 month', title: 'Short term', months: 1 },
  { id: '3m', tab: '3 months', title: 'Middle term', months: 3 },
  { id: '6m', tab: '6 months', title: 'Long term', months: 6 },
  { id: 'momentum', tab: 'Momentum', title: 'Momentum', months: 1 },
]

const whole = (value) => `${Math.abs(Math.round(value * 100))}%`
const monthLabel = (month, ahead = 0) => {
  const [year, number] = month.split('-').map(Number)
  return new Date(Date.UTC(year, number - 1 + ahead, 15)).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })
}

/** The horizons that have a rule in a month's list. */
export function bestBuys(list) {
  return HORIZONS.flatMap((horizon) => {
    const rule = list?.rules?.find((item) => item.horizon === horizon.id)
    return rule ? [{ ...horizon, rule }] : []
  })
}

/** Why a rule picked this company, strongest reason first. */
export function reasons(facts, signalDate) {
  if (!facts) return []
  const rows = []
  if (facts.gain != null) {
    rows.push(facts.skipped
      ? `Up ${whole(facts.gain)} in the ${facts.months - facts.skipped} months to the end of ${monthLabel(signalDate.slice(0, 7), -facts.skipped)}`
      : `Up ${whole(facts.gain)} in ${facts.months} months`)
  }
  if (facts.profitable) rows.push(facts.sales > 0 ? `Profitable, with sales up ${whole(facts.sales)} in a year` : 'Profitable')
  else if (facts.sales > 0) rows.push(`Sales up ${whole(facts.sales)} in a year`)
  if (facts.checks >= 7) rows.push(`Passes ${facts.checks} of 9 financial health checks`)
  return rows
}

/** The most important things against a pick, at most two. */
export function cautions(facts) {
  if (!facts) return []
  const rows = []
  if (facts.profitable === false) rows.push('it is losing money')
  if (facts.last_month <= -0.1) rows.push(`it fell ${whole(facts.last_month)} in the last month`)
  else if (facts.under_high >= 20) rows.push(`it is ${facts.under_high}% under its 52-week high`)
  if (facts.sales < 0) rows.push('sales are shrinking')
  if (facts.swing >= 60) rows.push('its price swings are large')
  return rows.slice(0, 2)
}

/** When to buy and sell a list bought in ``month``. */
export function plan(month, { rule, months }) {
  const exits = [
    rule.trail && `closes ${whole(rule.trail)} under its highest close since you bought`,
    rule.stop && `closes ${whole(rule.stop)} under what you paid`,
    rule.take && `is up ${whole(rule.take)} at the start of a month`,
  ].filter(Boolean)
  return `Buy at the start of ${monthLabel(month)}, sell at the start of ${monthLabel(month, months)}`
    + `${exits.length ? `, or sooner if it ${exits.join(' or ')}` : ''}.`
}

/** What the rule made in the test, and without knowing which companies would survive. */
export function testedReturn({ tested }) {
  if (tested?.per_year == null) return ''
  return `It made ${whole(tested.per_year)} a year in the test${tested.since ? ` from ${tested.since.slice(0, 4)}` : ''}, against ${whole(tested.market_per_year)} for the S&P 500`
    + `${tested.fair_per_year != null ? `, but ${whole(tested.fair_per_year)} when it could not know which companies would survive` : ''}.`
}

const loss = (value) => value < 0 ? `lost ${whole(Math.abs(value))}` : `gained ${whole(value)}`

/** How the test splits at 2018, and whether it has been through the 2008 crash. */
export function eraNote({ tested }) {
  if (!tested?.after) return ''
  const { before, after, crash } = tested
  const split = before ? `Before 2018 it ${before.per_year < 0 ? 'lost' : 'made'} ${whole(before.per_year)} a year against ${whole(before.market_per_year)} for the S&P 500, and since then ${whole(after.per_year)} against ${whole(after.market_per_year)}. ` : ''
  return split + (crash ? `In 2008 it ${loss(crash.change)}, against ${whole(Math.abs(crash.market))} for the index.`
    : `Its test starts in ${tested.since.slice(0, 4)}, so it has never been through a crash like 2008.`)
}

/** A list that leans on one sector, or holds very few companies, is one bet. */
export function crowding(picks) {
  const counts = new Map()
  for (const { sector } of picks) if (sector) counts.set(sector, (counts.get(sector) || 0) + 1)
  const [sector, count] = [...counts].sort((a, b) => b[1] - a[1])[0] || []
  const few = picks.length > 0 && picks.length <= 3 ? `Only ${picks.length} ${picks.length === 1 ? 'company' : 'companies'}, so one bad pick hurts a lot.` : null
  const together = picks.length > 1 && (count >= 3 || count === picks.length)
    ? `${count === picks.length ? count === 2 ? 'Both' : `All ${count}` : `${count} of the ${picks.length}`} are ${sector} companies, so they may fall together.` : null
  return [few, together].filter(Boolean).join(' ') || null
}

const signed = (value) => `${value < 0 ? '−' : '+'}${Math.abs(value * 100).toFixed(1)}%`

/** How past lists made the same way did, whichever month they were bought in. */
export function pastRecord(record, months) {
  if (!record) return null
  return `Of ${record.lists} past lists held ${months === 1 ? 'a month' : `${months} months`}, ${record.beat} beat the S&P 500 and ${record.lost} lost money. `
    + `The typical list made ${signed(record.typical)}, against ${signed(record.typical_market)} for the index. The worst lost ${whole(record.worst)}.`
}
