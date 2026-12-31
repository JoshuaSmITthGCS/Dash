import { StrictMode } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const auth = vi.hoisted(() => ({}))
vi.mock('../lib/FirebaseAuthContext.jsx', () => ({ useAuth: () => auth }))
import SignIn from './SignIn.jsx'

const show = () => render(<StrictMode><MemoryRouter><SignIn /></MemoryRouter></StrictMode>)

describe('SignIn', () => {
  beforeEach(() => Object.assign(auth, {
    currentUser: { uid: 'demo' }, isDemo: true, pendingLinkEmail: () => null,
    sendSignInLink: vi.fn().mockResolvedValue(), finishSignInLink: vi.fn().mockResolvedValue(),
    signIn: vi.fn().mockResolvedValue(), sendPasswordLink: vi.fn().mockResolvedValue(),
  }))

  it('emails a sign-in link', async () => {
    show()
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'me@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Email me a sign-in link' }))
    expect(await screen.findByText(/Check your email/)).toBeVisible()
    expect(auth.sendSignInLink).toHaveBeenCalledWith('me@example.com')
  })

  it('spends an opened link exactly once', async () => {
    auth.pendingLinkEmail = () => 'me@example.com'
    show()
    await waitFor(() => expect(auth.finishSignInLink).toHaveBeenCalledWith('me@example.com'))
    expect(auth.finishSignInLink).toHaveBeenCalledOnce()
  })

  it('tells someone without an account that they were refused', async () => {
    auth.pendingLinkEmail = () => 'stranger@example.com'
    auth.finishSignInLink.mockRejectedValue({ code: 'not-owner' })
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent('does not have an account here')
  })
})
