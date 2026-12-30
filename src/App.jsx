import '@fontsource-variable/bodoni-moda/standard.css'
import '@fontsource-variable/source-serif-4/wght.css'
import '@fontsource-variable/source-serif-4/wght-italic.css'
import '@fontsource-variable/schibsted-grotesk/wght.css'
import '@fontsource-variable/mona-sans/wdth.css'
import '@fontsource-variable/newsreader/wght.css'
import '@fontsource-variable/martian-mono/wght.css'
import '@fontsource-variable/geist/wght.css'
import { Suspense, useEffect, useRef, useState, lazy } from 'react'
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import Dashboard from './pages/Dashboard.jsx'
import { DataStatus } from './components/DataStatus.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import Icon from './components/Icons.jsx'
import { MobileSheet } from './components/MobileSheet.jsx'
import { AuthProvider as FirebaseAuthProvider, useAuth } from './lib/FirebaseAuthContext.jsx'
import { usePreferences } from './lib/PreferencesContext.jsx'
import ModelVersionFooter from './components/ModelVersionFooter.jsx'
import AlertBadge from './components/AlertBadge.jsx'
import EditionLine, { MastheadEar } from './components/Dateline.jsx'
import { PageTurn } from './components/Paper.jsx'
import Backdrop from './components/Backdrop.jsx'
import StudioPanel from './components/StudioPanel.jsx'
import RouteLoading from './components/RouteLoading.jsx'

// Dashboard is the landing route on a phone opening this cold on cellular, so it ships eager.
// Every other page loads on demand – keeps first paint off the weight of pages the visit may
// never touch (Finances, ETF comparisons, shadow portfolios, political trades, etc).
const loadPicks = () => import('./pages/Picks.jsx')
const loadPortfolio = () => import('./pages/Portfolio.jsx')
const Picks = lazy(loadPicks)
const PolicyRadar = lazy(() => import('./pages/PolicyRadar.jsx'))
const Watchlist = lazy(() => import('./pages/Watchlist.jsx'))
const Methodology = lazy(() => import('./pages/Methodology.jsx'))
const Glossary = lazy(() => import('./pages/Glossary.jsx'))
const Portfolio = lazy(loadPortfolio)
const Finances = lazy(() => import('./pages/Finances.jsx'))
const Planning = lazy(() => import('./pages/Planning.jsx'))
const ResearchScreen = lazy(() => import('./pages/ResearchScreen.jsx'))
const SwingScreen = lazy(() => import('./pages/SwingScreen.jsx'))
const FastGrowthScreen = lazy(() => import('./pages/FastGrowthScreen.jsx'))
const OptionsScreen = lazy(() => import('./pages/OptionsScreen.jsx'))
const CatalystScreen = lazy(() => import('./pages/CatalystScreen.jsx'))
const StrategyScreen = lazy(() => import('./pages/StrategyScreen.jsx'))
const ThemeExposureScreen = lazy(() => import('./pages/ThemeExposureScreen.jsx'))
const ShadowPortfolios = lazy(() => import('./pages/ShadowPortfolios.jsx'))
const BacktestComparison = lazy(() => import('./pages/BacktestComparison.jsx'))
const StrategyLab = lazy(() => import('./pages/StrategyLab.jsx'))
const MonthlyBuys = lazy(() => import('./pages/MonthlyBuys.jsx'))
const LiveValidation = lazy(() => import('./pages/LiveValidation.jsx'))
const EarlySessionResearch = lazy(() => import('./pages/EarlySessionResearch.jsx'))
const PoliticalTrading = lazy(() => import('./pages/PoliticalTrading.jsx'))
const InstitutionalActivity = lazy(() => import('./pages/InstitutionalActivity.jsx'))
const InsideInformation = lazy(() => import('./pages/InsideInformation.jsx'))
const Settings = lazy(() => import('./pages/Settings.jsx'))
const Search = lazy(() => import('./pages/Search.jsx'))
const Diversification = lazy(() => import('./pages/Diversification.jsx'))
const Insights = lazy(() => import('./pages/Insights.jsx'))
const Alerts = lazy(() => import('./pages/Alerts.jsx'))
const Markets = lazy(() => import('./pages/Markets.jsx'))
const HUDDemo = lazy(() => import('./pages/HUDDemo.jsx'))
// The /v2 medium shell and the Phase 3 e2e-harness diagnostic route live in MediumApp.jsx now —
// main.jsx's bootstrap() picks that root instead of this one for /v2 and /e2e-harness paths, so
// App.jsx (and everything it statically imports, FirebaseAuthContext.jsx included) is never
// bundler-reachable from a medium's cold load. See MediumApp.jsx's own header comment.

// Flat strategy paths that predate the Options tab, kept alive as redirects into it.
const OPTIONS_STRATEGY_IDS = [
  'short-term-trades', 'covered-call', 'cash-secured-put', 'protective-put',
  'collar', 'vertical-spread', 'advanced-strategies',
]

const NAV_GROUPS = [
  {
    label: 'Research', icon: 'research',
    items: [
      { to: '/research', label: 'Research overview', icon: 'research' },
      { to: '/search', label: 'Stock search', icon: 'search' },
      { to: '/lab', label: 'Strategy lab', icon: 'finances' },
      { to: '/screens/monthly', label: 'Monthly buys', icon: 'market' },
      { to: '/screens/swing', label: 'Swing screen', icon: 'market' },
      { to: '/screens/fast-growth', label: 'Growth screens', icon: 'market' },
      { to: '/screens/options', label: 'Options screens', icon: 'market' },
      { to: '/screens/themes', label: 'Theme exposure', icon: 'research' },
      { to: '/screens/politics', label: 'Political trades', icon: 'method' },
      { to: '/screens/institutional', label: 'Institutional activity', icon: 'method' },
      { to: '/screens/early-session', label: 'Early session', icon: 'market' },
      { to: '/screens/shadow', label: 'Shadow portfolios', icon: 'market' },
    ],
  },
  {
    label: 'Figures', icon: 'finances',
    items: [
      { to: '/portfolio/insights', label: 'Portfolio figures', icon: 'market' },
      { to: '/portfolio/diversification', label: 'Diversification', icon: 'portfolio' },
      { to: '/screens/backtests', label: 'Backtest comparison', icon: 'market' },
      { to: '/screens/validation', label: 'Live validation', icon: 'market' },
      { to: '/finances', label: 'Financial stats', icon: 'finances' },
      { to: '/planning', label: 'Planning figures', icon: 'finances' },
    ],
  },
]

const NAV_MORE = {
  label: 'More', icon: 'more',
  items: [
    // /market is the news reader, not a second markets page; the label says what it actually is.
    { to: '/news', label: 'News', icon: 'method' },
    { to: '/watchlist', label: 'Watchlist', icon: 'watchlist' },
    { to: '/alerts', label: 'Alerts', icon: 'bell' },
    { to: '/methodology', label: 'Methodology', icon: 'method' },
    { to: '/glossary', label: 'Glossary', icon: 'glossary' },
    { to: '/settings', label: 'Settings', icon: 'settings' },
  ],
}

const ROUTE_PRELOADERS = {
  '/research': loadPicks,
  '/portfolio': loadPortfolio,
}

function preloadRoute(path) {
  ROUTE_PRELOADERS[path]?.().catch(() => {
    // Navigation still owns recovery if a speculative preload loses its connection.
  })
}

function CloudDataUnavailable({ feature }) {
  const { authError, retryAuth } = useAuth()
  return <section className="report-empty-state">
    <span className="eyebrow">{feature}</span>
    <h1>Cloud data is offline</h1>
    <p>{authError || 'Firebase is still connecting to your solo workspace.'}</p>
    <button type="button" className="primary-button" onClick={retryAuth}>Reconnect Firebase</button>
  </section>
}

// This root's <Routes> doesn't define /v2 or /e2e-harness at all any more (Phase 4, NOTES.md —
// main.jsx's bootstrap() picks MediumApp.jsx for those instead), so a soft <Navigate> can't reach
// them. No current UI links from Classic into a medium (no picker in Settings yet), but if one
// is ever added, this hands off via the one hard reload main.jsx needs to pick the other root,
// rather than silently swallowing it into the catch-all's default "back to Home" redirect.
function NotFoundOrMedium() {
  const { pathname, search } = useLocation()
  const isMediumRoute = pathname.startsWith('/v2') || pathname.startsWith('/e2e-harness')
  useEffect(() => {
    if (isMediumRoute) window.location.assign(pathname + search)
  }, [isMediumRoute, pathname, search])
  return isMediumRoute ? <RouteLoading pathname={pathname} /> : <Navigate to="/" replace />
}

export const MOBILE_NAV = [
  { to: '/', label: 'Home', icon: 'overview', end: true },
  { to: '/portfolio', label: 'Portfolio', icon: 'portfolio' },
  { to: '/research', label: 'Research', icon: 'research' },
  { to: '/markets', label: 'Markets', icon: 'market' },
  { action: 'menu', label: 'More', icon: 'more' },
]

// Routes already one tap away on the mobile tab bar - left out of the "More" menu so it
// isn't just a second way to reach the same four screens.
const MOBILE_TAB_PATHS = new Set(MOBILE_NAV.filter((item) => item.to).map((item) => item.to))

function isMobileTabActive(pathname) {
  if (pathname === '/') return true
  return [...MOBILE_TAB_PATHS].some((to) => to !== '/' && (pathname === to || pathname.startsWith(`${to}/`)))
}

function MobileMoreMenu({ open, onClose, onCustomize }) {
  const moreGroups = [...NAV_GROUPS, NAV_MORE]
    .map((group) => ({ ...group, items: group.items.filter((item) => !MOBILE_TAB_PATHS.has(item.to)) }))
  return (
    <MobileSheet open={open} title="More" onClose={onClose} className="mobile-more-sheet">
      <button type="button" className="primary-button mobile-customize-button" onClick={() => { onClose(); onCustomize() }}>
        <Icon name="palette" size={17} /> Customize the look
      </button>
      <nav className="mobile-more-nav" aria-label="More screens">
        {moreGroups.map((group) => (
          <div className="mobile-more-group" key={group.label}>
            <span className="mobile-more-group-title"><Icon name={group.icon} size={14} />{group.label}</span>
            {group.items.map((item) => (
              <NavLink key={item.to} to={item.to} onClick={onClose}
                onPointerEnter={() => preloadRoute(item.to)} onFocus={() => preloadRoute(item.to)}
                className={({ isActive }) => `mobile-more-link${isActive ? ' active' : ''}`}>
                <Icon name={item.icon} size={16} /><span>{item.label}</span>
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
    </MobileSheet>
  )
}

function NavGroupDropdown({ group, pathname }) {
  const detailsRef = useRef(null)
  const active = group.items.some((item) => pathname === item.to || pathname.startsWith(`${item.to}/`))
  const close = () => { if (detailsRef.current) detailsRef.current.open = false }

  // Escape closes the open menu and hands focus back to the button that opened it.
  const onKeyDown = (event) => {
    if (event.key !== 'Escape' || !detailsRef.current?.open) return
    event.stopPropagation()
    close()
    detailsRef.current.querySelector('summary')?.focus()
  }

  useEffect(() => {
    const onDocumentClick = (event) => {
      if (detailsRef.current && !detailsRef.current.contains(event.target)) detailsRef.current.open = false
    }
    document.addEventListener('click', onDocumentClick)
    return () => document.removeEventListener('click', onDocumentClick)
  }, [])

  return (
    <details className={`nav-group${active ? ' active' : ''}`} ref={detailsRef} onKeyDown={onKeyDown}>
      <summary><Icon name={group.icon} size={17} /><span>{group.label}</span><Icon name="chevron" size={12} className="nav-group-chevron" /></summary>
      <div>{group.items.map((item) => <NavLink key={item.to} to={item.to} onClick={close}
        onPointerEnter={() => preloadRoute(item.to)} onFocus={() => preloadRoute(item.to)}
        className={({ isActive }) => `nav-sublink${isActive ? ' active' : ''}`}><Icon name={item.icon} size={15} /><span>{item.label}</span></NavLink>)}</div>
    </details>
  )
}

const studioTabFor = (search) => ({ 1: 'cards', look: 'look' })[new URLSearchParams(search).get('customize')] || null
// These live under /portfolio but belong to the Figures menu, which lights up instead.
const inFigures = (pathname) => NAV_GROUPS[1].items.some((item) => pathname.startsWith(item.to))
const navClass = ({ isActive }) => `navlink${isActive ? ' active' : ''}`

function AppContent() {
  const { currentUser, loading, authError, retryAuth } = useAuth()
  const { preferences, updatePreferences } = usePreferences()
  const { pathname, search } = useLocation()
  const [moreMenuOpen, setMoreMenuOpen] = useState(false)
  const [studio, setStudio] = useState(() => studioTabFor(search))
  const navigate = useNavigate()
  const isHome = pathname === '/'
  const closeStudio = () => {
    setStudio(null)
    // Otherwise a reload would open the panel again.
    const params = new URLSearchParams(search)
    if (params.has('customize')) { params.delete('customize'); navigate({ pathname, search: params.toString() }, { replace: true }) }
  }
  const portfolioPreview = import.meta.env.DEV && new URLSearchParams(search).get('portfolioPreview') === '1'

  useEffect(() => { setMoreMenuOpen(false) }, [pathname])

  // The menu line is clear over the sky and gains a ground of its own once the page moves.
  useEffect(() => {
    const onScroll = () => { document.documentElement.toggleAttribute('data-scrolled', window.scrollY > 24) }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  // Settings links here with ?customize=1 (cards) or ?customize=look; the same link has to work when Home is already open.
  useEffect(() => {
    if (studioTabFor(search)) setStudio(studioTabFor(search))
  }, [search])

  useEffect(() => {
    const preload = () => {
      preloadRoute('/research')
      preloadRoute('/portfolio')
    }
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(preload, { timeout: 2500 })
      return () => window.cancelIdleCallback(id)
    }
    const id = window.setTimeout(preload, 1200)
    return () => window.clearTimeout(id)
  }, [])

  const cloudPage = (feature, pathname, page) => loading
    ? <RouteLoading pathname={pathname} />
    : currentUser || (portfolioPreview && feature.startsWith('Portfolio')) ? page : <CloudDataUnavailable feature={feature} />

  const barActions = <div className="bar-actions">
    <NavLink className="icon-button" to="/search" aria-label="Search stocks"><Icon name="search" /></NavLink>
    {currentUser && <AlertBadge />}
    <button type="button" className="icon-button" onClick={() => updatePreferences({ privacyMode: !preferences.privacyMode })}
      aria-pressed={preferences.privacyMode} aria-label={preferences.privacyMode ? 'Show balances' : 'Hide balances'}>
      <Icon name={preferences.privacyMode ? 'eye-off' : 'eye'} />
    </button>
    <button type="button" className="icon-button customize-button" onClick={() => (studio ? closeStudio() : setStudio('look'))}
      aria-expanded={Boolean(studio)} aria-label="Customize the look">
      <Icon name="palette" /><span aria-hidden="true">Customize</span>
    </button>
  </div>

  return (
    <div className={`shell${isHome ? ' shell--home' : ''}`} data-auth-resolving={loading ? 'true' : 'false'}>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Backdrop home={isHome} pathname={pathname} />
      <header className="app-bar">
        {preferences.layout === 'paper' && <MastheadEar pathname={pathname} weather={preferences.backdrop === 'sky' && preferences.skyWeather} skyTime={preferences.skyTime} />}
        <NavLink to="/" className="brand-lockup" aria-label="ValueSignal overview">
          <svg className="brand-glyph" viewBox="0 0 32 32" aria-hidden="true">
            <circle cx="21.5" cy="9" r="4.5" />
            <path d="M2 26 11 12l5.5 8 3-4L30 26" />
          </svg>
          <span className="brand">Value<em>Signal</em></span>
        </NavLink>
        {barActions}
      </header>
      {preferences.layout === 'paper' && <EditionLine />}
      <nav className="desktop-nav" aria-label="Primary navigation">
        <NavLink to="/" end className={navClass}><Icon name="overview" size={18} /><span>Home</span></NavLink>
        <NavLink to="/portfolio" onPointerEnter={() => preloadRoute('/portfolio')} onFocus={() => preloadRoute('/portfolio')} className={({ isActive }) => navClass({ isActive: isActive && !inFigures(pathname) })}><Icon name="portfolio" size={18} /><span>Portfolio</span></NavLink>
        <NavGroupDropdown group={NAV_GROUPS[0]} pathname={pathname} />
        <NavLink to="/markets" className={navClass}><Icon name="market" size={18} /><span>Markets</span></NavLink>
        <NavGroupDropdown group={NAV_GROUPS[1]} pathname={pathname} />
        <NavGroupDropdown group={NAV_MORE} pathname={pathname} />
      </nav>

      <main id="main-content" className="content" tabIndex="-1">
        {authError && <div className="cloud-session-error" role="alert">
          <span><strong>Cloud data is offline.</strong> Portfolio, finances, and alerts could not connect to Firebase.</span>
          <button type="button" className="text-button" onClick={retryAuth}>Try again</button>
        </div>}
        <DataStatus />
        <ErrorBoundary key={pathname} pageName={pathname.startsWith('/portfolio') ? 'Portfolio' : pathname.startsWith('/research') ? 'Research' : 'This page'}>
        <Suspense fallback={<RouteLoading pathname={pathname} />}>
        <Routes>
          <Route path="/" element={<Dashboard onCustomize={() => setStudio('cards')} />} />
          {import.meta.env.DEV && <Route path="/hud-demo" element={<HUDDemo />} />}
          <Route path="/research" element={<Picks />} />
          <Route path="/search" element={<Search />} />
          <Route path="/news" element={<PolicyRadar />} />
          {/* /market (singular) was easily confused with /markets (live index/sector data below) - kept as a redirect for old links */}
          <Route path="/market" element={<Navigate to="/news" replace />} />
          <Route path="/markets" element={<Markets />} />
          <Route path="/portfolio" element={cloudPage('Portfolio', '/portfolio', <Portfolio view="summary" />)} />
          <Route path="/portfolio/performance" element={cloudPage('Portfolio performance', '/portfolio', <Portfolio view="performance" />)} />
          <Route path="/portfolio/data-overview" element={cloudPage('Portfolio data overview', '/portfolio', <Portfolio view="data" />)} />
          <Route path="/portfolio/diversification" element={cloudPage('Portfolio diversification', '/portfolio', <Diversification />)} />
          <Route path="/portfolio/insights" element={cloudPage('Portfolio insights', '/portfolio', <Insights />)} />
          <Route path="/finances" element={cloudPage('Finances', '/finances', <Finances />)} />
          <Route path="/planning" element={cloudPage('Planning', '/planning', <Planning />)} />
          <Route path="/screens/swing" element={<SwingScreen />} />
          <Route path="/screens/fast-growth" element={<FastGrowthScreen />} />
          <Route path="/screens/options" element={<OptionsScreen />} />
          <Route path="/screens/options/short-term-trades" element={<StrategyScreen id="short-term-trades" />} />
          <Route path="/screens/options/covered-call" element={<StrategyScreen id="covered-call" />} />
          <Route path="/screens/options/cash-secured-put" element={<StrategyScreen id="cash-secured-put" />} />
          <Route path="/screens/options/protective-put" element={<StrategyScreen id="protective-put" />} />
          <Route path="/screens/options/collar" element={<StrategyScreen id="collar" />} />
          <Route path="/screens/options/vertical-spread" element={<StrategyScreen id="vertical-spread" />} />
          <Route path="/screens/options/advanced-strategies" element={<StrategyScreen id="advanced-strategies" />} />
          {OPTIONS_STRATEGY_IDS.map((id) => (
            <Route key={id} path={`/screens/${id}`}
              element={<Navigate to={`/screens/options/${id}`} replace />} />
          ))}
          <Route path="/screens/pre-breakout" element={<ResearchScreen file="screens/pre-breakout.json" eyebrow="Research filter, prospective clock not yet started" title="Pre-breakout" description="Fundamental inflection, momentum/relative strength, and insider/short-interest flow, equal-weighted into one composite. No out-of-sample record — see the coverage note below before reading anything into a rank." />} />
          <Route path="/screens/catalyst" element={<CatalystScreen />} />
          <Route path="/screens/momentum" element={<ResearchScreen file="screens/momentum.json" eyebrow="Monthly sleeve" title="Momentum" description="Exact month-end, skip-month price momentum with liquidity gates, hysteresis, and portfolio-level risk controls." />} />
          <Route path="/screens/quality-value" element={<ResearchScreen file="screens/quality-value.json" eyebrow="Quarterly screen" title="Quality at valuation lows" description="Cheapness versus applicable own-history multiples, peer value, business quality, distress, and forward-revision gates. The own-history window is only as deep as the collected point-in-time record, and every row publishes the window it was measured over." />} />
          <Route path="/screens/earnings" element={<ResearchScreen file="screens/earnings-timeliness.json" eyebrow="One-to-three-month horizon" title="Earnings timeliness" description="Point-in-time revisions, earnings information, price confirmation, industry breadth, and tradability–kept separate from structural quality." />} />
          <Route path="/screens/matrix" element={<ResearchScreen file="screens/structural-tactical.json" eyebrow="Two-axis research" title="Structural versus tactical matrix" description="Distinguishes durable business evidence from timely near-term information instead of blending their horizons." />} />
          <Route path="/screens/early-session" element={<EarlySessionResearch />} />
          <Route path="/screens/politics" element={<PoliticalTrading />} />
          <Route path="/screens/institutional" element={<InstitutionalActivity />} />
          <Route path="/screens/inside-information" element={<InsideInformation />} />
          <Route path="/screens/themes" element={<ThemeExposureScreen />} />
          <Route path="/lab" element={<StrategyLab />} />
          <Route path="/screens/monthly" element={<MonthlyBuys />} />
          <Route path="/screens/backtests" element={<BacktestComparison />} />
          <Route path="/screens/shadow" element={<ShadowPortfolios />} />
          <Route path="/screens/validation" element={<LiveValidation />} />
          <Route path="/watchlist" element={<Watchlist />} />
          <Route path="/methodology" element={<Methodology />} />
          <Route path="/glossary" element={<Glossary />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/alerts" element={cloudPage('Alerts', '/alerts', <Alerts />)} />
          <Route path="*" element={<NotFoundOrMedium />} />
        </Routes>
        </Suspense>
        </ErrorBoundary>
        {preferences.layout === 'paper' && <PageTurn pathname={pathname} />}
        <ModelVersionFooter />
      </main>

      <nav className="mobile-nav" aria-label="Mobile navigation">
        {MOBILE_NAV.map((item) => item.action === 'menu' ? (
            <button key="more" type="button"
              className={`mobile-nav-item${(moreMenuOpen || !isMobileTabActive(pathname)) ? ' active' : ''}`}
              aria-haspopup="dialog" aria-expanded={moreMenuOpen} onClick={() => setMoreMenuOpen(true)}>
              <span className="mobile-nav-icon"><Icon name={item.icon} size={18} /></span>
              <span>{item.label}</span>
            </button>
          ) : (
            <NavLink key={item.to} to={item.to} end={item.end}
              onPointerEnter={() => preloadRoute(item.to)} onFocus={() => preloadRoute(item.to)}
              className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`}>
              <span className="mobile-nav-icon"><Icon name={item.icon} size={18} /></span>
              <span>{item.label}</span>
            </NavLink>
        ))}
      </nav>
      <MobileMoreMenu open={moreMenuOpen} onClose={() => setMoreMenuOpen(false)} onCustomize={() => setStudio('look')} />
      {studio && <StudioPanel tab={studio} onTab={setStudio} onClose={closeStudio} />}
    </div>
  )
}

export default function App() {
  return <FirebaseAuthProvider><AppContent /></FirebaseAuthProvider>
}
