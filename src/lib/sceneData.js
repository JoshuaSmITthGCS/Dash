import { useSyncExternalStore } from 'react'
import { marketType } from './marketPresentation.js'

/**
 * What the backdrop is drawn from. Home builds it out of the published report; every other page
 * reuses the last one from this device, so opening Glossary never costs a 6 MB report download.
 * Only shapes are kept (each series scaled 0 to 1), never a balance.
 */
const STORAGE_KEY = 'valuesignal.scene.v1'
const POINTS = 96
const MAX_ROWS = 22
const finite = (value) => typeof value === 'number' && Number.isFinite(value)

/** Resamples closes to a fixed length and scales them 0 to 1. Null when there is no shape. */
export function shapeOf(values, points = POINTS) {
  const usable = (values || []).filter(finite)
  if (usable.length < 8) return null
  const min = Math.min(...usable)
  const span = Math.max(...usable) - min
  if (!span) return null
  return Array.from({ length: points }, (_, index) => {
    const at = index / (points - 1) * (usable.length - 1)
    const low = Math.floor(at)
    const value = usable[low] + ((usable[low + 1] ?? usable[low]) - usable[low]) * (at - low)
    return Math.round((value - min) / span * 1000) / 1000
  })
}

export function buildSceneData(report, portfolioValues = null, heldTickers = []) {
  const research = report?.research || []
  const held = new Set(heldTickers)
  const ridges = research
    .map((row) => ({ ticker: row.ticker, shape: shapeOf(row.history?.closes) }))
    .filter((row) => row.shape)
    .slice(0, MAX_ROWS)
  if (!ridges.length) return null
  const { breadthPct } = marketType([...research, ...(report?.portfolio_coverage || [])])
  return {
    ridges,
    breadth: breadthPct == null ? null : Math.round(breadthPct) / 100,
    portfolio: shapeOf(portfolioValues),
    stars: [...research, ...(report?.screen_universe || [])]
      .filter((row) => finite(row.score))
      .slice(0, 420)
      .map((row) => ({ score: Math.round(row.score), sector: row.sector || 'Other', held: held.has(row.ticker) })),
  }
}

let current
const listeners = new Set()

function read() {
  if (current === undefined) {
    try { current = JSON.parse(localStorage.getItem(STORAGE_KEY)) } catch { current = null }
    if (!Array.isArray(current?.ridges) || !Array.isArray(current?.stars)) current = null
  }
  return current
}

export function publishSceneData(next) {
  if (!next) return
  const serialized = JSON.stringify(next)
  if (serialized === JSON.stringify(read())) return
  current = next
  try { localStorage.setItem(STORAGE_KEY, serialized) } catch { /* storage can be unavailable */ }
  listeners.forEach((listener) => listener())
}

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useSceneData() {
  return useSyncExternalStore(subscribe, read, () => null)
}
