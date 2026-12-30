import DataTable from './DataTable.jsx'
import { STAGES, pointsAhead, share, shortDate, signed, stageHistory, tone } from '../lib/trackRecord.js'

export function Grade({ grade, size = 'medium' }) {
  return (
    <span className={`grade grade-${size}`} data-grade={grade?.grade || 'none'}
      aria-label={grade ? `Grade ${grade.grade}, ${grade.points} out of 100` : 'Not graded yet'}>
      {grade?.grade || '–'}
    </span>
  )
}

/** Sessions left before a name clears, and the date that happens. */
export function TimeLeft({ flag, over = false }) {
  if (over) return <span className="tier neutral" title="Its window has ended. It starts a new clock only after leaving the list and coming back.">Finished</span>
  if (!flag) return <span className="mono" title="Not one of the tracked picks right now, so no clock is running.">–</span>
  const total = flag.elapsed + flag.left
  return (
    <span className="time-left" title={`First appeared ${shortDate(flag.since)}. ${flag.elapsed} of ${total} trading days used. Clears ${shortDate(flag.ends)}.`}>
      <b className="mono">{flag.left} {flag.left === 1 ? 'day' : 'days'}</b>
      <span className="time-left-track" aria-hidden="true"><span style={{ width: `${Math.max(4, (flag.left / total) * 100)}%` }} /></span>
      <small>ends {shortDate(flag.ends)}</small>
    </span>
  )
}

export function SinceFlagged({ flag }) {
  if (!flag) return <span className="mono" title="Not one of the tracked picks right now.">–</span>
  return (
    <span className="since-flagged">
      {flag.return == null
        ? <span title="No refreshed price since it was flagged.">No new price</span>
        : <b className={`mono ${tone(flag.return)}`}>{signed(flag.return)}</b>}
      <small>{flag.sp500 == null ? '' : `S&P ${signed(flag.sp500)}, `}since {shortDate(flag.since)}</small>
    </span>
  )
}

/** Where a flag stands, with how earlier flags did from the same point. */
export function Timing({ flag, board }) {
  const stage = flag && STAGES[flag.stage]
  if (!stage) return <span className="mono">–</span>
  const past = board?.from_stage?.[flag.stage]
  return (
    <span className="flag-timing" title={`${stage.meaning} ${stageHistory(board, flag.stage)}`}>
      <span className={`tier ${stage.tone}`}>{stage.label}</span>
      <small>{past ? `from here: ${pointsAhead(past.ahead)}` : 'no history yet'}</small>
    </span>
  )
}

/** The three timing columns every short-window list adds to its table. */
export function clockColumns(clocks) {
  if (!clocks) return []
  const flagFor = (row) => clocks.open.get(row.ticker)
  return [
    { key: 'time_left', label: 'Time left', defaultSortDir: 'asc',
      hint: `Trading days until this name has been on the list for ${clocks.board.window} and clears.`,
      sortValue: (row) => flagFor(row)?.left ?? null, cell: (row) => <TimeLeft flag={flagFor(row)} over={clocks.cleared.has(row.ticker)} /> },
    { key: 'since_flagged', label: 'Since flagged', numeric: true,
      hint: 'Price change since the first day it appeared on this list, next to the S&P 500 over the same days.',
      sortValue: (row) => flagFor(row)?.return ?? null, cell: (row) => <SinceFlagged flag={flagFor(row)} /> },
    { key: 'timing', label: 'Early or late',
      hint: 'How far through its window it is, or whether it has already made its usual move. “From here” is how earlier flags did against the S&P 500 from the same point to the end.',
      sortValue: (row) => flagFor(row)?.elapsed ?? null, cell: (row) => <Timing flag={flagFor(row)} board={clocks.board} /> },
  ]
}

/** The same three facts for a phone card's label and value list. */
export function clockFields(clocks) {
  return clockColumns(clocks).map(({ label, cell }) => ({ label, value: cell }))
}

/**
 * How a list's earlier picks turned out, and what buying at each point of the window did.
 * This is the answer to "is it still a good time to get in": measured, and often "no".
 */
export function BoardRecord({ board, since }) {
  if (!board) return null
  const done = board.finished
  const stages = Object.entries(STAGES).filter(([key]) => board.from_stage[key])
  return (
    <section className="card board-record" aria-label={`${board.label} track record`}>
      <header>
        <Grade grade={board.grade} />
        <div>
          <h2>How past picks turned out</h2>
          {done.count ? (
            <p>
              <b>{done.count}</b> picks finished their {board.window}-day window since {shortDate(since)}.
              They averaged <b className={tone(done.average)}>{signed(done.average)}</b> against{' '}
              {signed(done.sp500)} for the S&amp;P 500, so <b className={tone(done.ahead)}>{pointsAhead(done.ahead)}</b>.
              {' '}<b>{share(done.beat_share)}</b> of them beat it.
              {board.grade ? '' : ' That is too few to grade yet.'}
            </p>
          ) : <p>No pick has finished its {board.window}-day window yet.</p>}
        </div>
      </header>
      {board.frozen_prices && (
        <p className="board-record-note" role="note">
          These picks were chosen from price histories that stopped on August 7, so this grades the old,
          broken list. The next data refresh builds the list from current prices.
        </p>
      )}
      {stages.length > 0 && <>
        <h3>Is it still a good time to get in?</h3>
        <p className="board-record-sub">What buying at each point did against the S&amp;P 500 by the end of the window, after costs.</p>
        <dl className="stage-results">
          {stages.map(([key, stage]) => {
            const past = board.from_stage[key]
            return (
              <div key={key} title={stage.meaning} className={past.count < 20 ? 'is-thin' : undefined}>
                <dt>{stage.label}</dt>
                <dd className={tone(past.ahead)}>{pointsAhead(past.ahead)}</dd>
                <small>{past.count} picks{past.count < 20 ? ', too few' : ''}</small>
              </div>
            )
          })}
        </dl>
      </>}
      {board.recent.length > 0 && (
        <details>
          <summary>Last {board.recent.length} to finish</summary>
          <DataTable rows={board.recent} getKey={(row) => `${row.ticker}-${row.since}`} className="recent-flags"
            columns={[
              { key: 'ticker', label: 'Company', cell: (row) => <b>{row.ticker}</b> },
              { key: 'since', label: 'Flagged', cell: (row) => shortDate(row.since) },
              { key: 'ended', label: 'Cleared', cell: (row) => shortDate(row.ended) },
              { key: 'return', label: 'Return', numeric: true, cell: (row) => <span className={`mono ${tone(row.return)}`}>{signed(row.return)}</span> },
              { key: 'sp500', label: 'S&P 500', numeric: true, cell: (row) => <span className="mono">{signed(row.sp500)}</span> },
            ]}
            mobile={{ variant: 'visual', title: (row) => row.ticker,
              subtitle: (row) => `${shortDate(row.since)} to ${shortDate(row.ended)}`,
              fields: [{ label: 'Return', value: (row) => signed(row.return) }, { label: 'S&P 500', value: (row) => signed(row.sp500) }] }} />
          <p className="board-record-sub">Before trading costs.</p>
        </details>
      )}
    </section>
  )
}
