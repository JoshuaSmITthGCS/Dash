/**
 * Canvas drawing for the page backdrop. Pure functions of (context, size, scene, colors, time):
 * no DOM reads and no Math.random, so the same data always draws the same picture.
 */

const TAU = Math.PI * 2
const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value))
const lerp = (from, to, amount) => from + (to - from) * amount
const smooth = (value) => { const v = clamp(value); return v * v * (3 - 2 * v) }

function rgba(hex, opacity) {
  const [r, g, b] = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16))
  return `rgba(${r}, ${g}, ${b}, ${clamp(opacity)})`
}

function seeded(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = Math.imul(state ^ (state >>> 15), state | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

const sample = (shape, at) => {
  const position = clamp(at) * (shape.length - 1)
  const low = Math.floor(position)
  return lerp(shape[low], shape[low + 1] ?? shape[low], position - low)
}

/** A calm stand-in for a first visit, before any report has loaded on this device. */
function placeholderShapes(count = 14) {
  return Array.from({ length: count }, (_, row) => {
    const random = seeded(row * 97 + 11)
    let level = 0.4
    return Array.from({ length: 96 }, () => { level = clamp(level + (random() - 0.48) * 0.13); return level })
  })
}

/** Where the light sits. Height follows the share of stocks that rose on the latest day. */
export function lightPosition(width, height, breadth) {
  const narrow = width < 700
  return {
    x: width * (narrow ? 0.76 : 0.735),
    y: height * lerp(0.54, narrow ? 0.12 : 0.17, breadth ?? 0.5),
    r: narrow ? 17 : 27,
  }
}

function drawSky(ctx, w, h, colors) {
  const sky = ctx.createLinearGradient(0, 0, 0, h)
  sky.addColorStop(0, colors.skyTop)
  sky.addColorStop(0.58, colors.skyLow)
  sky.addColorStop(1, colors.canvas)
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, w, h)
}

function drawStars(ctx, w, h, colors, time) {
  if (!colors.dark) return
  const random = seeded(4021)
  const count = Math.round(w * h / 9500)
  for (let index = 0; index < count; index += 1) {
    const x = random() * w
    const y = random() ** 1.5 * h * 0.62
    const size = 0.4 + random() ** 4 * 1.5
    const phase = random() * TAU
    ctx.fillStyle = rgba(colors.ink, (0.25 + random() * 0.5) * (0.78 + 0.22 * Math.sin(time * 0.9 + phase)))
    ctx.beginPath()
    ctx.arc(x, y, size, 0, TAU)
    ctx.fill()
  }
}

function drawLight(ctx, w, h, colors, breadth, time) {
  const { x, y, r } = lightPosition(w, h, breadth)
  const reach = r * (13 + Math.sin(time * 0.5) * 0.7)
  const halo = ctx.createRadialGradient(x, y, 0, x, y, reach)
  halo.addColorStop(0, rgba(colors.glow, colors.dark ? 0.6 : 0.5))
  halo.addColorStop(0.16, rgba(colors.glow, colors.dark ? 0.3 : 0.26))
  halo.addColorStop(0.5, rgba(colors.glow, 0.08))
  halo.addColorStop(1, rgba(colors.glow, 0))
  ctx.fillStyle = halo
  ctx.fillRect(x - reach, y - reach, reach * 2, reach * 2)
  const disc = ctx.createLinearGradient(x, y - r, x, y + r)
  disc.addColorStop(0, colors.glow2)
  disc.addColorStop(1, colors.glow)
  ctx.fillStyle = disc
  ctx.beginPath()
  ctx.arc(x, y, r, 0, TAU)
  ctx.fill()
}

/** Marks 0, 25, 50, 75 and 100% of stocks rising beside the sun, so its height can be read. */
function drawAltitude(ctx, w, h, colors, breadth) {
  if (w < 1000 || breadth == null) return
  const x = w - 34
  ctx.font = `500 11px ${colors.font}`
  ctx.textAlign = 'right'
  for (const step of [0, 0.25, 0.5, 0.75, 1]) {
    const { y } = lightPosition(w, h, step)
    ctx.strokeStyle = rgba(colors.ink, 0.45)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + (step % 0.5 ? 6 : 12), y)
    ctx.stroke()
    if (step % 0.5 === 0) {
      ctx.fillStyle = rgba(colors.ink, 0.72)
      ctx.fillText(`${step * 100}%`, x - 7, y + 4)
    }
  }
  const sun = lightPosition(w, h, breadth)
  ctx.setLineDash([2, 5])
  ctx.strokeStyle = rgba(colors.glow2, 0.55)
  ctx.beginPath()
  ctx.moveTo(sun.x + sun.r + 8, sun.y)
  ctx.lineTo(x - 42, sun.y)
  ctx.stroke()
  ctx.setLineDash([])
}

/**
 * The range. Companies run back to front; three interpolated contours between neighbors turn
 * separate price lines into one continuous surface. Each line hides what is behind it.
 */
function drawRange(ctx, w, h, colors, shapes, breadth, { silhouettes = false, portfolio = null } = {}) {
  const narrow = w < 700
  const between = silhouettes ? 1 : narrow ? 3 : 4
  const total = (shapes.length - 1) * between + 1
  const light = lightPosition(w, h, breadth)
  const step = narrow ? 3 : 4
  const horizon = h * (narrow ? 0.45 : 0.56)

  const height = (row, u, depth) => {
    const base = Math.floor(row / between)
    const blend = (row % between) / between
    const value = lerp(sample(shapes[base], u), sample(shapes[base + 1] || shapes[base], u), smooth(blend))
    // Two peaks frame the light; the left stays low so the headline has clear sky behind it.
    const peak = narrow
      ? 0.3 + 0.7 * Math.exp(-(((u - 0.72) / 0.32) ** 2))
      : 0.12 + 0.95 * Math.exp(-(((u - 0.6) / 0.15) ** 2)) + 0.78 * Math.exp(-(((u - 0.9) / 0.13) ** 2))
    return (0.35 + value * 0.65) * peak * h * lerp(narrow ? 0.2 : 0.27, 0.075, depth ** 0.8)
  }

  for (let row = 0; row < total; row += 1) {
    const depth = total > 1 ? row / (total - 1) : 1
    const ground = lerp(horizon, h * 0.93, depth ** 1.25)
    const outline = new Path2D()
    for (let x = -step; x <= w + step; x += step) {
      const y = ground - height(row, x / w, depth)
      if (x < 0) outline.moveTo(x, y)
      else outline.lineTo(x, y)
    }
    const body = new Path2D(outline)
    body.lineTo(w + step, h)
    body.lineTo(-step, h)
    body.closePath()
    ctx.fillStyle = silhouettes ? rgba(colors.canvas, 0.55 + depth * 0.45) : colors.canvas
    ctx.fill(body)

    // Lines catch the light near the sun and fall back to the ridge color away from it.
    const strength = (silhouettes ? 0.14 : lerp(0.5, 0.2, depth)) * (row % between ? 0.62 : 1)
    const lit = ctx.createRadialGradient(light.x, light.y, 0, light.x, light.y, w * 0.42)
    lit.addColorStop(0, rgba(colors.glow2, strength * 1.9))
    lit.addColorStop(0.3, rgba(colors.glow, strength * 1.35))
    lit.addColorStop(0.75, rgba(colors.ridge, strength))
    lit.addColorStop(1, rgba(colors.ridge, strength * 0.55))
    ctx.strokeStyle = lit
    ctx.lineWidth = row % between ? 0.7 : 1
    ctx.stroke(outline)
  }

  if (portfolio) {
    const ground = h * 0.9
    ctx.beginPath()
    for (let x = 0; x <= w; x += step) {
      const y = ground - sample(portfolio, x / w) * h * 0.1
      if (!x) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.strokeStyle = colors.accent
    ctx.lineWidth = 2
    ctx.lineJoin = 'round'
    ctx.stroke()
  }
}

function drawAurora(ctx, w, h, colors, breadth, time) {
  const power = lerp(0.45, 1, breadth ?? 0.5) * (colors.dark ? 1 : 0.62)
  const strip = w < 700 ? 5 : 7
  ctx.save()
  if (colors.dark) ctx.globalCompositeOperation = 'lighter'
  for (const [layer, color] of [[0, colors.glow2], [1, colors.glow]]) {
    for (let x = 0; x < w; x += strip) {
      const u = x / w
      const drift = time * 0.05 + layer * 2.1
      const fold = Math.sin(u * 5.2 + drift) + 0.55 * Math.sin(u * 11.7 - drift * 1.6) + 0.3 * Math.sin(u * 23 + drift * 2.2)
      const rays = 0.62 + 0.38 * Math.sin(u * 88 + Math.sin(u * 9 + drift) * 6)
      const reach = Math.exp(-(((u - (layer ? 0.62 : 0.84)) / (layer ? 0.3 : 0.26)) ** 2))
      const bottom = h * (0.4 + fold * 0.055 + layer * 0.03)
      const top = bottom - h * (0.24 + 0.16 * reach + 0.05 * rays)
      const opacity = 0.44 * power * reach * rays
      if (opacity < 0.012) continue
      const curtain = ctx.createLinearGradient(0, top, 0, bottom)
      curtain.addColorStop(0, rgba(color, 0))
      curtain.addColorStop(0.72, rgba(color, opacity * 0.7))
      curtain.addColorStop(0.94, rgba(color, opacity))
      curtain.addColorStop(1, rgba(color, 0))
      ctx.fillStyle = curtain
      ctx.fillRect(x, top, strip + 0.5, bottom - top)
    }
  }
  ctx.restore()
}

function drawTide(ctx, w, h, colors, shapes, breadth, time) {
  const light = lightPosition(w, h, breadth)
  const horizon = h * 0.49
  const water = ctx.createLinearGradient(0, horizon, 0, h)
  water.addColorStop(0, colors.skyLow)
  water.addColorStop(0.5, colors.canvas)
  water.addColorStop(1, colors.canvas)
  ctx.fillStyle = water
  ctx.fillRect(0, horizon, w, h - horizon)
  const count = 44
  const step = 6
  for (let row = 0; row < count; row += 1) {
    const depth = row / (count - 1)
    const y0 = lerp(horizon, h * 0.97, depth ** 1.7)
    const shape = shapes[row % shapes.length]
    const swell = lerp(0.8, 13, depth)
    ctx.beginPath()
    for (let x = 0; x <= w + step; x += step) {
      const u = x / w
      const wave = Math.sin(u * lerp(70, 13, depth) + row * 1.7 + time * lerp(0.35, 0.7, depth)) * 0.35
      const y = y0 - (sample(shape, u) - 0.5 + wave) * swell
      if (!x) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    const spread = lerp(0.05, 0.24, depth)
    const lit = ctx.createLinearGradient(0, 0, w, 0)
    const at = light.x / w
    lit.addColorStop(0, rgba(colors.ridge, 0.24))
    lit.addColorStop(clamp(at - spread, 0.01, 0.98), rgba(colors.ridge, 0.3))
    lit.addColorStop(clamp(at, 0.02, 0.985), rgba(colors.glow2, 0.95 - depth * 0.45))
    lit.addColorStop(clamp(at + spread, 0.03, 0.99), rgba(colors.ridge, 0.3))
    lit.addColorStop(1, rgba(colors.ridge, 0.24))
    ctx.strokeStyle = lit
    ctx.lineWidth = lerp(0.8, 1.5, depth)
    ctx.stroke()
  }
}

const ORBIT_FLOOR = 40

function drawOrbit(ctx, w, h, colors, stars, time) {
  const narrow = w < 700
  // On a phone the chart sits below the balance, so no star lands under the figures.
  const cx = w * (narrow ? 0.74 : 0.71)
  const cy = h * (narrow ? 0.77 : 0.43)
  const outer = narrow ? w * 0.36 : Math.min(w * 0.31, h * 0.62)
  const radius = (score) => outer * (1 - clamp((score - ORBIT_FLOOR) / (100 - ORBIT_FLOOR), 0, 1)) + 14
  const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, outer * 0.75)
  core.addColorStop(0, rgba(colors.glow, colors.dark ? 0.5 : 0.7))
  core.addColorStop(0.14, rgba(colors.glow, 0.17))
  core.addColorStop(1, rgba(colors.glow, 0))
  ctx.fillStyle = core
  ctx.fillRect(cx - outer, cy - outer, outer * 2, outer * 2)
  ctx.font = `500 11px ${colors.font}`
  ctx.textAlign = 'center'
  for (const score of [50, 60, 70, 80, 90]) {
    ctx.strokeStyle = rgba(colors.ridge, 0.3)
    ctx.lineWidth = 1
    ctx.setLineDash(score % 20 ? [2, 5] : [])
    ctx.beginPath()
    ctx.arc(cx, cy, radius(score), 0, TAU)
    ctx.stroke()
    if (!narrow && score % 20 === 0) {
      ctx.fillStyle = rgba(colors.ink, 0.75)
      ctx.fillText(String(score), cx, cy - radius(score) - 5)
    }
  }
  ctx.setLineDash([])
  const sectors = [...new Set(stars.map((star) => star.sector))].sort()
  const random = seeded(77)
  for (const star of stars) {
    const wedge = TAU / Math.max(1, sectors.length)
    const jitter = random()
    const scatter = (random() - 0.5) * 7
    if (star.score < ORBIT_FLOOR) continue
    const angle = (sectors.indexOf(star.sector) + 0.08 + jitter * 0.84) * wedge + time * 0.006
    const r = radius(star.score) + scatter
    ctx.fillStyle = star.held ? colors.accent : rgba(star.score >= 80 ? colors.glow2 : colors.ridge, star.score >= 70 ? 0.95 : 0.55)
    ctx.beginPath()
    ctx.arc(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r, star.held ? 4 : star.score >= 80 ? 2.4 : 1.4, 0, TAU)
    ctx.fill()
  }
}

/** Animated backdrops redraw over time; the others are a single frame. */
export const isAnimated = (kind) => ['aurora', 'tide', 'orbit', 'range'].includes(kind)

export function drawScene(ctx, w, h, { kind, scene, colors, time = 0, still = null }) {
  const shapes = scene?.ridges?.length > 1 ? scene.ridges.map((row) => row.shape) : placeholderShapes()
  // The best score stands in front, so the list runs in reverse from the horizon.
  const ordered = [...shapes].reverse()
  const breadth = scene?.breadth ?? null
  ctx.clearRect(0, 0, w, h)
  ctx.lineWidth = 1
  drawSky(ctx, w, h, colors)
  if (kind === 'plain' || kind === 'photo') return
  drawStars(ctx, w, h, colors, time)
  if (kind === 'range') {
    drawLight(ctx, w, h, colors, breadth, time)
    drawAltitude(ctx, w, h, colors, breadth)
    // The ridges never move, so an animation loop hands them back in as a finished layer.
    if (still) ctx.drawImage(still, 0, 0, w, h)
    else drawRange(ctx, w, h, colors, ordered, breadth, { portfolio: scene?.portfolio })
  } else if (kind === 'aurora') {
    drawAurora(ctx, w, h, colors, breadth, time)
    if (still) ctx.drawImage(still, 0, 0, w, h)
    else drawRange(ctx, w, h, colors, ordered.slice(-9), breadth, { silhouettes: true, portfolio: scene?.portfolio })
  } else if (kind === 'tide') {
    drawLight(ctx, w, h, colors, breadth, time)
    drawAltitude(ctx, w, h, colors, breadth)
    drawTide(ctx, w, h, colors, ordered, breadth, time)
  } else if (kind === 'orbit') {
    drawOrbit(ctx, w, h, colors, scene?.stars || [], time)
  }
}

/** The part of a backdrop that never changes between frames, drawn once on transparency. */
export function drawStillLayer(ctx, w, h, { kind, scene, colors }) {
  if (kind !== 'range' && kind !== 'aurora') return false
  const shapes = scene?.ridges?.length > 1 ? scene.ridges.map((row) => row.shape) : placeholderShapes()
  const ordered = [...shapes].reverse()
  drawRange(ctx, w, h, colors, kind === 'aurora' ? ordered.slice(-9) : ordered, scene?.breadth ?? null,
    { silhouettes: kind === 'aurora', portfolio: scene?.portfolio })
  return true
}
