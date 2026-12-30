import { useId } from 'react'
import { shapeOf } from '../lib/sceneData.js'

// Fixed skies rather than theme colors: each is a small picture, and white text clears AA at the top of all of them.
const SKIES = [
  ['#173a78', '#6fa3d4', '#0c1b34'], ['#2b2a5c', '#c9744b', '#1b1230'], ['#12475a', '#6fb5a9', '#082028'],
  ['#3a2557', '#b95a78', '#200f2b'], ['#1c3f52', '#c58f4e', '#10202a'], ['#2a2f63', '#8478c4', '#141633'],
]

const hash = (text) => [...String(text)].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) >>> 0, 7)

/** A company's own price history as land under a sky. The same sector always gets the same sky. */
export default function CompanySky({ company, className = '', children }) {
  const id = useId()
  const [top, low, land] = SKIES[hash(company?.sector || company?.ticker || '') % SKIES.length]
  const shape = shapeOf(company?.history?.closes, 64)
  const line = shape?.map((value, index) => `${(index / 63 * 300).toFixed(1)},${(96 - value * 70).toFixed(1)}`).join(' ')
  return <span className={`company-sky ${className}`} style={{ '--sky-land': land }}>
    <svg viewBox="0 0 300 100" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset=".1" stopColor={top} /><stop offset="1" stopColor={low} /></linearGradient></defs>
      <rect width="300" height="100" fill={`url(#${id})`} />
    </svg>
    {line && <svg className="company-sky-land" viewBox="0 0 300 100" preserveAspectRatio="none" aria-hidden="true">
      <polygon points={`0,101 ${line} 300,101`} fill={land} />
      <polyline points={line} fill="none" stroke="#fff" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>}
    {children}
  </span>
}
