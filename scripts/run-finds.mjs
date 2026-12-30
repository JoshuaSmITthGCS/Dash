// Runs the Discover finds over one or more days of published data and prints the matches.
//
// The rules live in src/lib/discovery.js and nowhere else. The pipeline calls this script to
// record what each find matched, so the results it grades are for the same rules the page shows.
//
// stdin:  [{ "date": "...", "report": <path or object>, "discovery": ..., "inside": ... }, ...]
// stdout: { "<date>": { "<find id>": ["TICKER", ...] } }
import { readFileSync } from 'node:fs'
import { buildCompanies, runFinds } from '../src/lib/discovery.js'

const load = (source) => (typeof source === 'string' ? JSON.parse(readFileSync(source, 'utf8')) : source)
const days = JSON.parse(readFileSync(0, 'utf8'))
const result = {}
for (const day of days) {
  const companies = buildCompanies(load(day.report), load(day.discovery), load(day.inside))
  result[day.date] = Object.fromEntries(runFinds(companies, day.date)
    .map((find) => [find.id, find.matches.map(({ row }) => row.ticker)]))
}
process.stdout.write(JSON.stringify(result))
