import { act, render, screen, waitFor } from '@testing-library/react'

const mocks = vi.hoisted(() => ({
  observer: null,
  signIn: vi.fn(),
  signOut: vi.fn(() => Promise.resolve()),
  terminate: vi.fn(() => Promise.resolve()),
  clear: vi.fn(() => Promise.resolve()),
}))

vi.mock('firebase/auth', () => ({
  browserLocalPersistence: { type: 'LOCAL' },
  setPersistence: () => Promise.resolve(),
  sendPasswordResetEmail: vi.fn(),
  sendSignInLinkToEmail: vi.fn(),
  signInWithEmailLink: vi.fn(),
  isSignInWithEmailLink: () => false,
  getAdditionalUserInfo: vi.fn(),
  signInWithEmailAndPassword: mocks.signIn,
  signOut: mocks.signOut,
  onAuthStateChanged: (_auth, observer) => { mocks.observer = observer; return () => {} },
}))
vi.mock('firebase/firestore', () => ({ terminate: mocks.terminate, clearIndexedDbPersistence: mocks.clear }))
vi.mock('./firebase', () => ({ auth: {}, db: {} }))

import { AuthProvider, useAuth } from './FirebaseAuthContext.jsx'

const session = (signInProvider) => ({ uid: 'owner-uid', getIdTokenResult: async () => ({ signInProvider }) })

function AuthState() {
  const { currentUser, isDemo, loading } = useAuth()
  return <span>{loading ? 'loading' : isDemo ? 'demo' : currentUser.uid}</span>
}

describe('who a visitor is', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('fetch', vi.fn())
    vi.stubGlobal('location', { ...window.location, assign: vi.fn() })
    render(<AuthProvider><AuthState /></AuthProvider>)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('shows the demo to someone who is not signed in, without asking for a session', async () => {
    expect(screen.getByText('loading')).toBeVisible()
    await act(() => mocks.observer(null))
    expect(screen.getByText('demo')).toBeVisible()
    expect(fetch).not.toHaveBeenCalled()
    expect(mocks.signIn).not.toHaveBeenCalled()
  })

  it('shows the owner their own account after a password sign-in', async () => {
    await act(() => mocks.observer(session('password')))
    expect(screen.getByText('owner-uid')).toBeVisible()
  })

  it('ends a session left over from when every visitor was signed in, and clears its data', async () => {
    await act(() => mocks.observer(session('custom')))
    await waitFor(() => expect(mocks.clear).toHaveBeenCalled())
    expect(mocks.signOut).toHaveBeenCalled()
    expect(screen.queryByText('owner-uid')).toBeNull()
  })
})
