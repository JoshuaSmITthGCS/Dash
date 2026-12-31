import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { calculateAge, isValidBirthDate, RETIREMENT_AGES } from './age.js'
import modelSettings from '../../pipeline/config/settings.json'
import { isKnownMedium, getMediumMeta, DEFAULT_MEDIUM_DURING_BUILD } from '../mediums/registry.js'
import { DEFAULT_LOOK, LOOK_KEYS, LOOK_TOKEN_NAMES, lookTokens, sanitizeLook } from './looks.js'

export const PREFERENCES_KEY = 'valuesignal.ui-preferences.v1'
// The canvas color of the current look, read by index.html before first paint.
export const PAINT_KEY = 'valuesignal.paint'
export const MAX_SAVED_LOOKS = 8

/**
 * Accent palette. `value` is the light-theme accent, `dark` the dark-theme one.
 *
 * `ink` and `inkDark` are the text color placed ON a filled accent surface, and
 * they differ per theme because the dark accents are light colors: white text on
 * any of them lands between 1.5:1 and 2.1:1, far below AA. Each `inkDark` clears
 * 8.9:1 against its own accent.
 *
 * Only --brand-primary is published per accent; --brand-secondary (the chart and
 * meter mark) is derived from it in variables.css so a new accent needs one
 * value per theme, not three.
 */
export const ACCENTS = {
  valuesignal: { label: 'ValueSignal Green', value: '#0b7a3e', dark: '#7fe3b0', ink: '#ffffff', inkDark: '#07130d' },
  emerald: { label: 'Emerald', value: '#087f5b', dark: '#69dbb0', ink: '#ffffff', inkDark: '#04140e' },
  blue: { label: 'Blue', value: '#2463a6', dark: '#82b7ed', ink: '#ffffff', inkDark: '#08131f' },
  indigo: { label: 'Indigo', value: '#4b57a5', dark: '#aab3ff', ink: '#ffffff', inkDark: '#0d1024' },
  violet: { label: 'Violet', value: '#73509b', dark: '#c8a8e8', ink: '#ffffff', inkDark: '#170f21' },
  coral: { label: 'Coral', value: '#a94d45', dark: '#ffaaa2', ink: '#ffffff', inkDark: '#220b09' },
  amber: { label: 'Amber', value: '#8a6518', dark: '#e9c56b', ink: '#ffffff', inkDark: '#1d1503' },
  monochrome: { label: 'Monochrome', value: '#3f4942', dark: '#c7cec9', ink: '#ffffff', inkDark: '#10130f' },
}

// Home is a twelve-column board. `size` is the card's width on a desktop screen; phones stack
// everything in the same order. `portfolio` cards need holdings and stay off the board without them.
export const WIDGET_SIZES = { small: 'Third', medium: 'Half', large: 'Two thirds', full: 'Full' }

export const DEFAULT_WIDGETS = [
  { id: 'portfolio-summary', label: 'Picture and headline', visible: true, order: 0, size: 'full', locked: true },
  { id: 'holdings', label: 'What you own', visible: true, order: 1, size: 'medium', portfolio: true },
  { id: 'top-signal', label: 'Top research', visible: true, order: 2, size: 'medium' },
  { id: 'best-buys', label: 'Best buys of the month', visible: true, order: 3, size: 'full' },
  { id: 'versus-market', label: 'You against the S&P 500', visible: true, order: 4, size: 'large', portfolio: true },
  { id: 'briefs', label: 'In brief', visible: true, order: 5, size: 'small' },
  { id: 'performance-chart', label: 'Performance chart', visible: true, order: 6, size: 'large', portfolio: true },
  { id: 'metric-grid', label: 'Portfolio score', visible: true, order: 7, size: 'small', portfolio: true },
  { id: 'market-listings', label: 'Market listings', visible: true, order: 8, size: 'full' },
  { id: 'market-summary', label: 'Market strip', visible: true, order: 9, size: 'full' },
  { id: 'action-needed', label: 'Holdings to review', visible: true, order: 10, size: 'small', portfolio: true },
  { id: 'allocation', label: 'Sector allocation', visible: true, order: 11, size: 'large', portfolio: true },
  { id: 'holding-changes', label: 'What changed in your holdings', visible: true, order: 12, size: 'full', portfolio: true },
  { id: 'discover', label: 'Worth a look today', visible: true, order: 13, size: 'full' },
  { id: 'heatmap', label: 'Sector heatmap', visible: true, order: 14, size: 'medium', portfolio: true },
  { id: 'market-backdrop', label: 'Economic backdrop', visible: true, order: 15, size: 'medium' },
  { id: 'dip-watch', label: 'Buying the dip', visible: true, order: 16, size: 'full' },
  { id: 'screens', label: 'Focused screens', visible: true, order: 17, size: 'full' },
  { id: 'projection', label: 'Long-range projection', visible: true, order: 18, size: 'large', portfolio: true },
  { id: 'opportunity', label: 'Versus benchmarks', visible: true, order: 19, size: 'small', portfolio: true },
  { id: 'watchlist-preview', label: 'Watchlist', visible: true, order: 20, size: 'small' },
  { id: 'evidence', label: 'Performance evidence', visible: true, order: 21, size: 'large', portfolio: true },
]

export const DEFAULT_PREFERENCES = {
  version: 8,
  medium: DEFAULT_MEDIUM_DURING_BUILD,
  entrySkip: {},
  ...DEFAULT_LOOK,
  savedLooks: [],
  greetingName: '',
  numberFormat: 'automatic',
  privacyMode: false,
  chartStyle: 'area',
  chartLineWeight: 'standard',
  chartGrid: 'standard',
  defaultChartPeriod: '1M',
  defaultLandingPage: 'report',
  holdingSort: { key: 'allocation', direction: 'desc' },
  defaultBenchmark: 'SPY',
  defaultBenchmarks: ['SPY', 'QQQ', 'VTI'],
  suggestedActionsDefault: 'collapsed',
  mobileResearchView: 'visual',
  watchlistSizingMode: modelSettings.watchlist_setup.default_sizing_mode,
  forecast: { horizonYears: 5, recurringAnnual: 0, birthDate: '', currentAge: 30, retirementAge: 65 },
  chartAnimation: 'system',
  reducedMotion: 'system',
  higherContrast: false,
  largerChartLabels: false,
  widgets: DEFAULT_WIDGETS,
}

const PreferencesContext = createContext(null)

export function validatePreferences(raw) {
  if (!raw || typeof raw !== 'object') return DEFAULT_PREFERENCES
  const pick = (value, allowed, fallback) => allowed.includes(value) ? value : fallback
  // v7 -> v8 is the daily paper redesign. Everyone lands on the new default look once, and card positions
  // restart because Home is a new page; which cards were hidden carries over. A v7 look is kept
  // under "Your looks" so it is one tap away. A device set to follow the system, and every
  // non-appearance preference, is left alone.
  const beforeRedesign = !(Number(raw.version) >= 8)
  const previousLook = beforeRedesign && Number(raw.version) === 7 ? { ...DEFAULT_LOOK, layout: 'sky', ...sanitizeLook(raw, Object.keys(ACCENTS)) } : null
  const look = beforeRedesign
    ? { ...DEFAULT_LOOK, ...sanitizeLook({ density: raw.density, accentColor: raw.accentColor === 'valuesignal' ? 'palette' : raw.accentColor }, Object.keys(ACCENTS)),
      theme: raw.lightThemeDefault && raw.theme === 'system' ? 'system' : DEFAULT_LOOK.theme }
    : { ...DEFAULT_LOOK, ...sanitizeLook(raw, Object.keys(ACCENTS)) }
  const savedLooks = [...(Array.isArray(raw.savedLooks) ? raw.savedLooks : []), ...(previousLook ? [{ name: 'Before the paper', look: previousLook }] : [])]
    .filter((item) => item && typeof item.name === 'string' && item.name.trim())
    .slice(0, MAX_SAVED_LOOKS)
    .map((item) => ({ name: item.name.trim().slice(0, 28), look: { ...DEFAULT_LOOK, ...sanitizeLook(item.look, Object.keys(ACCENTS)) } }))
  const storedWidgets = Array.isArray(raw.widgets) ? raw.widgets : []
  const restored = DEFAULT_WIDGETS.map((fallback, index) => {
    const stored = storedWidgets.find((item) => item?.id === fallback.id)
    return {
      ...fallback,
      visible: fallback.locked ? true : stored?.visible !== false,
      order: !beforeRedesign && Number.isInteger(stored?.order) ? stored.order : index,
      size: beforeRedesign ? fallback.size : pick(stored?.size, Object.keys(WIDGET_SIZES), fallback.size),
    }
  })
  const isNew = (item) => !storedWidgets.some((stored) => stored?.id === item.id)
  // A card added since the reader last arranged Home goes after the one it follows by default, so
  // it never disturbs their order.
  const arranged = restored.filter((item) => beforeRedesign || !isNew(item)).sort((a, b) => a.order - b.order)
  if (!beforeRedesign) restored.forEach((item, index) => {
    if (isNew(item)) arranged.splice(index ? arranged.findIndex((other) => other.id === DEFAULT_WIDGETS[index - 1].id) + 1 : 0, 0, item)
  })
  const widgets = arranged.map((item, order) => ({ ...item, order }))
  const birthDate = isValidBirthDate(raw.forecast?.birthDate) ? raw.forecast.birthDate : ''
  const calculatedAge = calculateAge(birthDate)
  const currentAge = calculatedAge ?? Math.max(0, Math.min(120, Number(raw.forecast?.currentAge) || 30))
  const retirementAge = pick(Number(raw.forecast?.retirementAge), RETIREMENT_AGES, 65)
  const allowedBenchmarks = ['SPY', 'QQQ', 'DIA', 'IWM', 'VTI', 'VEA', 'VWO', 'VXUS']
  const legacyBenchmark = pick(raw.defaultBenchmark, allowedBenchmarks, 'SPY')
  const storedBenchmarks = Array.isArray(raw.defaultBenchmarks)
    ? raw.defaultBenchmarks
    : [legacyBenchmark, 'QQQ', 'VTI']
  const defaultBenchmarks = [...new Set(storedBenchmarks.filter((symbol) => allowedBenchmarks.includes(symbol)))].slice(0, 3)
  if (!defaultBenchmarks.length) defaultBenchmarks.push('SPY')

  const storedEntrySkip = raw.entrySkip && typeof raw.entrySkip === 'object' ? raw.entrySkip : {}
  const entrySkip = Object.fromEntries(
    Object.entries(storedEntrySkip).filter(([id]) => isKnownMedium(id)).map(([id, value]) => [id, Boolean(value)])
  )

  return {
    ...DEFAULT_PREFERENCES,
    ...raw,
    version: 8,
    // v5 -> v6: no `medium` key existed before. An older stored blob has no field to migrate
    // from, so it just falls back to the same build-time default a first-ever visit gets —
    // this is additive, not lossy: nothing a v5 blob held is dropped.
    medium: isKnownMedium(raw.medium) ? raw.medium : DEFAULT_MEDIUM_DURING_BUILD,
    entrySkip,
    ...look,
    lightThemeDefault: true,
    savedLooks,
    greetingName: typeof raw.greetingName === 'string' ? raw.greetingName.slice(0, 24) : '',
    numberFormat: pick(raw.numberFormat, ['full', 'compact', 'automatic'], 'automatic'),
    chartStyle: pick(raw.chartStyle, ['line', 'area', 'step'], 'area'),
    chartLineWeight: pick(raw.chartLineWeight, ['thin', 'standard', 'bold'], 'standard'),
    chartGrid: pick(raw.chartGrid, ['minimal', 'standard', 'hidden'], 'standard'),
    defaultChartPeriod: pick(raw.defaultChartPeriod, ['1H', '1D', '1W', '1M', '3M', '6M', 'YTD', '1Y', 'All'], '1M'),
    defaultLandingPage: pick(raw.defaultLandingPage, ['report'], 'report'),
    holdingSort: {
      key: pick(raw.holdingSort?.key === 'gainPct' ? 'return' : raw.holdingSort?.key, ['allocation', 'ticker', 'company', 'signal', 'value', 'gain', 'return', 'score', 'rating', 'trend', 'shares', 'cost', 'price', 'purchaseDate'], 'allocation'),
      direction: pick(raw.holdingSort?.direction, ['asc', 'desc'], 'desc'),
    },
    defaultBenchmark: defaultBenchmarks[0],
    defaultBenchmarks,
    suggestedActionsDefault: pick(raw.suggestedActionsDefault, ['collapsed', 'expanded'], 'collapsed'),
    mobileResearchView: pick(raw.mobileResearchView, ['visual', 'detailed'], 'visual'),
    watchlistSizingMode: pick(raw.watchlistSizingMode, ['capped', 'inverse-volatility'], modelSettings.watchlist_setup.default_sizing_mode),
    forecast: {
      horizonYears: pick(Number(raw.forecast?.horizonYears), [1, 3, 5, 10, 15, 20, 25, 30], 5),
      recurringAnnual: Math.max(0, Number(raw.forecast?.recurringAnnual) || 0),
      birthDate,
      currentAge,
      retirementAge,
    },
    chartAnimation: pick(raw.chartAnimation, ['system', 'on', 'reduced', 'off'], 'system'),
    reducedMotion: pick(raw.reducedMotion, ['system', 'on', 'off'], 'system'),
    privacyMode: Boolean(raw.privacyMode),
    higherContrast: Boolean(raw.higherContrast),
    largerChartLabels: Boolean(raw.largerChartLabels),
    widgets,
  }
}

function readPreferences() {
  try { return validatePreferences(JSON.parse(localStorage.getItem(PREFERENCES_KEY))) }
  catch { return DEFAULT_PREFERENCES }
}

export function PreferencesProvider({ children }) {
  const [preferences, setPreferences] = useState(readPreferences)
  const [systemDark, setSystemDark] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false)

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!media) return undefined
    const update = (event) => setSystemDark(event.matches)
    media.addEventListener?.('change', update)
    return () => media.removeEventListener?.('change', update)
  }, [])

  const resolvedTheme = preferences.theme === 'system' ? (systemDark ? 'dark' : 'light') : preferences.theme

  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.theme = resolvedTheme
    root.dataset.surface = preferences.surfaceStyle
    root.dataset.corners = preferences.cornerStyle
    root.dataset.density = preferences.density
    root.dataset.glass = preferences.glass
    root.dataset.page = preferences.layout
    root.dataset.print = preferences.picturePrint
    root.dataset.nav = preferences.navStyle
    root.dataset.typeface = preferences.typeface
    root.dataset.contrast = preferences.higherContrast ? 'high' : 'standard'
    root.dataset.motion = preferences.reducedMotion
    root.dataset.chartGrid = preferences.chartGrid
    root.dataset.chartWeight = preferences.chartLineWeight
    root.dataset.chartStyle = preferences.chartStyle
    root.dataset.chartAnimation = preferences.chartAnimation
    root.dataset.chartLabels = preferences.largerChartLabels ? 'large' : 'standard'
    const isDark = resolvedTheme === 'dark'
    // The inline accent write beats ANY stylesheet rule, including a non-Classic medium's own
    // token CSS — so it is published only when the active medium's manifest declares
    // `acceptsAccent: true` (Classic, today, is the only one). Every other medium gets its
    // palette from its own tokens.css alone; publishing here would silently repaint it.
    const mediumMeta = getMediumMeta(preferences.medium)
    if (mediumMeta?.acceptsAccent) {
      const fixedAccent = ACCENTS[preferences.accentColor]
      const tokens = lookTokens({
        palette: preferences.palette,
        mode: resolvedTheme,
        accent: preferences.accentColor === 'custom' ? preferences.customAccent : fixedAccent && (isDark ? fixedAccent.dark : fixedAccent.value),
        glass: preferences.glass,
        typeface: preferences.typeface,
      })
      for (const [name, tokenValue] of Object.entries(tokens)) root.style.setProperty(name, tokenValue)
      const canvas = tokens['--surface-canvas-bg']
      document.getElementById('theme-color-meta')?.setAttribute('content', canvas)
      try { localStorage.setItem(PAINT_KEY, canvas) } catch { /* storage can be unavailable */ }
    } else {
      for (const name of LOOK_TOKEN_NAMES) root.style.removeProperty(name)
      document.getElementById('theme-color-meta')?.setAttribute('content', mediumMeta?.themeColor || (isDark ? '#0b100e' : '#eceff0'))
    }
    root.style.removeProperty('background')
    if (mediumMeta?.acceptsAccent) root.style.colorScheme = isDark ? 'dark' : 'light'
    try { localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences)) } catch { /* storage can be unavailable */ }
  }, [preferences, resolvedTheme])

  const value = useMemo(() => ({
    preferences,
    resolvedTheme,
    updatePreferences: (patch) => setPreferences((current) => validatePreferences({ ...current, ...patch })),
    setWidgets: (widgets) => setPreferences((current) => validatePreferences({ ...current, widgets })),
    applyLook: (look) => setPreferences((current) => validatePreferences({
      ...current, ...Object.fromEntries(LOOK_KEYS.filter((key) => key in look).map((key) => [key, look[key]])),
    })),
    resetAppearance: () => setPreferences((current) => validatePreferences({ ...current, ...DEFAULT_LOOK })),
    resetAll: () => setPreferences(DEFAULT_PREFERENCES),
  }), [preferences, resolvedTheme])

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>
}

export function usePreferences() {
  const value = useContext(PreferencesContext)
  if (!value) throw new Error('usePreferences must be used within PreferencesProvider')
  return value
}

/** Safe outside the provider: a dial rendered by another medium just gets the default style. */
export function useGaugeStyle() {
  return useContext(PreferencesContext)?.preferences.gaugeStyle || DEFAULT_LOOK.gaugeStyle
}

export function formatPreferenceMoney(value, mode = 'automatic') {
  if (!Number.isFinite(Number(value))) return '–'
  const number = Number(value)
  const compact = mode === 'compact' || (mode === 'automatic' && Math.abs(number) >= 100_000)
  return new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD', notation: compact ? 'compact' : 'standard',
    minimumFractionDigits: compact ? 1 : 2, maximumFractionDigits: compact ? 1 : 2,
  }).format(number)
}
