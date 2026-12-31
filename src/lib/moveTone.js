// One scale for how a holding is doing today: deeper green is a bigger gain, deeper red a bigger loss.
export const MOVE_TONES = [
  { id: 'down-3', label: 'Down 3% or more', fill: '#8f1d1a', land: '#5e100e', ink: '#ffffff' },
  { id: 'down-2', label: 'Down 1% to 3%', fill: '#c8413a', land: '#8f1d1a', ink: '#ffffff' },
  { id: 'down-1', label: 'Down less than 1%', fill: '#f7c8c3', land: '#e88f87', ink: '#1c0a09' },
  { id: 'flat', label: 'Flat or no price', fill: '#c9ccd1', land: '#8b9099', ink: '#14161a' },
  { id: 'up-1', label: 'Up less than 1%', fill: '#bfe6ca', land: '#79c393', ink: '#07190e' },
  { id: 'up-2', label: 'Up 1% to 3%', fill: '#46ab6b', land: '#0b6b3a', ink: '#07190e' },
  { id: 'up-3', label: 'Up 3% or more', fill: '#0b6b3a', land: '#063f22', ink: '#ffffff' },
]

export function moveTone(pct) {
  if (!Number.isFinite(pct) || Math.abs(pct) < 0.005) return MOVE_TONES[3]
  const size = Math.abs(pct)
  return MOVE_TONES[3 + Math.sign(pct) * (size >= 3 ? 3 : size >= 1 ? 2 : 1)]
}
