// Dates and countdown for the monthly buys lists (public/data/monthly-picks.json).

import { useEffect, useState } from 'react'

export function todayInNewYork(now = Date.now()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(now))
}

export const shortDay = (value) => new Date(`${value}T12:00:00Z`)
  .toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

export const monthName = (month) => new Date(`${month}-15T12:00:00Z`)
  .toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/** The list to show: the early look at next month once there is one, else the newest final list. */
export function shownList(data) {
  const current = data.history[data.history.length - 1]
  const { upcoming } = data
  return upcoming && upcoming.month > current.month ? { ...upcoming, early: true } : { ...current, rules: data.rules, early: false }
}

/** What an early list is, in one sentence. */
export const earlyNote = (list) => `This is an early look, made from prices up to ${shortDay(list.signal_date)}. It can change until the last close before ${monthName(list.month).split(' ')[0]}, when the list becomes final.`

/**
 * Where today sits against the buying window. ``open`` counts the trading days left to get in,
 * today included. Otherwise it counts the trading days until the next window starts.
 */
export function buyingWindow(data, today = todayInNewYork()) {
  const current = data.history[data.history.length - 1]
  const last = data.window[data.window.length - 1]
  if (today >= data.window[0] && today <= last) {
    const left = data.window.filter((day) => day >= today).length
    return { state: 'open', days: left, date: last, used: data.window.length - left, total: data.window.length, current }
  }
  const starts = today < data.window[0] ? data.window[0] : data.next_window[0]
  if (today >= starts) return { state: 'due', days: 0, date: starts, used: 1, total: 1, current }
  const days = data.calendar.filter((day) => day > today && day <= starts).length
  const since = data.calendar.filter((day) => day > last && day <= today).length
  return { state: 'closed', days, date: starts, used: since, total: since + days, current }
}

/** Today in New York, kept current while the page is open. */
export function useToday() {
  const [today, setToday] = useState(todayInNewYork)
  useEffect(() => {
    const timer = window.setInterval(() => setToday(todayInNewYork()), 60000)
    return () => window.clearInterval(timer)
  }, [])
  return today
}
