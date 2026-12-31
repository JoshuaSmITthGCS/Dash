import { Suspense, lazy, useState } from 'react'

// Loaded on the first press, so opening a stock does not pull in the order code.
const FidelityOrderPanel = lazy(() => import('./FidelityOrderPanel.jsx'))

/** Buy and Sell buttons that send a real order, through the bot on the owner's computer. */
export default function FidelityOrderButtons({ ticker, held, suggestion }) {
  const [side, setSide] = useState(null)
  const suggested = held && ['SELL', 'TRIM'].includes(suggestion?.action)
    ? suggestion.suggestedTrimPct || (suggestion.action === 'SELL' ? 100 : 33)
    : null

  return (
    <section className="fidelity-order" aria-label={`Order ${ticker} on Fidelity`}>
      {side ? (
        <Suspense fallback={<p role="status">Loading…</p>}>
          <FidelityOrderPanel key={`${ticker}-${side}`} ticker={ticker} side={side}
            suggestedPercent={suggested} onClose={() => setSide(null)} />
        </Suspense>
      ) : (
        <div className="fidelity-order-launch">
          {held && (
            <button type="button" className="secondary-button" onClick={() => setSide('sell')}>
              {suggested ? `Sell ${suggested}% on Fidelity` : 'Sell on Fidelity'}
            </button>
          )}
          <button type="button" className="secondary-button" onClick={() => setSide('buy')}>Buy on Fidelity</button>
        </div>
      )}
    </section>
  )
}
