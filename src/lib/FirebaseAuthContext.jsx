import { createContext, useContext, useEffect, useState } from 'react'
import {
  browserLocalPersistence,
  onAuthStateChanged,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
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
