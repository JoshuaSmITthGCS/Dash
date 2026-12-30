import { useSyncExternalStore } from 'react'

const clamp = (value, min, max) => Math.max(min, Math.min(max, value))

/**
 * Turns a day's percentage move into weather, -1 (storm) to 1 (clear). A flat day is fair with
 * some cloud. An unknown day is treated as flat, so missing data never looks like a loss.
 */
export function moodFor(pct) {
  return Number.isFinite(pct) ? clamp(0.25 + pct * 0.6, -1, 1) : 0.25
}

export const isNight = (hour) => hour < 6.2 || hour > 18.4
export const SKY_HOURS = { dawn: 7, day: 12.5, dusk: 17.6, night: 22 }

/** The hour the sky is drawn at: the real one, unless the reader pinned a time of day. */
export const skyHour = (skyTime, now = new Date()) => SKY_HOURS[skyTime] ?? hourOf(now)

export const hourOf = (date) => date.getHours() + date.getMinutes() / 60

export function weatherFor(pct, hour) {
  if (!Number.isFinite(pct)) return isNight(hour) ? 'A quiet night' : 'Light cloud'
  if (pct >= 1.5) return isNight(hour) ? 'Northern lights' : 'Clear skies'
  if (pct >= 0.5) return isNight(hour) ? 'A clear night' : 'Fair weather'
  if (pct >= -0.2) return 'Light cloud'
  if (pct >= -1) return 'Clouding over'
  return pct >= -1.8 ? 'Rain' : 'Storm'
}

// Kept in memory only. Other pages reuse what Home worked out; a reload starts from fair weather.
let day = null
const listeners = new Set()

export function publishDayMove(pct) {
  const next = Number.isFinite(pct) ? pct : null
  if (next === day) return
  day = next
  listeners.forEach((listener) => listener())
}

const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener) }
export const useDayMove = () => useSyncExternalStore(subscribe, () => day, () => null)
