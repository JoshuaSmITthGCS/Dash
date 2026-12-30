import { useEffect, useRef, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../lib/FirebaseAuthContext.jsx'

const failure = (error) => ({
  'not-owner': 'That email does not have an account here. You can keep using the demo.',
  'auth/network-request-failed': 'Could not reach the sign-in service. Check your connection and try again.',
  'auth/too-many-requests': 'Too many tries. Wait a few minutes and try again.',
  'auth/operation-not-allowed': 'This way of signing in is turned off for the site in Firebase.',
  'auth/unauthorized-continue-uri': 'This web address is not on the authorized domains list in Firebase.',
  'auth/invalid-action-code': 'That link was already used or has expired. Ask for a new one.',
  'auth/expired-action-code': 'That link has expired. Ask for a new one.',
  'auth/invalid-email': 'Enter the email address the link was sent to.',
}[error?.code] || 'That did not work. Check the details and try again.')

export default function SignIn() {
  const { currentUser, isDemo, signIn, sendSignInLink, pendingLinkEmail, finishSignInLink, sendPasswordLink } = useAuth()
  const [linkEmail] = useState(pendingLinkEmail)
  const [finishing, setFinishing] = useState(linkEmail !== null)
  const [usePassword, setUsePassword] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)
  const started = useRef(false)

  const run = async (action) => {
    setBusy(true)
    setMessage(null)
    try { await action() } catch (error) { setMessage({ error: true, text: failure(error) }) }
    setBusy(false)
  }

  const finish = (address) => run(async () => {
    try { await finishSignInLink(address) } catch (error) {
      // A used link never works again, but a mistyped address can be corrected.
      if (error?.code !== 'auth/invalid-email') setFinishing(false)
      throw error
    }
  })

  // The link works once, so it must not be spent twice when React re-runs effects.
  useEffect(() => {
    if (!linkEmail || started.current) return
    started.current = true
    finish(linkEmail)
  }, [])

  // While a link is being checked, a brand new account can exist for a moment before it is refused.
  if (currentUser && !isDemo && !busy) return <Navigate to="/" replace />

  const submit = (event) => {
    event.preventDefault()
    if (finishing) finish(email)
    else if (usePassword) run(() => signIn(email, password))
    else run(async () => {
      await sendSignInLink(email)
      setMessage({ text: 'Check your email and open the link on this device. You can close this page.' })
    })
  }

  const sendPassword = () => {
    if (!email.trim()) { setMessage({ error: true, text: 'Enter your email first.' }); return }
    run(async () => {
      await sendPasswordLink(email)
      setMessage({ text: 'If that email has an account, a link to set a password is on its way.' })
    })
  }

  const automatic = finishing && Boolean(linkEmail)
  return (
    <section className="sign-in card" aria-labelledby="sign-in-title">
      <h1 id="sign-in-title">Owner sign-in</h1>
      {automatic && busy ? <p role="status">Signing you in…</p> : <>
        <p>{finishing ? 'Enter the email this link was sent to.'
          : 'You sign in once on each device. Everyone else can use the demo without an account.'}</p>
        <form onSubmit={submit}>
          <label><span>Email</span>
            <input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          {usePassword && !finishing && <label><span>Password</span>
            <input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>}
          <button type="submit" className="primary-button" disabled={busy}>
            {finishing || usePassword ? 'Sign in' : 'Email me a sign-in link'}
          </button>
          {!finishing && <button type="button" className="text-button" disabled={busy}
            onClick={() => { setUsePassword(!usePassword); setMessage(null) }}>
            {usePassword ? 'Use an email link instead' : 'Use a password instead'}
          </button>}
          {usePassword && !finishing && <button type="button" className="text-button" disabled={busy} onClick={sendPassword}>
            Email me a link to set a password
          </button>}
        </form>
      </>}
      {message && <p className={message.error ? 'sign-in-error' : undefined} role={message.error ? 'alert' : 'status'}>{message.text}</p>}
    </section>
  )
}
