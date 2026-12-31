import { beforeEach, describe, expect, it, vi } from 'vitest'

const setDoc = vi.fn().mockResolvedValue()
vi.mock('./firebase', () => ({ db: {} }))
vi.mock('firebase/firestore', () => ({
  collection: (...path) => path.slice(1).join('/'),
  doc: (parent, id) => `${parent}/${id}`,
  onSnapshot: vi.fn(),
  setDoc: (...args) => setDoc(...args),
}))

const { approveOrder, readPairingCode, requestOrder, savePairingCode, signOrder } = await import('./fidelityOrders')
const CODE = 'ABCDE-FGHJK-LMNPQ-RSTUV'

describe('fidelityOrders', () => {
  beforeEach(() => { localStorage.clear(); setDoc.mockClear() })

  it('signs the same way as the bot', async () => {
    // The same vector is asserted in pipeline/tests/test_fidelity_web_orders.py.
    expect(await signOrder(CODE, 'request', 'id', 'buy', 'TRV', 100, 1))
      .toBe('a360f3e0474da78560d4b880825ed5a194b584b69ea882d5ef25662bd0bf530c')
  })

  it('accepts a code typed in any style and rejects a short one', () => {
    expect(savePairingCode('abcde fghjk')).toBe(false)
    expect(savePairingCode(CODE.toLowerCase())).toBe(true)
    expect(readPairingCode()).toBe('ABCDEFGHJKLMNPQRSTUV')
  })

  it('never writes the pairing code to the database', async () => {
    savePairingCode(CODE)
    const id = await requestOrder('me', { side: 'sell', ticker: 'LULU', amount: 33 })
    await approveOrder('me', id, { side: 'sell', ticker: 'LULU', quantity: '0.99', limitPrice: '99.70' })
    expect(setDoc.mock.calls[0][0]).toBe(`portfolios/me/orderRequests/${id}`)
    expect(setDoc.mock.calls[1][1].approval)
      .toBe(await signOrder(CODE, 'approve', id, 'sell', 'LULU', '0.99', '99.70'))
    expect(JSON.stringify(setDoc.mock.calls)).not.toContain('ABCDEFGHJK')
  })
})
