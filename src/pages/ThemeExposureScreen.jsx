import { useMemo, useState } from 'react'
import { useData } from '../lib/useData'
import { useAdvisorRefresh } from '../lib/useAdvisorRefresh.js'
import { useFirebasePortfolio } from '../lib/useFirebasePortfolio.js'
import { Empty, Loading, RefreshProgress, Tier } from '../components/Bits.jsx'
import { ScreenNavigation } from './ResearchScreen.jsx'
import { activeThemes, rankThemeExposure } from '../lib/researchScreens.js'
import CompanyLogo from '../components/CompanyLogo.jsx'
import Icon from '../components/Icons.jsx'
import StockDetailModal from '../components/StockDetailModal.jsx'
import InfoTag from '../components/InfoTag.jsx'
import DataTable from '../components/DataTable.jsx'
import ThemeCheck from '../components/ThemeCheck.jsx'
import DotPlot from '../components/DotPlot.jsx'

const signalTitle = (name = '') => name.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
// Theme sector scope is published lowercased, since it is matched case-insensitively.
const titleCase = (value = '') => value.replace(/\b\w/g, (letter) => letter.toUpperCase())

// Average resolved score per declared signal, across whichever rows the caller
// considers eligible for the read (leaders, here) — never across every candidate,
// which would let unscreened sector-peer noise drag the average around. A signal
// only enters the result once at least one row actually resolved it.
function signalScoreRows(rows) {
  const totals = new Map()
  rows.forEach((row) => {
    (row.signals || []).forEach((signal) => {
      if (signal.score == null) return
      const entry = totals.get(signal.name) || { sum: 0, count: 0, leading: signal.leading }
      entry.sum += signal.score
      entry.count += 1
      totals.set(signal.name, entry)
    })
  })
  return [...totals.entries()].map(([name, { sum, count, leading }]) => ({
    id: name,
    label: `${signalTitle(name)}${leading ? ' · leading' : ''}`,
    value: sum / count,
  }))
}

const SOURCE_LABEL = {
  published_leader: 'Published leader',
  portfolio: 'Your holding',
  sector_peer: 'Sector-connected',
}

// Minimum themes a name must clear the guardrails on before it reads as a crossing point
// rather than a coincidence of two keyword lists overlapping.
const MULTI_THEME_MINIMUM = 2
const MULTI_THEME_LIMIT = 15

// Which structural trends each company clears the guardrails on, across every theme it was
// scored against - not only the ones whose published rows it made. A grid contractor that is
// also a reshoring beneficiary and an AI-buildout supplier is exposed to one buildout counted
// three ways, which is concentration wearing the costume of diversification; the same crossing
// is also the most direct thing this screen can say about where a trend actually converges.
// Built from `by_ticker`, the pipeline's full index, so it is not limited to published rows.
export function crossThemeNames(byTicker = {}, { minimum = MULTI_THEME_MINIMUM, limit = MULTI_THEME_LIMIT } = {}) {
  return Object.entries(byTicker)
    .map(([ticker, entries]) => {
      const eligible = (entries || []).filter((entry) => entry.eligible)
      const scores = eligible.map((entry) => entry.opportunity_score).filter((value) => Number.isFinite(value))
      const confidences = eligible.map((entry) => entry.confidence).filter((value) => Number.isFinite(value))
      return {
        ticker,
        themes: eligible,
        themeCount: eligible.length,
        bestOpportunity: scores.length ? Math.max(...scores) : null,
        // The weakest theme in the crossing, not the average: a crossing is only as good as
        // the thinnest evidence holding one of its legs up.
        weakestConfidence: confidences.length ? Math.min(...confidences) : null,
      }
    })
    .filter((row) => row.themeCount >= minimum)
    .sort((left, right) => (right.themeCount - left.themeCount)
      || ((right.bestOpportunity ?? -1) - (left.bestOpportunity ?? -1)))
    .slice(0, limit)
}

const ROLE_LABEL = {
  root: 'Root', enabler: 'Enabler', supplier: 'Supplier',
  infrastructure: 'Infrastructure', service: 'Service',
}

const TAIL_TIER_TONE = { 1: 'pos', 2: 'watch', 4: 'neutral' }
const TAIL_TIER_LABEL = { 1: 'Clean pick', 2: 'Relaxed pick', 4: 'No unique pick' }

// Verdict wording is the pipeline's; this only decides how loudly to render it. "Strong but
// already priced" is deliberately a warning tone rather than a positive one - it is the exact
// setup thematic products have historically bought at the wrong moment.
const VERDICT_TONE = {
  broadening: 'pos',
  'narrow leadership': 'watch',
  'strong but already priced': 'watch',
  cooling: 'neg',
  mixed: 'neutral',
  unmeasured: 'neutral',
}

const pct = (value) => (value == null ? '–' : `${Math.round(value * 100)}%`)
const signed = (value) => (value == null ? '–' : `${value > 0 ? '+' : ''}${value}`)

// Index order: the trends actually moving, first. Verdict rank leads because it already
// folds in breadth and crowding — a broadening theme outranks a stronger but crowded one —
// with raw relative strength breaking ties inside a rank.
const VERDICT_RANK = ['broadening', 'narrow leadership', 'strong but already priced', 'mixed',
  'cooling', 'unmeasured']
function themesByTrend(left, right) {
  const rank = (theme) => {
    const index = VERDICT_RANK.indexOf(theme.trend?.verdict?.label)
    return index === -1 ? VERDICT_RANK.length : index
  }
  const strength = (theme) => theme.trend?.direction?.relative_strength_median ?? -Infinity
  return (rank(left) - rank(right)) || (strength(right) - strength(left))
}

// Whether the trend is worth acting on is three questions, not one score: is the group
// leading, is that lead shared, and has the market already paid for it. They are rendered
// side by side rather than combined, because a single number would let a crowded theme and a
// broadening one look identical.
function ThemeTrend({ trend, chain }) {
  if (!trend) return null
  const verdict = trend.verdict || {}
  if (verdict.label === 'unmeasured') {
    return <p className="disclaimer">{verdict.summary}</p>
  }
  const { direction = {}, breadth = {}, crowding = {}, leadership = {},
    fundamental_confirmation: fundamentals = {}, chain_confirmation: chainCheck = {} } = trend
  return <section className="theme-trend" aria-label="Trend evaluation">
    <div className={`theme-verdict ${VERDICT_TONE[verdict.label] || 'neutral'}`}>
      <span>Trend</span>
      <strong>{verdict.label}</strong>
      <p>{verdict.summary}</p>
    </div>
    <dl className="theme-trend-metrics">
      <div>
        <dt>Leading the market by</dt>
        <dd>{signed(direction.relative_strength_median)}</dd>
        <small>median member vs benchmark; {signed(direction.acceleration_median)} acceleration</small>
      </div>
      <div>
        <dt>Members participating</dt>
        <dd>{pct(breadth.outperforming_share)}</dd>
        <small>{pct(breadth.above_50d_share)} above their 50-day, {pct(breadth.above_20d_share)} above their 20-day</small>
      </div>
      <div>
        <dt>Already priced</dt>
        <dd>{crowding.already_priced == null ? '–' : crowding.already_priced ? 'Yes' : 'No'}</dd>
        <small>median member sits at the {crowding.expensiveness_percentile_median ?? '–'}th
          expensiveness percentile of its sector</small>
      </div>
      <div>
        <dt>Estimates confirming</dt>
        <dd>{pct(fundamentals.positive_revision_share)}</dd>
        <small>members with rising 30-day EPS estimates; volume {fundamentals.volume_ratio_median ?? '–'}× normal</small>
      </div>
    </dl>
    <ul className="theme-trend-checks">
      <li>
        <b>Supply chain confirms:</b>{' '}
        {chainCheck.confirms == null ? 'not enough members carry a role to say'
          : chainCheck.confirms
            ? `yes – suppliers and infrastructure are participating (${signed(chainCheck.supply_chain_relative_strength)}), not just the root (${signed(chainCheck.root_relative_strength)})`
            : `no – the root is at ${signed(chainCheck.root_relative_strength)} while the rest of the chain sits at ${signed(chainCheck.supply_chain_relative_strength)}, which reads as a company story rather than a trend`}
      </li>
      <li>
        <b>Carried by one name:</b>{' '}
        {leadership.led_by_one_name == null ? 'unmeasured'
          : leadership.led_by_one_name
            ? `yes – ${leadership.largest} at ${signed(leadership.largest_relative_strength)} against ${signed(leadership.median_excluding_largest)} for the rest`
            : `no – the rest of the group sits at ${signed(leadership.median_excluding_largest)} without its largest member`}
      </li>
      {chain?.disconfirming && <li><b>What would break the thesis:</b> {chain.disconfirming}</li>}
    </ul>
    {(trend.roles || []).length > 1 && (
      <div className="theme-role-rotation">
        <h4>Where the money is arriving in the chain</h4>
        <ul>
          {trend.roles.map((role) => (
            <li key={role.role}>
              <b>{ROLE_LABEL[role.role] || role.role}</b>
              <span className="mono">{signed(role.relative_strength_median)}</span>
              <small>{role.members} {role.members === 1 ? 'name' : 'names'} · {pct(role.above_50d_share)} above their 50-day</small>
            </li>
          ))}
        </ul>
        <p className="disclaimer">Median relative strength per stage of the supply chain. A
          rotation shows up here — money moving from the root outward, or the reverse — before
          it registers as a sector move.</p>
      </div>
    )}
    <p className="disclaimer">Price behavior, measured across the theme's members and reported
      only about the theme. It contributes nothing to any company's exposure score, which stays
      a filing-evidence measure by design.</p>
  </section>
}

function BiggestPlayers({ players, onOpen, byTicker }) {
  if (!players?.length) return null
  return <div className="theme-players">
    <h4>Biggest players</h4>
    <ul>
      {players.map((player) => {
        const row = { ...byTicker.get(player.ticker), ...player }
        return <li key={player.ticker}>
          <button className="text-button--inline" onClick={() => onOpen(row)}>
            <b>{player.ticker}</b>
          </button>
          <span>{player.name}</span>
          <small>
            {player.role ? `${ROLE_LABEL[player.role] || player.role} in this chain` : 'no chain role assigned'}
            {' · '}exposure {player.theme_exposure_score ?? '–'}
            {player.eligible === false ? ' · flagged, not promoted' : ''}
          </small>
        </li>
      })}
    </ul>
    <p className="disclaimer">The theme's largest members by market capitalization, with their
      exposure score — ranked by size, not by the exposure leaderboard, because the companies
      most identified with a trend are frequently not the ones the evidence ranks first.</p>
  </div>
}

// Edge-weighted, not size-weighted: a name leads this list because its connections into other
// themes are real (same root driver, or a genuine supplier role elsewhere), not because it is
// the biggest company in the theme — that question is BiggestPlayers', a different one.
function ConnectivityLeaders({ leaders, onOpen, byTicker }) {
  if (!leaders?.length) return null
  return <div className="theme-players">
    <h4>Cross-theme leaderboard
      <InfoTag label="Cross-theme leaderboard">
        <strong>Cross-theme leaderboard</strong>
        <p>This theme's members ranked by connectivity score — the sum of edge weights into
          every other theme they clear the guardrails on. A shared macro demand driver (the same
          buildout, counted once) weighs most; a shared supplier role across different drivers
          next; a coincidental sector overlap least. See the root-driver legend near the top of
          this page for the full methodology.</p>
      </InfoTag>
    </h4>
    <ul>
      {leaders.map((leader) => {
        const row = { ...byTicker.get(leader.ticker), ...leader }
        return <li key={leader.ticker}>
          <button className="text-button--inline" onClick={() => onOpen(row)}>
            <b>{leader.ticker}</b>
          </button>
          <span>{row.name || leader.ticker}</span>
          <small>
            connectivity {leader.connectivity_score}
            {' · '}{leader.effective_theme_count} effective of {leader.cleared_theme_count} cleared theme{leader.cleared_theme_count === 1 ? '' : 's'}
            {leader.role ? ` · ${(ROLE_LABEL[leader.role] || leader.role).toLowerCase()} here` : ''}
          </small>
        </li>
      })}
    </ul>
    <p className="disclaimer">Ranked by Σ edge weight across the connectivity graph, not by
      exposure or size — effective theme count is the count after collapsing three or more
      cleared themes that share one root driver into a single effective theme, so a name real in
      one buildout across several themes is not read as diversified across that many independent
      ones.</p>
  </div>
}

function GrowthChain({ chain }) {
  if (!chain?.root_driver) return null
  return <ol className="theme-chain">
    <li><span>Root driver</span><p>{chain.root_driver}</p></li>
    <li><span>First order</span><p>{chain.first_order}</p></li>
    <li><span>Second order</span><p>{chain.second_order}</p></li>
  </ol>
}

// Every row states its own case. A screen that ranks companies against a thesis and cannot
// say why each one is on the list is asking to be taken on trust, which is the opposite of
// what this layer exists for. The clauses come from the pipeline, derived from the same
// result the row publishes, so the reason cannot drift from the score it explains.
function WhyHere({ why, rankReason, compact = false }) {
  if (!why?.length && !rankReason?.length) return null
  const [entry, ...rest] = why || []
  // The top of a list is the part anyone actually acts on, so its ranking explanation is
  // shown outright rather than folded away: how the opportunity score decomposed, which leg
  // separated it from the row below, and what its business-quality reading rests on.
  const rank = rankReason?.length
    ? <ul className="row-rank-reason">{rankReason.map((clause) => <li key={clause}>{clause}</li>)}</ul>
    : null
  if (compact) {
    return <div className="row-why-cell">
      {rank}
      {why?.length ? <details className="row-why">
        <summary>{entry}</summary>
        <ul>{rest.map((clause) => <li key={clause}>{clause}</li>)}</ul>
      </details> : null}
    </div>
  }
  return <>
    {rank}
    <ul className="row-why-list">{(why || []).map((clause) => <li key={clause}>{clause}</li>)}</ul>
  </>
}

// `.research-table` is hidden outright below 900px (see global.css) in favor of this card
// list - without it, this screen would render nothing at all on a phone.
function ThemeCard({ row, index, onOpen }) {
  return <article className="research-mobile-card" key={row.ticker}>
    <div className="research-card-head">
      <span className="rank-badge">#{index + 1}</span>
      <CompanyLogo company={row} size={42} />
      <div><h2>{row.ticker}</h2><p>{row.name}</p></div>
      <span className="mobile-score">{row.opportunity_score ?? '–'}<small>opportunity</small></span>
    </div>
    <div className="research-card-badges">
      {row.stance && <Tier label={row.stance} />}
      {row.candidate_source && <span className="chip">{SOURCE_LABEL[row.candidate_source] || row.candidate_source}</span>}
      {!row.eligible && <span className="chip">Not eligible</span>}
    </div>
    <dl className="research-card-metrics">
      <div><dt>Exposure</dt><dd>{row.theme_exposure_score ?? '–'}</dd></div>
      <div><dt>Industry</dt><dd>{row.industry || row.sector || '–'}</dd></div>
      <div><dt>Leading signals</dt><dd>{(row.leading_signals_fired || []).length || '–'}</dd></div>
    </dl>
    <WhyHere why={row.why} rankReason={row.rank_reason} />
    <button className="primary-button compact" onClick={() => onOpen(row)}>Full research <Icon name="arrow" size={17} /></button>
  </article>
}

function ThemeTable({ rows, onOpen }) {
  return <DataTable
    rows={rows}
    getKey={(row) => row.ticker}
    columns={[
      { key: 'rank', label: 'Rank', sortable: false, cell: (row, index) => <span className="rank">#{index + 1}</span> },
      { key: 'ticker', label: 'Company', cell: (row) => (
        <div className="table-company company-with-logo">
          <CompanyLogo company={row} size={34} />
          <div><b>{row.ticker}</b><span>{row.name}{row.candidate_source && <span className="chip"> {SOURCE_LABEL[row.candidate_source] || row.candidate_source}</span>}</span></div>
        </div>) },
      // Deliberately a column of its own rather than a tooltip: the reason a company is on a
      // thematic list is the most important thing on the row, and hiding it behind a hover
      // makes the ranked number the headline instead of the evidence under it.
      { key: 'why', label: 'Why it is here', sortable: false,
        cell: (row) => <WhyHere why={row.why} rankReason={row.rank_reason} compact /> },
      // Industry, not just sector: the whole question a reader has about a theme row is
      // whether the company actually builds any of it, and "Industrials" cannot answer that
      // for a chip-equipment maker and a trucking company alike. It is also the field the
      // theme's own scope is matched on, so this is the screen showing its working.
      { key: 'industry', label: 'Industry',
        sortValue: (row) => row.industry || row.sector || '',
        cell: (row) => <span className="table-industry"><b>{row.industry || row.sector || '\u2013'}</b>
          {row.industry && row.sector && <span>{row.sector}</span>}</span> },
      { key: 'stance',
        label: <span className="table-heading-with-info">Research rating
          <InfoTag label="Research rating">
            <strong>Why so many rows read "Insufficient data"</strong>
            <p>That is the <em>research</em> score's rating, not this theme's evidence. Financial
              statements are only pulled for a shortlist of the universe each run, and this screen
              exists to surface names that are <em>not</em> already published leaders — so most of
              the sector-connected group has no statements behind it and cannot be rated.</p>
            <p>It does not weaken the exposure score, which is measured from filings either way.
              It does affect the ordering: the business-quality leg of the opportunity score is
              then computed from price-based multiples alone. The top rows say so on themselves.</p>
          </InfoTag>
        </span>,
        sortValue: (row) => row.stance || '',
        cell: (row) => row.stance ? <Tier label={row.stance} /> : '\u2013' },
      { key: 'theme_exposure_score', label: 'Exposure', numeric: true,
        cell: (row) => <span className="mono">{row.theme_exposure_score ?? '\u2013'}</span> },
      { key: 'opportunity_score', label: 'Opportunity', numeric: true,
        cell: (row) => <span className="mono">{row.opportunity_score ?? '\u2013'}</span> },
      { key: 'leading_signals_fired', label: 'Leading signals',
        sortValue: (row) => (row.leading_signals_fired || []).length,
        cell: (row) => (row.leading_signals_fired || []).length || '\u2013' },
      { key: 'role', label: 'Role in chain',
        cell: (row) => row.role ? <span className="chip">{ROLE_LABEL[row.role] || row.role}</span> : '–' },
      { key: 'eligible', label: 'Eligible', cell: (row) => row.eligible ? 'Yes' : 'No' },
      { key: 'open', label: <span className="sr-only">Open</span>, sortable: false,
        cell: (row) => <button className="icon-button" onClick={() => onOpen(row)}
          aria-label={`Open ${row.name} research`}><Icon name="chevron" /></button> },
    ]}
    mobile={{ estimateSize: 250, renderItem: (row, index) => <ThemeCard row={row} index={index} onOpen={onOpen} /> }}
  />
}

function CrossThemeCard({ row, index, onOpen }) {
  return <article className="research-mobile-card" key={row.ticker}>
    <div className="research-card-head">
      <span className="rank-badge">#{index + 1}</span>
      <CompanyLogo company={row} size={42} />
      <div><h2>{row.ticker}</h2><p>{row.name}</p></div>
      <span className="mobile-score">{row.themeCount}<small>themes</small></span>
    </div>
    <ul className="row-why-list">
      {row.themes.map((theme) => <li key={theme.theme_id}>
        <b>{theme.display_name || theme.theme_id}</b>: exposure {theme.theme_exposure_score ?? '–'}
        {theme.role ? ` as ${(ROLE_LABEL[theme.role] || theme.role).toLowerCase()}` : ''}
      </li>)}
    </ul>
    <dl className="research-card-metrics">
      <div><dt>Best opportunity</dt><dd>{row.bestOpportunity ?? '–'}</dd></div>
      <div><dt>Weakest evidence</dt><dd>{row.weakestConfidence == null ? '–' : `${Math.round(row.weakestConfidence * 100)}%`}</dd></div>
      <div><dt>Industry</dt><dd>{row.industry || row.sector || '–'}</dd></div>
    </dl>
    <button className="primary-button compact" onClick={() => onOpen(row)}>Full research <Icon name="arrow" size={17} /></button>
  </article>
}

function CrossThemeTable({ rows, onOpen }) {
  return <DataTable
    rows={rows}
    getKey={(row) => row.ticker}
    columns={[
      { key: 'rank', label: 'Rank', sortable: false, cell: (row, index) => <span className="rank">#{index + 1}</span> },
      { key: 'ticker', label: 'Company', cell: (row) => (
        <div className="table-company company-with-logo">
          <CompanyLogo company={row} size={34} />
          <div><b>{row.ticker}</b><span>{row.name}</span></div>
        </div>) },
      { key: 'industry', label: 'Industry',
        sortValue: (row) => row.industry || row.sector || '',
        cell: (row) => <span className="table-industry"><b>{row.industry || row.sector || '–'}</b>
          {row.industry && row.sector && <span>{row.sector}</span>}</span> },
      { key: 'themeCount', label: 'Themes', numeric: true, cell: (row) => <span className="mono">{row.themeCount}</span> },
      // Each crossing names the theme, the exposure that cleared it, and the role the company
      // plays there - a name that is a supplier in three chains is a different proposition
      // from one that is the root of one and incidental to two others.
      { key: 'themes', label: 'Why it crosses', sortable: false,
        cell: (row) => <ul className="row-why-list">{row.themes.map((theme) => (
          <li key={theme.theme_id}>
            <b>{theme.display_name || theme.theme_id}</b>: exposure {theme.theme_exposure_score ?? '–'}
            {theme.role ? ` as ${(ROLE_LABEL[theme.role] || theme.role).toLowerCase()}` : ''}
            {Number.isFinite(theme.confidence) ? `, on ${Math.round(theme.confidence * 100)}% of that theme's signal weight` : ''}
          </li>
        ))}</ul> },
      { key: 'bestOpportunity', label: 'Best opportunity', numeric: true,
        cell: (row) => <span className="mono">{row.bestOpportunity ?? '–'}</span> },
      { key: 'weakestConfidence', label: 'Weakest evidence', numeric: true,
        cell: (row) => <span className="mono">{row.weakestConfidence == null ? '–' : `${Math.round(row.weakestConfidence * 100)}%`}</span> },
      { key: 'open', label: <span className="sr-only">Open</span>, sortable: false,
        cell: (row) => <button className="icon-button" onClick={() => onOpen(row)}
          aria-label={`Open ${row.name} research`}><Icon name="chevron" /></button> },
    ]}
    mobile={{ estimateSize: 250, renderItem: (row, index) => <CrossThemeCard row={row} index={index} onOpen={onOpen} /> }}
  />
}

// "Showing 20 of 83" rather than a bare table: with per-group publishing caps, a reader who
// cannot see how much was scored has no way to tell a thin theme from a truncated one.
function GroupCount({ shown, total }) {
  if (!total || total <= shown) return null
  return <span className="chip">Showing {shown} of {total}</span>
}

// The five macro demand drivers themes are grouped under, and the correlated-cluster rule that
// keeps a company real in one buildout across several of them from reading as diversified across
// that many independent drivers. Themes with no root_driver_tag (cybersecurity, digital
// payments - durable businesses, not a claim about one of the five) are listed separately.
function RootDriverLegend({ connectivity, themes }) {
  const taxonomy = connectivity?.root_driver_taxonomy || {}
  const byTag = new Map(Object.keys(taxonomy).map((tag) => [tag, []]))
  const untagged = []
  for (const theme of themes) {
    if (theme.root_driver_tag && byTag.has(theme.root_driver_tag)) byTag.get(theme.root_driver_tag).push(theme)
    else if (theme.root_driver_tag) byTag.set(theme.root_driver_tag, [theme])
    else untagged.push(theme)
  }
  if (!byTag.size && !untagged.length) return null
  return <section className="card theme-exposure-panel" aria-labelledby="root-driver-heading">
    <header>
      <h2 id="root-driver-heading">Root drivers
        <InfoTag label="Root drivers">
          <strong>Root drivers</strong>
          <p>Five macro demand drivers, coarser than any one theme. Themes sharing a root driver
            are treated as one buildout wearing different costumes: if a company clears three or
            more of them, they collapse to a single effective theme before anything on this
            screen calls it diversified — the "one macro theme in four costumes" problem.</p>
          <p>{connectivity?.methodology}</p>
        </InfoTag>
      </h2>
      <p>Every theme on this screen is a claim about one of these five drivers, or about
        neither — cybersecurity and digital payments are durable businesses, not a growth-chain
        root, and are listed on their own rather than forced into one of the five.</p>
    </header>
    <div className="root-driver-groups">
      {[...byTag.entries()].filter(([, group]) => group.length).map(([tag, group]) => (
        <div className="root-driver-group" key={tag}>
          <h3>{taxonomy[tag] || tag}</h3>
          <ul>
            {group.map((theme) => <li key={theme.id}><a href={`#theme-${theme.id}`}>{theme.display_name}</a></li>)}
          </ul>
        </div>
      ))}
      {untagged.length > 0 && (
        <div className="root-driver-group" key="untagged">
          <h3>Not one of the five drivers</h3>
          <ul>
            {untagged.map((theme) => <li key={theme.id}><a href={`#theme-${theme.id}`}>{theme.display_name}</a></li>)}
          </ul>
        </div>
      )}
    </div>
  </section>
}

function TailPickRow({ themeId, themeName, pick }) {
  const tone = TAIL_TIER_TONE[pick?.tier] || 'neutral'
  return <li>
    <a href={`#theme-${themeId}`}>{themeName}</a>
    <span className={`chip trend-${tone}`}>{TAIL_TIER_LABEL[pick?.tier] || 'Unranked'}</span>
    {pick?.ticker ? <b>{pick.ticker}</b> : <span className="disclaimer">no pick</span>}
    {pick?.caveat && <small>{pick.caveat}</small>}
    {pick?.tier === 4 && pick?.reason && <small>{pick.reason}</small>}
  </li>
}

// One exclusivity pick per theme, with the fallback tier always visible: a Tier 2 (relaxed)
// pick is never rendered as if it were a clean single-theme play, and a Tier 4 theme says
// plainly that no candidate cleared the bar rather than being silently absent from the list.
function TailPicksSection({ themes, perThemeConnectivity }) {
  const rows = themes
    .map((theme) => ({ theme, pick: perThemeConnectivity[theme.id]?.tail_pick }))
    .filter((row) => row.pick)
  if (!rows.length) return null
  return <section className="card theme-exposure-panel" aria-labelledby="tail-picks-heading">
    <header>
      <h2 id="tail-picks-heading">Cleanest single-theme picks
        <InfoTag label="Cleanest single-theme picks">
          <strong>Cleanest single-theme picks</strong>
          <p>For each theme, the highest-opportunity eligible name whose connectivity to every
            <em> other</em> theme is exactly zero — a genuine single-theme pure play, not merely
            the top of the leaderboard.</p>
          <p><b>Clean pick</b> (Tier 1) — zero connectivity to any other theme.</p>
          <p><b>Relaxed pick</b> (Tier 2) — no zero-connectivity candidate existed in the ranked
            pool, so this is the least-connected one available, with its secondary exposure
            named. Never a clean pure play; reported as one would misstate what it is.</p>
          <p><b>No unique pick</b> (Tier 4) — no eligible candidate cleared this theme's
            guardrails at all. A real finding, not a gap in the screen.</p>
        </InfoTag>
      </h2>
    </header>
    <ul className="tail-picks-list">
      {rows.map(({ theme, pick }) => (
        <TailPickRow key={theme.id} themeId={theme.id} themeName={theme.display_name} pick={pick} />
      ))}
    </ul>
  </section>
}

function WatchlistNote({ watchlist }) {
  if (!watchlist?.length) return null
  return <section className="card theme-exposure-panel" aria-labelledby="watchlist-heading">
    <header>
      <h2 id="watchlist-heading">Watching, not promoted
        <InfoTag label="Watching, not promoted">
          <strong>Watching, not promoted</strong>
          <p>Candidate themes deliberately not scored: promoting them would mean measuring
            speculative language rather than the disclosed segment revenue, backlog or
            named-customer evidence every scored theme on this screen requires. Re-checked on
            the cadence stated below, not scored in the meantime.</p>
        </InfoTag>
      </h2>
    </header>
    <ul className="row-why-list">
      {watchlist.map((candidate) => (
        <li key={candidate.id}>
          <b>{candidate.display_name}</b> — {candidate.why_not_promoted}
          <br /><small>Promotion threshold: {candidate.promotion_threshold} (rechecked {candidate.recheck_cadence})</small>
        </li>
      ))}
    </ul>
  </section>
}

export default function ThemeExposureScreen() {
  const { data, loading, error, reload } = useData('advisor.json')
  // The sector-connected tier, re-ranked across the whole peer pool by the separate
  // theme-peers workflow. advisor.json can only afford themes.TOTAL_SECTOR_PEER_BUDGET
  // (120 peers shared across every theme), so its own connected rows are a slice of what
  // is connected; this file scores all ~330. Optional by design: it is published on its
  // own schedule and may legitimately not exist yet, in which case every read below falls
  // back to the peer rows advisor.json already carries.
  const { data: peerScreen } = useData('theme-peers.json')
  const [selectedStock, setSelectedStock] = useState(null)
  const [hideHoldings, setHideHoldings] = useState(false)
  // 'evidence' (theme_screen.connectivity's structural_rank composite - this build's own ranked
  // index) is the default: it is the headline artifact of the connectivity graph, evidence-
  // weighted rather than trend-only, so a real-but-unpriced theme (high evidence, mixed trend)
  // can outrank a thin-evidence one that merely happens to be up. 'trend' keeps the screen's
  // original, simpler "how is it doing right now" ordering for anyone who wants it.
  const [themeSort, setThemeSort] = useState('evidence')
  const { positions } = useFirebasePortfolio()

  const holdings = useMemo(
    () => new Set((positions || []).map((position) => String(position.ticker || '').toUpperCase())),
    [positions],
  )

  // Every company this report scored against any theme - which is what "the names on this
  // screen" means, not just the rows that fit inside a published group quota. Re-running
  // exactly this set is what makes the button cheap: a few hundred names instead of ~900.
  const themeTickers = useMemo(
    () => Object.keys(data?.theme_screen?.by_ticker || {}),
    [data],
  )
  const refresh = useAdvisorRefresh(data?.generated_at, reload, [...holdings], themeTickers)

  // The theme screen's own rows carry only theme-scoring fields (ticker, exposure,
  // opportunity, eligibility) - merge back onto the full research/screen-universe row so
  // company name, sector, stance, and everything StockDetailModal needs is available.
  const byTicker = useMemo(() => {
    const merged = new Map()
    for (const row of [...(data?.research || []), ...(data?.screen_universe || [])]) {
      merged.set(row.ticker, row)
    }
    return merged
  }, [data])

  const themes = activeThemes(data?.theme_screen)
  // Applied to the ranked lists only, never to a theme's trend evaluation. That block is a
  // measurement of the whole group - breadth, leadership concentration, crowding - and
  // recomputing it over a subset would report a different theme under the same name. What a
  // reader hides from their own shortlist must not change what the market did.
  const visible = useMemo(
    () => (rows) => (hideHoldings
      ? rows.filter((row) => !holdings.has(String(row.ticker || '').toUpperCase()))
      : rows),
    [hideHoldings, holdings],
  )
  const crossTheme = useMemo(
    () => visible(crossThemeNames(data?.theme_screen?.by_ticker || {}))
      .map((row) => ({ ...byTicker.get(row.ticker), ...row })),
    [data, byTicker, visible],
  )

  // The connectivity graph over theme_screen.themes: root-driver taxonomy, each theme's
  // structural rank / cross-theme leaderboard / tail-exclusivity pick, and the ranked index.
  // Computed server-side in pipeline/theme_graph.py - this page only renders it. Absent on an
  // older cached advisor.json (a graceful gap, not an error): every read below falls back to
  // the theme's original trend-only rendering when it is missing.
  const connectivity = data?.theme_screen?.connectivity
  const perThemeConnectivity = connectivity?.per_theme || {}
  const watchlist = data?.theme_screen?.watchlist || []

  // Composite-score sort falls back to the trend ordering for a theme connectivity has not
  // scored (too few members measured to rank at all - see theme_graph.structural_rank), rather
  // than dropping it to the bottom of the list unexplained.
  function themesByEvidence(left, right) {
    const score = (theme) => perThemeConnectivity[theme.id]?.structural_rank?.composite_score
    const leftScore = score(left), rightScore = score(right)
    if (leftScore == null && rightScore == null) return themesByTrend(left, right)
    if (leftScore == null) return 1
    if (rightScore == null) return -1
    return rightScore - leftScore
  }
  const sortedThemes = [...themes].sort(themeSort === 'evidence' ? themesByEvidence : themesByTrend)

  return <>
    <ScreenNavigation />
    <div className="page-head">
      <div>
        <span className="eyebrow">Structural trend exposure</span>
        <h1 className="page-title">Theme <span className="accent">exposure</span></h1>
        <p className="page-sub">
          Which companies are exposed to a multi-year demand driver, and whether that exposure has
          already been priced in. Price momentum contributes nothing to this ranking by design – a
          name earns a spot from filing evidence and supply-chain ties, not from having already run.
          "Connected, not yet re-rated" surfaces names that are not already a top research score but
          share a sector or peer group with a theme's anchor companies – the kind of name riding the
          same wave as a proven leader before the market has fully connected the dots.
        </p>
      </div>
      <div className="page-actions">
        {refresh.available && (
          <button className="secondary-button" onClick={refresh.requestFocusedRefresh}
            disabled={refresh.refreshing || !themeTickers.length}
            title={themeTickers.length
              ? `Re-poll and re-rank the ${themeTickers.length} companies on this screen, and nothing else`
              : 'No theme members are published to re-rank yet'}>
            <Icon name="sync" size={17} className={refresh.refreshing ? 'refresh-spin' : ''} />
            {refresh.refreshing ? 'Re-ranking…' : `Re-rank these ${themeTickers.length} names`}
          </button>
        )}
        <label className="toggle-control">
          <input type="checkbox" checked={hideHoldings}
            onChange={(event) => setHideHoldings(event.target.checked)}
            disabled={!holdings.size} />
          <span>Hide my holdings{holdings.size ? ` (${holdings.size})` : ''}</span>
        </label>
      </div>
    </div>
    <RefreshProgress active={refresh.refreshing} elapsedLabel={refresh.elapsedLabel}
      percent={refresh.progress} stage={refresh.stage} />
    {refresh.message && (
      <div className={`sync-message refresh-message ${refresh.status}`} role="status" aria-live="polite">
        {refresh.message}
      </div>
    )}
    {hideHoldings && (
      <p className="disclaimer" role="status">
        Your holdings are hidden from the ranked lists. Each theme's trend reading is unchanged:
        it measures the whole group — how many members participate, whether one name carries it,
        how expensive the group is — and recomputing it over a subset would report a different
        theme under the same name.
      </p>
    )}

    {loading ? <Loading /> : error ? <div className="card etf-state" role="alert"><strong>Theme screen unavailable</strong><span>{error.message}</span></div> : <>
      {!themes.length ? <Empty note={data?.theme_screen?.unavailable_reason || 'No theme produced scored exposures in the latest report.'} /> : <>
      <ThemeCheck onThemePage />
      <nav className="card theme-index" aria-label="Themes in this report">
        <h2>Structural trends in this report
          <InfoTag label="Reading the index">
            <strong>Ranked by evidence</strong>
            <p>0.40 × evidence strength (mean signal confidence across eligible members) + 0.35 ×
              excess return (price-derived, read the same deliberate way the trend block reads
              price - never fed back into any exposure score) + 0.25 × breadth (share of scored
              candidates that cleared the guardrails). A theme can be real and thinly priced-in at
              once: strong evidence can outrank a "broadening" theme whose evidence is thin, which
              is the point - this index does not let a hot trend alone decide the ranking.</p>
            <strong>Ranked by trend</strong>
            <p><b>Broadening</b> – the group is beating the market, most members are
              participating, and it is not yet priced as an expensive third of its sectors.</p>
            <p><b>Narrow leadership</b> – the group is up, but the advance belongs to a minority
              of it, or to one large member.</p>
            <p><b>Strong but already priced</b> – real strength, at valuations that already
              reflect it. This is the setup specialized thematic products have historically
              bought at the wrong moment, so it is never shown as a clean signal.</p>
            <p><b>Cooling</b> – the group is lagging and not recovering.</p>
          </InfoTag>
        </h2>
        <div className="swing-view-toggle">
          <span id="theme-sort-label">Sort</span>
          <div role="group" aria-labelledby="theme-sort-label">
            <button type="button" aria-pressed={themeSort === 'evidence'}
              className={themeSort === 'evidence' ? 'is-active' : ''} onClick={() => setThemeSort('evidence')}>
              By evidence
            </button>
            <button type="button" aria-pressed={themeSort === 'trend'}
              className={themeSort === 'trend' ? 'is-active' : ''} onClick={() => setThemeSort('trend')}>
              By trend
            </button>
          </div>
        </div>
        <ul>
          {sortedThemes.map((theme) => {
            const rank = perThemeConnectivity[theme.id]?.structural_rank
            return <li key={theme.id}>
              <a href={`#theme-${theme.id}`}>{theme.display_name}</a>
              {themeSort === 'evidence' && rank?.composite_score != null ? (
                <span className={`chip trend-${VERDICT_TONE[theme.trend?.verdict?.label] || 'neutral'}`}>
                  {rank.composite_score.toFixed(2)} · {rank.tier}
                </span>
              ) : theme.trend?.verdict?.label && (
                <span className={`chip trend-${VERDICT_TONE[theme.trend.verdict.label] || 'neutral'}`}>
                  {theme.trend.verdict.label}
                </span>
              )}
              <small>{theme.eligible_count ?? theme.rows.length} names cleared the guardrails
                {theme.count ? ` of ${theme.count} scored` : ''}
                {theme.trend?.direction?.relative_strength_median != null
                  && ` · ${signed(theme.trend.direction.relative_strength_median)} vs market`}</small>
            </li>
          })}
        </ul>
        <p className="disclaimer">{themeSort === 'evidence'
          ? 'Ordered by the evidence-weighted composite score, strongest first — a theme with thin evidence does not outrank one with strong evidence just because it is currently hotter.'
          : 'Ordered by how the trend reads right now, strongest first — a theme can be real and going nowhere, and a screen that only ranked evidence would never say so.'}</p>
      </nav>

      {connectivity && <RootDriverLegend connectivity={connectivity} themes={themes} />}

      {crossTheme.length > 0 && <section className="card theme-exposure-panel" aria-labelledby="cross-theme-heading">
        <header>
          <h2 id="cross-theme-heading">Where the themes cross
            <InfoTag label="Where the themes cross">
              <strong>Where the themes cross</strong>
              <p>Companies that clear the guardrails on more than one structural trend at once.
                Read it both ways: a name sitting in three themes is the most direct expression of
                where those trends converge, and it is also a single position carrying three
                correlated bets, which is concentration that looks like diversification on a
                sector breakdown.</p>
              <p>Counted across every theme a company was scored against, not only the themes
                whose published rows it made.</p>
              <strong>Weakest evidence</strong>
              <p>The lowest share of declared signal weight that resolved among the themes this
                name clears - a crossing is only as strong as its thinnest leg. Most rows sit well
                below 100% today: with no curated segment or named-customer data and no transcript
                source, the filing-keyword trend and the spenders' capex are the only signals that
                resolve broadly, so a crossing is a lead to check rather than a confirmed
                convergence.</p>
            </InfoTag>
          </h2>
          <p>Ranked by how many themes a company clears, then by its best opportunity score in any
            of them.</p>
        </header>
        <CrossThemeTable rows={crossTheme} onOpen={setSelectedStock} />
      </section>}

      {connectivity && <TailPicksSection themes={themes} perThemeConnectivity={perThemeConnectivity} />}

      {sortedThemes.map((theme) => {
        const rows = (theme.rows || []).map((row) => ({ ...byTicker.get(row.ticker), ...row }))
        const leaderTheme = { ...theme, rows: rows.filter((row) => row.candidate_source !== 'sector_peer') }
        // Ranked the same way the connected group is - eligible first, then opportunity, then
        // exposure. Ordering leaders by raw exposure alone left the top of the table decided by
        // ties, since a saturated signal puts many names at exactly 100.
        const leaders = visible(rankThemeExposure(leaderTheme, leaderTheme.rows.length))
        // Prefer the wider re-rank when it has rows for this theme. Merged through byTicker
        // the same way the leaders are, so a peer row picks up the research fields the table
        // renders; `row` wins on conflict because its exposure and eligibility were scored
        // against the theme, not carried from the research snapshot.
        const widePeers = (peerScreen?.themes || []).find((entry) => entry.id === theme.id)
        const peerRows = (widePeers?.rows || []).map((row) => ({ ...byTicker.get(row.ticker), ...row }))
        const connectedRows = peerRows.length
          ? peerRows
          : rows.filter((row) => row.candidate_source === 'sector_peer')
        const connectedTheme = { ...theme, rows: connectedRows, group_counts: widePeers
          ? { ...theme.group_counts, connected: widePeers.group_counts?.connected }
          : theme.group_counts }
        const connected = visible(rankThemeExposure(connectedTheme, connectedTheme.rows.length))

        return <section className="card theme-exposure-panel" id={`theme-${theme.id}`} key={theme.id}>
          <header>
            <h2>{theme.display_name}
              <InfoTag label="What the columns mean">
                <strong>Exposure</strong>
                <p>0–100. How exposed this company is to the theme, from filing evidence (segment
                  revenue, rising keyword density in its own 10-K language, supply-chain ties to
                  confirmed spenders) - never from price action.</p>
                <strong>Opportunity</strong>
                <p>Exposure × business quality × how cheap the stock still is - a name combining real
                  exposure with a business that holds up and a price that has not already run, not just
                  the purest-play, most expensive name in the theme.</p>
                <strong>Leading signals</strong>
                <p>How many of this company's own leading signals fired - evidence of what it is
                  building, as opposed to lagging evidence like historical segment revenue. Counted
                  company by company: a theme-level reading such as the spenders' capex growth is
                  identical for every candidate, so it describes the demand driver and never counts
                  as confirmation that a particular company is exposed. At least one company-specific
                  leading signal is required to be eligible.</p>
                <strong>Eligible</strong>
                <p>"No" means the name already trades in the top valuation decile of its sector, or no
                  company-specific leading signal confirmed the exposure - real exposure, flagged
                  rather than promoted.</p>
              </InfoTag>
            </h2>
            <p>{theme.thesis}</p>
            <GrowthChain chain={theme.chain} />
            <ThemeTrend trend={theme.trend} chain={theme.chain} />
            <BiggestPlayers players={visible(theme.biggest_players || [])} onOpen={setSelectedStock} byTicker={byTicker} />
            <ConnectivityLeaders leaders={visible(perThemeConnectivity[theme.id]?.connectivity_leaders || [])}
              onOpen={setSelectedStock} byTicker={byTicker} />
            <div className="research-card-badges">
              <span className="chip">{theme.count ?? theme.rows.length} scored</span>
              <span className="chip">{theme.eligible_count ?? 0} cleared the guardrails</span>
            </div>
            {(theme.industries || theme.sectors || []).length > 0 && (
              <p className="disclaimer theme-scope">
                <b>Built by:</b> {(theme.industries?.length ? theme.industries : theme.sectors).map(titleCase).join(' · ')}
                <InfoTag label="Built by">
                  <strong>Built by</strong>
                  <p>The industries this theme's supply chain can sit in. A company outside them
                    is never scored against the theme and never costs a filing read, however
                    much its own filings talk about the trend - which is what stopped banks and
                    insurers ranking as top exposure to an accelerator buildout, and what keeps
                    a trucking company out of a theme it happens to share a sector with.</p>
                  <p>Membership makes a name a candidate, nothing more. Exposure and
                    eligibility still come from its own filing evidence.</p>
                </InfoTag>
              </p>
            )}
          </header>

          <h3>Leaders <GroupCount shown={leaders.length} total={theme.group_counts?.leaders} />
            <InfoTag label="Leaders">
              <strong>Leaders</strong>
              <p>Names already a published top research score or one of your holdings, that also
                cleared this theme's signal minimum. These are the recognized, already-priced-in
                exposure to the trend.</p>
            </InfoTag>
          </h3>
          {!leaders.length
            ? <p className="disclaimer">No published leader or holding cleared this theme's signal minimum yet.</p>
            : <>
              <ThemeTable rows={leaders} onOpen={setSelectedStock} />
              {signalScoreRows(leaders).length > 1 && (
                <DotPlot
                  rows={signalScoreRows(leaders)}
                  xLabel="Mean signal score among leaders (0-100)"
                  xFormatter={(value) => value.toFixed(0)}
                  domain={{ min: 0, max: 100 }}
                  caption={`${theme.display_name}: mean resolved score per signal, across this theme's leaders`}
                />
              )}
            </>}

          <h3>Connected, not yet re-rated <GroupCount shown={connected.length} total={connectedTheme.group_counts?.connected} />
            <InfoTag label="Connected, not yet re-rated">
              <strong>Connected, not yet re-rated</strong>
              <p>Sector/peer-group neighbours of this theme's anchor companies that are not already a
                published top research score - the kind of name riding the same wave as a proven leader
                before the market has fully connected the dots. This is a sector/peer-group heuristic,
                not the more rigorous product-space (10-K similarity) peer matching this feature aims
                for eventually - a peer-group match only makes a name a candidate, the exposure and
                eligibility columns still come from real filing evidence.</p>
            </InfoTag>
          </h3>
          <p className="disclaimer">
            Sector/peer-group neighbours of this theme's anchor companies that are not already a
            published top research score, ranked by exposure × business quality × how cheap the
            stock still is. "Not eligible" means the name already trades in the top valuation decile
            of its sector – real exposure, but a price that already reflects it.
          </p>
          {!connected.length
            ? <p className="disclaimer">No sector-connected candidate cleared this theme's signal minimum in the latest report.</p>
            : <ThemeTable rows={connected} onOpen={setSelectedStock} />}
        </section>
      })}
      <WatchlistNote watchlist={watchlist} />
      </>}
      <p className="disclaimer">
        A separate screen, never a modifier on the fundamentals research score. Names already in the
        top valuation decile of their sector are flagged rather than promoted – specialized thematic
        products have historically lost about 30% risk-adjusted over five years by doing the opposite
        (Ben-David, Franzoni, Kim &amp; Moussawi, RFS 2023).
      </p>
    </>}
    {selectedStock && <StockDetailModal stock={selectedStock} benchmarkHistory={data?.benchmark_history} onClose={() => setSelectedStock(null)} />}
  </>
}
