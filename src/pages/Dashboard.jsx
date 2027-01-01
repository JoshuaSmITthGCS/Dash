import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useData } from '../lib/useData.js'
import { useAuth } from '../lib/FirebaseAuthContext.jsx'
import { useFirebasePortfolio } from '../lib/useFirebasePortfolio.js'
import { usePlanAlerts } from '../lib/usePlanAlerts.js'
import { useWatchlist } from '../lib/useWatchlist.js'
import { useFirebaseFinances } from '../lib/useFirebaseFinances.js'
import { buildPortfolioPriceData, fillMissingQuotes, mergePortfolioQuotes, mergePositionSnapshots } from '../lib/portfolioPosition.js'
import { usePreferences, formatPreferenceMoney } from '../lib/PreferencesContext.jsx'
import { signedPct } from '../lib/formatters.js'
import {
  annualizeReturnPct, BENCHMARKS, compareBenchmarkSeries, concentrationLiquidityScore, currentHoldingsSeries, diversificationScore,
  enrichPortfolio, latestMarketDayReturn, performanceMetrics, portfolioScore,
  resilienceIndex, riskFreeAnnualRate, selectPeriod, sliceSeriesFrom,
} from '../lib/portfolioAnalytics.js'
import { Tier, Loading, Empty, Move, RefreshProgress } from '../components/Bits.jsx'
import GrowthChart from '../components/GrowthChart.jsx'
import DotPlot from '../components/DotPlot.jsx'
import InfoTag from '../components/InfoTag.jsx'
import CompanyLogo from '../components/CompanyLogo.jsx'
import Icon from '../components/Icons.jsx'
import { getRecommendation } from '../lib/recommendation.js'
import { usePortfolioTracking } from '../lib/usePortfolioTracking.js'
import { usePortfolioQuotes } from '../lib/usePortfolioQuotes.js'
import { liveTodayPortfolioReturn } from '../lib/afterHoursQuotes.js'
import { rankBreakoutInProgress, rankBuyingTheDip, rankGrowingEtfs, rankMomentum, rankReversal, rankValueTurnarounds } from '../lib/researchScreens.js'
import BuyingTheDipChart from '../components/BuyingTheDipChart.jsx'
import {
  currentHoldingsPerformanceSeriesForPeriod,
} from '../lib/portfolioPerformance.js'
import { PerformanceEvidenceSummary } from '../components/PerformanceMetrics.jsx'
import LiveTrackingCountdown from '../components/LiveTrackingCountdown.jsx'
import ProjectionPanel from '../components/ProjectionPanel.jsx'
import { applyAllocationAssumption, formatAnnualReturnTarget, normalizeAnnualReturnTarget, projectionConfig, selectProjectionReturnSource } from '../lib/projectionEngine.js'
import { useProjectionSimulation } from '../lib/useProjectionSimulation.js'
import { usePullToRefresh } from '../lib/usePullToRefresh.js'
import PullToRefreshIndicator from '../components/PullToRefreshIndicator.jsx'
import { useAdvisorRefresh } from '../lib/useAdvisorRefresh.js'
import { fidelityProjectionBaseline } from '../lib/referenceCashFlows.js'
import modelSettings from '../../pipeline/config/settings.json'
import { LIVE_TRACKING_START } from '../lib/liveTrackingAvailability.js'
import AllocationDonut from '../components/AllocationDonut.jsx'
import ScoreGauge from '../components/ScoreGauge.jsx'
import MarketHeatmap from '../components/MarketHeatmap.jsx'
import { sectorColor } from '../lib/sectorColors.js'
import Sparkline from '../components/Sparkline.jsx'
import HoldingsChanges from '../components/HoldingsChanges.jsx'
import { buildSceneData, publishSceneData, useSceneData } from '../lib/sceneData.js'
import { publishDayMove, skyHour, weatherFor } from '../lib/skyMood.js'
import { ridgeClearance, ridgeHeight } from '../lib/skyRenderer.js'
import { HOME_LAND } from '../components/LivingSky.jsx'
import CompanySky from '../components/CompanySky.jsx'
import { FrontStory, InsideIndex, MarketListings, NewsBriefs } from '../components/Paper.jsx'
import BestBuys from '../components/BestBuys.jsx'
import VersusMarket from '../components/VersusMarket.jsx'
import { dayAgainstMarket, frontStory, shortName } from '../lib/edition.js'
import { marketLineFor, marketSeries, signedPoints, versusMarket } from '../lib/marketComparison.js'
import { dailyMove, dailyMoveForPosition, marketType, rankDailySectors, rankDailyStocks } from '../lib/marketPresentation.js'

const DiscoverCard = lazy(() => import('../components/DiscoverCard.jsx'))
const PERIODS = ['1H', '1D', '1W', '1M', '3M', '1Y']
const PERIOD_LABELS = { '1H': 'Last hour', '1D': 'Today', '1W': 'Week', '1M': 'Month', '3M': '3 months', '1Y': 'Year' }
const interfaceConfig = modelSettings.interface
const fullDate = (value) => new Date(`${String(value).slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })

function SubScore({ label, result, note }) {
  return <article className="sub-score">
    <div><strong>{label}</strong><b>{result?.available ? result.score : '–'}</b></div>
    <i aria-hidden="true"><span style={{ width: `${result?.available ? result.score : 0}%` }} /></i>
    <p>{result?.available ? note : result?.reason || 'Not enough portfolio data yet.'}</p>
  </article>
}

function greetingFor(hour) {
  if (hour < 5) return 'Up late'
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

const COMPONENT_NAMES = {
  diversification: 'Diversification', resilience: 'Resilience', performance: 'Performance', benchmarkEfficiency: 'Benchmark efficiency',
  concentrationLiquidity: 'Concentration and liquidity', dataCompleteness: 'Data completeness',
}

/** Hands the day's move to the sky. Its own component so it can sit after the page's early returns. */
function DayWeather({ pct }) {
  useEffect(() => { publishDayMove(pct) }, [pct])
  return null
}

const PIN_COUNT = 4

/** The four largest holdings, standing on the front ridge of the living sky. */
function HoldingPins({ positions }) {
  const scene = useSceneData()
  const shape = scene?.portfolio || scene?.ridges?.[0]?.shape
  if (!shape) return null
  const seen = new Map()
  for (const position of positions) if (!seen.has(position.ticker)) seen.set(position.ticker, position)
  const largest = [...seen.values()].sort((a, b) => (b.allocationPct ?? 0) - (a.allocationPct ?? 0)).slice(0, PIN_COUNT)
  return <nav className="home-pins" aria-label="Largest holdings">
    {largest.map((position, index) => {
      const move = dailyMoveForPosition(position)
      const wide = 0.47 + index * 0.145
      const narrow = 0.1 + index * 0.235
      return <Link key={position.ticker} to="/portfolio" className="home-pin" style={{
        '--x': `${wide * 100}%`, '--y': `${ridgeHeight(shape, wide, HOME_LAND) * 100}%`, '--clear': `${ridgeClearance(shape, wide, 0.07, HOME_LAND) * 100}%`, '--rise': `${40 + Math.min(40, position.allocationPct || 0) * 2.4}px`,
        '--x-narrow': `${narrow * 100}%`, '--y-narrow': `${ridgeHeight(shape, narrow, HOME_LAND) * 100}%`, '--clear-narrow': `${ridgeClearance(shape, narrow, 0.2, HOME_LAND) * 100}%`, '--rise-narrow': `${18 + index % 2 * 50}px`,
      }}>
        <span><strong>{position.ticker}</strong>{move.pct == null ? 'No quote' : <><i aria-hidden="true">{move.pct >= 0 ? '▲' : '▼'}</i> {Math.abs(move.pct).toFixed(2)}%<span className="sr-only">{move.pct >= 0 ? ' up' : ' down'}</span></>}</span>
      </Link>
    })}
  </nav>
}

/** One row per company held, best day first; separate purchases of the same stock are added up. */
function holdingMoves(positions) {
  const rows = new Map()
  for (const position of positions) {
    const { pct, positionDelta } = dailyMoveForPosition(position)
    if (pct == null) continue
    const row = rows.get(position.ticker) || { ticker: position.ticker, name: shortName(position.priceInfo?.name) || position.ticker, pct, dollars: 0 }
    row.dollars += positionDelta ?? 0
    rows.set(position.ticker, row)
  }
  return [...rows.values()].sort((a, b) => b.pct - a.pct)
}

function headlineFor(today, moves, breadth) {
  const best = moves[0]
  const worst = moves.at(-1)
  if (!today || !best) return breadth == null ? 'Today’s market, in one page' : breadth >= 50 ? 'More stocks rise than fall' : 'More stocks fall than rise'
  if (today.returnPct >= 1) return `${best.name} leads a day of clear gains`
  if (today.returnPct >= 0) return best.pct > 0 ? `A calm day, with ${best.name} ahead` : 'A quiet day for your portfolio'
  if (worst.pct >= 0) return 'A quiet day for your portfolio'
  return today.returnPct > -1 ? `${worst.name} slips and takes the day with it` : `Heavy weather: ${worst.name} leads the fall`
}

/** The front page's lead: what happened as a headline and a story, with the balance beside it. */
function PaperHero({ greeting, balance, today, moves, breadth, money, actions, pictureKey, asOf, story, marketDay }) {
  const down = today?.dollarReturn < 0
  return <header className="home-hero paper-lead">
    <p className="paper-caption">{pictureKey} Prices through {asOf}.</p>
    <div className="paper-lead-story">
      <p className="home-hero-date">{greeting}</p>
      <h1>{headlineFor(balance == null ? null : today, moves, breadth)}</h1>
      <FrontStory paragraphs={story} />
      <div className="report-head-actions">{actions}</div>
    </div>
    <div className="paper-lead-side">
      {balance != null && <div className="lead-balance">
        <p className="home-hero-figure">{money(balance)}</p>
        <p>{today
          ? <>Your portfolio is {down ? 'down' : 'up'} <strong className={down ? 'negative' : 'positive'}>{money(Math.abs(today.dollarReturn))}, or {Math.abs(today.returnPct).toFixed(2)}%,</strong> on the latest trading day. {dayAgainstMarket(today.returnPct, marketDay)}</>
          : 'Today’s change is not available yet.'}</p>
      </div>}
      <InsideIndex />
    </div>
  </header>
}

/** Opens the page: the weather is the headline, the holdings stand on the land, the balance sits beneath. */
function HomeHero({ name, balance, today, positions, money, session, actions, asOf, layout, scene, skyWeather, skyTime, market, versus, marketDay }) {
  const now = new Date()
  const breadth = session.breadthPct == null ? null : Math.round(session.breadthPct)
  const moves = holdingMoves(positions)
  const down = today?.dollarReturn < 0
  const standout = down ? moves.at(-1) : moves[0]
  const weather = scene === 'sky' && skyWeather && today ? weatherFor(today.returnPct, skyHour(skyTime, now)) : null
  const greeting = `${greetingFor(now.getHours())}${name && `, ${name}`}`
  const crowd = breadth == null ? null : breadth >= 88 ? 'Nearly every stock we cover rose' : breadth >= 63 ? 'Most stocks we cover rose'
    : breadth >= 38 ? 'Stocks we cover were split' : breadth >= 13 ? 'Most stocks we cover fell' : 'Nearly every stock we cover fell'
  const outlook = breadth == null ? null : `${crowd}: ${breadth}% finished higher.`
  if (layout === 'paper') return <PaperHero greeting={greeting} balance={balance} today={today} moves={moves} breadth={breadth} marketDay={marketDay}
    story={frontStory({ moves, money, breadth, crowd, versus, ...market })} money={money} actions={actions} pictureKey={BACKDROP_KEYS[scene]} asOf={asOf} />
  return <header className="home-hero">
    <div className="home-hero-copy">
      <p className="home-hero-date">{weather ? greeting : now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p>
      <h1>{weather || greeting}</h1>
      <p className="home-hero-note">
        {balance != null && (today
          ? <>You’re {down ? 'down' : 'up'} <strong>{money(Math.abs(today.dollarReturn))} ({Math.abs(today.returnPct).toFixed(2)}%)</strong> on the latest trading day.{standout && moves.length > 1 && ` ${standout.ticker} ${down ? 'fell' : 'rose'} the most.`} </>
          : 'Today’s change is not available yet. ')}
        {balance != null && today && `${dayAgainstMarket(today.returnPct, marketDay) || ''} `}
        {outlook}
      </p>
      <div className="report-head-actions">{actions}</div>
    </div>
    {balance != null && scene === 'sky' && <HoldingPins positions={positions} />}
    <div className="home-ground">
      {balance != null && <p><span>Your portfolio</span><strong className="home-hero-figure">{money(balance)}</strong></p>}
      <p className="home-hero-key">{BACKDROP_KEYS[scene]} Prices through {asOf}.</p>
    </div>
  </header>
}

const BACKDROP_KEYS = {
  sky: 'The front ridge is your portfolio’s price history. The weather follows your day.',
  range: 'Each ridge is one company’s price history, best score in front. The sun rises with the share of stocks that rose.',
  aurora: 'The ridges are real price histories. The lights burn brighter when more stocks rise.',
  tide: 'Each wave carries a company’s price history. The sun rises with the share of stocks that rose.',
  orbit: 'Every star is a company, grouped by sector. Closer to the center means a higher score.',
}

// The single market read on this page. It absorbed the old `MarketSentimentStrip`,
// which restated macro regime and top mover 6,000px further down; the only fields
// unique to that strip were the research leader (here) and the universe size (now
// in the page-head eyebrow, where dataset metadata belongs).
function HomeMarketSummary({ rows, macro, researchLeader }) {
  const ranked = rankDailyStocks(rows)
  const sectors = rankDailySectors(rows)
  const session = marketType(rows)
  const leader = ranked[0]
  return <section className="home-market-summary glass" aria-label="Market summary">
    <div className={`home-market-type ${session.tone}`}><span aria-hidden="true" /><div><small>Today’s market</small><strong>{session.label}</strong></div></div>
    <div><small>Market breadth</small><strong>{session.breadthPct == null ? 'Pending' : `${session.breadthPct.toFixed(0)}% advancing`}</strong></div>
    <div><small>Hottest sector</small><strong title={sectors[0]?.sector || undefined}>{sectors[0]?.sector || 'Pending'}{sectors[0] && ` · ${signedPct(sectors[0].averagePct)}`}</strong></div>
    <div><small>Biggest mover</small><strong>{leader ? `${leader.ticker} · ${signedPct(leader.dailyMove.pct)}` : 'Pending'}</strong></div>
    <div><small>Research leader</small><strong>{researchLeader ? `${researchLeader.ticker} · ${researchLeader.score}` : 'Pending'}</strong></div>
    <div><small>Macro backdrop</small><strong>{macro?.regime?.label || 'Pending'}</strong></div>
    <Link to="/markets">Open Markets <Icon name="arrow" size={15} /></Link>
  </section>
}

function PerformanceCard({
  chart,
  chartLabel,
  period,
  onPeriodChange,
  money,
  totalValue,
  totalProfit,
  today,
  fetchedAt,
  market,
}) {
  const lead = market && chart.values[0] ? (chart.values.at(-1) / chart.values[0] - 1) * 100 - market.returnPct : null
  const resolutionNote = chart?.frequency === 'five-minute'
    ? `Every five-minute interval is shown for ${period === '1H' ? 'the last hour' : period === '1W' ? 'the trailing week' : 'the latest trading day'}.`
    : chart?.frequency === 'hourly-close'
      ? 'Hourly closes keep the current-holdings monthly path responsive.'
      : chart?.frequency === 'daily-close'
        ? 'Daily closes show the current-holdings three-month path.'
      : chart?.frequency === 'weekly-close'
          ? 'Weekly closes show the current-holdings yearly path.'
          : period === '1D'
            ? 'Five-minute cloud history is still accumulating; the latest historical fallback is shown.'
            : 'Historical values use saved closes until enough cloud snapshots accumulate.'
  return <article className="home-performance-card glass">
      <header className="home-performance-head">
        <label><span>Portfolio performance</span><select value={period} onChange={(event) => onPeriodChange(event.target.value)}>{PERIODS.map((item) => <option key={item} value={item}>{PERIOD_LABELS[item]}</option>)}</select></label>
        <div className="home-performance-kpis">
          <span><small>Invested value</small><strong>{money(totalValue)}</strong></span>
          <span><small>Today · regular session</small><strong className={today?.dollarReturn >= 0 ? 'positive' : 'negative'}>{today ? `${today.dollarReturn >= 0 ? '+' : '−'}${money(Math.abs(today.dollarReturn))} · ${signedPct(today.returnPct, 2)}` : 'Unavailable'}</strong></span>
          <span><small>Total profit · {PERIOD_LABELS[period]}</small><strong className={totalProfit >= 0 ? 'positive' : 'negative'}>{totalProfit == null ? 'Unavailable' : `${totalProfit >= 0 ? '+' : '−'}${money(Math.abs(totalProfit))}`}</strong></span>
          {lead != null && <span><small>Against the S&P 500 · {PERIOD_LABELS[period]}</small><strong className={lead >= 0 ? 'positive' : 'negative'}>{signedPoints(lead)}</strong></span>}
        </div>
      </header>
      {chart ? <GrowthChart className="home-primary-chart" height={360} width={920} dates={chart.dates} series={[{ label: chartLabel, values: chart.values, color: 'var(--series-stock)', emphasis: true }, ...marketSeries(market)]} valueFormatter={money} caption={chart.methodology} lineStyle="line" /> : <div className="unavailable-panel"><strong>{period} history is still building</strong><p>Two saved portfolio observations are needed to draw this range.</p></div>}
      <footer><span><i aria-hidden="true" />{chartLabel}</span><small>{resolutionNote}{fetchedAt ? ` Last quote ${new Date(fetchedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.` : ''}</small></footer>
    </article>
}

const HOLDINGS_SHOWN = 6

function HoldingsCard({ positions, money }) {
  const [holdingsSort, setHoldingsSort] = useState('day')
  const ranked = positions.map((position) => ({ ...position, move: dailyMoveForPosition(position) }))
    .sort((left, right) => holdingsSort === 'allocation'
      ? (right.allocationPct ?? -Infinity) - (left.allocationPct ?? -Infinity)
      : (right.move.pct ?? -Infinity) - (left.move.pct ?? -Infinity))
    .slice(0, HOLDINGS_SHOWN)

  return <section className="own" aria-label="Top holdings">
    <header><h2>What you own</h2><label><span className="sr-only">Rank holdings by</span><select value={holdingsSort} onChange={(event) => setHoldingsSort(event.target.value)}><option value="allocation">Biggest first</option><option value="day">Best day first</option></select></label></header>
    <ol>{ranked.map((position) => {
      const score = position.priceInfo?.score
      const closes = position.priceInfo?.history?.closes
      return <li key={position.id || position.ticker}><Link to="/portfolio">
        <span className="own-name"><strong>{position.priceInfo?.name || position.name || position.ticker}</strong><small>{position.ticker}{position.allocationPct != null && `, ${position.allocationPct.toFixed(1)}% of your money`}</small></span>
        <span className="own-line" aria-hidden="true">{closes?.length > 1 && <Sparkline values={closes} height={52} />}</span>
        <span className="own-value">{money(position.currentValue)}</span>
        <span className="own-move"><strong className={position.move.pct == null ? '' : position.move.pct >= 0 ? 'positive' : 'negative'}>{signedPct(position.move.pct, 2)}</strong><small>{position.move.positionDelta == null ? 'Day change pending' : `${position.move.positionDelta >= 0 ? '+' : '−'}${money(Math.abs(position.move.positionDelta))}`}</small></span>
        <span className="own-score"><strong>{Number.isFinite(score) ? Math.round(score) : '–'}</strong><small>score</small></span>
      </Link></li>
    })}</ol>
    <Link className="own-all" to="/portfolio">See all {positions.length} holdings <Icon name="arrow" size={15} /></Link>
  </section>
}

/** The research leader as a story, with the next names listed beside it. */
function TopResearch({ rows }) {
  const [leader, second] = rows
  return <section className="paper-research" aria-labelledby="top-research-title">
    <article>
      <h2 id="top-research-title">{shortName(leader.name)} tops the research</h2>
      <p>It scores {Math.round(leader.score)} out of 100{second && <>, ahead of {shortName(second.name)} at {Math.round(second.score)}</>}. {leader.strengths?.[0] || 'It is the highest-scoring published company in the latest evidence run.'}</p>
      <Link to={`/search?q=${encodeURIComponent(leader.ticker)}`} aria-label={`Open ${leader.name}`}><CompanySky company={leader} /></Link>
      <p className="paper-caption">{leader.ticker}, {leader.sector || 'Unclassified'}. The land is its price history. <Tier label={leader.stance} /></p>
    </article>
    <div>
      <h2>Also scoring high</h2>
      <ol>{rows.slice(1, 7).map((row) => <li key={row.ticker}><Link to={`/search?q=${encodeURIComponent(row.ticker)}`}><span>{shortName(row.name)}<small>{row.ticker}</small></span><strong>{Math.round(row.score)}</strong></Link></li>)}</ol>
      <Link to="/research">Open research <Icon name="arrow" size={15} /></Link>
    </div>
  </section>
}

/** The highest-scoring companies, each drawn as its own small sky. */
function OnTheHorizon({ rows }) {
  return <section className="horizon" aria-labelledby="horizon-title">
    <header><div><h2 id="horizon-title">On the horizon</h2><p>The highest research scores in the latest run. {shortName(rows[0].name)}: {rows[0].strengths?.[0] || 'highest-scoring published company.'}</p></div><Link to="/research">Open research <Icon name="arrow" size={15} /></Link></header>
    <div className="horizon-row">{rows.slice(0, 4).map((row) => <Link key={row.ticker} to={`/search?q=${encodeURIComponent(row.ticker)}`}>
      <CompanySky company={row}><div><strong>{Math.round(row.score)}</strong><b>{row.name}</b><span>{row.ticker}, {row.sector || 'Unclassified'}</span></div></CompanySky>
    </Link>)}</div>
  </section>
}

// Congress + institutional 13F, merged and pre-filtered to notable rows by
// build_inside_information_screen.py - unlike the other cards on this grid, there is no
// percentage metric to show (a CLUSTER_ACCUMULATION flag isn't a return), so this renders
// which flag(s) fired instead of a Move pct.
function InsideInformationCard({ rows, loading, style }) {
  const flagSummary = (row) => [
    row.institutional_flag === 'CLUSTER_ACCUMULATION' && 'Managers accumulating',
    row.institutional_flag === 'CLUSTER_DISTRIBUTION' && 'Managers distributing',
    row.congress_flags?.length ? 'Congressional cluster' : null,
  ].filter(Boolean).join(' · ') || 'Notable disclosed activity'
  return <article className="report-screen-card" style={style}>
    <header><div><span>Disclosed positioning</span><h3>Congress + institutional 13F</h3></div><small>Rare or flagged activity only</small></header>
    <div className="report-screen-list">
      {loading ? <div className="report-inline-loading" role="status">Loading this screen on the Report…</div>
        : rows.length ? rows.map((row, index) => (
          <div key={row.ticker}><CompanyLogo company={row} size={28} /><span className="screen-rank">#{index + 1}</span><span className="screen-company"><b>{row.ticker}</b><small>{flagSummary(row)}</small></span></div>
        ))
          : <div className="report-inline-loading">No notable disclosed activity right now.</div>}
    </div>
    <Link className="report-screen-link" to="/screens/inside-information">Open full screen <Icon name="arrow" size={16} /></Link>
  </article>
}

function FocusedScreenCard({ title, kicker, note, rows, metric, loading, to, style }) {
  return <article className="report-screen-card" style={style}>
    <header><div><span>{kicker}</span><h3>{title}</h3></div><small>{note}</small></header>
    <div className="report-screen-list">
      {loading ? <div className="report-inline-loading" role="status">Loading this screen on the Report…</div>
        : rows.length ? rows.map((row, index) => {
          const detail = metric(row)
          return <div key={row.ticker}><CompanyLogo company={row} size={28} /><span className="screen-rank">#{index + 1}</span><span className="screen-company"><b>{row.ticker}</b><small>{row.name}</small></span><span className="report-screen-metric"><small>{detail.label}</small><Move pct={detail.value} /></span></div>
        })
          : <div className="report-inline-loading">No name clears this screen in the latest report.</div>}
    </div>
    <Link className="report-screen-link" to={to}>Open full screen <Icon name="arrow" size={16} /></Link>
  </article>
}

const MACRO_FACTOR_LABELS = [['rates', 'Rates'], ['inflation', 'Inflation'], ['labor', 'Labor']]

function MarketPulsePreview({ data, loading }) {
  const macro = data?.market?.macro || {}
  const regime = macro.regime
  const items = [
    ['10Y Treasury', macro.treasury_10y, '%'],
    ['Fed funds', macro.federal_funds_rate, '%'],
    ['Inflation', macro.inflation, '%'],
  ]
  const factorRows = MACRO_FACTOR_LABELS
    .map(([key, label]) => {
      const factor = regime?.factors?.[key]
      return factor?.score == null ? null : { id: key, label: `${label} · ${factor.label}`, value: factor.score }
    })
    .filter(Boolean)
  // A series with no published value gets a muted tile rather than a full-size dash:
  // an empty reading should not carry the same visual weight as a real one.
  return <section className="report-section report-market-pulse" aria-labelledby="report-market-pulse-title">
    <header className="section-heading"><div><span className="eyebrow">Market pulse</span><h2 id="report-market-pulse-title">The current backdrop</h2></div><Link to="/news">News and context →</Link></header>
    {loading && !data ? <div className="report-inline-loading" role="status">Loading Market Pulse here on the Report…</div> : <>
      <div className="report-market-grid">
        <article className={regime?.score == null ? 'is-unavailable' : undefined}><span>FRED regime</span><strong>{regime?.score ?? '–'}{regime?.score != null && <small>/100</small>}</strong><p>{regime?.label || 'Regime data pending'}</p></article>
        {items.map(([label, point, suffix]) => <article key={label} className={point?.value == null ? 'is-unavailable' : undefined}><span>{label}</span><strong>{point?.value ?? '–'}{point?.value != null ? suffix : ''}</strong><p>{point?.date ? `Through ${point.date}` : 'Not published in this run'}</p></article>)}
      </div>
      {factorRows.length > 1 && (
        <DotPlot
          rows={factorRows}
          xLabel="Factor score (0-100, higher is more supportive)"
          xFormatter={(value) => value.toFixed(1)}
          domain={{ min: 0, max: 100 }}
          caption="What the FRED regime score is composed of: rates, inflation, and labor factor scores"
        />
      )}
    </>}
  </section>
}

function ReportProjection({ input, source, money, annualReturnTargetPct, currentAge, retirementAge, contribution, liveStrategyReturn }) {
  const state = useProjectionSimulation(input)
  return <div><ProjectionPanel
    state={state}
    source={source}
    money={money}
    annualReturnTargetPct={annualReturnTargetPct}
    startAge={currentAge}
    retirementAge={retirementAge}
    title="Long-range outcome distribution"
    assumptionNote={`${money(contribution)} of annual funding is added in monthly installments. The dotted median targets ${formatAnnualReturnTarget(annualReturnTargetPct)} annually${liveStrategyReturn ? ' -- your current-holdings return, annualized with cash transfers excluded' : ''}.`}
  /><Link className="primary-button planning-home-link" to="/planning">Open Planning</Link></div>
}

export default function Dashboard({ onCustomize }) {
  const { data, loading, reload: reloadReport } = useData('report.json')
  const { data: etfData, loading: etfLoading, reload: reloadEtfs } = useData('etfs.json')
  const { data: insideInformation, loading: insideInformationLoading } = useData('screens/inside-information.json')
  const { currentUser, isDemo } = useAuth()
  const { positions: storedPositions, loading: portfolioLoading } = useFirebasePortfolio()
  usePlanAlerts(storedPositions)
  const previewPortfolio = import.meta.env.DEV
    && new window.URLSearchParams(window.location.search).get('portfolioPreview') === '1'
  const positions = previewPortfolio ? interfaceConfig.mobile_preview_positions : storedPositions
  const hasPortfolioAccess = currentUser || previewPortfolio
  const finances = useFirebaseFinances()
  const tracking = usePortfolioTracking()
  // One fetch on arrival keeps the visible holding cards current; the production scheduler's
  // five-minute cloud snapshots (not a browser timer) are what carry the day the rest of the
  // time. See usePortfolioQuotes.js.
  const portfolioQuotes = usePortfolioQuotes(positions.length ? [...positions.map((position) => position.ticker), 'SPY'] : [])
  const { preferences, updatePreferences } = usePreferences()
  const { data: benchmarkReport, loading: benchmarkLoading, reload: reloadBenchmarks } = useData(positions.length ? 'benchmark-report.json' : null)
  const [period, setPeriod] = useState('1D')
  const [pullRefreshing, setPullRefreshing] = useState(false)
  const [sinceLiveTrackingOnly, setSinceLiveTrackingOnly] = useState(true)
  const { items: watchlistItems } = useWatchlist()
  const watchlist = useMemo(() => watchlistItems.map((item) => item.ticker), [watchlistItems])

  const reloadHomeData = useCallback(async () => {
    const [latestReport] = await Promise.all([reloadReport(), reloadEtfs(), reloadBenchmarks()])
    return latestReport
  }, [reloadBenchmarks, reloadEtfs, reloadReport])
  const universeRefresh = useAdvisorRefresh(
    data?.generated_at,
    reloadHomeData,
    [...positions.map((position) => position.ticker), ...watchlist],
  )

  const refreshReport = useCallback(async () => {
    setPullRefreshing(true)
    try {
      await reloadHomeData()
      await portfolioQuotes.requestRefresh()
    } finally { setPullRefreshing(false) }
  }, [portfolioQuotes, reloadHomeData])
  const pullToRefresh = usePullToRefresh({ onRefresh: refreshReport, refreshing: pullRefreshing })

  // The backdrop is drawn from this report. Only series shapes leave here, never a balance.
  useEffect(() => {
    if (!data?.research?.length) return
    const prices = buildPortfolioPriceData(data.screen_universe || [], data.portfolio_coverage || [], data.research)
    const held = positions.length ? currentHoldingsSeries(positions, prices, data.benchmark_history?.dates || []) : null
    publishSceneData(buildSceneData(data, held?.values, positions.map((position) => position.ticker)))
  }, [data, positions])

  if (loading || (hasPortfolioAccess && !previewPortfolio && (portfolioLoading || finances.loading || (positions.length > 0 && benchmarkLoading)))) return <Loading />
  if (!data?.research?.length) return <Empty note="No advisor dataset is available yet." />

  const rows = data.research
  const publishedPrices = mergePositionSnapshots(
    buildPortfolioPriceData(data.screen_universe || [], data.portfolio_coverage || [], rows),
    positions,
    data.generated_at,
  )
  // A quote refresh older than the latest published report is stale relative to it (e.g. a
  // fresh nightly pipeline run) and must not override those newer closes on the hero number.
  const quoteRefreshIsNewest = portfolioQuotes.fetchedAt
    && new Date(portfolioQuotes.fetchedAt) >= new Date(data?.generated_at || 0)
  const prices = (quoteRefreshIsNewest ? mergePortfolioQuotes : fillMissingQuotes)(publishedPrices, portfolioQuotes.quotes)
  const portfolio = enrichPortfolio(positions, prices)
  const holdingsSeries = currentHoldingsSeries(positions, prices, data.benchmark_history?.dates || [])
  const selected = period === '1H' ? null : selectPeriod(holdingsSeries, period)
  const selectedBenchmarkSymbols = preferences.defaultBenchmarks || [preferences.defaultBenchmark]
  const selectedBenchmarkSeries = selectedBenchmarkSymbols.map((symbol) => {
    const history = benchmarkReport?.histories?.[symbol]
    const definition = BENCHMARKS.find((item) => item.symbol === symbol)
    return history ? { symbol, label: definition?.label || symbol, dates: history.dates, closes: history.closes } : null
  }).filter(Boolean)
  const comparison = compareBenchmarkSeries(selected, selectedBenchmarkSeries)
  const chartedPortfolio = comparison?.portfolio || selected
  const recordedZoomSeries = currentHoldingsPerformanceSeriesForPeriod(tracking.snapshots, positions, prices, period)
  const homeChart = recordedZoomSeries
    ? recordedZoomSeries
    : chartedPortfolio
  const homeChartLabel = 'Current holdings'
  const homePeriodProfit = homeChart?.dollarReturn
    ?? (homeChart?.values?.length > 1 ? homeChart.values.at(-1) - homeChart.values[0] : null)
  const today = latestMarketDayReturn(holdingsSeries)
  // Prefer each holding's current/session price versus its own previous close. The Fidelity
  // import supplies the same baseline before the first live quote refresh arrives.
  const liveToday = liveTodayPortfolioReturn(positions, prices)
  const heroToday = liveToday.available
    ? liveToday
    : today ? { dollarReturn: today.dollarReturn, returnPct: today.returnPct } : null
  const diversification = diversificationScore(portfolio.positions, { etfs: etfData?.etfs || [] })
  // Standard-measures/score inputs only -- kept separate from holdingsSeries (used above for
  // the performance chart) so this toggle affects risk/ratio stats without changing the chart.
  const liveHoldingsSeries = sliceSeriesFrom(holdingsSeries, LIVE_TRACKING_START)
  const scoreHoldingsSeries = sinceLiveTrackingOnly ? liveHoldingsSeries : holdingsSeries
  const scorePortfolioPeriod = selectPeriod(scoreHoldingsSeries, '1Y') || selectPeriod(scoreHoldingsSeries, 'All')
  const scoreComparison = compareBenchmarkSeries(scorePortfolioPeriod, selectedBenchmarkSeries.slice(0, 1))
  const resilience = resilienceIndex(scoreComparison?.portfolio.values || scorePortfolioPeriod?.values || [], diversification)
  const riskFree = riskFreeAnnualRate(data)
  const performance = performanceMetrics(scoreComparison?.portfolio, scoreComparison?.benchmarks[0], riskFree.annualPct)
  const concentrationLiquidity = concentrationLiquidityScore(portfolio.positions)
  const overall = portfolioScore({ diversification, resilience, performance, benchmarkEfficiency: null, concentrationLiquidity, dataCompleteness: Math.round(portfolio.coveragePct || 0) })
  const leader = rows[0]
  const watchRows = watchlist.map((ticker) => rows.find((row) => row.ticker === ticker)).filter(Boolean).slice(0, 4)
  const money = (value) => preferences.privacyMode ? '••••••' : formatPreferenceMoney(value, preferences.numberFormat)
  const tone = (value) => value == null ? '' : value >= 0 ? 'positive' : 'negative'
  const actionable = portfolio.positions.map((row) => ({ ...row, recommendation: row.priceInfo ? getRecommendation(row.priceInfo) : null })).filter((row) => row.recommendation?.action === 'SELL')
  const sectorAllocation = Object.entries(portfolio.positions.reduce((totals, position) => {
    const sector = position.priceInfo?.sector || 'Unclassified'
    totals[sector] = (totals[sector] || 0) + Number(position.currentValue || 0)
    return totals
  }, {})).map(([sector, value]) => ({ sector, value, pct: portfolio.totalValue ? value / portfolio.totalValue * 100 : 0 }))
    .sort((left, right) => right.value - left.value)

  const trackedAccountValue = portfolio.totalValue
  const primaryBenchmarkHistory = benchmarkReport?.histories?.[preferences.defaultBenchmark]
    ? { dates: benchmarkReport.histories[preferences.defaultBenchmark].dates, closes: benchmarkReport.histories[preferences.defaultBenchmark].closes, symbol: preferences.defaultBenchmark }
    : null
  const projectionSource = selectProjectionReturnSource(
    holdingsSeries,
    primaryBenchmarkHistory,
    preferences.defaultBenchmark,
    fidelityProjectionBaseline(positions),
  )
  // The automatic planning assumption comes from the current basket's price history. Because
  // quantities are held constant across the series, transfers cannot affect this return.
  const currentHoldingsPeriod = selectPeriod(holdingsSeries, 'All')
  const liveStrategyAnnualReturnPct = currentHoldingsPeriod
    ? annualizeReturnPct(currentHoldingsPeriod.returnPct, currentHoldingsPeriod.startDate, currentHoldingsPeriod.endDate)
    : null
  // The manual planning slider (Finances page) is intentionally bounded to a sane assumption
  // range -- but once there's enough live holdings history to compute an actual annualized
  // return, that's a measured fact, not an assumption, and clamping it to the slider's range
  // would mislabel it (e.g. showing "+40% annually" while the real trailing return is 58%).
  const annualReturnTargetPct = liveStrategyAnnualReturnPct != null
    ? liveStrategyAnnualReturnPct
    : normalizeAnnualReturnTarget(finances.settings.planningAnnualReturnTargetPct, projectionSource)
  const planningReturns = projectionSource.available
    ? applyAllocationAssumption(
      projectionSource.returns,
      finances.settings.allocationAggressiveness || projectionConfig.allocation_default,
      annualReturnTargetPct / 100,
    )
    : []
  const projectionInput = projectionSource.available ? {
    monthlyReturns: planningReturns,
    currentBalance: finances.settings.currentSavings || trackedAccountValue,
    monthlyContribution: finances.settings.monthlyContribution,
    monthlyWithdrawal: finances.settings.monthlyWithdrawal,
    accumulationMonths: Math.max(1, (finances.settings.retireAge - finances.settings.currentAge) * projectionConfig.months_per_year),
    withdrawalMonths: Math.max(0, (finances.settings.retirementEndAge - finances.settings.retireAge) * projectionConfig.months_per_year),
    inflationPct: finances.settings.inflationPct,
  } : null
  const screenRows = [...new Map([...rows, ...(data.screen_universe || [])].map((row) => [row.ticker, row])).values()]
  const dipRows = rankBuyingTheDip(screenRows, 8)
  const focusedScreens = [
    { title: 'Fast growth breakouts', kicker: 'Fast growth', note: 'Sharp acceleration this week', rows: rankBreakoutInProgress(screenRows, 3), metric: (row) => ({ label: '5 days', value: row.screen.weekReturn }), to: '/screens/fast-growth' },
    { title: 'Value near 52-week lows', kicker: 'Value turnarounds', note: 'Quality plus a positive latest week', rows: rankValueTurnarounds(screenRows, 3), metric: (row) => ({ label: 'Above low', value: row.screen.aboveLow }), to: '/screens/quality-value' },
    { title: 'Recent momentum', kicker: 'Momentum', note: 'Positive week and month', rows: rankMomentum(screenRows, 3), metric: (row) => ({ label: '20 days', value: row.screen.monthReturn }), to: '/screens/momentum' },
    { title: 'Short-term reversals', kicker: 'Reversal', note: '20-day pullback turning up', rows: rankReversal(screenRows, 3), metric: (row) => ({ label: 'This week', value: row.screen.weekReturn }), to: '/screens/matrix' },
    { title: 'Top ETFs', kicker: 'Fund screens', note: 'Performance, risk, cost and liquidity', rows: rankGrowingEtfs(etfData?.etfs || [], 3), metric: (row) => ({ label: '1 year', value: row.returns?.['1y'] }), loading: etfLoading, to: '/research' },
    // Plus InsideInformationCard below, appended outside this array (its rows carry flags,
    // not a Move pct, so it doesn't fit the {title, rows, metric} shape the rest share).
    // Six cards total keeps `.report-screen-grid` a uniform 2-up layout - no card spans
    // full width the way the old odd-count "Top ETFs" card briefly did.
  ]

  const marketRows = [...rows, ...(data.portfolio_coverage || [])]
  const hasPortfolio = Boolean(hasPortfolioAccess && positions.length)
  const spyHistory = benchmarkReport?.histories?.SPY
  const versus = hasPortfolio ? versusMarket(currentHoldingsSeries(positions, prices), spyHistory) : null
  const spyQuote = quoteRefreshIsNewest ? dailyMove(portfolioQuotes.quotes?.SPY).pct : null
  const closingDay = versus?.periods.find((row) => row.key === '1D')
  // Both moves must come from the same session: live beside live, or close beside close.
  const marketDay = spyQuote ?? (closingDay && heroToday && Math.abs(closingDay.you - heroToday.returnPct) < 0.25 ? closingDay.market : null)
  const companyNames = new Map(screenRows.concat(data.portfolio_coverage || []).map((row) => [row.ticker, shortName(row.name)]))
  const movers = rankDailyStocks([...new Map(marketRows.map((row) => [row.ticker, row])).values()])
    .map((row) => ({ ticker: row.ticker, name: shortName(row.name) || row.ticker, price: Number.isFinite(Number(row.price)) ? Number(row.price) : null, pct: row.dailyMove.pct }))
  const cards = {
    'versus-market': () => <VersusMarket result={versus} positions={portfolio.positions} history={spyHistory} money={money} />,
    'best-buys': () => <BestBuys companies={screenRows} />,
    briefs: () => <NewsBriefs names={companyNames} />,
    'market-listings': () => <MarketListings movers={movers} />,
    'market-summary': () => <HomeMarketSummary rows={marketRows} macro={data?.market?.macro} researchLeader={leader} />,
    'metric-grid': () => <section className="score-panel glass" aria-labelledby="score-panel-title">
      <header><h2 id="score-panel-title">Portfolio score</h2><Link to="/portfolio/diversification">Details</Link></header>
      <ScoreGauge score={overall?.score || 0} available={overall?.available} label="Portfolio score" provisional={overall?.provisional} reason={overall?.reason} />
      <p>{overall.reason} {overall.available ? `${COMPONENT_NAMES[overall.strongest] || overall.strongest} is strongest. ${COMPONENT_NAMES[overall.weakest] || overall.weakest} has the most room to improve.` : ''}</p>
      <SubScore label="Diversification" result={diversification} note={diversification.warnings.length ? diversification.warnings[0] : 'No major concentration warning in covered holdings.'} />
      <SubScore label="Resilience" result={resilience} note={resilience.available ? `${Math.abs(resilience.maxDrawdown).toFixed(1)}% maximum drawdown and ${resilience.volatility.toFixed(1)}% annualized volatility.` : ''} />
      {overall.available && <details className="score-method"><summary>How the portfolio score is built</summary><div>{Object.entries(overall.components).map(([label, value]) => <span key={label}><b>{label.replace(/([A-Z])/g, ' $1')}</b><em>{value == null ? 'Unavailable' : `${Math.round(value)}/100`}</em></span>)}</div><p>The portfolio score remains provisional whenever a component is missing. Standard performance statistics are reported separately and are not converted into a grade.</p></details>}
    </section>,
    'performance-chart': () => <PerformanceCard
      chart={homeChart}
      chartLabel={homeChartLabel}
      period={period}
      onPeriodChange={(next) => { setPeriod(next); updatePreferences({ defaultChartPeriod: next }) }}
      money={money}
      totalValue={trackedAccountValue}
      totalProfit={homePeriodProfit}
      today={heroToday}
      fetchedAt={portfolioQuotes.fetchedAt}
      market={marketLineFor(homeChart, spyHistory)}
    />,
    holdings: () => <HoldingsCard positions={portfolio.positions} money={money} />,
    'top-signal': () => preferences.layout === 'paper' ? <TopResearch rows={rows} /> : <OnTheHorizon rows={rows} />,
    discover: () => <Suspense fallback={<section className="glass find-today" aria-busy="true" />}><DiscoverCard /></Suspense>,
    'action-needed': () => <article className="action-preview"><header><div><span className="eyebrow">Actions</span><h2>Holdings to review</h2></div><Link to="/portfolio">Open portfolio</Link></header><strong>{actionable.length}</strong><p>{actionable.length ? `${actionable.slice(0, 4).map((row) => row.ticker).join(', ')} have evidence-based guidance beyond Hold.` : 'No covered holding has multi-factor guidance beyond Hold.'}</p><small>Research prompts only. Review the underlying evidence before acting.</small></article>,
    'holding-changes': () => <HoldingsChanges compact tickers={portfolio.positions.map((position) => position.ticker)} />,
    allocation: () => <section className="report-section sector-allocation-widget"><header className="section-heading"><div><span className="eyebrow">Allocation</span><h2>Sector allocation
          <InfoTag label="Sector allocation">
            <strong>Sector allocation</strong>
            <p>Share of your covered portfolio value in each GICS sector, by current market value.
              Concentrated in one or two sectors means the portfolio moves with that sector's fate -
              see Diversification for the full look-through breakdown including ETF holdings.</p>
          </InfoTag>
        </h2></div><Link to="/portfolio/diversification">Full analysis →</Link></header>
        <div className="allocation-split">
          <AllocationDonut sectors={sectorAllocation} totalLabel={money(portfolio.totalValue)} />
          <div className="allocation-bars">{sectorAllocation.map((item, index) => <article key={item.sector}><div><strong>{item.sector}</strong><span>{item.pct.toFixed(1)}%</span></div><i aria-hidden="true"><span style={{ width: `${item.pct}%`, background: sectorColor(index) }} /></i><small>{money(item.value)}</small></article>)}</div>
        </div></section>,
    heatmap: () => <MarketHeatmap positions={portfolio.positions} />,
    'dip-watch': () => <BuyingTheDipChart rows={dipRows} />,
    'market-backdrop': () => <MarketPulsePreview data={data} loading={loading} />,
    'watchlist-preview': () => <article className="watchlist-preview"><header><div><span className="eyebrow">Watchlist</span><h2>Names you follow</h2></div><Link to="/watchlist">View all</Link></header>{watchRows.length ? watchRows.map((row) => <div className="watch-preview-row" key={row.ticker}><CompanyLogo company={row} size={32} /><div><strong>{row.ticker}</strong><span>{row.name}</span></div>{row.sparkline && <Sparkline values={row.sparkline} height={28} className="watch-sparkline" />}<span className="watch-row-stats"><b>{row.score}</b>{row.dayChange != null && <Move pct={row.dayChange} />}</span></div>) : <p>No published watchlist matches yet.</p>}</article>,
    // The full metric apparatus lives on Portfolio → Data overview. This is the read and its
    // counts, linking through. The scope switch drives the score card above as well.
    evidence: () => <div className="evidence-card">
      <div className="settings-row live-tracking-setting">
        <div><strong>Since live tracking started only</strong><span>Excludes the backtested history before {LIVE_TRACKING_START} from the scores and evidence below, instead of applying today's holdings to the full history.</span>{sinceLiveTrackingOnly && <LiveTrackingCountdown dates={liveHoldingsSeries?.dates} />}</div>
        <label className="switch"><input type="checkbox" checked={sinceLiveTrackingOnly} onChange={(e) => setSinceLiveTrackingOnly(e.target.checked)} /><span aria-hidden="true" /></label>
      </div>
      <PerformanceEvidenceSummary metrics={performance} />
    </div>,
    projection: () => <ReportProjection input={projectionInput} source={projectionSource} money={money} annualReturnTargetPct={annualReturnTargetPct} currentAge={finances.settings.currentAge} retirementAge={finances.settings.retireAge} contribution={finances.settings.monthlyContribution * projectionConfig.months_per_year} liveStrategyReturn={liveStrategyAnnualReturnPct != null} />,
    opportunity: () => <article className="opportunity-card"><span className="eyebrow">Opportunity cost</span><h2>Potential earnings by benchmark</h2>{comparison ? <><div className="opportunity-baseline"><span>Shared starting value</span><strong>{money(comparison.startingValue)}</strong><small>{comparison.startDate} to {comparison.endDate}</small></div><div className="opportunity-list"><div className="portfolio-opportunity-row"><span>Current holdings<small>Charted potential earnings</small></span><strong>{chartedPortfolio.dollarReturn >= 0 ? '+' : '−'}{money(Math.abs(chartedPortfolio.dollarReturn))}</strong></div>{comparison.benchmarks.map((item) => <div key={item.symbol}><span>{item.symbol} proxy<small>{item.label} potential earnings</small></span><strong>{item.potentialEarnings >= 0 ? '+' : '−'}{money(Math.abs(item.potentialEarnings))}</strong><em className={tone(item.differenceVsPortfolio)}>{item.differenceVsPortfolio >= 0 ? `Portfolio ahead ${money(item.differenceVsPortfolio)}` : `Benchmark ahead ${money(Math.abs(item.differenceVsPortfolio))}`}</em></div>)}</div><small>{comparison.methodology}</small></> : <p>Comparable history is unavailable for this selection.</p>}</article>,
    screens: () => <section className="report-focused-screens" aria-labelledby="focused-screens-title">
      <header className="section-heading"><div><span className="eyebrow">Focused breakdown</span><h2 id="focused-screens-title">Fast growth, value, momentum, reversals, and ETFs</h2></div><Link to="/research">All research →</Link></header>
      <div className="report-screen-grid">
        {focusedScreens.map((screen, index) => <FocusedScreenCard key={screen.kicker} {...screen} style={{ '--i': index }} />)}
        <InsideInformationCard rows={insideInformation?.results?.slice(0, 3) || []} loading={insideInformationLoading}
          style={{ '--i': focusedScreens.length }} />
      </div>
      <p className="screen-disclaimer">Research screens, not trade instructions. Confirm current prices, liquidity, news, and your own risk limits before acting.</p>
    </section>,
  }
  const session = marketType(marketRows)
  const boardCards = preferences.widgets.filter((widget) => cards[widget.id] && widget.visible && (hasPortfolio || !widget.portfolio))

  return <div className="financial-report-page">
    <DayWeather pct={hasPortfolio ? heroToday?.returnPct : null} />
    <PullToRefreshIndicator pullDistance={pullToRefresh.pullDistance} armed={pullToRefresh.armed} refreshing={pullRefreshing} settling={pullToRefresh.settling} />
    <HomeHero name={preferences.greetingName.trim() || (isDemo ? '' : 'Josh')} balance={hasPortfolio ? portfolio.totalValue : null} today={heroToday} positions={portfolio.positions} money={money}
      session={session} asOf={fullDate(data.benchmark_history?.dates?.at(-1) || data.generated_at)} layout={preferences.layout} scene={preferences.backdrop} skyWeather={preferences.skyWeather} skyTime={preferences.skyTime}
      versus={versus} marketDay={marketDay} market={{ movers, sectors: rankDailySectors(marketRows), leaders: rows.slice(0, 3).map((row) => ({ name: shortName(row.name), score: row.score })) }}
      actions={<>
        {currentUser && !isDemo && <button type="button" className="secondary-button home-universe-refresh" onClick={universeRefresh.requestFullRefresh} disabled={universeRefresh.refreshing}
          title="Rebuild research for the complete covered universe">
          <Icon name="sync" size={17} className={universeRefresh.refreshing ? 'refresh-spin' : ''} />
          {universeRefresh.refreshing ? 'Refreshing full universe…' : 'Refresh full universe'}
        </button>}
      </>} />
    {(universeRefresh.refreshing || universeRefresh.message) && <div className="home-refresh-feedback">
      <RefreshProgress active={universeRefresh.refreshing} elapsedLabel={universeRefresh.elapsedLabel}
        percent={universeRefresh.progress} stage={universeRefresh.stage} />
      {universeRefresh.message && <div className={`sync-message refresh-message ${universeRefresh.status}`} role="status" aria-live="polite">{universeRefresh.message}</div>}
    </div>}
    {hasPortfolioAccess && !hasPortfolio && <section className="report-empty-state"><span className="eyebrow">Portfolio report</span><h2>Add holdings to unlock your report</h2><p>Portfolio analytics appear after holdings and per-share cost basis are available.</p><Link className="primary-button" to="/portfolio">Add holdings</Link></section>}
    {hasPortfolio && actionable.length > 0 && <Link className="home-sell-notification" to="/portfolio"><Icon name="bell" size={17} /><span><strong>{actionable.length} sell signal{actionable.length === 1 ? '' : 's'} need review</strong><small>{actionable.map((row) => row.ticker).join(', ')} · Hold positions are intentionally excluded.</small></span><Icon name="chevron" size={16} /></Link>}

    <div className="home-board">
      {boardCards.map((widget, index) => <div key={widget.id} className={`board-card board-card--${widget.id}`} data-size={widget.size} style={{ '--i': Math.min(index, 8) }}>
        {cards[widget.id]()}
      </div>)}
    </div>

    <button type="button" className="secondary-button board-arrange" onClick={onCustomize}><Icon name="grip" size={15} /> Arrange these cards</button>

    <footer className="report-methodology-note">Balances use the latest stored closes. Historical portfolio lines apply current quantities to past closes and do not reconstruct trades, deposits, withdrawals, taxes, fees, or dividends. General research only.</footer>
  </div>
}
