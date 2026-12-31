import { useEffect, useState } from 'react'
import { hourOf, SKY_HOURS, useDayMove, weatherFor } from '../lib/skyMood.js'
import { editionName, issueNumber, pageFor, SECTIONS } from '../lib/edition.js'
import { LIVE_TRACKING_START } from '../lib/liveTrackingAvailability.js'
import { fullDate } from '../lib/trackRecord.js'

/** The box beside the nameplate: the weather on the front page, the section on every other. */
export function MastheadEar({ pathname, weather, skyTime }) {
  const day = useDayMove()
  const page = pageFor(pathname)
  if (page && page.section !== 'A') return <p className="ear ear--section"><b aria-hidden="true">{page.section}</b><span>{SECTIONS[page.section]}<small>Page {page.number}</small></span></p>
  if (!page || !weather || day == null) return <p className="ear" />
  return <p className="ear ear--weather"><span>Today’s weather<b>{weatherFor(day, SKY_HOURS[skyTime] ?? hourOf(new Date()))}</b><small>Your day: {day < 0 ? 'down' : 'up'} {Math.abs(day).toFixed(2)}%</small></span></p>
}

/** The line under the nameplate: issue, date, edition and time. */
export default function EditionLine() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return <p className="edition-line">
    <span title={`Issues are counted from the first day of live tracking, ${fullDate(LIVE_TRACKING_START)}.`}>No. {issueNumber(now)}</span>
    <span><span className="edition-wide">{now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</span><span className="edition-narrow">{now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</span></span>
    <span><span className="edition-wide">{editionName(now)}, </span>{now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span>
  </p>
}
