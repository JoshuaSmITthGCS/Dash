/**
 * The rules behind Discover, the stock page, and Compare. Pure functions over published data:
 * nothing here scores a company, and nothing is fetched.
 */

export const finite = (value) => typeof value === 'number' && Number.isFinite(value)
// A bank's or insurer's cash flow and balance sheet track deposits and claims, so cash flow yield,
// the growth backed out of it, debt ratios, and bankruptcy distance describe nothing there.
const notFinancial = (get) => (row) => (row.sector === 'Financial Services' ? null : get(row))
const at = (path) => (row) => path.split('.').reduce((value, key) => value?.[key], row)

const plain = (digits = 1) => (value) => value.toLocaleString('en-US', { maximumFractionDigits: digits }).replace('-', '−')
const percent = (digits = 1) => (value) => `${plain(digits)(value)}%`
const signedPercent = (value) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${plain(1)(Math.abs(value))}%`
const times = (value) => `${plain(1)(value)}×`

/**
 * Every measure a reader can plot, filter on, rank by, or compare. `scale` turns the published
 * number into the unit shown (many ratios are published as fractions), and every value past
 * `metricValue` is in that shown unit. `better` is the direction a company is ranked in, and is
 * left out where neither direction is good in itself. `band` marks a multiple that means
 * nothing at or below zero.
 */
export const METRICS = {
  score: { label: 'Research score', group: 'Scores', get: at('score'), format: plain(0), better: 'high' },
  scoreChange: { label: 'Score change, 4 weeks', group: 'Scores', get: at('discovery.change.score'), format: (value) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${plain(1)(Math.abs(value))}`, better: 'high' },
  valuation: { label: 'Valuation score', group: 'Scores', get: at('fundamental_categories.valuation'), format: plain(0), better: 'high', hint: 'Higher means cheaper' },
  profitability: { label: 'Profitability score', group: 'Scores', get: at('fundamental_categories.profitability'), format: plain(0), better: 'high' },
  health: { label: 'Financial health score', group: 'Scores', get: at('fundamental_categories.financial_health'), format: plain(0), better: 'high' },
  growthScore: { label: 'Growth score', group: 'Scores', get: at('fundamental_categories.growth'), format: plain(0), better: 'high' },

  forwardPe: { label: 'Forward P/E', group: 'Price tag', get: at('forward_pe'), format: times, better: 'low', positiveOnly: true },
  evToEbitda: { label: 'EV / EBITDA', group: 'Price tag', get: notFinancial(at('ev_to_ebitda')), format: times, better: 'low', positiveOnly: true },
  fcfYield: { label: 'Free cash flow yield', group: 'Price tag', get: notFinancial(at('free_cash_flow_yield')), scale: 100, format: percent(), better: 'high' },
  impliedGrowth: { label: 'Growth the price assumes', group: 'Price tag', get: notFinancial(at('discovery.implied_growth')), scale: 100, format: percent(), better: 'low' },
  dividend: { label: 'Dividend yield', group: 'Price tag', get: at('dividend_yield'), format: percent() },
  buyback: { label: 'Net buyback yield', group: 'Price tag', get: at('net_buyback_yield'), scale: 100, format: percent(), better: 'high' },

  revenueGrowth: { label: 'Revenue growth', group: 'Business', get: at('revenue_growth'), scale: 100, format: percent(), better: 'high' },
  roic: { label: 'Return on invested capital', group: 'Business', get: at('return_on_invested_capital'), scale: 100, format: percent(), better: 'high' },
  operatingMargin: { label: 'Operating margin', group: 'Business', get: at('operating_margin'), scale: 100, format: percent(), better: 'high' },
  marginTrend: { label: 'Operating margin change', group: 'Business', get: at('operating_margin_trend'), scale: 100, format: (value) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${plain(1)(Math.abs(value))} pts`, better: 'high' },
  netDebt: { label: 'Net debt / EBITDA', group: 'Business', get: notFinancial(at('net_debt_to_ebitda')), format: times, better: 'low' },
  altman: { label: 'Altman Z (bankruptcy distance)', group: 'Business', get: notFinancial(at('altman_z')), format: plain(1), better: 'high' },
  marketCap: { label: 'Market value', group: 'Business', get: at('discovery.market_cap'), scale: 1e-9, format: (value) => (value >= 1000 ? `$${plain(2)(value / 1000)}T` : `$${plain(1)(value)}B`), unit: '$B' },

  return20: { label: '20-day return', group: 'Price moves', get: at('technical_detail.return_20d'), format: signedPercent, better: 'high' },
  return60: { label: '60-day return', group: 'Price moves', get: at('technical_detail.return_60d'), format: signedPercent, better: 'high' },
  return252: { label: '1-year return', group: 'Price moves', get: at('technical_detail.return_252d'), format: signedPercent, better: 'high' },
  fromHigh: { label: 'From 52-week high', group: 'Price moves', get: at('technical_detail.pct_from_52w_high'), format: signedPercent },
  volatility: { label: 'Volatility', group: 'Price moves', get: at('technical_detail.annualized_volatility'), format: percent(0), better: 'low' },
  beta: { label: 'Beta', group: 'Price moves', get: at('beta'), format: plain(2) },

  analysts: { label: 'Analysts covering', group: 'Attention', get: at('analyst_count'), format: plain(0) },
  targetUpside: { label: 'Analyst target vs price', group: 'Attention', get: at('analyst_target_upside'), format: signedPercent },
  shortInterest: { label: 'Shares sold short', group: 'Attention', get: at('short_percent_of_float'), scale: 100, format: percent() },
}

export const METRIC_GROUPS = [...new Set(Object.values(METRICS).map((metric) => metric.group))]

export function metricValue(row, key) {
  const metric = METRICS[key]
  const value = metric?.get(row)
  if (!finite(value) || (metric.positiveOnly && value <= 0)) return null
  return value * (metric.scale || 1)
}

export function metricText(row, key) {
  const value = metricValue(row, key)
  return value == null ? '–' : METRICS[key].format(value)
}

/**
 * Published figures that contradict each other, usually because a foreign company's statements
 * and its US-listed shares are in different currencies. Those rows can top any "cheap" list on
 * bad numbers alone, so they are kept out of finds and flagged wherever they are shown.
 */
export function figuresDisagree(row) {
  const cashYield = row.free_cash_flow_yield
  if (finite(cashYield) && cashYield > 0.25) return true
  const priceToSales = row.price_to_sales
  const evToSales = row.ev_to_sales
  if (!(priceToSales > 0) || !(evToSales > 0)) return false
  const gap = evToSales / priceToSales
  return gap > 6 || gap < 0.15
}

/** "Dec 5" from a published calendar date. */
export const shortDay = (day, year = false) => (day ? new Date(`${String(day).slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(year && { year: 'numeric' }) }) : '')

/** One row per covered company, funds left out, with history and disclosures attached. */
export function buildCompanies(report, discovery, inside) {
  const rows = new Map()
  for (const row of [...(report?.screen_universe || []), ...(report?.portfolio_coverage || []), ...(report?.research || [])]) {
    if (!row?.ticker || row.is_etf || row.asset_type === 'etf') continue
    rows.set(row.ticker, { ...rows.get(row.ticker), ...row })
  }
  return [...rows.values()].filter((row) => finite(row.score) && row.sector).map((row) => ({
    ...row,
    discovery: discovery?.companies?.[row.ticker] || null,
    inside: inside?.by_ticker?.[row.ticker] || null,
    suspect: figuresDisagree(row),
  }))
}

/** "5 insiders bought $1.4M …" as numbers, from the pipeline's own note. */
export function insiderTrades(row) {
  for (const note of row.discovery?.notes || []) {
    const match = note.match(/^(\d+) insiders? (bought|sold) \$([\d.]+)([MBK]?) on the open market, most recently (\d+) day/)
    if (match) return { people: Number(match[1]), side: match[2], amount: `$${match[3]}${match[4]}`, daysAgo: Number(match[5]) }
  }
  return null
}

const CATEGORY_NAMES = {
  valuation: 'valuation', profitability: 'profitability', financial_health: 'financial health',
  growth: 'growth', capital_allocation: 'use of cash', accounting_quality: 'accounting quality',
}

export const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`

const joinWords = (words) => (words.length < 3 ? words.join(' and ') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`)

/** Which parts of the score did the moving, largest first. */
export function explainChange(row) {
  const change = row.discovery?.change
  if (!change || !change.score) return null
  const up = change.score > 0
  const parts = Object.entries(change.categories)
    .filter(([, points]) => (points > 0) === up)
    .sort((left, right) => Math.abs(right[1]) - Math.abs(left[1]))
    .filter(([, points], index) => index < 1 || (index < 2 && Math.abs(points) >= 3))
  if (!parts.length) return 'Price behavior and score adjustments moved it. The business categories did not.'
  const sentence = parts.map(([key, points]) => `${CATEGORY_NAMES[key]} ${up ? 'rose' : 'fell'} ${plural(Math.round(Math.abs(points)), 'point')}`)
  return `Mostly because ${joinWords(sentence)}.`
}

const text = (key) => (row) => metricText(row, key)
const pct = { fcf: text('fcfYield'), growth: text('revenueGrowth'), implied: text('impliedGrowth'), short: text('shortInterest'), buyback: text('buyback') }

function daysBetween(from, to) {
  const days = (new Date(to) - new Date(from)) / 86400000
  return Number.isFinite(days) ? days : Infinity
}

export function disclosedBuyers(row) {
  const insiders = insiderTrades(row)
  return [
    insiders?.side === 'bought' && plural(insiders.people, 'insider'),
    row.inside?.members_buying > 0 && plural(row.inside.members_buying, 'member of Congress', 'members of Congress'),
    row.inside?.managers_added > 0 && plural(row.inside.managers_added, 'fund manager'),
  ].filter(Boolean)
}

/**
 * The automatic finds. Each is a plain rule, the sentence that says why a company matched, and
 * the reason the pattern can mislead. `warning` finds are things to be careful of. The
 * pipeline runs these same rules (scripts/run-finds.mjs) to measure what matches did next, so
 * rerun pipeline/backfill_find_store.py after changing one.
 */
export const FINDS = [
  {
    id: 'insiders', title: 'Insiders are buying',
    lead: 'Executives or directors bought their own stock on the open market.',
    catch: 'Studies disagree on whether following insiders still pays. Read it as a reason to look.',
    test: (row) => insiderTrades(row)?.side === 'bought' && row.score >= 50,
    why: (row) => { const trade = insiderTrades(row); return `${plural(trade.people, 'insider')} bought ${trade.amount}, latest ${plural(trade.daysAgo, 'day')} ago` },
    rank: (row) => insiderTrades(row).people * 100 + row.score,
  },
  {
    id: 'overlap', title: 'More than one kind of insider',
    lead: 'At least two of company insiders, Congress, and tracked fund managers disclosed buying.',
    catch: 'Congress has up to 45 days to disclose, and managers report quarterly, so these can be old trades.',
    test: (row) => disclosedBuyers(row).length >= 2,
    why: (row) => `Bought by ${joinWords(disclosedBuyers(row))}`,
    rank: (row) => disclosedBuyers(row).length * 1000 + row.score,
  },
  {
    id: 'climbing', title: 'Scores on the way up',
    lead: 'The research score rose by 5 points or more in about four weeks.',
    catch: 'A falling price makes a stock look cheaper, which can lift the score all by itself.',
    test: (row) => row.discovery?.change?.score >= 5,
    why: (row) => `Up ${plain(1)(row.discovery.change.score)} to ${plain(0)(row.score)}. ${explainChange(row)}`,
    rank: (row) => row.discovery.change.score,
  },
  {
    id: 'low-bar', title: 'Low expectations',
    lead: 'The price assumes cash flow barely grows, yet sales are growing at least 8%.',
    catch: 'Low expectations are often right. Look for what could shrink the business.',
    test: (row) => { const implied = metricValue(row, 'impliedGrowth'); return implied != null && implied <= 1 && metricValue(row, 'revenueGrowth') >= 8 && row.score >= 60 },
    why: (row) => `Price assumes ${pct.implied(row)} growth a year, sales grew ${pct.growth(row)}`,
    rank: (row) => row.score,
  },
  {
    id: 'quiet', title: 'Good numbers, few watching',
    lead: 'A score of 65 or more with six or fewer analysts covering it.',
    catch: 'Thinly followed stocks can be harder to sell and slower to report bad news.',
    test: (row) => row.score >= 65 && row.analyst_count > 0 && row.analyst_count <= 6,
    why: (row) => `Scores ${plain(0)(row.score)} with ${plural(row.analyst_count, 'analyst')} covering it`,
    rank: (row) => row.score,
  },
  {
    id: 'asleep', title: 'Profit jumped, price did not',
    lead: 'Latest quarterly profit was far above its own usual pattern, but the stock is flat or down over 60 days.',
    catch: 'One-time gains count as profit too. Check what caused the jump.',
    test: (row) => { const surprise = row.standardized_unexpected_earnings; return surprise?.sue >= 2 && daysBetween(surprise.release_date || surprise.filed, row.asOf) <= 100 && metricValue(row, 'return60') <= 3 && row.score >= 55 },
    why: (row) => `Profit beat its own trend by ${plain(1)(row.standardized_unexpected_earnings.sue)} times the usual swing, stock ${metricText(row, 'return60')} in 60 days`,
    rank: (row) => Math.min(row.standardized_unexpected_earnings.sue, 8) * 5 + row.score,
  },
  {
    id: 'turning', title: 'Turning a corner',
    lead: 'Margins are widening and sales are growing, but the stock is still 25% or more below its high.',
    catch: 'Some of these never get back to the old high.',
    test: (row) => metricValue(row, 'marginTrend') >= 3 && metricValue(row, 'revenueGrowth') > 3 && metricValue(row, 'fromHigh') <= -25 && row.score >= 55,
    why: (row) => `Operating margin ${metricText(row, 'marginTrend')}, sales +${pct.growth(row)}, ${plain(0)(Math.abs(metricValue(row, 'fromHigh')))}% below its high`,
    rank: (row) => row.score,
  },
  {
    id: 'cannibals', title: 'Shrinking share counts',
    lead: 'The company bought back at least 5% of its own market value, paid for with real cash flow.',
    catch: 'Buybacks made with borrowed money, or at high prices, can hurt owners.',
    test: (row) => metricValue(row, 'buyback') >= 5 && metricValue(row, 'fcfYield') >= 5 && row.score >= 55,
    why: (row) => `Bought back ${pct.buyback(row)} of itself, with a cash flow yield of ${pct.fcf(row)}`,
    rank: (row) => metricValue(row, 'buyback'),
  },
  {
    id: 'shorted', title: 'Bet against, but sturdy',
    lead: 'At least 10% of shares are sold short, though financial health scores 70 or more.',
    catch: 'Short sellers often know something. Find their argument before you disagree.',
    test: (row) => metricValue(row, 'shortInterest') >= 10 && metricValue(row, 'health') >= 70 && row.score >= 58,
    why: (row) => `${pct.short(row)} of shares sold short, financial health ${plain(0)(metricValue(row, 'health'))}`,
    rank: (row) => row.score,
  },
  {
    id: 'street', title: 'Wall Street is not convinced',
    lead: 'The score is 70 or more, but the average analyst target is at or below today’s price.',
    catch: 'Analysts may be slow, or they may see something the score cannot.',
    test: (row) => row.score >= 70 && row.analyst_count >= 3 && metricValue(row, 'targetUpside') != null && metricValue(row, 'targetUpside') <= 0,
    why: (row) => `Scores ${plain(0)(row.score)}, analyst target ${metricText(row, 'targetUpside')} from here`,
    rank: (row) => row.score,
  },
  {
    id: 'slipping', title: 'Scores on the way down', warning: true,
    lead: 'The research score fell by 5 points or more in about four weeks.',
    catch: 'A rising price makes a stock look more expensive, which can cut the score with no bad news.',
    test: (row) => row.discovery?.change?.score <= -5,
    why: (row) => `Down ${plain(1)(Math.abs(row.discovery.change.score))} to ${plain(0)(row.score)}. ${explainChange(row)}`,
    rank: (row) => -row.discovery.change.score,
  },
  {
    id: 'thin-ice', title: 'Rallies on thin ice', warning: true,
    lead: 'Up 25% or more in 60 days while burning cash or scoring in the bankruptcy danger zone.',
    catch: 'Rallies like this can run a long time before they break.',
    test: (row) => metricValue(row, 'return60') >= 25 && ((metricValue(row, 'altman') != null && metricValue(row, 'altman') < 1.1) || (metricValue(row, 'fcfYield') != null && metricValue(row, 'fcfYield') < -2)),
    why: (row) => `${metricText(row, 'return60')} in 60 days, ${metricValue(row, 'fcfYield') < -2 ? `cash flow yield ${metricText(row, 'fcfYield')}` : `Altman Z ${metricText(row, 'altman')}`}`,
    rank: (row) => metricValue(row, 'return60'),
  },
  {
    id: 'perfection', title: 'Priced for perfection', warning: true,
    lead: 'The price assumes cash flow grows 8% or more a year forever, and sales are growing slower than that.',
    catch: 'Cash flow in a heavy investment year looks low, which inflates what the price assumes.',
    test: (row) => metricValue(row, 'impliedGrowth') >= 8 && metricValue(row, 'revenueGrowth') != null && metricValue(row, 'revenueGrowth') < 8,
    why: (row) => `Price assumes ${pct.implied(row)} a year, sales ${metricValue(row, 'revenueGrowth') < 0 ? `shrank ${plain(1)(Math.abs(metricValue(row, 'revenueGrowth')))}%` : `grew ${pct.growth(row)}`}`,
    rank: (row) => metricValue(row, 'impliedGrowth') - metricValue(row, 'revenueGrowth'),
  },
]

/** Every find with its matches, strongest first. Rows whose figures contradict are left out. */
export function runFinds(companies, asOf) {
  const rows = companies.filter((row) => !row.suspect).map((row) => ({ ...row, asOf }))
  return FINDS.map((find) => ({
    ...find,
    matches: rows.filter((row) => find.test(row)).sort((left, right) => find.rank(right) - find.rank(left))
      .map((row) => ({ row, why: find.why(row) })),
  }))
}

/** Ticker to the finds it appears in. */
export function findsByTicker(finds) {
  const index = new Map()
  for (const find of finds) {
    for (const match of find.matches) {
      if (!index.has(match.row.ticker)) index.set(match.row.ticker, [])
      index.get(match.row.ticker).push({ id: find.id, title: find.title, why: match.why, catch: find.catch, warning: Boolean(find.warning) })
    }
  }
  return index
}

/**
 * One company to look at each day: the shortlist is whatever appears in the most finds with no
 * warnings, and the date walks through it, so it changes daily without anyone picking.
 */
export function companyOfTheDay(finds, date) {
  const entries = [...findsByTicker(finds)].filter(([, list]) => list.length >= 2 && !list.some((item) => item.warning))
    .sort((left, right) => right[1].length - left[1].length || left[0].localeCompare(right[0])).slice(0, 30)
  if (!entries.length) return null
  const day = Math.floor(new Date(`${String(date).slice(0, 10)}T12:00:00Z`).getTime() / 86400000)
  const [ticker, reasons] = entries[((day % entries.length) + entries.length) % entries.length]
  const row = finds.flatMap((find) => find.matches).find((match) => match.row.ticker === ticker).row
  return { row, reasons }
}

/** Share of peers this company beats on one measure, 0 to 100, or null with under 8 peers. */
export function sectorStanding(row, companies, key) {
  const metric = METRICS[key]
  const own = metricValue(row, key)
  if (own == null || !metric.better) return null
  const peers = companies.filter((peer) => peer.sector === row.sector && peer.ticker !== row.ticker)
    .map((peer) => metricValue(peer, key)).filter((value) => value != null).sort((left, right) => left - right)
  if (peers.length < 8) return null
  const below = peers.filter((value) => value < own).length
  const same = peers.filter((value) => value === own).length
  const share = ((below + same / 2) / peers.length) * 100
  const middle = peers.length / 2
  const median = peers.length % 2 ? peers[Math.floor(middle)] : (peers[middle - 1] + peers[middle]) / 2
  return { key, value: own, median, beats: metric.better === 'high' ? share : 100 - share, peers: peers.length }
}

/* --- screens a reader builds ------------------------------------------------- */

const OPERATORS = { min: (value, limit) => value >= limit, max: (value, limit) => value <= limit }

export function applyRules(companies, { rules = [], sector = '' } = {}) {
  const active = rules.filter((rule) => METRICS[rule.metric] && OPERATORS[rule.op] && finite(rule.value))
  // A rule can only be judged on figures that agree with each other.
  return companies.filter((row) => (!sector || row.sector === sector) && !(active.length && row.suspect) && active.every((rule) => {
    const value = metricValue(row, rule.metric)
    return value != null && OPERATORS[rule.op](value, rule.value)
  }))
}

export const encodeRules = (rules) => rules.filter((rule) => finite(rule.value))
  .map((rule) => `${rule.metric}.${rule.op}.${rule.value}`).join('~')

export function decodeRules(code) {
  return String(code || '').split('~').map((part) => {
    const [metric, op, ...rest] = part.split('.')
    const value = rest.length && rest.join('.') !== '' ? Number(rest.join('.')) : NaN
    return Object.hasOwn(METRICS, metric) && Object.hasOwn(OPERATORS, op || '') && finite(value) ? { metric, op, value } : null
  }).filter(Boolean).slice(0, 8)
}

const rules = (code) => decodeRules(code)
export const STARTER_SCREENS = [
  { name: 'Cheap and healthy', rules: rules('valuation.min.75~health.min.75~fcfYield.min.5') },
  { name: 'Steady compounders', rules: rules('roic.min.15~revenueGrowth.min.8~volatility.max.35') },
  { name: 'Paid to wait', rules: rules('dividend.min.3~health.min.60~fcfYield.min.4') },
  { name: 'Beaten-down quality', rules: rules('fromHigh.max.-30~profitability.min.65~score.min.60') },
  { name: 'Small and growing', rules: rules('marketCap.max.10~revenueGrowth.min.15~score.min.55') },
]

export const MAP_PRESETS = [
  { name: 'Cheap and good', x: 'valuation', y: 'profitability' },
  { name: 'Expectations vs reality', x: 'impliedGrowth', y: 'revenueGrowth' },
  { name: 'Score vs the market', x: 'score', y: 'return60' },
  { name: 'Risk and return', x: 'volatility', y: 'return252' },
]

/* --- the case for and against ------------------------------------------------- */

const CASE_METRICS = ['fcfYield', 'evToEbitda', 'forwardPe', 'revenueGrowth', 'roic', 'operatingMargin', 'marginTrend', 'netDebt', 'altman', 'buyback', 'return252', 'volatility']
const SAY = {
  fcfYield: 'free cash flow yield', evToEbitda: 'EV / EBITDA', forwardPe: 'forward P/E', revenueGrowth: 'revenue growth',
  roic: 'return on invested capital', operatingMargin: 'operating margin', marginTrend: 'margin change', netDebt: 'net debt to EBITDA',
  altman: 'Altman Z', buyback: 'net buyback yield', return252: '1-year return', volatility: 'volatility',
}

/** Where a company stands out from its sector, both ways, in sentences. */
export function buildCase(row, companies, limit = 4) {
  const standings = CASE_METRICS.map((key) => sectorStanding(row, companies, key)).filter(Boolean)
  const line = (standing, good) => {
    const { format, better } = METRICS[standing.key]
    const share = Math.round(good ? standing.beats : 100 - standing.beats)
    return `${good === (better === 'high') ? 'Higher' : 'Lower'} ${SAY[standing.key]} than ${Math.min(share, 99)}% of its sector: ${format(standing.value)} against a middle value of ${format(standing.median)}.`
  }
  return {
    for: standings.filter((item) => item.beats >= 70).sort((a, b) => b.beats - a.beats).slice(0, limit).map((item) => line(item, true)),
    against: standings.filter((item) => item.beats <= 30).sort((a, b) => a.beats - b.beats).slice(0, limit).map((item) => line(item, false)),
  }
}

/** Questions this company's own numbers raise, for the reader to answer before buying. */
export function openQuestions(row) {
  const questions = []
  const ask = (when, question) => { if (when) questions.push(question) }
  const implied = metricValue(row, 'impliedGrowth')
  const growth = metricValue(row, 'revenueGrowth')
  ask(row.suspect, 'The published ratios contradict each other. What do the company’s own filings say its cash flow and sales are?')
  ask(implied != null && implied >= 5, `The price assumes about ${pct.implied(row)} growth a year for good. What would keep that going?`)
  ask(implied != null && implied <= 1 && growth > 3, 'The price assumes almost no growth. What does the market think is going to shrink?')
  ask(metricValue(row, 'shortInterest') >= 8, `${pct.short(row)} of shares are sold short. What is the short sellers’ argument?`)
  ask(insiderTrades(row)?.side === 'sold', 'Insiders have been selling on the open market. Was it a planned sale or a choice?')
  ask(growth != null && growth < 0, `Sales shrank ${plain(1)(Math.abs(growth || 0))}%. Is that a cycle or a trend?`)
  ask(metricValue(row, 'netDebt') > 4, `Net debt is ${metricText(row, 'netDebt')} a year of EBITDA. When does it come due, and at what rate?`)
  ask(metricValue(row, 'fcfYield') < 0, 'It spends more cash than it brings in. How long can it fund itself?')
  ask(metricValue(row, 'fromHigh') <= -30, `It is ${plain(0)(Math.abs(metricValue(row, 'fromHigh') || 0))}% below its high. What changed, and is it fixed?`)
  ask(row.discovery?.change?.score <= -5, 'The score has dropped in the last month. Does your reason to own it still hold?')
  ask(true, 'What would have to happen for you to sell it?')
  return questions.slice(0, 5)
}

/* --- side by side -------------------------------------------------------------- */

/** Who leads on one measure. Rows with contradicting figures never win, and a tie marks nobody. */
export function bestTickers(rows, key) {
  const { better } = METRICS[key]
  const values = rows.filter((row) => !row.suspect).map((row) => [row.ticker, metricValue(row, key)]).filter(([, value]) => value != null)
  if (!better || values.length < 2) return new Set()
  const top = Math[better === 'high' ? 'max' : 'min'](...values.map(([, value]) => value))
  const winners = values.filter(([, value]) => value === top).map(([ticker]) => ticker)
  return new Set(winners.length === values.length ? [] : winners)
}

/** Weekly prices restated as $100 invested in the first week every compared company has. */
export function indexedPrices(row, rows) {
  const all = rows.map((item) => item.discovery?.prices).filter(Boolean)
  const own = row.discovery?.prices
  if (!own || !all.length) return []
  const start = own.findIndex((_, week) => all.every((prices) => prices[week] > 0))
  if (start < 0) return []
  return own.map((price, week) => (week < start || price == null ? null : (price / own[start]) * 100))
}
