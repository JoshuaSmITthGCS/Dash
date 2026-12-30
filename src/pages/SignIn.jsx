import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/FirebaseAuthContext.jsx'

const failure = (error) => ({
  'auth/network-request-failed': 'Could not reach the sign-in service. Check your connection and try again.',
  'auth/too-many-requests': 'Too many tries. Wait a few minutes, or set a new password.',
  'auth/operation-not-allowed': 'Password sign-in is turned off for this site in Firebase.',
  'auth/invalid-email': 'Enter a full email address.',
}[error?.code] || 'That email and password did not match.')

export default function SignIn() {
  const { currentUser, isDemo, signIn, sendPasswordLink } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)

  if (currentUser && !isDemo) return <Navigate to="/" replace />

  const run = async (action) => {
    setBusy(true)
    setMessage(null)
    try { await action() } catch (error) { setMessage({ error: true, text: failure(error) }) }
    setBusy(false)
  }

  const submit = (event) => {
    event.preventDefault()
    run(async () => { await signIn(email, password); navigate('/') })
  }

  const sendLink = () => {
    if (!email.trim()) { setMessage({ error: true, text: 'Enter your email first.' }); return }
    run(async () => {
      await sendPasswordLink(email)
      setMessage({ text: 'If that email has an account, a link to set a password is on its way.' })
    })
  }

  return (
    <section className="sign-in card" aria-labelledby="sign-in-title">
      <h1 id="sign-in-title">Owner sign-in</h1>
      <p>Everyone else can look around the demo without an account.</p>
      <form onSubmit={submit}>
        <label><span>Email</span>
          <input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label><span>Password</span>
          <input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        <button type="submit" className="primary-button" disabled={busy}>Sign in</button>
        <button type="button" className="text-button" disabled={busy} onClick={sendLink}>Email me a link to set a password</button>
      </form>
      {message && <p className={message.error ? 'sign-in-error' : undefined} role={message.error ? 'alert' : 'status'}>{message.text}</p>}
    </section>
  )
}
