import DataTable from './DataTable.jsx'
import { Grade } from './TrackRecord.jsx'
import { monthName, pointsAhead, share, shortDate, signed, tone } from '../lib/trackRecord.js'

const HORIZONS = [['1m', '1 month'], ['3m', '3 months'], ['6m', '6 months']]

function MonthCard({ card }) {
  return (
    <article className="month-card" data-running={!card.complete || undefined}>
      <header><Grade grade={{ grade: card.grade, points: card.points }} />
        <div><h3>{monthName(card.month)}</h3><small>{card.complete ? `${card.count} companies` : `So far, through ${shortDate(card.to)}`}</small></div></header>
      <dl>
        <div><dt>80+ scores returned</dt><dd className={tone(card.average)}>{signed(card.average)}</dd></div>
        <div><dt>S&amp;P 500</dt><dd>{signed(card.sp500)}</dd></div>
        <div><dt>Difference</dt><dd className={tone(card.ahead)}>{pointsAhead(card.ahead)}</dd></div>
        <div><dt>Beat the S&amp;P 500</dt><dd>{share(card.beat_share)}</dd></div>
      </dl>
      <small>Best {card.best[0]} {signed(card.best[1])}. Worst {card.worst[0]} {signed(card.worst[1])}.</small>
    </article>
  )
}

function TopScores({ scores }) {
  const top = scores.bands[0]
  return (
    <section className="card report-card-section" aria-labelledby="top-score-title">
      <h2 id="top-score-title">What 80+ scores returned</h2>
      <p>Measured from the first day a company reached 80.</p>
      <div className="horizon-grid">
        {HORIZONS.map(([key, label]) => {
          const result = top.horizons[key]
          return (
            <article key={key}>
              <h3>After {label}</h3>
              {result.count ? <>
                <strong className={tone(result.average)}>{signed(result.average)}</strong>
                <p>S&amp;P 500 {signed(result.sp500)}, so <b className={tone(result.ahead)}>{pointsAhead(result.ahead)}</b></p>
                <p>{share(result.beat_share)} of {result.count} beat it</p>
                <p>The average covered company did {signed(result.every_company)}</p>
              </> : <p>First results on {shortDate(scores.ready_on[key])}, {scores.ready_on[key]?.slice(0, 4)}.</p>}
            </article>
          )
        })}
      </div>
      <h3>Did higher scores do better?</h3>
      <div className="table-scroll"><table className="band-table">
        <thead><tr><th>Score when flagged</th><th className="num">1 month vs S&amp;P</th><th className="num">3 months vs S&amp;P</th></tr></thead>
        <tbody>{scores.bands.map((band) => (
          <tr key={band.label}><th scope="row">{band.label}</th>
            {['1m', '3m'].map((key) => <td key={key} className="num"><b className={`mono ${tone(band.horizons[key].ahead)}`}>{pointsAhead(band.horizons[key].ahead)}</b><small>{band.horizons[key].count} picks</small></td>)}
          </tr>
        ))}</tbody>
      </table></div>
      <details>
        <summary>Every 80+ company, newest first</summary>
        <DataTable rows={scores.picks} getKey={(row) => `${row.ticker}-${row.date}`} className="research-table"
          columns={[
            { key: 'ticker', label: 'Company', cell: (row) => <><b>{row.ticker}</b>{row.suspect && <span className="chip" title="Its published ratios contradict each other, so the score may be wrong.">Check data</span>}</> },
            { key: 'date', label: 'Reached 80', cell: (row) => shortDate(row.date) },
            { key: 'score', label: 'Score', numeric: true, cell: (row) => <span className="mono">{row.score}</span> },
            ...[...HORIZONS, ['now', 'So far']].map(([key, label]) => ({ key, label, numeric: true,
              sortValue: (row) => row[key]?.[0] ?? null,
              cell: (row) => row[key] ? <span className="pair"><b className={`mono ${tone(row[key][0])}`}>{signed(row[key][0])}</b><small>S&amp;P {signed(row[key][1])}</small></span> : '–' })),
          ]}
          mobile={{ variant: 'visual', title: (row) => row.ticker, subtitle: (row) => `Reached ${row.score} on ${shortDate(row.date)}`,
            fields: [['1m', '1 month'], ['3m', '3 months'], ['now', 'So far']].map(([key, label]) => ({ label, value: (row) => row[key] ? `${signed(row[key][0])} (S&P ${signed(row[key][1])})` : '–' })) }} />
      </details>
    </section>
  )
}

function Lists({ record }) {
  const swing = record.swing_overall
  const rows = [
    ...(swing ? [{ id: 'swing', label: 'Swing overall', grade: swing, finished: swing, window: null, open: null }] : []),
    ...Object.entries(record.boards).map(([id, board]) => ({ id, label: board.label, grade: board.grade,
      finished: board.finished, window: board.window, open: board.open.length, frozen: board.frozen_prices })),
  ]
  return (
    <section className="card report-card-section" aria-labelledby="list-grades-title">
      <h2 id="list-grades-title">How each short-term list did</h2>
      <p>Every pick held from the day it appeared until its window ended, after 0.2% to buy and sell.</p>
      <div className="table-scroll"><table className="band-table list-grades">
        <thead><tr><th>List</th><th>Grade</th><th className="num optional">Average</th><th className="num">vs S&amp;P</th><th className="num">Beat it</th><th className="num">Finished</th></tr></thead>
        <tbody>{rows.map((row) => (
          <tr key={row.id} className={row.id === 'swing' ? 'is-total' : undefined}>
            <th scope="row">{row.label}{row.frozen && <sup>*</sup>}<small>{row.window ? `${row.window} trading days` : 'Average of the three swing grades'}</small></th>
            <td><Grade grade={row.grade} size="small" /></td>
            <td className="num mono optional">{signed(row.finished.average)}</td>
            <td className="num"><b className={`mono ${tone(row.finished.ahead)}`}>{pointsAhead(row.finished.ahead)}</b></td>
            <td className="num mono">{share(row.finished.beat_share)}</td>
            <td className="num mono">{row.finished.count}</td>
          </tr>
        ))}</tbody>
      </table></div>
      {rows.some((row) => row.frozen) && <p>* Picked from price histories that stopped on August 7. The next data refresh uses current prices.</p>}
    </section>
  )
}

/** How the score and every list have done so far, on what the site showed each day. */
export default function ReportCard({ record, error }) {
  if (error && !record) return <div className="card etf-state" role="alert"><strong>Report card unavailable</strong><span>{error.message}</span></div>
  if (!record?.report_card) return null
  const { report_card: card, scores } = record
  return (
    <div className="track-record">
      <section className="card report-card-section" aria-labelledby="report-card-title">
        <header className="report-card-head">
          <Grade grade={card.overall} size="large" />
          <div><h2 id="report-card-title">Report card</h2>
            <p>{card.overall
              ? `Average of ${card.graded_months} finished month${card.graded_months === 1 ? '' : 's'}. A C means about level with the S&P 500. ${card.graded_months < 12 ? 'A few months can be luck either way.' : ''}`
              : 'The first grade arrives when a full month has finished.'}</p></div>
        </header>
        <div className="month-grid">{card.months.map((month) => <MonthCard key={month.month} card={month} />)}</div>
        <details>
          <summary>How a month is graded</summary>
          <p>Buy every company scoring 80 or more on the last trading day of the month before, and look again on the last day of this one. The grade averages three checks out of 100: how far ahead of the S&amp;P 500 they finished, how many of them beat it, and whether higher scores did better than lower ones across every covered company. 80 is an A, 65 a B, 50 a C, 35 a D.</p>
          <p>Scores before {shortDate(record.since)}, 2026 came from a different version of the model, so they are not counted.</p>
        </details>
      </section>
      <TopScores scores={scores} />
      <Lists record={record} />
    </div>
  )
}
