const firestore = vi.hoisted(() => {
  const spy = (name) => vi.fn((...args) => ({ name, args }))
  const batch = { set: vi.fn(), delete: vi.fn(), commit: vi.fn(() => Promise.resolve()) }
  return {
    batch,
    module: {
      ...Object.fromEntries(['collection', 'doc', 'getDoc', 'getDocs', 'onSnapshot', 'setDoc', 'updateDoc', 'deleteDoc', 'increment']
        .map((name) => [name, spy(name)])),
      writeBatch: vi.fn(() => batch),
    },
  }
})
vi.mock('firebase/firestore', () => firestore.module)

import * as store from './cloudStore.js'
import { DEMO_UID } from './demo/demoAccount.js'
import { resetDemoStore } from './demo/demoStore.js'

const db = { real: 'database' }
const positions = () => store.collection(db, 'portfolios', DEMO_UID, 'positions')
const tickers = async () => (await store.getDocs(positions())).docs.map((item) => item.data().ticker)

describe('cloudStore', () => {
  beforeEach(() => { vi.clearAllMocks(); resetDemoStore() })

  it('keeps every demo read and write away from Firestore', async () => {
    const heard = []
    const stop = store.onSnapshot(positions(), (snapshot) => heard.push(snapshot.docs.length))
    await Promise.resolve()
    const before = heard[0]
    expect(before).toBeGreaterThan(5)

    await store.setDoc(store.doc(positions(), 'new'), { ticker: 'AAPL', note: undefined })
    await store.updateDoc(store.doc(db, 'portfolios', DEMO_UID, 'positions', 'new'), { shares: 2 })
    const pool = store.doc(db, 'finances', DEMO_UID, 'pools', 'pool-0')
    const { balance } = (await store.getDoc(pool)).data()
    await store.incrementField(pool, 'balance', 50)
    expect((await store.getDoc(pool)).data().balance).toBe(balance + 50)
    expect((await store.getDoc(store.doc(positions(), 'new'))).data()).toEqual({ ticker: 'AAPL', shares: 2 })

    const batch = store.writeBatch(db)
    batch.delete(store.doc(positions(), 'new'))
    batch.set(store.doc(positions()), { ticker: 'IBM' })
    await batch.commit()
    expect(await tickers()).toEqual(expect.arrayContaining(['IBM']))
    expect(await tickers()).not.toContain('AAPL')

    await store.deleteDoc(store.doc(positions(), 'demo-VOO'))
    expect(heard.at(-1)).toBe(before)
    stop()
    Object.values(firestore.module).forEach((call) => expect(call).not.toHaveBeenCalled())

    resetDemoStore()
    expect(await tickers()).toContain('VOO')
    expect(await tickers()).not.toContain('IBM')
  })

  it('does not let a caller change stored demo data through what it read', async () => {
    const ref = store.doc(positions(), 'demo-VOO')
    ;(await store.getDoc(ref)).data().shares = 999
    expect((await store.getDoc(ref)).data().shares).toBe(12)
  })

  it('passes the owner through to Firestore unchanged', async () => {
    const ref = store.doc(db, 'portfolios', 'owner', 'positions', 'a')
    expect(ref).toEqual({ name: 'doc', args: [db, 'portfolios', 'owner', 'positions', 'a'] })
    await store.setDoc(ref, { shares: 1 }, { merge: true })
    expect(firestore.module.setDoc).toHaveBeenCalledWith(ref, { shares: 1 }, { merge: true })
    await store.incrementField(ref, 'balance', 5)
    expect(firestore.module.updateDoc).toHaveBeenCalledWith(ref, { balance: { name: 'increment', args: [5] } })
    const batch = store.writeBatch(db)
    batch.set(ref, { shares: 2 })
    batch.delete(ref)
    await batch.commit()
    expect(firestore.batch.set).toHaveBeenCalledWith(ref, { shares: 2 })
    expect(firestore.batch.delete).toHaveBeenCalledWith(ref)
    expect(firestore.batch.commit).toHaveBeenCalledOnce()
  })
})

describe('demo portfolio', () => {
  beforeEach(resetDemoStore)

  it('only uses tickers the pipeline always publishes prices for', async () => {
    const { default: universe } = await import('../../pipeline/config/advisor_universe.json')
    expect((await tickers()).filter((ticker) => !universe.portfolio_symbols.includes(ticker))).toEqual([])
  })
})
