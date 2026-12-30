import { useEffect, useState } from 'react'
import { useAuth } from '../lib/FirebaseAuthContext'
import {
  approveOrder, cancelOrder, forgetPairingCode, readPairingCode, requestOrder, savePairingCode,
  watchBot, watchRequest,
} from '../lib/fidelityOrders'

const WAITING = {
  requested: 'Sent to your computer…',
  preparing: 'Getting the preview from Fidelity…',
  approved: 'Placing the order…',
}
const FINISHED = ['placed', 'refused', 'unknown', 'cancelled']
const SILENCE_MS = 90_000

function PairingForm({ onPaired }) {
  const [code, setCode] = useState('')
  const [invalid, setInvalid] = useState(false)
  return (
    <form onSubmit={(event) => {
      event.preventDefault()
      if (savePairingCode(code)) onPaired()
      else setInvalid(true)
    }}>
      <label className="fidelity-order-field">
        <span>Pairing code</span>
        <input value={code} onChange={(event) => setCode(event.target.value)} autoComplete="off"
          autoCapitalize="characters" spellCheck="false" aria-invalid={invalid} />
      </label>
      <p className="fidelity-order-note">
        {invalid ? 'That code should have 20 letters and numbers.'
          : 'Shown on your computer when the order bot starts. You enter it once on each device.'}
      </p>
      <button type="submit" className="primary-button">Pair this device</button>
    </form>
  )
}

export default function FidelityOrderPanel({ ticker, side, suggestedPercent, onClose }) {
  const { currentUser, isDemo } = useAuth()
  const userId = currentUser?.uid
  const [paired, setPaired] = useState(() => Boolean(readPairingCode()))
  const [online, setOnline] = useState(null)
  const [amount, setAmount] = useState(String(side === 'buy' ? 100 : suggestedPercent || 100))
  const [requestId, setRequestId] = useState(null)
  const [request, setRequest] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [silent, setSilent] = useState(false)

  useEffect(() => (userId ? watchBot(userId, setOnline) : undefined), [userId])
  useEffect(() => (userId && requestId
    ? watchRequest(userId, requestId, setRequest, () => setError('Lost the connection. Check Fidelity before trying again.'))
    : undefined), [userId, requestId])

  const status = request?.status
  useEffect(() => {
    setSilent(false)
    if (!WAITING[status]) return undefined
    const timer = setTimeout(() => setSilent(true), SILENCE_MS)
    return () => clearTimeout(timer)
  }, [status])

  const run = async (action) => {
    setBusy(true)
    setError('')
    try { await action() } catch { setError('That did not send. Check your connection and try again.') }
    setBusy(false)
  }

  const value = Number(amount)
  const valid = Number.isInteger(value) && value > 0 && (side === 'buy' || value <= 100)
  const verb = side === 'buy' ? 'Buy' : 'Sell'
  const order = request?.order

  let body
  if (isDemo) {
    body = (
      <p role="status">
        Orders are switched off in the demo. For the owner, this asks a bot on their own computer for the exact
        order, shows the price and share count here, and places it only after they approve it.
      </p>
    )
  } else if (!paired) {
    body = <PairingForm onPaired={() => setPaired(true)} />
  } else if (!requestId) {
    body = (
      <form onSubmit={(event) => {
        event.preventDefault()
        run(async () => setRequestId(await requestOrder(userId, { side, ticker, amount: value })))
      }}>
        <label className="fidelity-order-field">
          <span>{side === 'buy' ? 'Amount in dollars' : 'Percent of your shares'}</span>
          <input type="number" inputMode="numeric" min="1" max={side === 'sell' ? 100 : undefined} step="1"
            value={amount} onChange={(event) => setAmount(event.target.value)} />
        </label>
        <p className="fidelity-order-note" role="status">
          {online === null ? 'Looking for your computer…'
            : online ? 'You will see the exact order before anything is placed.'
              : 'The order bot is not running. Start it on your computer to use this button.'}
        </p>
        <button type="submit" className="primary-button" disabled={!userId || !online || !valid || busy}>
          Preview {side === 'buy' ? 'buy' : 'sale'}
        </button>
      </form>
    )
  } else if (status === 'preview' && order) {
    body = (
      <>
        <p className="fidelity-order-summary">
          <strong>{verb} {order.quantity} {ticker}</strong>
          <span>Limit ${order.limitPrice} a share, about ${order.value} in total. Good for today.</span>
        </p>
        <div className="fidelity-order-launch">
          <button type="button" className="secondary-button" disabled={busy}
            onClick={() => run(() => cancelOrder(userId, requestId))}>Cancel</button>
          <button type="button" className={`primary-button trade-confirm ${side}`} disabled={busy}
            onClick={() => run(() => approveOrder(userId, requestId, { side, ticker, ...order }))}>Place order</button>
        </div>
      </>
    )
  } else if (FINISHED.includes(status)) {
    const text = {
      placed: 'Fidelity received your order. Check there to see when it fills.',
      cancelled: 'Cancelled. Nothing was placed.',
      refused: `Not placed: ${request.message}.`,
      unknown: `${request.message}.`,
    }[status]
    body = (
      <>
        <p role="status">{text}</p>
        {status === 'refused' && /pairing code/.test(request.message || '') && (
          <button type="button" className="secondary-button" onClick={() => {
            forgetPairingCode(); setPaired(false); setRequestId(null); setRequest(null)
          }}>Enter a new code</button>
        )}
      </>
    )
  } else {
    body = (
      <p role="status">{silent
        ? 'No answer from your computer. Check Activity & Orders on Fidelity before trying again.'
        : WAITING[status] || WAITING.requested}</p>
    )
  }

  return (
    <div className="fidelity-order-panel">
      <header>
        <h3>{verb} {ticker} on Fidelity</h3>
        {/* Closing must not leave a preview that could still be approved from another screen. */}
        <button type="button" className="text-button" disabled={status === 'approved' && !silent} onClick={() => {
          if (requestId && !FINISHED.includes(status) && status !== 'approved') cancelOrder(userId, requestId).catch(() => {})
          onClose()
        }}>Close</button>
      </header>
      {body}
      {error && <p className="fidelity-order-error" role="alert">{error}</p>}
    </div>
  )
}
