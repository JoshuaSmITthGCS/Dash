import { useGaugeStyle } from '../lib/PreferencesContext.jsx'

const SIZE = 200
const CENTER = SIZE / 2
const SWEEP = 280
const START = -SWEEP / 2
const TICKS = 100
const ARC_RADIUS = 86
const ARC_LENGTH = (SWEEP / 360) * 2 * Math.PI * ARC_RADIUS

function polar(radius, angle) {
  const radians = ((angle - 90) * Math.PI) / 180
  return { x: CENTER + radius * Math.cos(radians), y: CENTER + radius * Math.sin(radians) }
}

function scoreLabel(score) {
  if (score >= 80) return 'Strong'
  if (score >= 60) return 'Moderate'
  if (score >= 40) return 'Fair'
  if (score >= 20) return 'Developing'
  return 'Weak'
}

/** One tick per point: a score of 72 lights 72 of them, and the long tick marks the reading. */
function TickDial({ score, available }) {
  const reading = Math.round(score)
  return Array.from({ length: TICKS + 1 }, (_, index) => {
    const angle = START + (index / TICKS) * SWEEP
    const isReading = available && index === reading
    const lit = available && index <= reading
    const inner = polar(isReading ? 66 : 76, angle)
    const outer = polar(isReading ? 98 : index % 10 ? 92 : 95, angle)
    return <line key={index} className={isReading ? 'dial-reading' : lit ? 'dial-lit' : 'dial-tick'}
      x1={inner.x} y1={inner.y} x2={outer.x} y2={outer.y}
      style={lit && !isReading ? { opacity: 0.4 + 0.6 * (index / Math.max(1, reading)) } : undefined} />
  })
}

function ArcDial({ score, available }) {
  const from = polar(ARC_RADIUS, START)
  const to = polar(ARC_RADIUS, -START)
  const path = `M ${from.x} ${from.y} A ${ARC_RADIUS} ${ARC_RADIUS} 0 1 1 ${to.x} ${to.y}`
  const tip = polar(ARC_RADIUS, START + (score / 100) * SWEEP)
  return <>
    <path className="dial-track" d={path} />
    {available && <>
      <path className="dial-fill gauge-fill-arc" d={path} strokeDasharray={`${(score / 100) * ARC_LENGTH} ${ARC_LENGTH}`} />
      <circle className="dial-tip" cx={tip.x} cy={tip.y} r="5" />
    </>}
  </>
}

export default function ScoreGauge({ score = 0, available = true, label = '', provisional = false, reason = '' }) {
  const style = useGaugeStyle()
  const value = Math.max(0, Math.min(100, Number(score) || 0))
  return (
    <div className="score-gauge" data-gauge={style} role="img" aria-label={`${label}: ${available ? `${score} out of 100, ${scoreLabel(score)}` : 'unavailable'}`}>
      {style === 'bar'
        ? <div className="dial-bar" aria-hidden="true"><i style={{ width: `${available ? value : 0}%` }} /></div>
        : <svg viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE} height={SIZE} className="score-gauge-svg" aria-hidden="true">
          {style === 'arc' ? <ArcDial score={value} available={available} /> : <TickDial score={value} available={available} />}
        </svg>}
      <div className="gauge-readout">
        <strong>{available ? score : '–'}</strong>
        <span>{available ? scoreLabel(score) : reason || 'Unavailable'}</span>
        {provisional && <span className="provisional-badge">Provisional</span>}
      </div>
    </div>
  )
}
