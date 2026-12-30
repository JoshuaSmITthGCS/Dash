import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import FidelityOrderButtons from './FidelityOrderButtons.jsx'

const bot = vi.hoisted(() => ({ online: true, onRequest: null, paired: 'CODE' }))
const orders = vi.hoisted(() => ({
  approveOrder: vi.fn().mockResolvedValue(), cancelOrder: vi.fn().mockResolvedValue(),
  requestOrder: vi.fn().mockResolvedValue('request-1'), forgetPairingCode: vi.fn(),
  savePairingCode: vi.fn(() => true),
}))
vi.mock('../lib/FirebaseAuthContext', () => ({ useAuth: () => ({ currentUser: { uid: 'me' }, isDemo: bot.demo }) }))
vi.mock('../lib/fidelityOrders', () => ({
  ...orders,
  readPairingCode: () => bot.paired,
  watchBot: (_user, onChange) => { onChange(bot.online); return () => {} },
  watchRequest: (_user, _id, onChange) => { bot.onRequest = onChange; return () => {} },
}))

const trim = { action: 'TRIM', suggestedTrimPct: 33 }
const preview = { status: 'preview', order: { quantity: '0.99', limitPrice: '99.70', value: '98.70' } }

async function pressSell() {
  render(<FidelityOrderButtons ticker="LULU" held suggestion={trim} />)
  fireEvent.click(screen.getByRole('button', { name: 'Sell 33% on Fidelity' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Preview sale' }))
  await waitFor(() => expect(bot.onRequest).toBeTruthy())
}

describe('FidelityOrderButtons', () => {
  beforeEach(() => {
    Object.assign(bot, { demo: false, online: true, onRequest: null, paired: 'CODE' })
    vi.clearAllMocks()
  })

  it('offers only Buy when the stock is not held', () => {
    render(<FidelityOrderButtons ticker="LULU" held={false} suggestion={trim} />)
    expect(screen.queryByRole('button', { name: /Sell/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Buy on Fidelity' })).toBeInTheDocument()
  })

  it('places nothing until the previewed order is approved', async () => {
    await pressSell()
    expect(orders.requestOrder).toHaveBeenCalledWith('me', { side: 'sell', ticker: 'LULU', amount: 33 })
    act(() => bot.onRequest(preview))
    expect(screen.getByText('Sell 0.99 LULU')).toBeInTheDocument()
    expect(orders.approveOrder).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }))
    await waitFor(() => expect(orders.approveOrder).toHaveBeenCalledWith('me', 'request-1',
      { side: 'sell', ticker: 'LULU', ...preview.order }))
  })

  it('cancels the request when the panel is closed on a preview', async () => {
    await pressSell()
    act(() => bot.onRequest(preview))
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(orders.cancelOrder).toHaveBeenCalledWith('me', 'request-1')
    expect(orders.approveOrder).not.toHaveBeenCalled()
  })

  it('says when an order may be live instead of calling it failed', async () => {
    await pressSell()
    act(() => bot.onRequest({ status: 'unknown', message: 'It may be live' }))
    expect(screen.getByText('It may be live.')).toBeInTheDocument()
  })

  it('blocks the button while the bot is off, and asks for a code first', async () => {
    bot.online = false
    const { unmount } = render(<FidelityOrderButtons ticker="LULU" held suggestion={trim} />)
    fireEvent.click(screen.getByRole('button', { name: 'Buy on Fidelity' }))
    expect(await screen.findByRole('button', { name: 'Preview buy' })).toBeDisabled()
    unmount()
    bot.paired = ''
    render(<FidelityOrderButtons ticker="LULU" held suggestion={trim} />)
    fireEvent.click(screen.getByRole('button', { name: 'Buy on Fidelity' }))
    expect(await screen.findByLabelText('Pairing code')).toBeInTheDocument()
  })

  it('only explains itself to a demo visitor', async () => {
    bot.demo = true
    render(<FidelityOrderButtons ticker="LULU" held suggestion={trim} />)
    fireEvent.click(screen.getByRole('button', { name: 'Buy on Fidelity' }))
    expect(await screen.findByText(/switched off in the demo/)).toBeVisible()
    expect(screen.queryByRole('button', { name: /Preview|Pair/ })).toBeNull()
  })
})
