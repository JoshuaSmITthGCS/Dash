import GrowthChart from './GrowthChart.jsx'

// One company wears the reader's accent. Several use fixed colors, since any accent could match one.
const SERIES = ['var(--series-benchmark)', 'var(--series-benchmark-2)', 'var(--series-benchmark-3)', 'var(--text-primary)']
const enough = (values) => values.filter((value) => value != null).length > 1
const lines = (items) => items.map((item, index) => ({ ...item, color: items.length === 1 ? 'var(--series-stock)' : SERIES[index], emphasis: items.length === 1 }))

/** Research scores by week. Kept apart from price, because the two share no scale. */
export function ScoreChart({ dates, items, caption }) {
  const series = lines(items).filter((item) => enough(item.values))
  if (!series.length) return <p className="muted-copy">Not enough weekly scores to draw yet.</p>
  return <GrowthChart dates={dates} series={series} height={220} width={560} lineStyle="line" caption={caption} valueFormatter={(value) => value.toFixed(0)} />
}

export function PriceChart({ dates, items, caption, format }) {
  const series = lines(items).filter((item) => enough(item.values))
  if (!series.length) return <p className="muted-copy">Not enough weekly prices to draw yet.</p>
  return <GrowthChart dates={dates} series={series} height={220} width={560} lineStyle="line" caption={caption} valueFormatter={format} />
}
