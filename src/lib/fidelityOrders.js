import { collection, doc, onSnapshot, setDoc } from 'firebase/firestore'
import { db } from './firebase'

/**
 * Requests to the order bot running on the owner's computer (`pipeline/broker/web_orders.py`).
 *
 * Every visitor to this site shares one signed-in account, so a Firestore write proves nothing
 * about who pressed the button. Each request and approval is therefore signed with a pairing
 * code that the owner types in by hand. It stays in this browser and is never sent anywhere.
 */

const PAIRING_KEY = 'valuesignal.fidelity.pairing'
const BOT_DOCUMENT = '_bot'
export const BOT_TIMEOUT_MS = 90_000

export const readPairingCode = () => {
  try { return localStorage.getItem(PAIRING_KEY) || '' } catch { return '' }
}

export function savePairingCode(code) {
  const cleaned = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (cleaned.length !== 20) return false
  localStorage.setItem(PAIRING_KEY, cleaned)
  return true
}

export const forgetPairingCode = () => localStorage.removeItem(PAIRING_KEY)

/** Must match `signature` in pipeline/broker/web_orders.py. */
export async function signOrder(code, ...parts) {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey('raw',
    encoder.encode(code.toUpperCase().replace(/[^A-Z0-9]/g, '')),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const signed = await crypto.subtle.sign('HMAC', key,
    encoder.encode(['valuesignal-order-v1', ...parts].join('|')))
  return [...new Uint8Array(signed)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

const requests = (userId) => collection(db, 'portfolios', userId, 'orderRequests')

/** Calls back with true while the bot has checked in recently, and re-checks as time passes. */
export function watchBot(userId, onChange) {
  let latest = null
  const report = () => onChange(Boolean(latest?.online)
    && Date.now() - Number(latest.seenAt) < BOT_TIMEOUT_MS)
  const timer = setInterval(report, 10_000)
  const unsubscribe = onSnapshot(doc(requests(userId), BOT_DOCUMENT), (snapshot) => {
    latest = snapshot.data() || null
    report()
  }, () => onChange(false))
  return () => { clearInterval(timer); unsubscribe() }
}

export function watchRequest(userId, id, onChange, onError) {
  return onSnapshot(doc(requests(userId), id), (snapshot) => onChange(snapshot.data() || null), onError)
}

/** `amount` is whole dollars for a buy and a whole percentage of the holding for a sell. */
export async function requestOrder(userId, { side, ticker, amount }) {
  const id = crypto.randomUUID()
  const createdAt = Date.now()
  const signature = await signOrder(readPairingCode(), 'request', id, side, ticker, amount, createdAt)
  await setDoc(doc(requests(userId), id), { side, ticker, amount, createdAt, signature, status: 'requested' })
  return id
}

/** Signs exactly what was on screen, so the bot refuses if its real order differs. */
export async function approveOrder(userId, id, { side, ticker, quantity, limitPrice }) {
  const approval = await signOrder(readPairingCode(), 'approve', id, side, ticker, quantity, limitPrice)
  await setDoc(doc(requests(userId), id), { status: 'approved', approval }, { merge: true })
}

export const cancelOrder = (userId, id) =>
  setDoc(doc(requests(userId), id), { status: 'cancelled' }, { merge: true })
