# Discover, company pages, and Compare

Three routes that help a reader find something to research. They reorganize published data. None of
them changes the research score, and **no pattern has enough history yet for a verdict**.

| Route | What it does |
|---|---|
| `/discover` | Thirteen automatic finds and what earlier matches did next, a pick of the day, and "Surprise me" |
| `/discover?view=explore` | Build a screen from plain rules; see it as a map or a list; share the link |
| `/discover?view=filings` | What companies changed in their latest annual report |
| `/stock/:ticker` | One page per scored company, including those with no published research sheet |
| `/compare?t=A,B` | Up to four companies side by side |

## Data

`pipeline/build_discovery.py` writes `public/data/discovery.json` from the point-in-time store after
each refresh, with no network calls: weekly scores and prices, the four-week score change by category,
the growth the price assumes, and which companies move together or opposite. The contract is
`pipeline/schemas/discovery.schema.json`. History starts 2026-08-24, when every scored name began to be
enriched, because earlier scores came from a different process.

Everything else comes from `report.json` and `screens/inside-information.json`.

## Did the finds work?

`pipeline/build_find_results.py` runs after each refresh. `scripts/run-finds.mjs` runs the page's own rules
in Node, the matches go into `pipeline/find_store/` (one file a day), and every earlier match is graded
into `public/data/find-results.json` with the track record's prices.

- A company counts from the day it enters a find. Returning within 21 sessions is the same entry.
- Results are the return over the next 21 and 63 sessions, less 0.2% cost, against SPY.
- Finds were written on 2026-12-29. `pipeline/backfill_find_store.py` replayed them over the reports that
  were live on each day since 2026-08-24, so results starting before then are a look back, not picks.
- A verdict needs 20 results from 12 starting weeks covering six months, and an average gap over three
  times its own error. Each starting week is one reading, because stocks picked together move together.
  Three errors rather than two, because thirteen finds are judged at once.

The bottom of `/screens/validation` lists every find with these results, plus `open`: what each stock
still in a find has done since it entered, before costs. `open` is not a fair test, because a stock leaves
once it stops matching, sometimes because it rose, so no verdict uses it.

After changing a rule, rerun the backfill, or old and new matches will be graded together.

## Annual reports

The second job in `.github/workflows/sec-filings.yml` runs `pipeline/build_filing_changes.py` every three
days. It reads the newest two 10-Ks per company from the SEC and writes `public/data/filings/TICKER.json`
and the index `public/data/filing-changes.json`. A run stops after 50 minutes and the next one carries on,
best scores first. Each filing pair is read once.

`pipeline/filing_text.py` compares wording, not paragraph order: a risk is new when at least 60% of its
four-word runs appear nowhere in last year's risk section and no old risk had a similar heading. A new risk and a dropped one
whose headings share at least 60% of their subject words are one reworded risk. Digits are
ignored, so updated figures are not changes. It cannot judge how serious a risk is. Filings whose headings
cannot be told apart show only the share of new wording, and foreign filers (20-F, 40-F) are not read.
A company page says so when at least half of the risk section is new wording, because reworded risks can then
still show as new. The first real run (2026-12-31) compared 837 of 878 companies, 20 of them without separate risks.
Raise `METHOD` after changing the comparison, so that every pair is read again (about 15 minutes).
None of this feeds the research score.

## Rules

All rules are in `src/lib/discovery.js`.

- `METRICS` is the one list of measures. Add one there and it appears in screens, the map, and Compare.
- `FINDS` holds each pattern's test, reason, and caveat. A find with no matches is hidden.
- Cash flow yield, assumed growth, EV/EBITDA, net debt, and Altman Z are blank for Financial Services,
  where they do not describe the business.
- `figuresDisagree()` flags companies whose published ratios contradict each other, usually because
  statements and US shares are in different currencies. They are left out of finds and screens, never
  marked best in Compare, and carry a warning on their page. The research score itself is unchanged.

Notes and saved screens stay in the browser's local storage, because the site signs every visitor in to
the same cloud workspace.
