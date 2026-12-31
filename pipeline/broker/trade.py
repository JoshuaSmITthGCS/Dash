"""Propose ValueSignal orders and send each one to Fidelity only after you approve it.

    python pipeline/broker/trade.py plan --holdings positions.json --cash 500
    python pipeline/broker/trade.py preview     # sign in, fill in tickets, never place
    python pipeline/broker/trade.py live        # same, then ask you before each order
    python pipeline/broker/trade.py listen      # serve the Buy and Sell buttons in the web app

Read docs/FIDELITY-TRADING.md first. Run it on your own computer: it needs a visible browser
for you to sign in, and a keyboard for you to approve.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime, timedelta, timezone
from datetime import time as clock
from pathlib import Path
from zoneinfo import ZoneInfo

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "pipeline"))

from broker.fidelity_session import (  # noqa: E402
    PLACED, FidelityError, FidelitySession, split_positions)
from broker.ledger import Ledger  # noqa: E402
from broker.planner import PlanError, build_plan, daily_blocker  # noqa: E402

NEW_YORK = ZoneInfo("America/New_York")
ADVISOR = REPO / "public" / "data" / "advisor.json"
LIMITS = REPO / "pipeline" / "config" / "trading_limits.json"


def utc_now():
    return datetime.now(timezone.utc)


def trading_day(moment):
    return moment.astimezone(NEW_YORK).date()


def market_open(moment):
    """Regular hours on a weekday. Holidays are caught by the quote age check instead."""
    local = moment.astimezone(NEW_YORK)
    return local.weekday() < 5 and clock(9, 30) <= local.time() < clock(16, 0)


def yahoo_quote(limits, require_fresh):
    """A price lookup that returns None for a missing price, or an old one when live."""
    import yfinance

    def quote(ticker):
        try:
            closes = yfinance.Ticker(ticker).history(period="1d", interval="1m")["Close"].dropna()
            price, stamp = float(closes.iloc[-1]), closes.index[-1].to_pydatetime()
        except Exception as error:  # noqa: BLE001 - no quote means no order, whatever the cause
            print(f"  no quote for {ticker}: {error}")
            return None
        oldest = utc_now() - timedelta(minutes=limits["pricing"]["max_quote_age_minutes"])
        return None if require_fresh and stamp < oldest else price
    return quote


def show_plan(orders, skipped):
    print(f"\n{len(orders)} proposed order(s):" if orders else "\nNo orders proposed.")
    for number, order in enumerate(orders, 1):
        print(f"  {number}. {order.describe()}\n     {order.reason}")
    if skipped:
        print("\nSkipped:")
        for ticker, reason in skipped:
            print(f"  {ticker}: {reason}")


def choose_account(accounts, ending=None, ask=input):
    numbers = sorted(accounts)
    if ending:
        numbers = [number for number in numbers if number.endswith(ending)]
        if len(numbers) != 1:
            raise FidelityError(f"{len(numbers)} accounts end in {ending}")
    if len(numbers) == 1:
        return numbers[0]
    for index, number in enumerate(numbers, 1):
        print(f"  {index}. account ending {number[-4:]}")
    answer = ask("Which account? Type its number in this list: ").strip()
    if not answer.isdigit() or not 1 <= int(answer) <= len(numbers):
        raise FidelityError("no account chosen")
    return numbers[int(answer) - 1]


def blocker(order, ledger, limits, now, live):
    """Last checks, run again right before the click and not only when planning."""
    if ledger.stopped():
        return f"stop file is present ({ledger.stop_file})"
    if live and not market_open(now):
        return "the market is closed"
    return daily_blocker(order, sent(ledger), limits, trading_day(now), trading_day)


def run_orders(session, account, orders, ledger, limits, live, ask=input, now=utc_now,
               timer=time.monotonic):
    """Preview each order and, when live, place only the ones the person approves."""
    placed = 0
    for order in orders:
        print(f"\n{order.describe()}\n  {order.reason}")
        problem = blocker(order, ledger, limits, now(), live)
        if problem:
            print(f"Stopping: {problem}.")
            break
        try:
            text = session.preview(order, account)
        except FidelityError as error:
            print(f"Not placed: {error}.")
            continue
        shown_at = timer()
        print("Fidelity preview:\n" + "\n".join("  | " + line for line in text.splitlines()
                                                 if line.strip()))
        if not live:
            print("Preview only. Nothing was placed.")
            continue

        answer = ask(f"Type {order.ticker} to place this order, Enter to skip, "
                     "or stop to end: ").strip()
        if answer.lower() == "stop" and order.ticker != "STOP":
            print("Stopped. Nothing more will be placed.")
            break
        if answer.upper() != order.ticker:
            print("Skipped.")
            continue
        if timer() - shown_at > limits["approval_window_seconds"]:
            print("Not placed: the preview was too old by the time you approved it.")
            continue
        problem = blocker(order, ledger, limits, now(), live)
        if problem:
            print(f"Stopping: {problem}.")
            break

        identifier = ledger.begin(order, now())
        try:
            status = session.submit(text)
        except FidelityError as error:
            ledger.finish(identifier, "not_sent")
            print(f"Not placed: {error}.")
            continue
        ledger.finish(identifier, status)
        if status != PLACED:
            print("UNKNOWN RESULT: the order was clicked but Fidelity did not confirm it.\n"
                  "It may be live. Check Activity & Orders on Fidelity before doing anything "
                  "else.")
            break
        placed += 1
        print("Fidelity says: Order received.")
    return placed


def load_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("mode", choices=("plan", "preview", "live", "listen", "resolve"),
                        help="resolve: mark an unknown order as checked by you on Fidelity")
    parser.add_argument("--holdings", help="plan only: JSON with a positions list")
    parser.add_argument("--cash", type=float, default=0, help="plan only: cash to assume")
    parser.add_argument("--account", help="last digits of the account to trade")
    options = parser.parse_args(argv)
    limits, ledger = load_json(LIMITS), Ledger()

    if options.mode == "resolve":
        for entry in ledger.unresolved():
            answer = input(f"{entry['side']} {entry['quantity']} {entry['ticker']} at "
                           f"{entry['at']}: is it on Fidelity? (yes/no) ").strip().lower()
            if answer in ("yes", "no"):
                ledger.finish(entry["id"], PLACED if answer == "yes" else "not_sent")
        return 0

    try:
        advisor = load_json(ADVISOR)
        if options.mode == "plan":
            positions = load_json(options.holdings)["positions"] if options.holdings else []
            holdings = {row["ticker"]: row["shares"] for row in positions}
            signal_prices = {row["ticker"]: row.get("price") for row in
                             (advisor.get("portfolio_coverage") or []) + advisor["research"]}
            print("Offline plan at the prices in the research file.")
            show_plan(*build_plan(advisor, holdings, options.cash, limits, sent(ledger),
                                  signal_prices.get, utc_now()))
            return 0

        live = options.mode in ("live", "listen")
        if options.mode == "live" and not sys.stdin.isatty():
            raise FidelityError("live mode needs a person at the keyboard")
        if ledger.stopped():
            raise FidelityError(f"stop file is present ({ledger.stop_file})")
        if ledger.unresolved():
            raise FidelityError("an earlier order has an unknown result; check it on Fidelity, "
                                "then run the resolve command")
        if live and not market_open(utc_now()):
            raise FidelityError("the market is closed; live orders run 9:30 to 4:00 New York")

        session = FidelitySession()
        try:
            session.sign_in()
            accounts = session.accounts()
            account = choose_account(accounts, options.account)
            holdings, cash = split_positions(accounts[account])
            print(f"Account ending {account[-4:]}: {len(holdings)} positions, ${cash} cash.")
            if options.mode == "listen":
                from broker.web_orders import FirestoreRequests, OrderDesk
                desk = OrderDesk(session, account, ledger, limits, FirestoreRequests.connect(),
                                 yahoo_quote(limits, require_fresh=True), blocker, utc_now)
                print(f"\nPairing code: {ledger.pairing_code()}\n"
                      "Type it into the app once on each device. Anyone who has it can trade, "
                      "so do not share it.\nWaiting for button presses. Press Ctrl-C to stop.")
                desk.serve()
                return 0
            orders, skipped = build_plan(advisor, holdings, cash, limits, sent(ledger),
                                         yahoo_quote(limits, require_fresh=live), utc_now())
            show_plan(orders, skipped)
            placed = run_orders(session, account, orders, ledger, limits, live)
            print(f"\nDone. {placed} order(s) placed.")
        finally:
            session.close()
    except KeyboardInterrupt:
        print("\nStopped.")
        return 0
    except (PlanError, FidelityError) as error:
        print(f"Nothing further was placed: {error}.", file=sys.stderr)
        return 1
    return 0


def sent(ledger):
    return [entry for entry in ledger.orders() if entry["status"] != "not_sent"]


if __name__ == "__main__":
    raise SystemExit(main())
