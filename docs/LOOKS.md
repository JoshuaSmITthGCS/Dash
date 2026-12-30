# Looks, backdrops, and the Home board

How the Classic interface (`/`) is styled, and how a reader changes it. The alternate editions under `/v2` keep their own tokens and are not covered here.

![Six built-in looks](images/looks.jpg)

## Where things live

| File | Job |
|---|---|
| `src/lib/looks.js` | Palettes, backdrops, typefaces, dial, card, and navigation options; presets; `lookTokens()`, which turns a look into CSS custom properties; look codes |
| `src/lib/PreferencesContext.jsx` | Stores the look, saved looks, and Home cards on the device, and writes the tokens on `:root` |
| `src/lib/sceneData.js` | Reduces the published report to the shapes a backdrop is drawn from |
| `src/lib/sceneRenderer.js` | Draws each backdrop on a canvas |
| `src/lib/scenePhoto.js` | Resizes and keeps a reader's own photo on the device |
| `src/components/StudioPanel.jsx` | The Customize panel |
| `src/styles/modules/horizon.css` | The shared open layout (hairlines instead of boxes) and the full-screen sky layout |
| `src/styles/modules/paper.css` | The daily paper layout, the default: masthead, framed picture, ruled columns. Scoped to `data-page="paper"`, loaded last |
| `src/styles/modules/newsroom.css` | The S&P 500 comparison, and the newspaper's parts: ear, edition line, front page story, contents box, listings, briefs, page turn |
| `src/lib/edition.js`, `src/components/Paper.jsx` | Sections and page numbers, issue number, and the sentences and tables those parts are filled with |
| `src/lib/marketComparison.js`, `src/components/VersusMarket.jsx` | The portfolio beside the S&P 500, used on Home and Portfolio |
| `src/components/CompanySky.jsx` | A company's price history as land under a small fixed sky, used on Home. On Portfolio, and in a stock panel opened from it, the picture is colored by today's move |
| `src/lib/moveTone.js` | The one green-to-red scale: light under 1%, medium from 1% to 3%, dark from 3% |
| `src/styles/modules/atmosphere.css`, `studio.css` | Layout, dock, Home board, and panel styles, loaded after the older modules |

## What the backdrops show

The pictures are drawn from published data and carry no claim about future returns.

- **Living sky:** a WebGL sky (`src/lib/skyRenderer.js`). The clock sets the light. The portfolio's latest daily move sets the weather, from clear to storm (`src/lib/skyMood.js`). The front ridge is the portfolio's own price history, and in the full-screen layout the holdings stand on it. Customize can turn the weather off (`skyWeather`) or pin the time of day (`skyTime`). It moves only on Home, holds still for reduced motion, and falls back to the mountain range where WebGL is missing.
- **Mountain range:** each main ridge is one researched company's stored price history, scaled to its own low and high, with the best score in front. Lines between ridges are interpolated for shape. The sun's height is the share of covered stocks that rose on the latest day. The bright front line is the portfolio's own history.
- **Northern lights:** the same ridges, with lights that strengthen as more stocks rise.
- **Tide:** each wave line carries one company's price history, plus a decorative swell.
- **Orbit:** each star is a researched company, grouped by sector. Closer to the center is a higher score; stars are scattered slightly so they do not overlap.

The scene is cached under `valuesignal.scene.v1` so other pages can draw it without downloading the report. It stores shapes scaled 0 to 1 and never a balance.

## Adding a palette

Add an entry to `PALETTES` with dark and light seeds. `looks.test.js` checks every palette for AA contrast in both modes, so a failing seed fails CI.

## Moving a look between devices

Looks are stored per device. "Copy look code" produces a `VS1.` string that another device can paste. Unknown values are dropped on paste. Photos stay on the device and are not part of the code.

## Page layouts

The `layout` key picks how pages are put together: `paper` (default) or `sky`. Both show the same information. The paper frames the backdrop as a picture under the masthead; the sky layout puts headings inside it.

## The newspaper's parts

Every line in the paper is filled from published figures. A figure that is missing drops its sentence; nothing is invented to fill a column.

- **Issue number:** days since live tracking began, which is issue one.
- **Pages:** `edition.js` gives each route a section letter and page number. Add a new route there to give it a page. A test checks every listed page exists.
- **Lead story:** `frontStory()` writes it from holding moves, the S&P 500 comparison, the day's breadth and sectors, and the top research scores.
- **In brief:** the latest day in `changes.json`, taking turns between kinds of change.
- **Market listings:** funds in `benchmark-report.json` stand in for the indexes. Gains and falls cover the companies with full research.
- **Pictures:** `picturePrint` prints them in color or in black and white dots.

## You against the S&P 500

Both sides are measured between the same two closes. The portfolio side reprices what is owned today, so it leaves out past trades. "Same money" starts from the recorded purchase dates instead. The S&P 500 is SPY with dividends included. A period that starts before both histories is left out rather than shortened.

## Adding a Home card

Add it to `DEFAULT_WIDGETS` where it belongs by default. For a reader who already arranged Home, it is placed after the card it follows in that list and nothing else moves.
