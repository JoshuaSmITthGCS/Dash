import { useEffect } from 'react'
import { doc, getDoc, setDoc } from 'firebase/firestore'
import { db } from './firebase.js'
import { useAuth } from './FirebaseAuthContext.jsx'
import { planAlert } from './holdingPlans.js'
import { todayInNewYork } from './monthlyPicks.js'

/**
 * Puts one alert in the inbox when a holding's date arrives. The id is fixed per holding and
 * date, and shared with pipeline/evaluate_alerts.py, so whichever gets there first writes it.
 */
export function usePlanAlerts(positions) {
  const { currentUser } = useAuth()
  const today = todayInNewYork()
  const due = positions.filter((position) => position.plan?.due && position.plan.due <= today)
  const key = due.map((position) => `${position.id}:${position.plan.due}`).join()
  useEffect(() => {
    if (!currentUser) return
    due.forEach(async (position) => {
      const { id, ...event } = planAlert(position)
      const reference = doc(db, 'alerts', currentUser.uid, 'events', id)
      try {
        if (!(await getDoc(reference)).exists()) await setDoc(reference, { ...event, ruleId: null, createdAt: new Date().toISOString(), readAt: null, pushedAt: null })
      } catch (error) { console.error('Could not save the holding alert:', error) }
    })
  }, [currentUser, key])
}
