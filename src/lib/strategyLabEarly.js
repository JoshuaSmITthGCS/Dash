// Puts the years before August 2016 in front of the Strategy lab's published files. The early files
// are built once (see pipeline/build_strategy_lab_early.py) and cover 2005 to October 2017, so the
// two sets overlap by 15 months. Everything here works on the packed files, before ``prepare``.

const at = (packed, index) => packed && index >= packed[0] ? packed[1][index - packed[0]] ?? null : null

const pack = (values) => {
  const start = values.findIndex((value) => value != null)
  if (start < 0) return null
  let end = values.length
  while (values[end - 1] == null) end -= 1
  return [start, values.slice(start, end)]
}

const shift = (packed, by) => packed && [packed[0] + by, packed[1]]
const PLAIN = ['next', 'low', 'high', 'vol']

/** Do the two files meet where the early one says they do? */
const meets = (data, early) => early?.months?.[early.joins_at] === data?.months?.[0]

/**
 * The newer file wins wherever it has a price. The early prices are moved to its scale at the first
 * month both know, because each set is adjusted for the dividends and splits up to its own end.
 */
function joinCompany(item, old, by, length, ranksTo) {
  const output = { ...item }
  for (const key of ['close', ...PLAIN, 'traded', 'size', 'score']) if (item?.[key]) output[key] = shift(item[key], by)
  if (!old) return output
  const first = item?.close ? item.close[0] + by : length
  const scale = item?.close ? at(output.close, first) / at(old.close, first) : 1
  if (item?.close && !(scale > 0 && Number.isFinite(scale))) return output
  const column = (key, factor = 1) => pack(Array.from({ length }, (_, i) => {
    const value = i < first ? at(old[key], i) : at(output[key], i)
    return i < first && value != null ? value * factor : value
  }))
  const joined = { ...old, ...output, close: column('close', scale) }
  for (const key of PLAIN) joined[key] = column(key)
  joined.traded = pack(Array.from({ length }, (_, i) => i <= ranksTo ? at(old.traded, i) : at(output.traded, i)))
  return joined
}

export function joinPrices(data, early) {
  if (!meets(data, early)) return data
  const by = early.joins_at
  const length = data.months.length + by
  const front = (before, after) => [...before.slice(0, by), ...after]
  const tickers = Object.fromEntries([...new Set([...Object.keys(data.tickers), ...Object.keys(early.tickers)])].sort()
    .map((ticker) => [ticker, joinCompany(data.tickers[ticker], early.tickers[ticker], by, length, early.ranks_to)]))
  const market = Object.fromEntries(Object.entries(data.market)
    .map(([key, values]) => [key, Array.isArray(values) ? front(early.market[key], values) : values]))
  const scale = data.market.close[0] / early.market.close[by]
  market.close = front(early.market.close.map((value) => value * scale), data.market.close)
  return {
    ...data, tickers, market, joined_at: by, newer: new Set(Object.keys(data.tickers)),
    months: front(early.months, data.months), trade_days: front(early.trade_days, data.trade_days),
    pool_from: early.pool_from, facts_from: early.facts_from,
    // Company sizes and yields before this rest on prices that leave out dividends paid since.
    value_from: data.pool_from + by,
    score_from: data.score_from == null ? data.score_from : data.score_from + by,
  }
}

/** The filing figures. A company's early ones are used up to where the newer file starts. */
export function joinFilings(filed, early, data) {
  if (!filed || !early || data.joined_at === undefined) return filed
  const by = data.joined_at
  const length = data.months.length
  const tickers = {}
  for (const ticker of new Set([...Object.keys(filed.tickers), ...Object.keys(early.tickers)])) {
    const item = filed.tickers[ticker] ?? {}
    const old = early.tickers[ticker] ?? {}
    tickers[ticker] = Object.fromEntries([...new Set([...Object.keys(item), ...Object.keys(old)])]
      .map((key) => [key, pack(Array.from({ length }, (_, i) => at(i < by ? old[key] : shift(item[key], by), i)))])
      .filter(([, packed]) => packed))
  }
  return { ...filed, months: length, tickers }
}

/** The daily lows after each purchase date, keyed by month. */
export function joinStops(stops, early, data) {
  if (!stops || !early || data.joined_at === undefined) return stops
  const by = data.joined_at
  const tickers = {}
  for (const ticker of new Set([...Object.keys(stops.tickers), ...Object.keys(early.tickers)])) {
    const item = stops.tickers[ticker]
    // A company priced only at month-ends in the newer file has to be checked at month-end
    // throughout: with some daily lows on file, the engine takes a month without any as "never fell".
    if (!item && data.newer.has(ticker)) continue
    const old = Object.entries(early.tickers[ticker] ?? {}).filter(([month]) => !item || Number(month) < by)
    tickers[ticker] = Object.fromEntries([...old, ...Object.entries(item ?? {}).map(([month, lows]) => [Number(month) + by, lows])])
  }
  return { ...stops, months: data.months.length, tickers }
}
