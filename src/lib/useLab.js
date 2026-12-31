import { useMemo } from 'react'
import { prepare, withFilings, withStops } from './strategyLab.js'
import { joinFilings, joinPrices, joinStops } from './strategyLabEarly.js'
import { useData } from './useData'

/** One of the newer files and its early years. ``ready`` once both have loaded or failed. */
function usePair(name, wanted) {
  const newer = useData(wanted ? `${name}.json` : null)
  const early = useData(wanted ? name.replace('strategy-lab', 'strategy-lab-early') + '.json' : null)
  const settled = (file) => Boolean(file.data?.tickers || file.error)
  return { data: newer.data?.tickers ? newer.data : null, early: early.data?.tickers ? early.data : null,
    error: newer.error, loading: newer.loading, ready: wanted && settled(newer) && settled(early) }
}

/**
 * The Strategy lab's price history from 2005 to now, with the daily lows and filing figures added
 * once they are ``needed``. If the early years fail to load, the newer ones still work alone.
 */
export function useLab({ wanted = true, stops: needStops, filings: needFilings }) {
  const prices = usePair('strategy-lab', wanted)
  const data = useMemo(() => prices.ready && prices.data ? joinPrices(prices.data, prices.early) : null, [prices.ready, prices.data, prices.early])
  const stops = usePair('strategy-lab-stops', Boolean(needStops && data))
  const filed = usePair('strategy-lab-filings', Boolean(needFilings && data))
  const panel = useMemo(() => data ? prepare(data) : null, [data])
  const withFiled = useMemo(() => panel && filed.ready && filed.data ? withFilings(panel, joinFilings(filed.data, filed.early, data)) : panel,
    [panel, data, filed.ready, filed.data, filed.early])
  const lab = useMemo(() => withFiled && stops.ready && stops.data ? withStops(withFiled, joinStops(stops.data, stops.early, data)) : withFiled,
    [withFiled, data, stops.ready, stops.data, stops.early])
  return { data, lab, error: prices.error, loading: !data && !prices.error,
    stopsReady: stops.ready, stopsFailed: Boolean(stops.error), filingsReady: filed.ready }
}
