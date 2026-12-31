/**
 * The daily paper's own furniture: which section and page each screen is, the edition line, and
 * the sentences on the front page. Every sentence is filled from published figures; a figure that
 * is missing drops its sentence.
 */
import { LIVE_TRACKING_START } from './liveTrackingAvailability.js'
import { isTie, points } from './marketComparison.js'

export const SECTIONS = { A: 'Front page', B: 'Your money', C: 'Research', D: 'Markets', E: 'Reference' }

const LISTED = {
  A: [['/', 'Front page']],
  B: [
    ['/portfolio', 'Portfolio'], ['/portfolio/performance', 'Performance'], ['/portfolio/data-overview', 'Data overview'],
    ['/portfolio/diversification', 'Diversification'], ['/portfolio/insights', 'Portfolio figures'], ['/finances', 'Financial stats'],
    ['/planning', 'Planning'], ['/watchlist', 'Watchlist'], ['/alerts', 'Alerts'],
  ],
  C: [
    ['/research', 'Company research'], ['/search', 'Stock search'], ['/discover', 'Discover'], ['/compare', 'Compare companies'], ['/lab', 'Strategy lab'], ['/screens/monthly', 'Monthly buys'], ['/screens/swing', 'Swing signals'],
    ['/screens/pre-breakout', 'Pre-breakout'], ['/screens/catalyst', 'Earnings catalyst'], ['/screens/fast-growth', 'Fast growth'],
    ['/screens/options', 'Options'], ['/screens/momentum', 'Momentum'], ['/screens/quality-value', 'Quality at valuation lows'],
    ['/screens/earnings', 'Earnings timeliness'], ['/screens/matrix', 'Structural versus tactical'], ['/screens/themes', 'Theme exposure'],
    ['/screens/shadow', 'Shadow portfolios'], ['/screens/backtests', 'Backtest comparison'], ['/screens/validation', 'Live validation'],
  ],
  D: [
    ['/markets', 'Markets'], ['/news', 'News'], ['/screens/early-session', 'Early session'], ['/screens/politics', 'Political trades'],
    ['/screens/institutional', 'Institutional activity'], ['/screens/inside-information', 'Congress and big funds'],
  ],
  E: [['/methodology', 'Methodology'], ['/glossary', 'Glossary'], ['/settings', 'Settings']],
}

export const PAGES = Object.entries(LISTED).flatMap(([section, pages]) => pages.map(([path, title], index) => ({
  path, title, section, number: `${section}${index + 1}`,
})))

/** The page a route is printed on: an exact match, or the listed page it sits under. */
export function pageFor(pathname) {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  return PAGES.filter((page) => page.path === path || (page.path !== '/' && path.startsWith(`${page.path}/`)))
    .sort((a, b) => b.path.length - a.path.length)[0] || null
}

export function neighbors(page) {
  const index = PAGES.indexOf(page)
  return index < 0 ? {} : { previous: PAGES[index - 1], next: PAGES[index + 1] }
}

export function editionName(now = new Date()) {
  const hour = now.getHours()
  if ([0, 6].includes(now.getDay())) return 'Weekend edition'
  if (hour < 5 || hour >= 22) return 'Late edition'
  if (hour < 12) return 'Morning edition'
  return hour < 17 ? 'Afternoon edition' : 'Evening edition'
}

/** Issues count days since live tracking began, which is issue one. */
export function issueNumber(now = new Date()) {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.max(1, Math.round((today - Date.parse(`${LIVE_TRACKING_START}T00:00:00Z`)) / 86400000) + 1)
}

// Company names carry legal endings that no headline would print, and the feed cuts them at 31
// characters, which can leave half a word at the end.
export const shortName = (name) => {
  const full = String(name || '').trim()
  const short = full.replace(/,\s*I$/, '').replace(/,?\s+(incorporated|inc|corporation|corp|company|co|ltd|limited|plc|holdings?|group|n\.?v|s\.?a)\.?$/i, '').trim()
  if (full.length >= 31 && short === full) return full.replace(/\s+\S*$/, '')
  // "The Cigna Group" is Cigna once its ending is gone; "The Travelers Companies" keeps its article.
  return short === full ? short : short.replace(/^The (?=\S+$)/, '')
}

const pct = (value) => `${Math.abs(value).toFixed(2)}%`
const moved = (value) => Math.abs(value) < 0.005 ? 'was unchanged' : `${value > 0 ? 'rose' : 'fell'} ${pct(value)}`

/** The sentence that sets the portfolio's day beside the index's. */
export function dayAgainstMarket(yours, market) {
  if (!Number.isFinite(yours) || !Number.isFinite(market)) return null
  const gap = yours - market
  return `The S&P 500 ${moved(market)}, ${isTie(gap) ? 'so you kept level with it' : gap > 0 ? `so you beat it by ${points(gap)}` : `so you trailed it by ${points(gap)}`}.`
}

/**
 * The front page story, as paragraphs with the page each one continues on.
 * `moves` is best day first; `sectors` and `movers` are the day's rankings, strongest first.
 */
export function frontStory({ moves = [], money, breadth, crowd, sectors = [], movers = [], leaders = [], versus }) {
  const story = []
  const best = moves[0]
  const worst = moves.at(-1)
  if (best && worst && best !== worst) {
    const cost = moves.filter((row) => Number.isFinite(row.dollars)).sort((a, b) => a.dollars - b.dollars)
    const drag = cost[0]
    const lift = cost.at(-1)
    story.push({ to: '/portfolio', text: [
      best.pct < 0 ? `Every one of your holdings fell. ${best.name} held up best, down ${pct(best.pct)}, and ${worst.name} fell the most, down ${pct(worst.pct)}.`
        : worst.pct > 0 ? `Every one of your holdings rose. ${best.name} led with a gain of ${pct(best.pct)}, and ${worst.name} added the least, up ${pct(worst.pct)}.`
          : `${best.name} had the best day of your holdings and ${worst.name} the worst. ${best.name} ${moved(best.pct)}, and ${worst.name} ${moved(worst.pct)}.`,
      drag?.dollars < 0 && `In dollars, ${drag.name} cost you the most, ${money(-drag.dollars)}.`,
      lift?.dollars > 0 && `${drag?.dollars < 0 ? '' : 'In dollars, '}${lift.name} added the most, ${money(lift.dollars)}.`,
    ].filter(Boolean).join(' ') })
  }
  const year = versus?.periods.find((row) => row.key === 'YTD')
  const month = versus?.periods.find((row) => row.key === '1M')
  if (year) {
    story.push({ to: '/portfolio/performance', text: [
      `So far this year, what you own today is ${year.you >= 0 ? 'up' : 'down'} ${pct(year.you)} and the S&P 500 is ${year.market >= 0 ? 'up' : 'down'} ${pct(year.market)}.`,
      month && (isTie(month.difference) ? 'Over the past month the two are level.' : `Over the past month you are ${month.difference > 0 ? 'ahead' : 'behind'} by ${points(month.difference)}.`),
    ].filter(Boolean).join(' ') })
  }
  if (breadth != null) {
    const top = sectors[0]
    const bottom = sectors.length > 1 ? sectors.at(-1) : null
    story.push({ to: '/markets', text: [
      `${crowd}: ${breadth}% finished higher.`,
      top && bottom && `${top.sector} was the strongest sector, where the average stock ${moved(top.averagePct)}. ${bottom.sector} was the weakest, and its average stock ${moved(bottom.averagePct)}.`,
      movers.length > 1 && `${movers[0].name} made the day’s biggest gain, up ${pct(movers[0].pct)}. ${movers.at(-1).name} fell the furthest, down ${pct(movers.at(-1).pct)}.`,
    ].filter(Boolean).join(' ') })
  }
  if (leaders.length > 2) {
    story.push({ to: '/research', text: `In research, ${leaders[0].name} holds the top score at ${Math.round(leaders[0].score)} out of 100. ${leaders[1].name} and ${leaders[2].name} come next.` })
  }
  return story.map((paragraph) => ({ ...paragraph, page: pageFor(paragraph.to) }))
}

const BRIEF_KINDS = ['crossed_80', 'finished', 'rating', 'flagged']

/** The latest day's changes in the research, taking turns between kinds so no one kind fills the box. */
export function briefsFrom(changes, names, limit = 6) {
  const all = Object.entries(changes?.companies || {}).flatMap(([ticker, company]) => (company.events || [])
    .map((event) => ({ ticker, name: names.get(ticker), score: company.score, event }))).filter((row) => row.name)
  const date = all.reduce((latest, row) => row.event.date > latest ? row.event.date : latest, '')
  const queues = BRIEF_KINDS.map((kind) => all.filter((row) => row.event.date === date && row.event.kind === kind).sort((a, b) => (b.score ?? 0) - (a.score ?? 0)))
  const items = []
  while (items.length < limit && queues.some((queue) => queue.length)) {
    for (const queue of queues) {
      const row = queue.shift()
      if (row && items.length < limit && !items.some((item) => item.ticker === row.ticker)) items.push(row)
    }
  }
  return { date: date || null, items }
}

const LISTINGS = [['SPY', 'S&P 500'], ['QQQ', 'Nasdaq-100'], ['DIA', 'Dow Jones'], ['IWM', 'Russell 2000'], ['VTI', 'All U.S. stocks'], ['VEA', 'Developed markets'], ['VWO', 'Emerging markets']]

const changeSince = (history, date) => {
  let index = history.dates.length - 1
  while (index >= 0 && history.dates[index] > date) index -= 1
  return index < 0 ? null : (history.closes.at(-1) / history.closes[index] - 1) * 100
}

/** Index moves for the day, month and year, from each fund's own closes. */
export function marketListings(histories) {
  return LISTINGS.map(([symbol, name]) => {
    const history = histories?.[symbol]
    if (!(history?.closes?.length > 1)) return null
    const end = history.dates.at(-1)
    const back = (months) => { const date = new Date(`${end}T12:00:00Z`); const day = date.getUTCDate(); date.setUTCMonth(date.getUTCMonth() - months); if (date.getUTCDate() !== day) date.setUTCDate(0); return date.toISOString().slice(0, 10) }
    return { symbol, name, day: (history.closes.at(-1) / history.closes.at(-2) - 1) * 100, month: changeSince(history, back(1)), year: changeSince(history, back(12)), end }
  }).filter(Boolean)
}

/** What $1,000 in the S&P 500 on this date in past years has become. */
export function fromTheArchives(history, years = [1, 2, 3], stake = 1000) {
  if (!(history?.closes?.length > 1)) return []
  const end = history.dates.at(-1)
  return years.map((count) => {
    const date = `${Number(end.slice(0, 4)) - count}${end.slice(4)}`
    if (date < history.dates[0]) return null
    const change = changeSince(history, date)
    return change == null ? null : { year: date.slice(0, 4), value: stake * (1 + change / 100) }
  }).filter(Boolean)
}
