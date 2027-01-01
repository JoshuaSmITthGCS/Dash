import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { usePortfolioQuotes } from './usePortfolioQuotes.js'

const user = { uid: 'u1', getIdToken: async () => 'token' }
vi.mock('./FirebaseAuthContext', () => ({ useAuth: () => ({ currentUser: user }) }))

const answer = (ok, payload) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok, json: async () => payload })))

describe('usePortfolioQuotes', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.unstubAllGlobals())

  it('separates a ticker nothing trades under from one that failed this time', async () => {
    answer(true, {
      quotes: { AAPL: { price: 190 } }, updated: 1, requested: 3, fetchedAt: '2027-01-01T01:00:00Z',
      failed: [{ symbol: 'ZC', error: 'no such symbol', notFound: true }, { symbol: 'VGT', error: 'quote provider returned 429' }],
    })
    const { result } = renderHook(() => usePortfolioQuotes(['AAPL', 'ZC', 'VGT']))
    await waitFor(() => expect(result.current.notFound).toEqual(['ZC']))
    expect(result.current.message).toBe('Updated 1 of 3 positions. No trades found for ZC. Check the ticker. VGT could not be refreshed.')
  })

  it('still names the bad ticker when it is the only holding', async () => {
    answer(false, { error: 'No prices.', failed: [{ symbol: 'ZC', notFound: true }] })
    const { result } = renderHook(() => usePortfolioQuotes(['ZC']))
    await waitFor(() => expect(result.current.error).toBe('No prices.'))
    expect(result.current.notFound).toEqual(['ZC'])
  })
})
