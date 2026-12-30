import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import SwingScreen from './SwingScreen'
import { useData } from '../lib/useData'
import { usePreferences } from '../lib/PreferencesContext.jsx'

vi.mock('../lib/useData', async (importOriginal) => ({ ...(await importOriginal()), useData: vi.fn() }))
vi.mock('../lib/PreferencesContext.jsx', () => ({ usePreferences: vi.fn() }))

beforeEach(() => usePreferences.mockReturnValue({ preferences: { mobileResearchView: 'compact' } }))

const leg = (z, applied = true, weight = 0.2) => ({ z, applied, weight, contribution: z * weight })

const row = (overrides = {}) => ({
  rank: 1, ticker: 'AAA', name: 'Alpha Inc', sector: 'Technology',
  composite_z: 1.42, percentile: 99.1, coverage: 0.7, market_cap: 8e9, price: 40,
  median_dollar_volume_60d: 4.2e8, eligibility: true, current_membership: true,
  legs: {
    pead_drift: leg(null, false, 0.3),
    analyst_revision: leg(1.9, true, 0.25),
    high_volume_premium: leg(1.1, true, 0.2),
    high_52w_proximity: leg(0.8, true, 0.15),
    short_term_reversal: leg(-0.4, true, 0.1),
  },
  dropped_legs: ['pead_drift'],
  short_interest: { suppressed: false, reasons: [], short_percent_of_float: 0.02, days_to_cover: 1.4 },
  pead_status: 'NO_SURPRISE_HISTORY',
  raw_factors: { return_20d: 6.4 },
  reason_codes: [],
  ...overrides,
})

const payload = (overrides = {}) => ({
  status: 'success', schema_version: '1.0.0', model_version: 'swing-v1.0.0',
  config_version: 'screens-v2.0.0',
  weights: {
    pead_drift: 0.3, analyst_revision: 0.25, high_volume_premium: 0.2,
    high_52w_proximity: 0.15, short_term_reversal: 0.1,
  },
  leg_coverage: {
    pead_drift: 0, analyst_revision: 0.99, high_volume_premium: 1,
    high_52w_proximity: 1, short_term_reversal: 0.98,
  },
  evidence: {
    pead_drift: {
      label: 'Post-earnings drift (SUE)', horizon: '1-8 weeks', direction: 'continuation of the surprise',
      citation: 'Bernard & Thomas, Journal of Accounting Research 1989', effect: 'CARs drift with the surprise',
      caveat: 'Strongest in small and illiquid names.',
    },
    analyst_revision: {
      label: 'Analyst revision (change, not level)', horizon: '1 week to 6 months', direction: 'direction of the revision',
      citation: 'Jegadeesh, Kim, Krische & Lee 2004', effect: 'The change in consensus predicts',
      caveat: 'The asymmetry favours the short side.',
    },
  },
  negative_screen: {
    label: 'Short interest / days-to-cover (negative screen)',
    citation: 'Boehmer, Jones & Zhang 2008', effect: '-1.16% over 20 trading days',
    caveat: 'A long-only book cannot take the short leg.',
  },
  decay_haircut: { out_of_sample: 0.26, post_publication: 0.58, source: 'McLean & Pontiff 2016', note: 'Decay is worst in illiquid names.' },
  thresholds: { reversal_minimum_dollar_volume: 25_000_000 },
  scored_count: 860, eligible_count: 779, suppressed_count: 55, published_suppressed_count: 23,
  results: [row()],
  ...overrides,
})

const renderScreen = () => render(<MemoryRouter><SwingScreen /></MemoryRouter>)

// The table defaults to the plain columns. The per-leg scores, the composite z and the
// liquidity and short-interest detail are all still published, one click away, and these two
// helpers are how the tests reach them.
const showEveryNumber = () => fireEvent.click(screen.getByRole('button', { name: 'Every number' }))
const openMethod = () => { screen.getByText('How this works').closest('details').open = true }

describe('SwingScreen', () => {
  it('ranks rows with every leg shown separately rather than one opaque score', () => {
    useData.mockReturnValue({ data: payload(), loading: false, error: null })

    renderScreen()

    expect(screen.getByRole('heading', { name: /Swing signals/ })).toBeVisible()
    expect(screen.getAllByText('AAA').length).toBeGreaterThan(0)

    showEveryNumber()

    expect(screen.getByRole('columnheader', { name: 'Revisions' })).toBeVisible()
    expect(screen.getByRole('columnheader', { name: 'Pullback' })).toBeVisible()
    expect(screen.getAllByText('+1.90').length).toBeGreaterThan(0)
    expect(screen.getAllByText('-0.40').length).toBeGreaterThan(0)
  })

  it('shows a leg that did not resolve as absent, never as a zero', () => {
    useData.mockReturnValue({ data: payload(), loading: false, error: null })

    const { container } = renderScreen()
    showEveryNumber()

    const missing = container.querySelector('.swing-leg-missing')
    expect(missing).toHaveTextContent('–')
    // A missing leg contributes nothing at its declared weight - it does not rescale the
    // legs that resolved, which would put a thin row on a wider scale than a complete one.
    expect(missing.getAttribute('title')).toMatch(/contributes nothing at its declared weight/)
    expect(missing.getAttribute('title')).toMatch(/rather than rescaling/)
  })

  it('states each leg’s citation, horizon and how much of the universe it resolved on', () => {
    useData.mockReturnValue({ data: payload(), loading: false, error: null })

    renderScreen()
    openMethod()

    expect(screen.getByText(/Bernard & Thomas/)).toBeVisible()
    expect(screen.getByText('1-8 weeks · continuation of the surprise')).toBeVisible()
    // The 30%-weighted leg resolving on nothing is the single most important caveat on the
    // page, so it is stated rather than hidden behind an empty column.
    expect(screen.getByText('resolved on 0% of the universe')).toHaveClass('thin')
  })

  it('publishes the decay haircut beside the gross effect sizes', () => {
    useData.mockReturnValue({ data: payload(), loading: false, error: null })

    renderScreen()
    openMethod()

    expect(screen.getByText(/58% lower after publication/)).toBeVisible()
    expect(screen.getByText(/McLean & Pontiff 2016/)).toBeVisible()
  })

  it('keeps a short-interest suppression visible with its reason instead of dropping it', () => {
    const suppressed = row({
      ticker: 'SHORTED', rank: 2, eligibility: false, percentile: null,
      short_interest: { suppressed: true, reasons: ['14.6% of float short', '6.8 days to cover'] },
      reason_codes: ['SHORT_INTEREST_SUPPRESSED'],
    })
    useData.mockReturnValue({ data: payload({ results: [row(), suppressed] }), loading: false, error: null })

    const { container } = renderScreen()
    showEveryNumber()

    expect(screen.getAllByText(/14.6% of float short/).length).toBeGreaterThan(0)
    expect(screen.getAllByText('SHORT_INTEREST_SUPPRESSED').length).toBeGreaterThan(0)
    expect(container.querySelectorAll('.swing-row-suppressed')).toHaveLength(1)
  })

  it('filters the suppressed names out on request', () => {
    const suppressed = row({
      ticker: 'SHORTED', rank: 2, eligibility: false,
      short_interest: { suppressed: true, reasons: ['14.6% of float short'] },
      reason_codes: ['SHORT_INTEREST_SUPPRESSED'],
    })
    useData.mockReturnValue({ data: payload({ results: [row(), suppressed] }), loading: false, error: null })

    renderScreen()
    fireEvent.change(screen.getAllByLabelText('Short interest')[0], { target: { value: 'exclude' } })

    expect(screen.queryByText('SHORTED')).toBeNull()
    expect(screen.getAllByText('AAA').length).toBeGreaterThan(0)
  })

  it('reports the reason code when the screen has nothing to publish', () => {
    useData.mockReturnValue({
      data: { status: 'unavailable', reason_code: 'INSUFFICIENT_PRICE_HISTORY', results: [] },
      loading: false, error: null,
    })

    renderScreen()

    expect(screen.getByText(/INSUFFICIENT_PRICE_HISTORY/)).toBeVisible()
  })
})

// ---------------------------------------------------------------------------
// Horizon tiers and sorting
// ---------------------------------------------------------------------------

const tierRow = (ticker, overrides = {}) => ({
  ...row(),
  ticker, name: `${ticker} Inc`,
  trend: { state: 'rising', label: 'Trending up', range_position_52w: 0.72, above_ma20: true, above_ma60: true },
  legs: {
    announcement_return: leg(1.5, true, 0.5),
    high_volume_premium: leg(0.9, true, 0.3),
    short_term_reversal: leg(-0.2, true, 0.2),
  },
  dropped_legs: [],
  ...overrides,
})

const tieredPayload = (overrides = {}) => payload({
  tier_order: ['F', 'M', 'S'],
  default_tier: 'S',
  alpha_assumption: { gross_bps_per_month: 8.8, note: 'Expected alpha is an assumption, not a measurement.' },
  evidence: {
    ...payload().evidence,
    announcement_return: {
      label: 'Announcement return (EAR)', horizon: '0 to +1 sessions', direction: 'continuation',
      citation: 'Brandt, Kishore, Santa-Clara & Venkatachalam', effect: '7.55%/yr abnormal',
      caveat: 'Needs no analyst estimate.',
    },
    high_volume_premium: {
      label: 'High-volume return premium', horizon: '1-4 weeks', direction: 'continuation',
      citation: 'Gervais, Kaniel & Mingelgrin 2001', effect: 'High volume appreciates',
      caveat: 'Investor recognition, not a risk premium.',
    },
    short_term_reversal: {
      label: 'Short-term reversal', horizon: '2-10 days', direction: 'contrarian',
      citation: 'Jegadeesh 1990', effect: '0.33%/month at t=1.37',
      caveat: 'The most capacity-constrained anomaly.',
    },
  },
  tiers: {
    F: {
      tier: 'F', label: '3-day swing', horizon_label: '2-5 sessions', target_hold_sessions: 3,
      weights: { announcement_return: 0.5, high_volume_premium: 0.3, short_term_reversal: 0.2 },
      decay_capture: { announcement_return: 1.0, high_volume_premium: 0.2, short_term_reversal: 0.6 },
      leg_coverage: { announcement_return: 0.33, high_volume_premium: 1, short_term_reversal: 1 },
      required_legs: ['announcement_return'], trigger_unresolved_count: 640,
      round_trips_per_year: 84, median_round_trip_bps: 4.4, expected_alpha_bps_per_period: 1.26,
      median_net_edge_bps: -3.1, book_clearing_cost: 0, book_count: 12,
      break_even_alpha_bps_per_month: 30.8,
      note: 'Event-triggered rather than a standing cross-sectional rank.',
      results: [
        tierRow('FAST', { rank: 1, composite_z: 2.1, economics_net_edge_bps: -3.1, economics_predicted_upside_pct: -0.031, economics_round_trip_bps: 4.4, economics_clears_cost: false, economics_expected_alpha_bps: 1.26 }),
        tierRow('CHEAP', { rank: 2, composite_z: 1.2, economics_net_edge_bps: 0.4, economics_predicted_upside_pct: 0.004, economics_round_trip_bps: 0.9, economics_clears_cost: true, economics_expected_alpha_bps: 1.26 }),
      ],
    },
    S: {
      tier: 'S', label: '13-week swing', horizon_label: '16-90 sessions', target_hold_sessions: 65,
      weights: { pead_drift: 0.3, announcement_return: 0.25, high_52w_proximity: 0.25, analyst_revision: 0.2 },
      decay_capture: { pead_drift: 0.62, announcement_return: 0.65, high_52w_proximity: 0.62, analyst_revision: 0.37 },
      leg_coverage: { pead_drift: 0.83, announcement_return: 0.95, high_52w_proximity: 1, analyst_revision: 0.99 },
      required_legs: [], trigger_unresolved_count: 0,
      round_trips_per_year: 3.9, median_round_trip_bps: 3.2, expected_alpha_bps_per_period: 27.24,
      median_net_edge_bps: 13.5, book_clearing_cost: 82, book_count: 82,
      break_even_alpha_bps_per_month: 1.7,
      note: 'The only tier whose cost budget is comfortable.',
      results: [tierRow('SLOW', { rank: 1, economics_net_edge_bps: 13.5, economics_predicted_upside_pct: 0.135, economics_round_trip_bps: 3.2, economics_clears_cost: true, economics_expected_alpha_bps: 16.76 })],
    },
  },
  ...overrides,
})

describe('SwingScreen horizon tiers', () => {
  it('opens on the default tier rather than the fast one', () => {
    useData.mockReturnValue({ data: tieredPayload(), loading: false, error: null })
    renderScreen()
    expect(screen.getByRole('tab', { name: /13-week swing/ })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: /3-day swing/ })).toHaveAttribute('aria-selected', 'false')
    expect(screen.getAllByText('SLOW').length).toBeGreaterThan(0)
  })

  it('switching horizon changes which legs exist, not just the row order', () => {
    useData.mockReturnValue({ data: tieredPayload(), loading: false, error: null })
    renderScreen()
    showEveryNumber()
    // The slow book has an earnings column and no pullback column.
    expect(screen.getByRole('columnheader', { name: 'Earnings' })).toBeVisible()
    expect(screen.queryByRole('columnheader', { name: 'Pullback' })).toBeNull()

    fireEvent.click(screen.getByRole('tab', { name: /3-day swing/ }))

    // The fast book has a pullback column and no earnings column: its payoff has not landed yet.
    expect(screen.getByRole('columnheader', { name: 'Pullback' })).toBeVisible()
    expect(screen.queryByRole('columnheader', { name: 'Earnings' })).toBeNull()
    expect(screen.getAllByText('FAST').length).toBeGreaterThan(0)
    expect(screen.queryByText('SLOW')).toBeNull()
  })

  it('says plainly when the median name in a book does not clear its own cost', () => {
    useData.mockReturnValue({ data: tieredPayload(), loading: false, error: null })
    renderScreen()
    fireEvent.click(screen.getByRole('tab', { name: /3-day swing/ }))
    openMethod()
    expect(screen.getByText(/costs more to round trip than the tier assumes it earns/)).toBeVisible()
    expect(screen.getByText('0/12')).toBeVisible()
  })

  it('labels the alpha figure every net-edge number depends on as an assumption', () => {
    useData.mockReturnValue({ data: tieredPayload(), loading: false, error: null })
    renderScreen()
    openMethod()
    expect(screen.getByText(/an assumption, not a measurement/)).toBeVisible()
  })

  it('publishes how much of each leg’s payoff lands inside the tier’s own window', () => {
    useData.mockReturnValue({ data: tieredPayload(), loading: false, error: null })
    renderScreen()
    fireEvent.click(screen.getByRole('tab', { name: /3-day swing/ }))
    openMethod()
    expect(screen.getByText('100% of its payoff lands in this window')).toBeVisible()
    // The volume leg pays only a fifth of its total this fast, and is flagged for it.
    expect(screen.getByText('20% of its payoff lands in this window')).toHaveClass('thin')
  })

  it('states the event trigger and how many names it holds out', () => {
    useData.mockReturnValue({ data: tieredPayload(), loading: false, error: null })
    renderScreen()
    fireEvent.click(screen.getByRole('tab', { name: /3-day swing/ }))
    openMethod()
    expect(screen.getByText(/640 names are ranked but held out today/)).toBeVisible()
  })

  it('publishes a valuation-based upside beside the technical one, scaled to the tier', () => {
    useData.mockReturnValue({
      data: tieredPayload({
        tiers: {
          ...tieredPayload().tiers,
          S: {
            ...tieredPayload().tiers.S,
            results: [tierRow('SLOW', {
              rank: 1, economics_predicted_upside_pct: 0.135,
              valuation: {
                predicted_upside_pct: 6.62, basis: 'analyst_consensus_target_horizon_scaled',
                source_upside_pct: 28.22, source_horizon_sessions: 252,
                target_horizon_sessions: 65, analyst_count: 48, analyst_consensus_target: 418.29,
              },
            })],
          },
        },
      }),
      loading: false, error: null,
    })
    renderScreen()
    expect(screen.getByRole('columnheader', { name: 'Vs. target' })).toBeVisible()
    expect(screen.getByText('+6.62%')).toBeVisible()
  })

  it('shows a dash on the valuation column when analyst coverage is too thin', () => {
    useData.mockReturnValue({
      data: tieredPayload({
        tiers: {
          ...tieredPayload().tiers,
          S: {
            ...tieredPayload().tiers.S,
            results: [tierRow('SLOW', {
              rank: 1,
              valuation: { predicted_upside_pct: null, basis: 'insufficient_analyst_coverage' },
            })],
          },
        },
      }),
      loading: false, error: null,
    })
    renderScreen()
    expect(screen.getByRole('columnheader', { name: 'Vs. target' })).toBeVisible()
    const row = screen.getByText('SLOW').closest('tr')
    expect(within(row).getByTitle('Fewer than 3 analysts cover this name.')).toHaveTextContent('–')
  })

  it('publishes the date a name first ranked top 10 and its return since', () => {
    useData.mockReturnValue({
      data: tieredPayload({
        tiers: {
          ...tieredPayload().tiers,
          S: {
            ...tieredPayload().tiers.S,
            results: [tierRow('SLOW', {
              rank: 1,
              track_record: {
                date_predicted: '2026-09-01', predicted_in_tier: 'S',
                price_at_prediction: 100, upside_since_prediction_pct: 12.5,
              },
            })],
          },
        },
      }),
      loading: false, error: null,
    })
    renderScreen()
    expect(screen.getByRole('columnheader', { name: 'Since flagged' })).toBeVisible()
    expect(screen.getByText('+12.5%')).toBeVisible()
    expect(screen.getByText('since 2026-09-01')).toBeVisible()
  })

  it('shows a dash under Since flagged for a name never ranked top 10', () => {
    useData.mockReturnValue({
      data: tieredPayload({
        tiers: {
          ...tieredPayload().tiers,
          S: {
            ...tieredPayload().tiers.S,
            results: [tierRow('SLOW', {
              rank: 1,
              track_record: { date_predicted: null, predicted_in_tier: null,
                price_at_prediction: null, upside_since_prediction_pct: null },
            })],
          },
        },
      }),
      loading: false, error: null,
    })
    renderScreen()
    const row = screen.getByText('SLOW').closest('tr')
    const cell = within(row).getByTitle('Not ranked top 10 in any tier since tracking began.')
    expect(cell).toHaveTextContent('–')
  })

  it('labels a backfilled pre-tier-split sighting as the legacy composite, not a tier code', () => {
    useData.mockReturnValue({
      data: tieredPayload({
        tiers: {
          ...tieredPayload().tiers,
          S: {
            ...tieredPayload().tiers.S,
            results: [tierRow('SLOW', {
              rank: 1,
              track_record: { date_predicted: '2026-09-02', predicted_in_tier: 'legacy',
                price_at_prediction: 100, upside_since_prediction_pct: 5.0 },
            })],
          },
        },
      }),
      loading: false, error: null,
    })
    renderScreen()
    const row = screen.getByText('SLOW').closest('tr')
    expect(within(row).getByTitle(
      'First ranked top 10 (the single-book composite, before the tier split) on 2026-09-02 at $100.',
    )).toBeVisible()
  })
})

describe('SwingScreen sorting', () => {
  const tickers = (container) =>
    [...container.querySelectorAll('tbody tr td:nth-child(2) b')].map((node) => node.textContent)

  it('sorts on any column and reverses on a second click', () => {
    useData.mockReturnValue({ data: tieredPayload(), loading: false, error: null })
    const { container } = renderScreen()
    fireEvent.click(screen.getByRole('tab', { name: /3-day swing/ }))
    expect(tickers(container)).toEqual(['FAST', 'CHEAP'])

    showEveryNumber()
    fireEvent.click(screen.getByRole('button', { name: /Composite/ }))
    expect(tickers(container)).toEqual(['FAST', 'CHEAP'])
    fireEvent.click(screen.getByRole('button', { name: /Composite/ }))
    expect(tickers(container)).toEqual(['CHEAP', 'FAST'])
  })

  it('sorts on upside, which is the column that decides whether a name is worth trading', () => {
    useData.mockReturnValue({ data: tieredPayload(), loading: false, error: null })
    const { container } = renderScreen()
    fireEvent.click(screen.getByRole('tab', { name: /3-day swing/ }))

    fireEvent.click(screen.getByRole('button', { name: /Upside/ }))

    // Best net edge first, so the one name that clears its cost is on top even though it
    // ranks second on the composite.
    expect(tickers(container)).toEqual(['CHEAP', 'FAST'])
  })

  it('marks the sorted column for assistive technology without changing its name', () => {
    useData.mockReturnValue({ data: tieredPayload(), loading: false, error: null })
    renderScreen()
    showEveryNumber()
    const header = screen.getByRole('columnheader', { name: 'Composite' })
    expect(header).toHaveAttribute('aria-sort', 'none')
    fireEvent.click(screen.getByRole('button', { name: /Composite/ }))
    expect(screen.getByRole('columnheader', { name: 'Composite' })).toHaveAttribute('aria-sort', 'descending')
  })

  it('sorts rows with no cost estimate last rather than treating them as cheapest', () => {
    const data = tieredPayload()
    data.tiers.F.results = [
      tierRow('KNOWN', { rank: 1, economics_round_trip_bps: 5.0, economics_net_edge_bps: -3.7, economics_predicted_upside_pct: -0.037000000000000005 }),
      tierRow('UNKNOWN', { rank: 2, economics_round_trip_bps: null, economics_net_edge_bps: null, economics_predicted_upside_pct: null }),
    ]
    useData.mockReturnValue({ data, loading: false, error: null })
    const { container } = renderScreen()
    fireEvent.click(screen.getByRole('tab', { name: /3-day swing/ }))
    showEveryNumber()

    fireEvent.click(screen.getByRole('button', { name: /Cost to trade/ }))

    expect(tickers(container)).toEqual(['KNOWN', 'UNKNOWN'])
  })
})

// ---------------------------------------------------------------------------
// Readability: the plain-language layer over the same numbers
// ---------------------------------------------------------------------------

describe('SwingScreen readability', () => {
  it('answers "is this list worth looking at" before showing any number', () => {
    useData.mockReturnValue({ data: tieredPayload(), loading: false, error: null })
    renderScreen()
    expect(screen.getByText(/65 trading sessions/)).toBeVisible()
    expect(screen.getByText(/82 of 82 are expected to earn more than they cost to trade/)).toBeVisible()
  })

  it('warns in words, not arithmetic, when nothing in a book clears its cost', () => {
    useData.mockReturnValue({ data: tieredPayload(), loading: false, error: null })
    renderScreen()
    fireEvent.click(screen.getByRole('tab', { name: /3-day swing/ }))
    expect(screen.getByText(/None of them is expected to earn more than it costs to trade/)).toBeVisible()
  })

  it('states a verdict per row rather than leaving the reader to combine three columns', () => {
    useData.mockReturnValue({ data: tieredPayload(), loading: false, error: null })
    renderScreen()
    fireEvent.click(screen.getByRole('tab', { name: /3-day swing/ }))
    // FAST tops the composite and does not clear its cost. That is the reading error the
    // verdict exists to prevent, so it must be stated on the row and not inferred.
    expect(screen.getAllByText('Don’t buy').length).toBeGreaterThan(0)
    expect(screen.getByText('Don’t buy').getAttribute('title')).toMatch(/cost eats the edge/)
  })

  it('marks a screened-out name as such with its reason attached', () => {
    const data = tieredPayload()
    data.tiers.S.results = [tierRow('SHORTED', {
      rank: 1, eligibility: false, current_membership: false, percentile: null,
      short_interest: { suppressed: true, reasons: ['14.6% of float short'] },
      reason_codes: ['SHORT_INTEREST_SUPPRESSED'],
    })]
    useData.mockReturnValue({ data, loading: false, error: null })
    renderScreen()
    const verdict = screen.getByText('Don’t buy')
    expect(verdict).toBeVisible()
    expect(verdict.getAttribute('title')).toMatch(/Screened out for short interest/)
  })

  it('says how strong a signal is in words, keeping the exact number one hover away', () => {
    const data = tieredPayload()
    data.tiers.S.results = [tierRow('TOP', { rank: 1, percentile: 99.1, composite_z: 1.42 })]
    useData.mockReturnValue({ data, loading: false, error: null })
    renderScreen()
    showEveryNumber()
    const strength = screen.getByText('Very strong')
    expect(strength).toBeVisible()
    expect(strength.closest('.swing-strength-cell').getAttribute('title')).toMatch(/99th percentile/)
    expect(strength.closest('.swing-strength-cell').getAttribute('title')).toMatch(/composite \+1\.42/)
  })

  it('names the leg actually carrying each row', () => {
    useData.mockReturnValue({ data: tieredPayload(), loading: false, error: null })
    renderScreen()
    fireEvent.click(screen.getByRole('tab', { name: /3-day swing/ }))
    // announcement_return contributes 1.5 * 0.5, the largest of the three.
    expect(screen.getAllByText('Earnings reaction').length).toBeGreaterThan(0)
  })

  it('defers the dense columns without discarding them', () => {
    useData.mockReturnValue({ data: tieredPayload(), loading: false, error: null })
    renderScreen()
    expect(screen.queryByRole('columnheader', { name: 'Composite' })).toBeNull()
    expect(screen.queryByRole('columnheader', { name: 'Liquidity' })).toBeNull()

    showEveryNumber()

    expect(screen.getByRole('columnheader', { name: 'Composite' })).toBeVisible()
    expect(screen.getByRole('columnheader', { name: 'Liquidity' })).toBeVisible()
    expect(screen.getByRole('columnheader', { name: 'Short interest' })).toBeVisible()
  })

  it('keeps the verdict and signal columns in both views', () => {
    useData.mockReturnValue({ data: tieredPayload(), loading: false, error: null })
    renderScreen()
    showEveryNumber()
    expect(screen.getByRole('columnheader', { name: 'Verdict' })).toBeVisible()
    expect(screen.getByRole('columnheader', { name: 'Upside' })).toBeVisible()
  })

  it('keeps every header and cell aligned when the column set changes', () => {
    useData.mockReturnValue({ data: tieredPayload(), loading: false, error: null })
    const { container } = renderScreen()
    const widths = () => [
      container.querySelectorAll('thead th').length,
      ...[...container.querySelectorAll('tbody tr')].map((tr) => tr.children.length),
    ]
    expect(new Set(widths()).size).toBe(1)
    showEveryNumber()
    expect(new Set(widths()).size).toBe(1)
    fireEvent.click(screen.getByRole('tab', { name: /3-day swing/ }))
    expect(new Set(widths()).size).toBe(1)
  })

  it('leaves the method available rather than removing it', () => {
    useData.mockReturnValue({ data: tieredPayload(), loading: false, error: null })
    renderScreen()
    expect(screen.getByText('How this works')).toBeVisible()
    openMethod()
    expect(screen.getByText(/Brandt, Kishore, Santa-Clara & Venkatachalam/)).toBeVisible()
  })
})

// ---------------------------------------------------------------------------
// Predicted upside and price position
// ---------------------------------------------------------------------------

describe('SwingScreen upside and trend', () => {
  it('leads with a per-name upside in percent rather than a basis-point edge', () => {
    const data = tieredPayload()
    data.tiers.S.results = [tierRow('AAA', {
      rank: 1, economics_predicted_upside_pct: 0.48, economics_round_trip_bps: 4.54,
      economics_expected_alpha_bps: 52.3, economics_clears_cost: true,
    })]
    useData.mockReturnValue({ data, loading: false, error: null })
    renderScreen()
    expect(screen.getByRole('columnheader', { name: 'Upside' })).toBeVisible()
    expect(screen.getByText('+0.48%')).toBeVisible()
  })

  it('shows what the name usually does, and says it is past travel rather than a forecast', () => {
    const data = tieredPayload()
    data.tiers.S.results = [tierRow('AAA', {
      rank: 1, economics_predicted_upside_pct: 0.48, economics_round_trip_bps: 4.54,
      economics_expected_alpha_bps: 52.3, economics_clears_cost: true,
      economics_typical_move_pct: 8.2, economics_usual_low_pct: -4.1,
      economics_usual_high_pct: 19.6, economics_share_positive: 0.63,
      economics_history_windows: 335, economics_net_edge_bps: 47.8,
    })]
    useData.mockReturnValue({ data, loading: false, error: null })
    renderScreen()
    const cell = screen.getByText('+0.48%').closest('.swing-upside')
    expect(cell.getAttribute('title')).toMatch(/usually moved \+8\.20%/)
    expect(cell.getAttribute('title')).toMatch(/middle half -4\.10% to \+19\.60%/)
    expect(cell.getAttribute('title')).toMatch(/up in 63% of 335 overlapping windows/)
    expect(cell.getAttribute('title')).toMatch(/Past travel, not a forecast/)
    // The measured range is on the row itself, not only in a tooltip.
    expect(screen.getByText('-4.10% to +19.60%')).toBeVisible()
  })

  it('shows a negative upside as negative rather than hiding it', () => {
    useData.mockReturnValue({ data: tieredPayload(), loading: false, error: null })
    const { container } = renderScreen()
    fireEvent.click(screen.getByRole('tab', { name: /3-day swing/ }))
    expect(screen.getByText('-0.03%')).toBeVisible()
    expect(container.querySelector('.swing-upside span.down')).toBeTruthy()
  })

  it('says where the price sits in its own range', () => {
    useData.mockReturnValue({ data: tieredPayload(), loading: false, error: null })
    renderScreen()
    expect(screen.getByRole('columnheader', { name: 'Trend' })).toBeVisible()
    const cell = screen.getAllByText('Trending up')[0]
    expect(cell.getAttribute('title')).toMatch(/72% of the way up its 52-week range/)
    expect(cell.getAttribute('title')).toMatch(/above the 20-session average/)
  })

  it('sorts by where the price sits, so peaks and bottoms can be found', () => {
    const data = tieredPayload()
    data.tiers.S.results = [
      tierRow('LOW', { rank: 1, trend: { state: 'at_low', label: 'At 52-week low', range_position_52w: 0.01, above_ma20: false, above_ma60: false } }),
      tierRow('HIGH', { rank: 2, trend: { state: 'at_high', label: 'At 52-week high', range_position_52w: 0.99, above_ma20: true, above_ma60: true } }),
    ]
    useData.mockReturnValue({ data, loading: false, error: null })
    const { container } = renderScreen()
    const tickers = () => [...container.querySelectorAll('tbody tr td:nth-child(2) b')].map((n) => n.textContent)

    fireEvent.click(screen.getByRole('button', { name: /Trend/ }))

    expect(tickers()).toEqual(['HIGH', 'LOW'])
    fireEvent.click(screen.getByRole('button', { name: /Trend/ }))
    expect(tickers()).toEqual(['LOW', 'HIGH'])
  })

  it('tolerates a row with no trend rather than breaking the table', () => {
    const data = tieredPayload()
    data.tiers.S.results = [tierRow('NOHIST', { rank: 1, trend: null })]
    useData.mockReturnValue({ data, loading: false, error: null })
    const { container } = renderScreen()
    expect(container.querySelectorAll('thead th').length)
      .toBe(container.querySelector('tbody tr').children.length)
  })
})

// ---------------------------------------------------------------------------
// Extended context layer: accumulation/stage columns and the market regime panel
// ---------------------------------------------------------------------------

describe('SwingScreen accumulation and stage columns', () => {
  it('shows accumulation and stage badges from the published context, never as a leg', () => {
    const data = tieredPayload()
    data.tiers.S.results = [tierRow('CTX', {
      rank: 1,
      context: {
        chaikin_money_flow: { cmf: 0.32, accumulating: true },
        sector_relative_strength: { status: 'success', peer_count: 8, relative_strength: 4.2 },
        weinstein_stage2: { stage: 'stage_2', above_ma150: true, ma150_rising: true, volume_confirmed: true },
      },
    })]
    useData.mockReturnValue({ data, loading: false, error: null })
    renderScreen()
    showEveryNumber()

    expect(screen.getByRole('columnheader', { name: 'Accumulation' })).toBeVisible()
    expect(screen.getByRole('columnheader', { name: 'Stage' })).toBeVisible()
    expect(screen.getByText('Accumulating, RS leader')).toBeVisible()
    expect(screen.getByText('Advancing')).toBeVisible()
  })

  it('shows an absent context as a dash rather than a fabricated badge', () => {
    const data = tieredPayload()
    data.tiers.S.results = [tierRow('NOCTX', { rank: 1, context: null })]
    useData.mockReturnValue({ data, loading: false, error: null })
    renderScreen()
    showEveryNumber()

    const row = screen.getAllByText('NOCTX')[0].closest('tr')
    expect(within(row).getAllByText('–').length).toBeGreaterThan(0)
  })

  it('flags VCP in the Setup column when the trailing squeeze has been sequentially tightening', () => {
    const data = tieredPayload()
    data.tiers.S.results = [tierRow('TIGHT', {
      rank: 1,
      contraction: { vcp: { contraction_count: 3, sequentially_tightening: true, currently_squeezed: true } },
    })]
    useData.mockReturnValue({ data, loading: false, error: null })
    renderScreen()
    showEveryNumber()

    expect(screen.getByText('VCP')).toBeVisible()
  })
})

describe('SwingScreen regime gate', () => {
  const regimeGate = {
    breadth: { above_50dma_pct: 62.0, above_200dma_pct: 71.5, universe_count: 900, as_of: '2026-08-28' },
    hurst: { hurst: 0.58, label: 'trending', window: 252, as_of: '2026-08-28' },
    vix: { score: 68.0, label: 'supportive', as_of: '2026-08-28' },
    evidence: {
      breadth_50_200dma: { label: 'Market breadth', citation: 'Zweig, Winning on Wall Street 1986' },
      hurst_regime: { label: 'Hurst exponent', citation: 'H.E. Hurst 1951' },
      vix_regime: { label: 'VIX regime', citation: 'pipeline/fred.py::derive_regime' },
    },
    note: 'Reading guidance, never a trigger and never a per-name score.',
  }

  it('publishes market breadth, the Hurst read and the VIX regime inside the method panel', () => {
    useData.mockReturnValue({ data: tieredPayload({ regime_gate: regimeGate }), loading: false, error: null })
    renderScreen()
    openMethod()

    expect(screen.getByText('Market regime')).toBeVisible()
    expect(screen.getByText('71.5%')).toBeVisible()
    expect(screen.getByText('62%')).toBeVisible()
    expect(screen.getByText('trending')).toBeVisible()
    expect(screen.getByText('supportive')).toBeVisible()
    expect(screen.getByText(/Zweig, Winning on Wall Street 1986/)).toBeVisible()
  })

  it('tolerates a missing regime gate rather than breaking the page', () => {
    useData.mockReturnValue({ data: tieredPayload({ regime_gate: undefined }), loading: false, error: null })
    renderScreen()
    openMethod()

    expect(screen.queryByText('Market regime')).toBeNull()
  })

  it('adds a reading-guidance sentence to the tier headline when the regime clearly favors it', () => {
    const data = tieredPayload({ regime_gate: regimeGate })
    useData.mockReturnValue({ data, loading: false, error: null })
    renderScreen()

    // Default tier is S; broad breadth (71.5% > 60) and a non-restrictive VIX favor it.
    expect(screen.getByText(/currently favor this book.s continuation legs/)).toBeVisible()
  })

  it('adds no reading-guidance sentence when the regime does not clearly favor the tier', () => {
    const flat = { ...regimeGate, breadth: { ...regimeGate.breadth, above_200dma_pct: 40 } }
    useData.mockReturnValue({ data: tieredPayload({ regime_gate: flat }), loading: false, error: null })
    renderScreen()

    expect(screen.queryByText(/currently favor this book/)).toBeNull()
  })
})

describe('SwingScreen verdict and upside agree', () => {
  it('does not call a name worth buying beside a negative upside', () => {
    const data = tieredPayload()
    data.tiers.S.results = [tierRow('FLAT', {
      rank: 1, current_membership: true, eligibility: true,
      economics_net_edge_bps: 34.8, economics_predicted_upside_pct: -0.36,
      economics_typical_move_pct: -0.7, economics_usual_low_pct: -18.7,
      economics_usual_high_pct: 23.0, economics_share_positive: 0.49,
      economics_history_windows: 335, economics_round_trip_bps: 4.9,
    })]
    useData.mockReturnValue({ data, loading: false, error: null })
    renderScreen()
    const verdict = screen.getByText('Maybe')
    expect(verdict).toBeVisible()
    expect(verdict.getAttribute('title')).toMatch(/the two disagree/)
    expect(screen.queryByText('Worth buying')).toBeNull()
  })

  it('still calls a name worth buying when both agree', () => {
    const data = tieredPayload()
    data.tiers.S.results = [tierRow('GOOD', {
      rank: 1, current_membership: true, eligibility: true,
      economics_net_edge_bps: 47.8, economics_predicted_upside_pct: 9.58,
      economics_typical_move_pct: 9.1, economics_usual_low_pct: -5.11,
      economics_usual_high_pct: 23.66, economics_share_positive: 0.66,
      economics_history_windows: 335, economics_round_trip_bps: 4.54,
    })]
    useData.mockReturnValue({ data, loading: false, error: null })
    renderScreen()
    expect(screen.getByText('Worth buying')).toBeVisible()
  })

  it('sorts rank ascending on first click, not descending', () => {
    useData.mockReturnValue({ data: payload({ results: [row({ ticker: 'AAA', rank: 2 }), row({ ticker: 'BBB', rank: 1 })] }), loading: false, error: null })
    renderScreen()
    const rankHeader = screen.getByRole('columnheader', { name: /Rank/ })
    fireEvent.click(within(rankHeader).getByRole('button'))
    expect(rankHeader).toHaveAttribute('aria-sort', 'ascending')
  })

  it('applies swing-row-suppressed to a row with suppressed short interest', () => {
    useData.mockReturnValue({
      data: payload({ results: [row({ ticker: 'AAA', short_interest: { suppressed: true, reasons: [], short_percent_of_float: null, days_to_cover: null } })] }),
      loading: false, error: null,
    })
    const { container } = renderScreen()
    const suppressedRow = container.querySelector('tr.swing-row-suppressed')
    expect(suppressedRow).not.toBeNull()
    expect(suppressedRow.textContent).toMatch(/AAA/)
  })
})

// Below the mobile breakpoint DataTable swaps the whole <table> for a per-row card built from
// a separate, hand-curated `mobile.fields` list (see DataTable.jsx) - a column added to
// `columns` does not automatically reach it. These tests exist because "Vs. target" and
// "Since flagged" were briefly desktop-only for exactly that reason.
function setViewport(matches) {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }))
}

describe('SwingScreen mobile cards', () => {
  beforeEach(() => setViewport(true))

  const mobileTierRow = () => tierRow('SLOW', {
    rank: 1, economics_predicted_upside_pct: 0.135, economics_net_edge_bps: 13.5,
    valuation: { predicted_upside_pct: 6.62, basis: 'analyst_consensus_target_horizon_scaled' },
    track_record: { date_predicted: '2026-09-02', predicted_in_tier: 'legacy',
      price_at_prediction: 100, upside_since_prediction_pct: 12.5 },
  })

  const mobilePayload = () => tieredPayload({
    tiers: { ...tieredPayload().tiers, S: { ...tieredPayload().tiers.S, results: [mobileTierRow()] } },
  })

  it('shows Upside, Vs. target and Since flagged on the visual mobile card', () => {
    usePreferences.mockReturnValue({ preferences: { mobileResearchView: 'visual' } })
    useData.mockReturnValue({ data: mobilePayload(), loading: false, error: null })
    renderScreen()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByText('+0.14%')).toBeInTheDocument()   // Upside
    expect(screen.getByText('+6.62%')).toBeInTheDocument()   // Vs. target
    expect(screen.getByText('+12.50% since 2026-09-02')).toBeInTheDocument()  // Since flagged
  })

  it('shows the same three fields on the detailed mobile card', () => {
    usePreferences.mockReturnValue({ preferences: { mobileResearchView: 'detailed' } })
    useData.mockReturnValue({ data: mobilePayload(), loading: false, error: null })
    renderScreen()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByText('+0.14%')).toBeInTheDocument()
    expect(screen.getByText('+6.62%')).toBeInTheDocument()
    expect(screen.getByText('+12.50% since 2026-09-02')).toBeInTheDocument()
  })

  it('does not show the tier-only economics fields on the legacy single-book card', () => {
    usePreferences.mockReturnValue({ preferences: { mobileResearchView: 'visual' } })
    useData.mockReturnValue({ data: payload({ results: [row()] }), loading: false, error: null })
    renderScreen()
    expect(screen.queryByText('Vs. target')).toBeNull()
    expect(screen.queryByText('Since flagged')).toBeNull()
  })
})

describe('SwingScreen countdown', () => {
  const tier = {
    label: '3-day', horizon_label: '1 to 3 trading days', target_hold_sessions: 3, book_count: 2,
    book_clearing_cost: 2, round_trips_per_year: 84, weights: { announcement_return: 1 }, leg_coverage: {},
    results: [row({ ticker: 'RUNS', current_membership: true }), row({ rank: 2, ticker: 'DONE', current_membership: true })],
  }
  const board = {
    label: '3-day swing', window: 3, frozen_prices: true, grade: { grade: 'D', points: 39 },
    finished: { count: 189, average: -0.003, sp500: 0, ahead: -0.002, median_ahead: 0, beat_share: 0.44 },
    from_stage: {}, cleared: ['DONE'], recent: [],
    open: [{ ticker: 'RUNS', since: '2026-12-28', price: 40, elapsed: 1, left: 2, ends: '2026-12-31', return: 0.02, sp500: 0.01, typical: 0.05, stage: 'middle' }],
  }
  beforeEach(() => {
    window.matchMedia = vi.fn().mockImplementation((query) => ({
      matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }))
  })
  const serve = () => useData.mockImplementation((file) => ({ loading: false, error: null,
    data: file === 'track-record.json' ? { since: '2026-08-24', boards: { swing_F: board } }
      : { ...payload(), tiers: { F: tier }, tier_order: ['F'], default_tier: 'F' } }))

  it('clears a name whose window ended and counts down the rest', () => {
    serve()
    renderScreen()
    expect(screen.getAllByText('RUNS').length).toBeGreaterThan(0)
    expect(screen.queryByText('DONE')).toBeNull()
    expect(screen.getByText('2 days')).toBeVisible()
    expect(screen.getByText('ends Dec 31')).toBeVisible()
  })

  it('brings finished names back on request', () => {
    serve()
    renderScreen()
    fireEvent.click(screen.getByRole('button', { name: 'Show 1 finished' }))
    expect(screen.getAllByText('DONE').length).toBeGreaterThan(0)
    expect(screen.getByText('Finished')).toBeVisible()
  })
})
