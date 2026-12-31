// The sentences on Home's Best buys card. The lists are Monthly buys rules marked with a
// ``horizon`` in pipeline/config/monthly_picks.json, and every figure is from the day they were made.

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

/** The horizons that have a list in the published file. */
export function bestBuys(data) {
  return HORIZONS.flatMap((horizon) => {
    const rule = data?.rules?.find((item) => item.horizon === horizon.id)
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
  return `Buy at the start of ${monthLabel(month)}, sell at the start of ${monthLabel(month, months)}`
    + `${rule.trail ? `, or sooner if it closes ${whole(rule.trail)} under its highest close since you bought` : ''}.`
}

/** A list that leans on one sector is one bet, not five. */
export function crowding(picks) {
  const counts = new Map()
  for (const { sector } of picks) if (sector) counts.set(sector, (counts.get(sector) || 0) + 1)
  const [sector, count] = [...counts].sort((a, b) => b[1] - a[1])[0] || []
  if (!count || count < 3) return null
  return `${count === picks.length ? `All ${count}` : `${count} of the ${picks.length}`} are ${sector} companies, so they may fall together.`
}

const signed = (value) => `${value < 0 ? '−' : '+'}${Math.abs(value * 100).toFixed(1)}%`

/** How past lists made the same way did, whichever month they were bought in. */
export function pastRecord(record, months) {
  if (!record) return null
  return `Of ${record.lists} past lists held ${months === 1 ? 'a month' : `${months} months`}, ${record.beat} beat the S&P 500 and ${record.lost} lost money. `
    + `The typical list made ${signed(record.typical)}, against ${signed(record.typical_market)} for the index. The worst lost ${whole(record.worst)}.`
}
