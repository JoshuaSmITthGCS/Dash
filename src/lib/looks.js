/**
 * Looks: everything the reader can change about how Classic appears.
 *
 * A palette supplies a handful of seed colors per mode; `lookTokens` derives the full set of
 * CSS custom properties from them, so a new palette is one entry here rather than forty
 * hand-picked values. `looks.test.js` checks that every palette, in both modes, keeps body
 * text and accents at AA contrast on every surface they sit on.
 */

const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
export const isHex = (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)

function rgb(hex) {
  return [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16))
}

export function mix(from, to, amount) {
  const a = rgb(from)
  const b = rgb(to)
  return `#${a.map((channel, index) => Math.round(channel + (b[index] - channel) * amount).toString(16).padStart(2, '0')).join('')}`
}

export function alpha(hex, opacity) {
  return `rgba(${rgb(hex).join(', ')}, ${opacity})`
}

function luminance(hex) {
  const [r, g, b] = rgb(hex).map((value) => {
    const channel = value / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return r * 0.2126 + g * 0.7152 + b * 0.0722
}

export function contrast(left, right) {
  const [high, low] = [luminance(left), luminance(right)].sort((a, b) => b - a)
  return (high + 0.05) / (low + 0.05)
}

/** Walks a color toward `toward` until it reaches `target` contrast on every background. */
export function readableOn(color, backgrounds, toward, target = 4.5) {
  const list = [].concat(backgrounds)
  for (let step = 0; step <= 20; step += 1) {
    const candidate = mix(color, toward, step / 20)
    if (list.every((background) => contrast(candidate, background) >= target)) return candidate
  }
  return toward
}

/**
 * Seed colors. `sky` runs top to horizon behind the backdrop, `glow`/`glow2` are its light,
 * `ridge` its line work, `tile` the one saturated card on Home.
 */
export const PALETTES = {
  newsprint: {
    label: 'Newsprint',
    dark: { canvas: '#0c1017', ink: '#eef0ee', accent: '#eef0ee', sky: ['#0b1330', '#3b4c78'], glow: '#ffe3b0', glow2: '#ffe9c4', ridge: '#8d9aa6', tile: '#eef0ee' },
    light: { canvas: '#f5f4f0', ink: '#101418', accent: '#101418', sky: ['#1a4fb0', '#a9d2f0'], glow: '#fff6da', glow2: '#ffe9c4', ridge: '#3c474c', tile: '#101418' },
  },
  salmon: {
    label: 'Salmon',
    dark: { canvas: '#1c1413', ink: '#f9e9df', accent: '#ffb999', sky: ['#1d2340', '#8a5a5c'], glow: '#ffcfa8', glow2: '#ffe0c8', ridge: '#d3a896', tile: '#ffb999' },
    light: { canvas: '#fce6d9', ink: '#1f1513', accent: '#7c1d31', sky: ['#2a5aa8', '#f3c9b0'], glow: '#fff0dc', glow2: '#ffd9b8', ridge: '#5b3a35', tile: '#7c1d31' },
  },
  horizon: {
    label: 'Horizon',
    dark: { canvas: '#0c1a1b', ink: '#f3f7f4', accent: '#ffc58f', sky: ['#1d2f6b', '#e58a5c'], glow: '#ffb36b', glow2: '#ffe0b0', ridge: '#a9c4c0', tile: '#e58a5c' },
    light: { canvas: '#f1f5f3', ink: '#0d1f20', accent: '#94420f', sky: ['#2f62b5', '#cfe4ee'], glow: '#ffb36b', glow2: '#ffd9a0', ridge: '#2d6a68', tile: '#123b3d' },
  },
  basin: {
    label: 'Basin',
    dark: { canvas: '#07181b', ink: '#eef3ea', accent: '#ff9d5c', sky: ['#0a2a30', '#0d3a3e'], glow: '#ff8a47', glow2: '#ffd08a', ridge: '#9fc9bd', tile: '#ff9d5c' },
    light: { canvas: '#eef3f0', ink: '#0c2226', accent: '#ad4a0c', sky: ['#cfe3e0', '#f6e3cf'], glow: '#ff8a47', glow2: '#ffc27a', ridge: '#2d6a68', tile: '#0f4a4f' },
  },
  aurora: {
    label: 'Aurora',
    dark: { canvas: '#050b14', ink: '#eaf4f2', accent: '#4be3a4', sky: ['#070f22', '#0b2431'], glow: '#2fe58d', glow2: '#7a6bff', ridge: '#7fd9c0', tile: '#4be3a4' },
    light: { canvas: '#edf5f3', ink: '#08201d', accent: '#07704f', sky: ['#cfe6f0', '#d9f3e4'], glow: '#19b97a', glow2: '#8d86e8', ridge: '#23705f', tile: '#0a4b3b' },
  },
  dusk: {
    label: 'Dusk',
    dark: { canvas: '#141a33', ink: '#f3f0f2', accent: '#ffb39c', sky: ['#22305e', '#5a5384'], glow: '#ffb08f', glow2: '#8fa6ff', ridge: '#b9c2ee', tile: '#5a4fe0' },
    light: { canvas: '#f0f1f8', ink: '#1a1f3d', accent: '#a03c2a', sky: ['#c4d0ee', '#f7dcd4'], glow: '#ff9d80', glow2: '#8fa6ff', ridge: '#4d5896', tile: '#4038b5' },
  },
  citron: {
    label: 'Citron',
    dark: { canvas: '#0b1020', ink: '#f2f3ea', accent: '#e2ef4d', sky: ['#0c1226', '#151d38'], glow: '#dff03a', glow2: '#f6ffa0', ridge: '#c3cbe0', tile: '#e2ef4d' },
    light: { canvas: '#f4f5ec', ink: '#12172a', accent: '#5a6200', sky: ['#e3e7ee', '#f4f6c8'], glow: '#d3e000', glow2: '#eef59a', ridge: '#3a4567', tile: '#12172a' },
  },
  ember: {
    label: 'Ember',
    dark: { canvas: '#170c0a', ink: '#f8efe6', accent: '#ffc145', sky: ['#2a100c', '#54200f'], glow: '#ff6a2b', glow2: '#ffc145', ridge: '#dba98c', tile: '#c8401c' },
    light: { canvas: '#f8f1ea', ink: '#2a130c', accent: '#8f4a00', sky: ['#f3dccb', '#fbe3ae'], glow: '#ff7a2f', glow2: '#ffc145', ridge: '#8a4a30', tile: '#8c2a10' },
  },
  graphite: {
    label: 'Graphite',
    dark: { canvas: '#0e0f10', ink: '#f2f2f0', accent: '#f2f2f0', sky: ['#17191b', '#26292c'], glow: '#ffffff', glow2: '#aab2b8', ridge: '#a9adb0', tile: '#f2f2f0' },
    light: { canvas: '#f3f3f1', ink: '#141516', accent: '#141516', sky: ['#dcdedf', '#f1f0ec'], glow: '#ffffff', glow2: '#c4c8ca', ridge: '#4a4e51', tile: '#141516' },
  },
}

export const BACKDROPS = {
  sky: { label: 'Living sky', note: 'Follows the clock and your day. The front ridge is your portfolio’s price history.' },
  range: { label: 'Mountain range', note: 'Each ridge is one company’s real price history. The sun climbs as more stocks rise.' },
  aurora: { label: 'Northern lights', note: 'Light curtains over the same price ridges. They burn brighter on days when more stocks rise.' },
  tide: { label: 'Tide', note: 'Open water. Each wave line carries one company’s price history.' },
  orbit: { label: 'Orbit', note: 'Every star is a researched company. The closer to the center, the higher it scores.' },
  photo: { label: 'Your photo', note: 'A picture you choose. It stays on this device.' },
  plain: { label: 'Plain', note: 'No picture, just color.' },
}

const SCHIBSTED = "'Schibsted Grotesk Variable', system-ui, sans-serif"

export const TYPEFACES = {
  press: { label: 'Press', sample: 'Newspaper serif', display: "'Bodoni Moda Variable', 'Bodoni 72', Didot, serif", body: "'Source Serif 4 Variable', Charter, Georgia, serif", stretch: '100%', weight: 500 },
  open: { label: 'Open', sample: 'Clear and warm', display: SCHIBSTED, body: SCHIBSTED, stretch: '100%', weight: 500 },
  survey: { label: 'Survey', sample: 'Wide and clear', display: "'Mona Sans Variable', system-ui, sans-serif", body: "'Mona Sans Variable', system-ui, sans-serif", stretch: '115%', weight: 560 },
  almanac: { label: 'Almanac', sample: 'Bookish', display: "'Newsreader Variable', Georgia, serif", body: "'Mona Sans Variable', system-ui, sans-serif", stretch: '100%', weight: 480 },
  console: { label: 'Console', sample: 'Technical', display: "'Martian Mono Variable', ui-monospace, monospace", body: "'Geist Variable', system-ui, sans-serif", stretch: '100%', weight: 460 },
  plain: { label: 'Plain', sample: 'Quiet', display: "'Geist Variable', system-ui, sans-serif", body: "'Geist Variable', system-ui, sans-serif", stretch: '100%', weight: 620 },
}

export const GAUGE_STYLES = { ticks: 'Ticks', arc: 'Arc', bar: 'Bar' }
export const GLASS_STYLES = { solid: 'Solid', frosted: 'Frosted', clear: 'Clear' }
export const NAV_STYLES = { top: 'Top line', dock: 'Bottom dock', side: 'Side rail' }
/** How a page is put together, apart from its colors. Both carry the same information. */
export const LAYOUTS = { paper: 'Daily paper', sky: 'Full-screen sky' }
/** How the paper prints its pictures. */
export const PICTURE_PRINTS = { color: 'Color', ink: 'Black and white' }
export const SKY_TIMES = { now: 'Right now', dawn: 'Dawn', day: 'Midday', dusk: 'Dusk', night: 'Night' }

export const DEFAULT_LOOK = {
  layout: 'paper',
  picturePrint: 'color',
  palette: 'newsprint',
  theme: 'light',
  accentColor: 'palette',
  customAccent: '#ff9d5c',
  backdrop: 'sky',
  skyWeather: true,
  skyTime: 'now',
  backdropStrength: 100,
  backdropMotion: true,
  glass: 'frosted',
  typeface: 'press',
  gaugeStyle: 'ticks',
  navStyle: 'top',
  cornerStyle: 'compact',
  density: 'comfortable',
  surfaceStyle: 'outlined',
}

export const LOOK_KEYS = Object.keys(DEFAULT_LOOK)

/** Starting points. Each is a complete look, so choosing one never leaves half of another. */
const SKY = { layout: 'sky', palette: 'horizon', theme: 'dark', typeface: 'open', cornerStyle: 'rounded' }
const EARLIER = { layout: 'sky', theme: 'dark', typeface: 'survey', navStyle: 'dock', cornerStyle: 'extra-rounded' }

export const PRESET_LOOKS = [
  { id: 'paper', label: 'Daily paper', look: {} },
  { id: 'night-paper', label: 'Night edition', look: { theme: 'dark' } },
  { id: 'ink-paper', label: 'Black and white', look: { picturePrint: 'ink' } },
  { id: 'salmon-paper', label: 'Salmon pages', look: { palette: 'salmon' } },
  { id: 'sky', label: 'Full-screen sky', look: SKY },
  { id: 'basin', label: 'Basin', look: { ...EARLIER, palette: 'basin', backdrop: 'range' } },
  { id: 'aurora', label: 'Aurora', look: { ...EARLIER, palette: 'aurora', backdrop: 'aurora', gaugeStyle: 'arc', glass: 'clear' } },
  { id: 'dusk', label: 'Dusk', look: { ...EARLIER, palette: 'dusk', backdrop: 'tide', typeface: 'plain' } },
  { id: 'citron', label: 'Citron', look: { ...EARLIER, palette: 'citron', backdrop: 'orbit', typeface: 'almanac', cornerStyle: 'rounded' } },
  { id: 'ember', label: 'Ember', look: { ...EARLIER, palette: 'ember', backdrop: 'range', typeface: 'almanac', navStyle: 'side' } },
  { id: 'daylight', label: 'Daylight', look: { ...SKY, theme: 'light', skyTime: 'day' } },
].map((preset) => ({ ...preset, look: { ...DEFAULT_LOOK, ...preset.look } }))

export function pickLook(preferences) {
  return Object.fromEntries(LOOK_KEYS.map((key) => [key, preferences[key]]))
}

export function matchesLook(preferences, look) {
  return LOOK_KEYS.every((key) => key === 'customAccent' && preferences.accentColor !== 'custom'
    ? true : preferences[key] === look[key])
}

/** Returns a clean partial look; anything unrecognized is dropped rather than trusted. */
export function sanitizeLook(raw, accentIds = []) {
  if (!raw || typeof raw !== 'object') return {}
  const allowed = {
    layout: Object.keys(LAYOUTS), picturePrint: Object.keys(PICTURE_PRINTS), palette: Object.keys(PALETTES), theme: ['dark', 'light', 'system'], accentColor: ['palette', 'custom', ...accentIds],
    backdrop: Object.keys(BACKDROPS), glass: Object.keys(GLASS_STYLES), typeface: Object.keys(TYPEFACES),
    gaugeStyle: Object.keys(GAUGE_STYLES), navStyle: Object.keys(NAV_STYLES),
    cornerStyle: ['compact', 'rounded', 'extra-rounded'], density: ['compact', 'comfortable', 'spacious'],
    surfaceStyle: ['outlined', 'soft', 'elevated'], skyTime: Object.keys(SKY_TIMES),
  }
  const clean = {}
  for (const [key, values] of Object.entries(allowed)) if (values.includes(raw[key])) clean[key] = raw[key]
  if (isHex(raw.customAccent)) clean.customAccent = raw.customAccent.toLowerCase()
  if (Number.isFinite(raw.backdropStrength)) clean.backdropStrength = Math.round(clamp(raw.backdropStrength, 20, 100))
  if (typeof raw.backdropMotion === 'boolean') clean.backdropMotion = raw.backdropMotion
  if (typeof raw.skyWeather === 'boolean') clean.skyWeather = raw.skyWeather
  return clean
}

const CODE_PREFIX = 'VS1.'

export function encodeLook(preferences) {
  return CODE_PREFIX + btoa(JSON.stringify(pickLook(preferences)))
}

export function decodeLook(code, accentIds) {
  try {
    const text = String(code).trim()
    if (!text.startsWith(CODE_PREFIX)) return null
    const look = sanitizeLook(JSON.parse(atob(text.slice(CODE_PREFIX.length))), accentIds)
    return Object.keys(look).length ? look : null
  } catch { return null }
}

export function lookTokens({ palette = 'newsprint', mode = 'dark', accent = null, glass = 'frosted', typeface = 'press' }) {
  const dark = mode === 'dark'
  const seed = (PALETTES[palette] || PALETTES.newsprint)[dark ? 'dark' : 'light']
  const { canvas, ink } = seed
  const card = dark ? mix(canvas, ink, 0.055) : mix(canvas, '#ffffff', 0.82)
  const shelf = dark ? mix(canvas, ink, 0.095) : mix(canvas, ink, 0.035)
  const raised = dark ? mix(canvas, ink, 0.13) : '#ffffff'
  const sheet = dark ? mix(canvas, ink, 0.08) : '#ffffff'
  const surfaces = [canvas, card, shelf, raised, sheet]
  const readable = (color, target) => readableOn(color, surfaces, dark ? '#ffffff' : '#000000', target)
  const accentColor = readable(accent || seed.accent)
  const inkFor = (color) => contrast('#ffffff', color) >= 4.5 ? '#ffffff' : (contrast('#0b0d0e', color) >= 4.5 ? '#0b0d0e' : '#000000')
  const positive = readable(dark ? '#4fdc9a' : '#0a7a45')
  const negative = readable(dark ? '#ff7f8c' : '#bf2338')
  const warning = readable(dark ? '#f2c14e' : '#8a5a00')
  const glassAlpha = { solid: 1, frosted: dark ? 0.74 : 0.8, clear: dark ? 0.5 : 0.62 }[glass] ?? 0.74
  const face = TYPEFACES[typeface] || TYPEFACES.press
  // Validated in this order with the dataviz palette checker (adjacent pairs, both modes).
  const series = dark
    ? ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263']
    : ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647']
  const other = mix(canvas, ink, 0.5)

  return {
    '--surface-canvas-bg': canvas,
    '--surface-shelf-bg': shelf,
    '--surface-card-bg': card,
    '--surface-raised-bg': raised,
    '--surface-sheet-bg': sheet,
    '--app-background-tint': card,
    '--text-primary': ink,
    '--text-secondary': readable(mix(ink, canvas, 0.26), 5.5),
    '--text-tertiary': readable(mix(ink, canvas, 0.36)),
    '--text-faint': readable(mix(ink, canvas, 0.4)),
    '--border-subtle': alpha(ink, dark ? 0.08 : 0.09),
    '--border-default': alpha(ink, dark ? 0.13 : 0.14),
    '--border-strong': alpha(ink, 0.3),
    '--brand-primary': accentColor,
    '--accent': accentColor,
    '--accent-ink': inkFor(accentColor),
    '--brand-secondary': accentColor,
    '--brand-soft': alpha(accentColor, dark ? 0.14 : 0.1),
    '--positive': positive,
    '--negative': negative,
    '--warning': warning,
    '--positive-soft': alpha(positive, 0.14),
    '--negative-soft': alpha(negative, 0.14),
    '--warning-soft': alpha(warning, 0.14),
    '--pill-positive-ink': inkFor(positive),
    '--pill-negative-ink': inkFor(negative),
    '--pill-positive-arrow-bg': inkFor(positive),
    '--pill-negative-arrow-bg': inkFor(negative),
    '--pill-positive-arrow-ink': positive,
    '--pill-negative-arrow-ink': negative,
    '--series-benchmark': series[0],
    '--series-benchmark-2': series[1],
    '--series-benchmark-3': series[6],
    '--series-cash': series[3],
    '--sector-tech': series[0],
    '--sector-health': series[1],
    '--sector-finance': series[2],
    '--sector-consumer-disc': series[3],
    '--sector-consumer-staples': series[4],
    '--sector-energy': series[5],
    '--sector-industrials': series[6],
    '--sector-materials': series[7],
    '--sector-real-estate': other,
    '--sector-utilities': other,
    '--sector-comm': other,
    '--navigation-background': alpha(raised, dark ? 0.82 : 0.86),
    '--glass-tint': alpha(card, glassAlpha),
    '--glass-blur': glass === 'solid' ? 'none' : 'blur(22px) saturate(150%)',
    '--confidence-ring-center': card,
    '--edge-glow': 'none',
    '--border-glow': alpha(accentColor, 0.4),
    '--shadow-1': dark ? 'none' : `0 1px 2px ${alpha(ink, 0.07)}`,
    '--shadow-2': `0 14px 40px ${dark ? 'rgba(0, 0, 0, .38)' : alpha(ink, 0.13)}`,
    '--scrim': dark ? 'rgba(0, 0, 0, .62)' : alpha(ink, 0.45),
    '--tile-bg': seed.tile,
    '--tile-ink': inkFor(seed.tile),
    '--sky-top': seed.sky[0],
    '--sky-low': seed.sky[1],
    '--sky-glow': seed.glow,
    '--sky-glow-2': seed.glow2,
    '--sky-ridge': seed.ridge,
    '--font-display': face.display,
    '--font-body': face.body,
    '--font-mono': face.body,
    '--display-stretch': face.stretch,
    '--display-weight': String(face.weight),
  }
}

export const LOOK_TOKEN_NAMES = Object.keys(lookTokens({}))
