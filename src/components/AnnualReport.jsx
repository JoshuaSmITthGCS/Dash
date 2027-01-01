import { plural, shortDay } from '../lib/discovery.js'
import { useData } from '../lib/useData.js'

const NO_COMPARISON = {
  'first-report': 'Only one annual report (10-K) is on file, so there is nothing to compare it with yet.',
  foreign: 'It files a foreign company’s annual report, which this comparison does not read.',
  'not-found': 'No annual report (10-K) was found under this ticker.',
  unreadable: 'The sections could not be told apart in this filing, so nothing was compared.',
}
// The share of new wording in the risk section from which "new" stops meaning much.
const OVERHAUL = 0.5
const SECTIONS = { risks: 'Risks', business: 'The business', legal: 'Legal proceedings', discussion: 'Management’s discussion' }

function RiskList({ title, note, risks, open }) {
  if (!risks.length) return null
  return <div className="risk-list"><h3>{title} <span>{risks.length}</span></h3>{note && <p className="muted-copy">{note}</p>}
    <ul>{risks.map((risk, index) => <li key={risk.heading}>
      {risk.text?.length ? <details open={open && index === 0}><summary>{risk.heading}</summary>{[risk.text].flat().map((text) => <p key={text}>{text}</p>)}</details> : <p>{risk.heading}</p>}
    </li>)}</ul></div>
}

function Comparison({ detail }) {
  const { risks, sections, passages } = detail
  const changed = risks && risks.new.length + risks.removed.length + risks.rewritten.length > 0
  const added = Object.entries(passages).filter(([, texts]) => texts.length)
  return <>
    <p>The report filed {shortDay(detail.filing.filed, true)}, against the one filed {shortDay(detail.previous.filed, true)}. <a className="full-page-link" href={detail.filing.url} target="_blank" rel="noreferrer">Read the filing</a></p>
    <dl className="wording-list">{Object.entries(SECTIONS).filter(([key]) => sections[key]).map(([key, label]) => <div key={key}><dt>{label}</dt>
      <dd>{Math.round(sections[key].share_new * 100)}% new wording</dd></div>)}</dl>
    {risks && sections.risks?.share_new >= OVERHAUL && <p>Most of its risk section was rewritten this year, so some risks listed as new may be old ones in new words.</p>}
    {!risks && <p>The individual risks could not be told apart in this filing, so only the share of new wording is shown.</p>}
    {risks && !changed && <p>No risk was added, dropped, or heavily rewritten. It lists {plural(risks.count, 'risk')}.</p>}
    {changed && <div className="risk-lists">
      <RiskList title="New risks" risks={risks.new} open />
      <RiskList title="Heavily rewritten" note="Open one to see the new sentences." risks={risks.rewritten} />
      <RiskList title="No longer listed" risks={risks.removed} />
    </div>}
    {added.length > 0 && <div className="risk-lists">{added.map(([key, texts]) => <div className="risk-list" key={key}><h3>New in {SECTIONS[key].toLowerCase()}</h3><ul>{texts.map((text) => <li key={text}><p>{text}</p></li>)}</ul></div>)}</div>}
    <p className="muted-copy">Quoted from the company’s own filing and matched by software. A risk that was moved or reworded can be sorted wrongly, and lawyers add risks out of caution as well as concern.</p>
  </>
}

/** What a company changed in its newest 10-K, from public/data/filings/TICKER.json. */
export default function AnnualReport({ ticker }) {
  const { data: index, loading } = useData('filing-changes.json')
  const entry = index?.companies?.[ticker]
  const ready = entry?.status === 'compared' || entry?.status === 'partial'
  const { data: detail, loading: reading, error } = useData(ready ? `filings/${ticker}.json` : null)
  if (loading) return null
  return <section className="glass annual-report"><h2>What changed in its annual report</h2>
    {detail?.sections ? <Comparison detail={detail} /> : <p>{ready
      ? (error && !reading ? 'The comparison did not load. Refresh the page to try again.' : 'Loading the comparison.')
      : NO_COMPARISON[entry?.status] || 'This company’s annual reports have not been compared yet.'}</p>}
  </section>
}
