import { useEffect, useState } from 'react'
import { hourOf, SKY_HOURS, useDayMove, weatherFor } from '../lib/skyMood.js'

/** The line beside the masthead: today's date, the time, and the portfolio's weather. */
export default function Dateline({ weather, skyTime }) {
  const [now, setNow] = useState(() => new Date())
  const day = useDayMove()
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(timer)
  }, [])
  const time = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  const outlook = weather && day != null ? `, ${weatherFor(day, SKY_HOURS[skyTime] ?? hourOf(now)).toLowerCase()}` : ''
  return <p className="dateline"><span>{now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</span><span>{time}{outlook}</span></p>
}
