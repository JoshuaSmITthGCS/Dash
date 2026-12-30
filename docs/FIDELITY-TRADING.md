# Fidelity orders with approval

`pipeline/broker/trade.py` reads the published research file, proposes small limit orders, fills
each one in on Fidelity's website, and places it only after you approve it, either by typing its
ticker or by pressing Place order in the web app. It runs on your own computer. No scheduled job,
GitHub Action or Netlify function uses it.

## Read this first

- **Fidelity has no public trading API for retail accounts.** This uses
  [fidelity-api](https://github.com/kennyboy106/fidelity-api), an unofficial package that drives
  the website. A site change can break it at any time.
- **You are responsible for every order.** Fidelity's
  [Electronic Services Agreement](https://www.fidelity.com/bin-public/060_www_fidelity_com/documents/electronic-services-customer-agreement.pdf)
  makes you solely responsible for orders sent with your login, and lets Fidelity end your access
  for activity contrary to its policies. The package also hides some signs that the browser is
  automated, which Fidelity may object to.
- **The score has no proven edge.** See `docs/LIMITATIONS.md`. The rules below are plain defaults,
  not a tested strategy.
- **It has only been tested against a mock trade page.** Start with `preview`, then make your
  first live order a very small one.

## Set up

Needs Python 3.11 or newer.

```bash
python3 -m venv .venv-broker && source .venv-broker/bin/activate
pip install -r pipeline/broker/requirements.txt
playwright install firefox
```

## Use

```bash
git pull                                   # get the latest research file
python pipeline/broker/trade.py preview    # fills in tickets, never places
python pipeline/broker/trade.py live       # asks before each order
```

A Firefox window opens and you sign in yourself. The program never sees your password and saves no
cookies. For each order it shows Fidelity's own preview. Type the ticker to place it, press Enter
to skip it, or type `stop` to end.

`plan --holdings <file> --cash <amount>` lists proposals without opening Fidelity.

## Buy and Sell buttons in the web app

Open a stock in the app and press **Buy on Fidelity**, or **Sell on Fidelity** for one you hold
(open it from the Portfolio page). They work from your phone as long as the bot is running on your
computer and signed in to Fidelity.

1. In `.env.local`, set `VALUESIGNAL_OWNER_EMAIL` to your app account and
   `FIREBASE_SERVICE_ACCOUNT_JSON` to the key used by `npm run portfolio:sync`.
2. Run `python pipeline/broker/trade.py listen` and sign in to Fidelity.
3. Type the pairing code it prints into the app, once on each device.

A press sends a request. Your computer fills in the ticket, and the app shows the exact shares and
limit price. Nothing is placed until you press **Place order**, within 3 minutes.

You choose the stock here, so the buy and sell rules below do not apply. The size limits, daily
caps, market hours, stop file and preview check still do. The computer must stay awake, and
Fidelity signs idle sessions out, so expect to restart `listen` and sign in again.

**Why there is a pairing code.** Signing in to the web app is not enough to move real money.
Someone who got hold of your password or an unlocked device still could not trade without it. In
the public demo the order buttons only explain what they would do. Each request and approval is signed with it, and it is never sent to the site or the
database. Keep it private. To replace it, delete `~/.valuesignal/pairing-code` and restart
`listen`.

## What it proposes

| | Rule |
|---|---|
| Buy | Published name you do not hold, score 80 or more, model action HOLD |
| Sell | Held name the app marks SELL (all of it) or TRIM (the suggested percentage) |
| Price | Limit order, 0.3% past the latest quote, good for the day |

All numbers live in `pipeline/config/trading_limits.json`: $100 per buy, 3 new names per run, $300
of buys and 6 orders per day, $500 per sell, and a 30-day pause before trading a name again. A
full SELL ignores the 30-day pause.

## What stops an order

- Research file older than 36 hours, or not live data.
- Price moved more than 5% since scoring, or the quote is over 20 minutes old.
- Market closed, in `live` mode.
- Fidelity's preview differs from the order in account, symbol, action, quantity or limit price.
- More than 3 minutes between the preview and your approval.
- A file named `STOP` in `~/.valuesignal/`. Create it to block everything; delete it to resume.

## If a result is unknown

If Fidelity does not confirm an order after the click, the program stops and will not run again
until you check. Look at Activity & Orders on Fidelity, then run
`python pipeline/broker/trade.py resolve` and answer whether the order is there.

The order log is `~/.valuesignal/orders.jsonl`. It stays outside the repository, which is public.
It records what was sent, not what filled.
