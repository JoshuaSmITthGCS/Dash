import { useState } from 'react'
import GrowthChart from './GrowthChart.jsx'
import { isTie, points, sameMoneyInMarket, versusHeadline } from '../lib/marketComparison.js'
import { fullDate } from '../lib/trackRecord.js'

const signed = (value) => `${value < 0 && value.toFixed(2) !== '-0.00' ? '−' : '+'}${Math.abs(value).toFixed(2)}%`
const tone = (value) => isTie(value) ? '' : value > 0 ? 'positive' : 'negative'

/** You against the S&P 500: a result, a box score by period, and the two lines behind it. */
export default function VersusMarket({ result, positions, history, money }) {
  const [chosen, setChosen] = useState('YTD')
  if (!result) return <section className="versus" aria-labelledby="versus-title"><h2 id="versus-title">You against the S&P 500</h2>
    <p>The comparison appears once your holdings and the index share two days of closing prices.</p></section>
  const period = result.periods.find((row) => row.key === chosen) || result.periods.at(-1)
  const bought = sameMoneyInMarket(positions, history)
  return <section className="versus" aria-labelledby="versus-title">
    <header>
      <p className="versus-kicker">You against the S&P 500</p>
      <h2 id="versus-title">{versusHeadline(period)}</h2>
      <p>What you own today {period.you >= 0 ? 'gained' : 'lost'} {Math.abs(period.you).toFixed(1)}% {period.phrase}. The index {period.market >= 0 ? 'gained' : 'lost'} {Math.abs(period.market).toFixed(1)}%
        {isTie(period.difference) ? ', about the same.' : `, so you are ${period.difference > 0 ? 'ahead' : 'behind'} by ${points(period.difference)}.`}</p>
    </header>
    <div className="versus-body">
      <table className="versus-score">
        <caption className="sr-only">Returns by period. Choose a period to change the chart.</caption>
        <thead><tr><th scope="col">Period</th><th scope="col">You</th><th scope="col">S&P 500</th><th scope="col">Lead</th></tr></thead>
        <tbody>{result.periods.map((row) => <tr key={row.key} data-current={row.key === period.key || undefined}>
          <th scope="row"><button type="button" aria-pressed={row.key === period.key} onClick={() => setChosen(row.key)}>{row.label}</button></th>
          <td>{signed(row.you)}</td><td>{signed(row.market)}</td>
          <td className={tone(row.difference)}><strong>{isTie(row.difference) ? 'Level' : `${row.difference > 0 ? '+' : '−'}${Math.abs(row.difference).toFixed(2)}`}</strong></td>
        </tr>)}</tbody>
      </table>
      <GrowthChart className="versus-chart" height={250} width={560} dates={period.dates} lineStyle="line" valueFormatter={money} series={[
        { label: 'You', values: period.yourValues, color: 'var(--text-primary)', emphasis: true },
        { label: 'S&P 500', values: period.marketValues, color: 'var(--series-benchmark)', dashPattern: '5 4' },
      ]} />
    </div>
    {bought && <p className="versus-bought"><strong>{bought.dollarsAhead >= 0 ? 'Your picks have beaten the index since you bought them.' : 'The index has beaten your picks since you bought them.'}</strong> The {money(bought.invested)} you put in{bought.comparable < bought.total && ` across ${bought.comparable} of ${bought.total} purchases`} is
      worth {money(bought.holdingsValue)}. The same money in the S&P 500 on the same days would be worth {money(bought.benchmarkValue)}, {money(Math.abs(bought.dollarsAhead))} {bought.dollarsAhead >= 0 ? 'less' : 'more'}.</p>}
    <p className="versus-note">Closing prices through {fullDate(result.asOf)}. The table and chart use what you own today, not past trades. The S&P 500 is the SPY fund with dividends included.</p>
  </section>
}
