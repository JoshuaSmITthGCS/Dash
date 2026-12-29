"""Serve the web app's Buy and Sell buttons from the computer that is signed in to Fidelity.

The app writes a request to Firestore, this process previews it on Fidelity and writes the exact
order back, and the app writes an approval once the person taps Place order.

Being able to write to Firestore is deliberately **not** enough to trade. The web app signs every
visitor in as the owner without a password (``netlify/functions/solo-session.mjs``), so each
request and approval must also carry an HMAC made with the pairing code. That code is created on
this computer and typed into the app by hand; it is never sent to Firestore or the website.
The approval signs the quantity and limit price the person saw, so a tampered preview cannot be
approved into a different order.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import time
from pathlib import Path

from broker.fidelity_session import PLACED, FidelityError, split_positions
from broker.planner import PlanError, format_quantity, order_on_request

REQUEST_ID = re.compile(r"^[A-Za-z0-9-]{16,64}$")
BOT_DOCUMENT = "_bot"


def signature(code, *parts):
    """Must match ``signOrder`` in ``src/lib/fidelityOrders.js``."""
    key = re.sub(r"[^A-Z0-9]", "", code.upper()).encode()
    message = "|".join(["valuesignal-order-v1", *(str(part) for part in parts)])
    return hmac.new(key, message.encode(), hashlib.sha256).hexdigest()


def signed(expected, given):
    return isinstance(given, str) and hmac.compare_digest(expected.encode(), given.encode())


def setting(name, env_file=Path(__file__).resolve().parents[2] / ".env.local"):
    """An environment variable, or the same key from ``.env.local`` as the npm scripts use."""
    if os.environ.get(name):
        return os.environ[name]
    lines = env_file.read_text(encoding="utf-8").splitlines() if env_file.exists() else []
    for line in lines:
        key, found, value = line.partition("=")
        if found and key.strip() == name:
            value = value.strip()
            quoted = len(value) > 1 and value[0] == value[-1] and value[0] in "'\""
            return value[1:-1] if quoted else value
    return None


class OrderDesk:
    def __init__(self, session, account, ledger, limits, requests, quote_for, blocker, now,
                 timer=time.monotonic, sleep=time.sleep):
        self.session, self.account, self.ledger = session, account, ledger
        self.limits, self.requests, self.quote_for = limits, requests, quote_for
        self.blocker, self.now, self.timer, self.sleep = blocker, now, timer, sleep
        self.code = ledger.pairing_code()
        self._last_beat = None

    def serve(self):
        try:
            while True:
                self.beat()
                for identifier, request in self.requests.waiting():
                    self.handle(identifier, request)
                    if self.ledger.unresolved():
                        raise FidelityError("an order has an unknown result; check it on "
                                            "Fidelity, then run the resolve command")
                self.sleep(self.limits["web"]["poll_seconds"])
        finally:
            self.requests.update(BOT_DOCUMENT, {"online": False})

    def beat(self):
        """Let the app show whether this computer is listening."""
        moment = self.timer()
        if (self._last_beat is None
                or moment - self._last_beat >= self.limits["web"]["heartbeat_seconds"]):
            self.requests.update(BOT_DOCUMENT, {"online": True, "seenAt": self._millis()})
            self._last_beat = moment

    def _millis(self):
        return int(self.now().timestamp() * 1000)

    def refuse(self, identifier, message):
        print(f"  not placed: {message}")
        self.requests.update(identifier, {"status": "refused", "message": message})

    def check_request(self, identifier, request):
        """Return ``(side, ticker, amount)`` for a genuine, fresh, first-time request."""
        side, ticker = request.get("side"), request.get("ticker")
        amount, created = request.get("amount"), request.get("createdAt")
        well_formed = (REQUEST_ID.match(identifier) and side in ("buy", "sell")
                       and isinstance(ticker, str) and re.match(r"^[A-Z][A-Z.\-]{0,9}$", ticker)
                       and type(amount) is int and amount > 0 and type(created) is int)
        if not well_formed:
            raise PlanError("the request is not valid")
        expected = signature(self.code, "request", identifier, side, ticker, amount, created)
        if not signed(expected, request.get("signature")):
            raise PlanError("the pairing code does not match")
        age = (self._millis() - created) / 1000
        if not -60 <= age <= self.limits["web"]["request_max_age_seconds"]:
            raise PlanError("the request is too old, so press the button again")
        if not self.ledger.claim_request(identifier):
            raise PlanError("this request was already handled")
        return side, ticker, amount

    def handle(self, identifier, request):
        try:
            side, ticker, amount = self.check_request(identifier, request)
            print(f"\nRequest from the app: {side} {ticker}")
            self.requests.update(identifier, {"status": "preparing"})
            order, text = self.prepare(side, ticker, amount)
            shown = {"quantity": format_quantity(order.quantity),
                     "limitPrice": str(order.limit_price), "value": str(order.value)}
            self.requests.update(identifier, {"status": "preview", "order": shown})
            print(f"  waiting for your approval: {order.describe()}")
            self.await_approval(identifier, order)
            problem = self.blocker(order, self.ledger, self.limits, self.now(), True)
            if problem:
                raise PlanError(problem)
            self.place(identifier, order, text)
        except (PlanError, FidelityError) as error:
            # The first line only: a preview mismatch carries the full Fidelity text, which
            # includes the account number and belongs on this computer, not in Firestore.
            print(f"  {error}")
            self.refuse(identifier, str(error).splitlines()[0])

    def prepare(self, side, ticker, amount):
        if self.session.signed_out():
            raise FidelityError("Fidelity signed out; restart the bot on your computer")
        # Read again for every request, so a sale can never use yesterday's share count.
        accounts = self.session.accounts()
        if self.account not in accounts:
            raise FidelityError("the Fidelity account could not be read")
        holdings, cash = split_positions(accounts[self.account])
        order = order_on_request(side, ticker, amount, holdings, cash, self.limits,
                                 self.quote_for(ticker))
        problem = self.blocker(order, self.ledger, self.limits, self.now(), True)
        if problem:
            raise PlanError(problem)
        return order, self.session.preview(order, self.account)

    def await_approval(self, identifier, order):
        deadline = self.timer() + self.limits["approval_window_seconds"]
        expected = signature(self.code, "approve", identifier, order.side, order.ticker,
                             format_quantity(order.quantity), order.limit_price)
        while self.timer() < deadline:
            self.beat()
            request = self.requests.read(identifier)
            if request.get("status") == "cancelled":
                raise PlanError("you cancelled it")
            if request.get("status") == "approved":
                if signed(expected, request.get("approval")):
                    return
                raise PlanError("the approval does not match this order")
            self.sleep(1)
        raise PlanError("nobody approved it in time")

    def place(self, identifier, order, text):
        entry = self.ledger.begin(order, self.now())
        try:
            status = self.session.submit(text)
        except FidelityError:
            self.ledger.finish(entry, "not_sent")
            raise
        self.ledger.finish(entry, status)
        message = ("Fidelity received the order" if status == PLACED else
                   "Fidelity did not confirm this order. It may be live, so check Activity & "
                   "Orders on Fidelity before trying again")
        print(f"  {message}.")
        self.requests.update(identifier, {"status": status, "message": message})


class FirestoreRequests:
    """``portfolios/{uid}/orderRequests``, which the existing Firestore rules already cover."""

    def __init__(self, collection):
        self.collection = collection

    @classmethod
    def connect(cls):
        raw = setting("FIREBASE_SERVICE_ACCOUNT_JSON")
        email = setting("VALUESIGNAL_OWNER_EMAIL")
        if not raw or not email:
            raise FidelityError("set FIREBASE_SERVICE_ACCOUNT_JSON and VALUESIGNAL_OWNER_EMAIL; "
                                "see docs/FIDELITY-TRADING.md")
        import firebase_admin
        from firebase_admin import auth, credentials, firestore
        firebase_admin.initialize_app(credentials.Certificate(json.loads(raw)))
        owner = auth.get_user_by_email(email).uid
        return cls(firestore.client().collection("portfolios").document(owner)
                   .collection("orderRequests"))

    def waiting(self):
        from google.cloud.firestore_v1.base_query import FieldFilter
        query = self.collection.where(filter=FieldFilter("status", "==", "requested")).limit(5)
        return [(document.id, document.to_dict()) for document in query.stream()]

    def read(self, identifier):
        return self.collection.document(identifier).get().to_dict() or {}

    def update(self, identifier, fields):
        self.collection.document(identifier).set(fields, merge=True)
