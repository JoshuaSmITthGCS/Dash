import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { companyOfTheDay } from '../lib/discovery.js'
import { useCompanies } from '../lib/useCompanies.js'
import { localDay } from '../lib/deviceStore.js'
import FindToday from './FindToday.jsx'

/** Home's way into Discover. */
export default function DiscoverCard() {
  const { finds, loading } = useCompanies()
  const pick = useMemo(() => companyOfTheDay(finds, localDay()), [finds])
  if (!pick) return <section className="find-today glass" aria-busy={loading}>
    <header><h2>Worth a look today</h2><Link to="/discover">Discover</Link></header>
    {!loading && <p>No company stands out in more than one way today.</p>}
  </section>
  return <FindToday pick={pick} className="glass"><Link to="/discover">See all finds</Link></FindToday>
}
