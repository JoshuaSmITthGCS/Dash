import { useEffect, useState } from 'react'
import { useAuth } from './FirebaseAuthContext'
import { DEMO_REFRESH_MESSAGE } from './demo/demoAccount.js'

// Tickers the quote provider says do not exist, as opposed to ones it failed to answer for.
const notFoundSymbols = (failed) => (Array.isArray(failed) ? failed : [])
  .filter((item) => item?.notFound).map((item) => item.symbol)

function refreshMessage(payload) {
  if (!payload.failed?.length) return `Updated ${payload.updated} portfolio price${payload.updated === 1 ? '' : 's'}.`
  const missing = notFoundSymbols(payload.failed)
  const other = payload.failed.map((item) => item.symbol).filter((symbol) => !missing.includes(symbol))
  return [
    `Updated ${payload.updated} of ${payload.requested} positions.`,
    missing.length ? `No trades found for ${missing.join(', ')}. Check the ticker.` : null,
    other.length ? `${other.join(', ')} could not be refreshed.` : null,
  ].filter(Boolean).join(' ')
}

const storageKey = (userId) => `valuesignal.portfolioQuotes.${userId}`

function readCachedQuotes(userId) {
  if (!userId) return { quotes: {}, fetchedAt: null }
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey(userId)) || '{}')
    return {
      quotes: parsed.quotes && typeof parsed.quotes === 'object' ? parsed.quotes : {},
      fetchedAt: parsed.fetchedAt || null,
    }
  } catch {
    return { quotes: {}, fetchedAt: null }
  }
}

export function usePortfolioQuotes(symbols) {
  const { currentUser } = useAuth()
  const [state, setState] = useState(() => ({
    ...readCachedQuotes(currentUser?.uid),
    notFound: [],
    refreshing: false,
    message: '',
    error: '',
  }))

  useEffect(() => {
    setState({
      ...readCachedQuotes(currentUser?.uid),
      notFound: [],
      refreshing: false,
      message: '',
      error: '',
    })
  }, [currentUser?.uid])

  const requestRefresh = async () => {
    if (!currentUser || state.refreshing) return
    if (currentUser.isDemo) { setState((current) => ({ ...current, message: DEMO_REFRESH_MESSAGE })); return }
    const requested = [...new Set(symbols
      .map((symbol) => String(symbol || '').trim().toUpperCase())
      .filter(Boolean))]
    if (!requested.length) {
      setState((current) => ({ ...current, error: 'Add a position before refreshing prices.' }))
      return
    }

    setState((current) => ({ ...current, refreshing: true, message: '', error: '' }))
    try {
      const idToken = await currentUser.getIdToken()
      const response = await fetch('/.netlify/functions/portfolio-prices', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ symbols: requested }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) {
        // A portfolio whose only holding is mistyped gets no quotes at all, so the bad ticker
        // has to be read off the error reply too.
        const missing = notFoundSymbols(payload.failed)
        if (missing.length) setState((current) => ({ ...current, notFound: missing }))
        throw new Error(payload.error || 'Portfolio prices could not be refreshed.')
      }

      const next = {
        quotes: payload.quotes || {},
        fetchedAt: payload.fetchedAt,
        refreshing: false,
        notFound: notFoundSymbols(payload.failed),
        message: refreshMessage(payload),
        error: '',
      }
      setState(next)
      try {
        localStorage.setItem(storageKey(currentUser.uid), JSON.stringify({
          quotes: next.quotes,
          fetchedAt: next.fetchedAt,
        }))
      } catch {
        // The in-memory quotes still work when browser storage is unavailable.
      }
    } catch (error) {
      setState((current) => ({
        ...current,
        refreshing: false,
        message: '',
        error: error.message,
      }))
    }
  }

  const tickerKey = [...new Set(symbols.map((symbol) => String(symbol || '').trim().toUpperCase()).filter(Boolean))]
    .sort().join(',')

  // The production scheduler records five-minute cloud snapshots whether or not a browser
  // is open. This one immediate request keeps the visible holding cards current on arrival;
  // manual refresh remains available without creating a second browser-owned timer.
  useEffect(() => {
    if (!currentUser || currentUser.isDemo || !tickerKey) return undefined
    requestRefresh()
    return undefined
    // Ticker membership is the refresh boundary. requestRefresh itself changes identity as
    // request state changes and intentionally must not restart this effect.
  }, [currentUser, tickerKey])

  return { ...state, requestRefresh }
}
