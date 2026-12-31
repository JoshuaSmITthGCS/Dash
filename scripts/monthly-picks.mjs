// What each configured rule would buy at the newest month-end of a panel, using the same engine as
// /lab. Run by pipeline/build_monthly_picks.py:  node scripts/monthly-picks.mjs <folder> <rule ids>
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DEFAULT_RULE, backtest, eras, everyStart, pickFacts, picksNow, prepare, withFilings, withStops } from '../src/lib/strategyLab.js'
import { FORMULAS } from '../src/lib/strategyFormulas.js'
import { joinFilings, joinPrices, joinStops } from '../src/lib/strategyLabEarly.js'
import { describe } from '../src/lib/strategyRules.js'

const [folder, ...ids] = process.argv.slice(2)
const read = (name, from = folder) => JSON.parse(readFileSync(join(from, name), 'utf8'))
// The years before the panel never change, so they are read from where the site publishes them.
const published = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data')
const early = (name) => read(`strategy-lab-early${name}.json`, published)
const prices = joinPrices(read('strategy-lab.json'), early(''))
const lab = withStops(withFilings(prepare(prices), joinFilings(read('strategy-lab-filings.json'), early('-filings'), prices)),
  joinStops(read('strategy-lab-stops.json'), early('-stops'), prices))
const round = (value) => Math.round(value * 10000) / 10000

// Changes a person could make to a rule. Each is run over the whole test and again over the later
// years only, so a change that just got lucky once does not read as an improvement.
const LATER = 2022
const CHANGES = [
  ['No trailing stop', { trail: 0 }],
  ['Sell 15% off the high', { trail: 0.15 }], ['Sell 20% off the high', { trail: 0.2 }], ['Sell 30% off the high', { trail: 0.3 }],
  ['Stop loss 10% under cost', { stop: 0.1 }], ['Stop loss 20% under cost', { stop: 0.2 }],
  ['Take profit at +50%', { take: 0.5 }], ['Take profit at +100%', { take: 1 }], ['Take profit at +300%', { take: 3 }],
  ['20% trailing stop and +300% take profit', { trail: 0.2, take: 3 }],
  ['Cash when the S&P is below its 200-day average', { trend: 'above200' }],
]

function changes(lab, rule) {
  const run = (change) => {
    const all = backtest(lab, { ...rule, ...change })
    const later = backtest(lab, { ...rule, ...change, from: Math.max(LATER, rule.from ?? DEFAULT_RULE.from) })
    return { per_year: round(all.perYear), later_per_year: round(later.perYear), worst_drop: round(all.drop) }
  }
  const plain = run({})
  const rows = CHANGES.filter(([, change]) => Object.entries(change).some(([key, value]) => (rule[key] ?? DEFAULT_RULE[key]) !== value))
    .map(([label, change]) => {
      const result = run(change)
      const up = result.per_year > plain.per_year && result.later_per_year > plain.later_per_year
      // Drops are negative, so a larger number is a smaller fall.
      const calmer = result.worst_drop > plain.worst_drop + 0.05 && result.per_year >= plain.per_year - 0.02
      return { label, ...result, verdict: up ? 'higher' : calmer ? 'calmer' : 'worse' }
    })
  return { plain, later_since: LATER, rows }
}

const entries = ids.map((arg) => {
  // A rule is either the id of a listed one or a whole rule written out in the config.
  const formula = arg.startsWith('{') ? JSON.parse(arg) : FORMULAS.find((item) => item.id === arg && !item.rule.tickers)
  if (!formula) throw new Error(`Unknown rule ${arg}`)
  return formula
})

// Each tab of the Best buys card follows the rule with the highest yearly return for that hold,
// among the configured rules and every rule listed on /lab. Price rules can be tested from 2006 but
// filing rules only from about 2012, which spares them 2008. So all are compared from the first
// January every one of them covers. Hand-picked names are hindsight, and a rule that starts later
// is not comparable, so both are left out.
const SHARED = 2013
const shared = (rule) => backtest(lab, { ...rule, from: Math.max(SHARED, rule.from ?? 0) })
const comparable = (result) => result && result.dates[0] < `${SHARED + 1}`
const ranked = [...new Map([...FORMULAS.filter((item) => !item.rule.tickers && !item.rule.index), ...entries].map((item) => [item.id, item])).values()]
  .map((item) => ({ item, rule: { ...DEFAULT_RULE, ...item.rule }, result: shared(item.rule) }))
  .filter((row) => comparable(row.result))
  .sort((a, b) => b.result.perYear - a.result.perYear)
const horizons = new Map()
const winner = (horizon, fits) => {
  const row = ranked.find(({ item, rule }) => !horizons.has(item.id) && fits(rule))
  if (row) horizons.set(row.item.id, horizon)
}
winner('1m', (rule) => rule.hold === 1)
winner('3m', (rule) => rule.hold === 3)
winner('6m', (rule) => rule.hold === 6)
// The other tabs already chase gains of five months or more, so this one follows the newest movers.
winner('momentum', (rule) => rule.hold === 1 && rule.sort === 'winners' && rule.lookback <= 3)
const says = (rule) => describe(rule).replace('with an F-score of 7 or more', 'passing at least 7 of 9 financial health checks')
  .replace('with the biggest gain over 1 year', (text) => rule.skip ? `${text}, ignoring the latest month` : text)
const followed = [...entries, ...ranked.map((row) => row.item).filter((item) => horizons.has(item.id) && !entries.some((entry) => entry.id === item.id))]

const rules = followed.map((formula) => {
  const { id } = formula
  const horizon = horizons.get(id)
  // Picking from today's companies knows which ones survived, so show the same rule without that.
  const fair = formula.rule.pool === 'today' ? backtest(lab, { ...formula.rule, pool: 'traded500' }) : null
  const tested = backtest(lab, formula.rule)
  const { before, after, crash } = eras(tested)
  const era = (span) => span && { since: span.since, per_year: round(span.perYear), market_per_year: round(span.marketPerYear) }
  const monthly = backtest(lab, { ...formula.rule, hold: 1 })
  return {
    id, ...(horizon ? { horizon, says: says({ ...DEFAULT_RULE, ...formula.rule }), every_start: everyStart(lab, formula.rule) } : {}), name: formula.name, detail: formula.detail, hold_months: formula.rule.hold ?? DEFAULT_RULE.hold,
    trail: formula.rule.trail ?? 0, stop: formula.rule.stop ?? 0, take: formula.rule.take ?? 0, ...(formula.note ? { note: formula.note } : {}),
    tested: {
      per_year: round(tested.perYear), market_per_year: round(tested.marketPerYear), worst_drop: round(tested.drop),
      since: tested.dates[0], shared_since: SHARED, shared_per_year: round(shared(formula.rule).perYear),
      before: era(before), after: era(after), crash: crash && { change: round(crash.change), market: round(crash.market) },
      monthly_per_year: round(monthly.perYear),
      ...(fair ? { fair_per_year: round(fair.perYear) } : {}),
    },
    changes: changes(lab, formula.rule),
    picks: picksNow(lab, formula.rule).picks.map((company) => ({ ticker: company.ticker, name: company.name, sector: company.sector ?? null,
      ...(horizon ? { facts: pickFacts(company, lab.length - 1, formula.rule) } : {}) })),
  }
}).sort((a, b) => b.tested.shared_per_year - a.tested.shared_per_year) // the first is the page's default
// The listed rule with the best yearly return. Lists of hand-picked names are hindsight, so they are out.
const top = FORMULAS.filter((item) => !item.rule.tickers && !item.rule.index)
  .map((item) => ({ item, result: shared(item.rule) })).filter((row) => comparable(row.result))
  .sort((a, b) => b.result.perYear - a.result.perYear)[0]
process.stdout.write(JSON.stringify({ signal_date: lab.months.at(-1), top_rule: top.item.id, rules }))
