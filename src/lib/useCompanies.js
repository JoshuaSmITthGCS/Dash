import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import modelSettings from '../../pipeline/config/settings.json'
import { useData } from './useData.js'
import { useAuth } from './FirebaseAuthContext.jsx'
import { useFirebasePortfolio } from './useFirebasePortfolio.js'
import { useWatchlist } from './useWatchlist.js'
import { buildCompanies, findsByTicker, runFinds } from './discovery.js'

/** Every covered company with its history, disclosures, and the finds it appears in. */
export function useCompanies() {
  const { data: report, loading: reportLoading } = useData('report.json')
  const { data: discovery, loading: discoveryLoading } = useData('discovery.json')
  const { data: inside } = useData('screens/inside-information.json')
  const companies = useMemo(() => buildCompanies(report, discovery, inside), [report, discovery, inside])
  const finds = useMemo(() => runFinds(companies, discovery?.as_of || report?.generated_at), [companies, discovery, report])
  const found = useMemo(() => findsByTicker(finds), [finds])
  return { companies, finds, found, discovery, loading: reportLoading || discoveryLoading }
}

/** Tickers the reader owns and follows, so their own names stand out wherever they appear. */
export function useMyTickers() {
  const { currentUser } = useAuth()
  const [params] = useSearchParams()
  const { positions } = useFirebasePortfolio()
  const { items } = useWatchlist()
  const preview = import.meta.env.DEV && params.get('portfolioPreview') === '1'
  return useMemo(() => {
    const held = preview ? modelSettings.interface.mobile_preview_positions : currentUser ? positions : []
    return {
      held: new Set(held.map((position) => String(position.ticker).toUpperCase())),
      watched: new Set(items.map((item) => item.ticker)),
    }
  }, [preview, currentUser, positions, items])
}
