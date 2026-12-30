import { createContext, useContext, useEffect, useState } from 'react'
import {
  browserLocalPersistence,
  getAdditionalUserInfo,
  isSignInWithEmailLink,
  onAuthStateChanged,
  sendPasswordResetEmail,
  sendSignInLinkToEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithEmailLink,
  signOut as firebaseSignOut,
} from 'firebase/auth'
import { clearIndexedDbPersistence, terminate } from 'firebase/firestore'
import { auth, db } from './firebase'
import { DEMO_USER } from './demo/demoAccount.js'

const AuthContext = createContext(null)

const authPersistenceReady = setPersistence(auth, browserLocalPersistence).catch((error) => {
  console.warn('Persistent authentication is unavailable on this device:', error)
})

const signIn = async (email, password) => {
  await authPersistenceReady
  return signInWithEmailAndPassword(auth, email.trim(), password)
}

const LINK_EMAIL_KEY = 'valuesignal.signInEmail'

const sendSignInLink = async (email) => {
  await sendSignInLinkToEmail(auth, email.trim(), {
    url: `${window.location.origin}/sign-in`, handleCodeInApp: true,
  })
  try { localStorage.setItem(LINK_EMAIL_KEY, email.trim()) } catch { /* the page asks for it again */ }
}

/** The email the link on this page was sent to, '' if it was asked for elsewhere, or null for no link. */
function pendingLinkEmail() {
  if (!isSignInWithEmailLink(auth, window.location.href)) return null
  try { return localStorage.getItem(LINK_EMAIL_KEY) || '' } catch { return '' }
}

const finishSignInLink = async (email) => {
  await authPersistenceReady
  const result = await signInWithEmailLink(auth, email.trim(), window.location.href)
  try { localStorage.removeItem(LINK_EMAIL_KEY) } catch { /* nothing was saved */ }
  // Firebase opens an account for any address that asks for a link. Only the existing one is wanted.
  if (getAdditionalUserInfo(result)?.isNewUser) {
    await result.user.delete()
    throw Object.assign(new Error('Not the owner'), { code: 'not-owner' })
  }
}

const sendPasswordLink = (email) => sendPasswordResetEmail(auth, email.trim())

/** Signs out and removes the copy of the account's data that Firestore keeps on this device. */
async function signOut() {
  const uid = auth.currentUser?.uid
  await firebaseSignOut(auth)
  try {
    localStorage.removeItem(`valuesignal.portfolioQuotes.${uid}`)
    await terminate(db)
    await clearIndexedDbPersistence(db)
  } catch (error) {
    // Another open tab can hold the cache. It is cleared the next time someone signs out.
    console.warn('The saved copy of this account could not be cleared:', error)
  }
  // Firestore cannot be used again after `terminate`, so start the page over.
  window.location.assign('/')
}

/**
 * Before the public demo existed, the site signed every visitor in as its owner with a custom
 * token, and those sessions renew themselves. Only a password sign-in is the owner now.
 */
async function isOldVisitorSession(user) {
  try {
    return (await user.getIdTokenResult()).signInProvider === 'custom'
  } catch {
    return false // Offline. The Firestore rules refuse these sessions whatever this answers.
  }
}

/** `currentUser` is the signed-in owner, or the demo account (`isDemo`) for everyone else. */
export function AuthProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(null)

  useEffect(() => {
    let latest = 0
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      latest += 1
      const change = latest
      if (!user) { setCurrentUser(DEMO_USER); return }
      const old = await isOldVisitorSession(user)
      if (change !== latest) return
      if (old) signOut()
      else setCurrentUser(user)
    }, () => setCurrentUser(DEMO_USER))
    return () => { latest = -1; unsubscribe() }
  }, [])

  const value = {
    currentUser,
    isDemo: Boolean(currentUser?.isDemo),
    loading: !currentUser,
    signIn,
    sendSignInLink,
    pendingLinkEmail,
    finishSignInLink,
    signOut,
    sendPasswordLink,
  }

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used within AuthProvider')
  return context
}
