import { useMemo, useRef, useState } from 'react'
import { useElementWidth } from '../lib/useElementWidth.js'
import { METRICS, metricValue } from '../lib/discovery.js'

const PAD = { top: 20, right: 20, bottom: 46, left: 58 }
const REACH = 26

/** Middle 96% of the values. One runaway company would otherwise squash everyone else flat. */
function range(values) {
  const sorted = [...values].sort((left, right) => left - right)
  const low = sorted[Math.floor((sorted.length - 1) * 0.02)]
  const high = sorted[Math.ceil((sorted.length - 1) * 0.98)]
  const pad = (high - low) * 0.05 || 1
  return [low - pad, high + pad]
}

export function niceTicks([low, high], count = 5) {
  const rough = (high - low) / count
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map((unit) => unit * power).find((unit) => unit >= rough)
  const ticks = []
  for (let tick = Math.ceil(low / step) * step; tick <= high; tick += step) ticks.push(Number(tick.toPrecision(12)))
  return ticks
}

const clamp = (value, low, high) => Math.min(high, Math.max(low, value))

/**
 * Every company as a dot on two chosen measures. Matches wear the accent and everything else
 * recedes, so there is one color to read. The table beside it carries the same companies for
 * keyboards and screen readers.
 */
export default function StockMap({ companies, matches, xKey, yKey, held, onOpen }) {
  const frame = useRef(null)
  const width = Math.max(300, useElementWidth(frame, 900))
  const height = width < 600 ? 420 : 560
  const [active, setActive] = useState(null)

  const plain = matches === null
  const plot = useMemo(() => {
    const matched = new Set((matches || companies).map((row) => row.ticker))
    const rows = companies.map((row) => ({ row, x: metricValue(row, xKey), y: metricValue(row, yKey) }))
      .filter((point) => point.x != null && point.y != null)
    if (rows.length < 3) return null
    const xRange = range(rows.map((point) => point.x))
    const yRange = range(rows.map((point) => point.y))
    const scaleX = (value) => PAD.left + ((clamp(value, ...xRange) - xRange[0]) / (xRange[1] - xRange[0])) * (width - PAD.left - PAD.right)
    const scaleY = (value) => height - PAD.bottom - ((clamp(value, ...yRange) - yRange[0]) / (yRange[1] - yRange[0])) * (height - PAD.top - PAD.bottom)
    const points = rows.map((point) => {
      const cap = metricValue(point.row, 'marketCap')
      return {
        ...point, px: scaleX(point.x), py: scaleY(point.y), match: matched.has(point.row.ticker), mine: held.has(point.row.ticker),
        r: clamp(3 + Math.log10(Math.max(1, cap || 1)) * 2.2, 3.5, 12),
      }
    }).sort((left, right) => Number(left.match) - Number(right.match) || right.r - left.r)
    return { points, scaleX, scaleY, xTicks: niceTicks(xRange, width < 600 ? 4 : 7), yTicks: niceTicks(yRange, 6) }
  }, [companies, matches, xKey, yKey, held, width, height])

  if (!plot) return <p className="map-empty">Too few companies publish both measures to draw this map.</p>

  const nearest = (event) => {
    const box = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - box.left
    const y = event.clientY - box.top
    let best = null
    let distance = REACH
    for (const point of plot.points) {
      // A matching company wins a near tie, since it is what the reader is looking for.
      const gap = Math.hypot(point.px - x, point.py - y) + (point.match ? 0 : 6)
      if (gap < distance) { best = point; distance = gap }
    }
    return best
  }
  const x = METRICS[xKey]
  const y = METRICS[yKey]
  // Name the handful of matches a reader would ask about first, skipping any that would collide.
  const labels = []
  for (const point of [...plot.points].filter((item) => item.match).sort((a, b) => Number(b.mine) - Number(a.mine) || (plain ? b.r - a.r : b.row.score - a.row.score))) {
    if (labels.length >= (width < 600 ? 6 : 14)) break
    if (labels.every((label) => Math.abs(label.px - point.px) > 52 || Math.abs(label.py - point.py) > 18)) labels.push(point)
  }
  const flip = active && active.px > width - 230

  return <div className={`stock-map${plain ? ' plain' : ''}`} ref={frame}>
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img"
      aria-label={`${plot.points.length} companies placed by ${x.label} across and ${y.label} up. The list view has the same companies.`}
      onPointerMove={(event) => { if (event.pointerType === 'mouse') setActive(nearest(event)) }}
      onPointerLeave={(event) => { if (event.pointerType === 'mouse') setActive(null) }}
      // A finger has no hover, so the first tap shows the company and the second opens it.
      onClick={(event) => {
        const point = nearest(event)
        if (point && (event.nativeEvent.pointerType !== 'touch' || active?.row.ticker === point.row.ticker)) onOpen(point.row)
        else setActive(point)
      }}
      style={{ cursor: active ? 'pointer' : 'crosshair' }}>
      {plot.yTicks.map((tick) => <g key={tick}>
        <line className="map-grid" x1={PAD.left} x2={width - PAD.right} y1={plot.scaleY(tick)} y2={plot.scaleY(tick)} />
        <text className="map-tick" x={PAD.left - 8} y={plot.scaleY(tick) + 4} textAnchor="end">{y.format(tick)}</text>
      </g>)}
      {plot.xTicks.map((tick) => <text key={tick} className="map-tick" x={plot.scaleX(tick)} y={height - PAD.bottom + 20} textAnchor="middle">{x.format(tick)}</text>)}
      <text className="map-axis" x={width - PAD.right} y={height - 6} textAnchor="end">{x.label} →</text>
      <text className="map-axis" x={8} y={12}>↑ {y.label}</text>
      {plot.points.map((point) => <circle key={point.row.ticker} cx={point.px} cy={point.py} r={point.r}
        className={`map-dot${point.match ? ' match' : ''}${point.mine ? ' mine' : ''}`} />)}
      {labels.map((point) => <text key={point.row.ticker} className="map-label" x={point.px} y={point.py - point.r - 4} textAnchor="middle">{point.row.ticker}</text>)}
      {active && <circle className="map-active" cx={active.px} cy={active.py} r={active.r + 4} />}
    </svg>
    {active && <div className="map-tip" style={{ left: active.px + (flip ? -14 : 14), top: clamp(active.py - 40, 4, height - 120), transform: flip ? 'translateX(-100%)' : undefined }}>
      <strong>{active.row.ticker}</strong><span>{active.row.name}</span>
      <dl><dt>{x.label}</dt><dd>{x.format(active.x)}</dd><dt>{y.label}</dt><dd>{y.format(active.y)}</dd>{xKey !== 'score' && yKey !== 'score' && <><dt>Score</dt><dd>{Math.round(active.row.score)}</dd></>}</dl>
      {active.mine && <em>You own this</em>}
    </div>}
  </div>
}
