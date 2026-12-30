# Discover, company pages, and Compare

Three routes that help a reader find something to research. They reorganize published data. None of
them changes the research score, and **none of the patterns has been tested against later returns**.

| Route | What it does |
|---|---|
| `/discover` | Thirteen automatic finds, a pick of the day, and "Surprise me" |
| `/discover?view=explore` | Build a screen from plain rules; see it as a map or a list; share the link |
| `/stock/:ticker` | One page per scored company, including those with no published research sheet |
| `/compare?t=A,B` | Up to four companies side by side |

## Data

`pipeline/build_discovery.py` writes `public/data/discovery.json` from the point-in-time store after
each refresh, with no network calls: weekly scores and prices, the four-week score change by category,
the growth the price assumes, and which companies move together or opposite. The contract is
`pipeline/schemas/discovery.schema.json`. History starts 2026-08-24, when every scored name began to be
enriched, because earlier scores came from a different process.

Everything else comes from `report.json` and `screens/inside-information.json`.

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
