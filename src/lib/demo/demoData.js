import { REFERENCE_PORTFOLIO_VERSION } from '../referencePortfolio.js'
import { PER_SHARE_COST } from '../portfolioPosition.js'
import { DEMO_UID } from './demoAccount.js'

/**
 * The made-up investor behind the public demo. Every holding, budget line and goal here is
 * invented. The purchase prices and account values are not: they are published closing prices on
 * those dates multiplied by the invented share counts, so the charts line up with the market data.
 */

// The tickers are in `portfolio_symbols` (pipeline/config/advisor_universe.json), which is what
// guarantees each one a published price history on every refresh.
const LOTS = [
  ['VOO', 12, 556.15, '2025-02-10'],
  ['MSFT', 8, 412.22, '2025-02-10'],
  ['VGT', 40, 78.97, '2025-06-10'],
  ['COP', 25, 91.18, '2025-06-10'],
  ['SCHW', 30, 88.27, '2025-06-10'],
  ['BSX', 20, 99.34, '2025-06-10'],
  ['META', 4, 705.30, '2025-10-10'],
  ['QCOM', 15, 153.59, '2025-10-10'],
  ['BAC', 40, 48.65, '2025-10-10'],
]

const ACCOUNT_VALUES = [
  ['2026-02-10', 28834.52], ['2026-02-17', 28210.07], ['2026-02-24', 28191.67], ['2026-03-03', 28346.75],
  ['2026-03-10', 28013.4], ['2026-03-17', 27904.3], ['2026-03-24', 27464.46], ['2026-03-31', 27165.18],
  ['2026-04-07', 27347.15], ['2026-04-14', 28629.39], ['2026-04-21', 29005.04], ['2026-04-28', 29435.58],
  ['2026-05-05', 29864.53], ['2026-05-12', 30230.2], ['2026-05-19', 30286.08], ['2026-05-26', 31349.07],
  ['2026-06-02', 31546.37], ['2026-06-09', 30117.79], ['2026-06-16', 30557.53], ['2026-06-23', 29833.9],
  ['2026-06-30', 29531.59], ['2026-07-07', 30194.25], ['2026-07-14', 30479.85], ['2026-07-21', 30503.48],
  ['2026-07-28', 30027.56], ['2026-08-04', 31684.85], ['2026-08-11', 32137.8], ['2026-08-18', 31858.97],
  ['2026-08-25', 31929.42], ['2026-09-01', 32073.98], ['2026-09-08', 32285.01], ['2026-09-15', 32603.32],
  ['2026-09-22', 32802.86], ['2026-09-29', 32396.86], ['2026-10-06', 32836.92], ['2026-10-13', 33117.4],
  ['2026-10-20', 32269.86], ['2026-10-27', 32201.79], ['2026-11-03', 31196.97], ['2026-11-10', 31230.44],
  ['2026-11-17', 30456.53], ['2026-11-24', 29872.54], ['2026-12-01', 30576.17], ['2026-12-08', 29963.83],
  ['2026-12-15', 28191.66], ['2026-12-22', 30352.47],
]

const ACTIVITY = [
  ['deposit', 13500, '2025-02-07'],
  ['deposit', 6000, '2025-06-06'],
  ['deposit', 6500, '2025-10-03'],
  ['realized_gain', 277.68, '2025-09-10', 'INTU'],
  ['dividend', 21.6, '2026-03-12', 'MSFT'],
  ['dividend', 21, '2026-06-01', 'COP'],
  ['dividend', 21.36, '2026-06-30', 'VOO'],
  ['dividend', 21, '2026-09-01', 'COP'],
  ['dividend', 11.2, '2026-09-25', 'BAC'],
  ['dividend', 22.8, '2026-12-10', 'MSFT'],
]

const WATCHLIST = [
  ['MU', 640, 560, 'Memory prices drive this one. Waiting for a calmer entry.'],
  ['AMAT', 280, 250, ''],
  ['EOG', 140, 125, 'Compare with COP before adding more energy.'],
  ['ADBE', 200, 180, 'Cheap for a reason? Read the next earnings call.'],
]

const at = (date, time = '20:15:00.000Z') => `${date}T${time}`

/** Path to document, in the same shape Firestore stores them. */
export function demoDocuments() {
  const documents = {}
  const put = (collection, path, data) => { documents[`${collection}/${DEMO_UID}${path ? `/${path}` : ''}`] = data }

  LOTS.forEach(([ticker, shares, costBasis, purchaseDate]) => {
    put('portfolios', `positions/demo-${ticker}`, {
      id: `demo-${ticker}`, ticker, shares, costBasis, costBasisUnit: PER_SHARE_COST,
      costBasisInputMode: 'share', purchaseDate, addedAt: at(purchaseDate),
    })
    put('portfolios', `activity/purchase-${ticker}`, {
      type: 'stock_purchase', ticker, amount: shares * costBasis, effectiveDate: purchaseDate,
      recordedAt: at(purchaseDate), source: 'position_purchase',
    })
  })
  put('portfolios', 'closedPositions/INTU', {
    ticker: 'INTU', saleDate: '2025-09-10', closedAt: at('2025-09-10'), realizedGain: 277.68, shares: 4, price: 656.26,
  })
  ACTIVITY.forEach(([type, amount, effectiveDate, ticker = null], index) => put('portfolios', `activity/demo-${index}`, {
    type, amount, effectiveDate, ticker, recordedAt: at(effectiveDate), source: 'manual_earnings_ledger',
  }))
  ACCOUNT_VALUES.forEach(([date, value]) => put('portfolios', `intradaySnapshots/${date}`, {
    value, coveragePct: 100, source: 'performance_view', recordedAt: at(date), marketDate: date,
    unrealizedGain: value - LOTS.reduce((sum, [, shares, cost]) => sum + shares * cost, 0),
  }))
  put('portfolios', 'tracking/state', {
    trackingStartedAt: at(ACCOUNT_VALUES[0][0]), ledgerComplete: true,
    // Marks the built-in Fidelity baseline as already handled, so it is never added to the demo.
    referencePortfolioVersion: REFERENCE_PORTFOLIO_VERSION,
  })

  put('finances', '', {
    currentAge: 27, retireAge: 62, currentSavings: 24000, monthlyContribution: 650, monthlyWithdrawal: 4200,
  })
  const budget = [
    ['Salary after tax', 5200, 'income'], ['Freelance work', 450, 'income'],
    ['Rent', 1650, 'expense'], ['Groceries', 420, 'expense'], ['Transport', 180, 'expense'],
    ['Student loan', 310, 'expense'], ['Phone and internet', 95, 'expense'], ['Going out', 260, 'expense'],
  ]
  budget.forEach(([name, amount, type], index) => put('finances', `budgetItems/${type}-${index}`, { id: `${type}-${index}`, name, amount, type }))
  const pools = [['Emergency fund', 40, 7200], ['Investing', 35, 2600], ['Travel', 15, 940], ['New laptop', 10, 610]]
  pools.forEach(([name, percent, balance], index) => put('finances', `pools/pool-${index}`, { id: `pool-${index}`, name, percent, balance }))
  const accounts = [['Work 401(k)', '401k', 4800], ['Roth IRA', 'roth_ira', 2400], ['Brokerage', 'personal', 600]]
  accounts.forEach(([name, type, annualContribution], index) => put('finances', `accounts/account-${index}`, { id: `account-${index}`, name, type, annualContribution }))
  const goals = [['Six months of expenses', 17500, '2028-06-30', 'pool-0'], ['Trip to Tokyo', 3500, '2027-10-01', 'pool-2']]
  goals.forEach(([name, targetAmount, targetDate, poolId], index) => put('finances', `goals/goal-${index}`, { id: `goal-${index}`, name, targetAmount, targetDate, poolId }))

  WATCHLIST.forEach(([ticker, dipPrice, goodBuyPrice, note], index) => put('watchlists', `items/${ticker}`, {
    ticker, dipPrice, goodBuyPrice, note, source: 'manual', addedAt: at(`2026-11-${10 + index}`),
  }))

  const rules = [
    { type: 'price_cross', ticker: 'MU', direction: 'below', threshold: 640, label: 'MU price below $640' },
    { type: 'guidance_change', ticker: 'BSX', guidanceActions: ['TRIM', 'SELL'], label: 'BSX guidance changes to TRIM or SELL' },
    { type: 'earnings_upcoming', ticker: 'BAC', daysAhead: 14, label: 'BAC earnings within 14 days' },
  ]
  rules.forEach((rule, index) => put('alerts', `rules/rule-${index}`, {
    ...rule, enabled: true, createdAt: at(`2026-11-${10 + index}`), updatedAt: at(`2026-11-${10 + index}`), lastState: null,
  }))
  put('alerts', 'events/event-0', {
    title: 'Sample alert', message: 'This is what a fired alert looks like. Real ones arrive after a research refresh.',
    kind: 'price_cross', ticker: 'MU', url: '/search?q=MU', createdAt: at('2026-12-21'),
  })
  return documents
}
