"""Buy and Sell presses from the web app: who may trade, and what they may trade."""

import json
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

import pytest

from broker import trade
from broker.fidelity_session import PLACED, UNKNOWN, FidelityError
from broker.ledger import Ledger
from broker.planner import sell_signal
from broker.web_orders import OrderDesk, setting, signature

LIMITS = json.loads((Path(__file__).parents[1] / "config" / "trading_limits.json").read_text())
NOW = datetime(2026, 12, 29, 15, 0, tzinfo=timezone.utc)  # Tuesday, 10:00 in New York
MILLIS = int(NOW.timestamp() * 1000)
ACCOUNT = "Z00000000"
ID = "0b3c6f0e-1111-4222-8333-444455556666"


class Session:
    def __init__(self, result=PLACED):
        self.result, self.submitted, self.previewed = result, [], []

    def signed_out(self):
        return False

    def accounts(self):
        return {ACCOUNT: [{"ticker": "SPAXX**", "quantity": 1, "value": 500},
                          {"ticker": "LULU", "quantity": 3, "value": 300}]}

    def preview(self, order, account):
        self.previewed.append(order)
        return "preview text"

    def submit(self, text):
        self.submitted.append(text)
        return self.result


class Store:
    """Firestore stand-in. ``person`` reacts to a preview the way the app would."""

    def __init__(self, person=None):
        self.document, self.person = {}, person

    def read(self, identifier):
        return self.document

    def update(self, identifier, fields):
        self.document.update(fields)
        if fields.get("status") == "preview" and self.person:
            self.document.update(self.person(self.document["order"]))


@pytest.fixture
def ledger(tmp_path):
    return Ledger(tmp_path)


def approve(code, side="sell", ticker="LULU", **changes):
    def person(order):
        seen = {**order, **changes}
        return {"status": "approved", "approval": signature(
            code, "approve", ID, side, ticker, seen["quantity"], seen["limitPrice"])}
    return person


def press(ledger, person, *, side="sell", ticker="LULU", amount=33, created=MILLIS, code=None,
          session=None, now=NOW, tamper=None):
    session, store = session or Session(), Store(person)
    ticks = iter(range(0, 100000, 10))
    desk = OrderDesk(session, ACCOUNT, ledger, LIMITS, store, lambda _: 100.0, trade.blocker,
                     lambda: now, timer=lambda: next(ticks), sleep=lambda _: None)
    desk.beat = lambda: None
    request = {"side": side, "ticker": ticker, "amount": amount, "createdAt": created,
               "status": "requested", "signature": signature(
                   code or ledger.pairing_code(), "request", ID, side, ticker, amount, created)}
    desk.handle(ID, {**request, **(tamper or {})})
    return session, store.document


def test_signature_matches_the_browser():
    # The same vector is asserted in src/lib/fidelityOrders.test.js.
    assert signature("ABCDE-FGHJK-LMNPQ-RSTUV", "request", "id", "buy", "TRV", 100, 1) == (
        "a360f3e0474da78560d4b880825ed5a194b584b69ea882d5ef25662bd0bf530c")


def test_an_approved_sale_is_placed_once(ledger):
    session, document = press(ledger, approve(ledger.pairing_code()))
    assert session.submitted == ["preview text"]
    assert session.previewed[0].quantity == Decimal("0.990")
    assert document["status"] == PLACED
    assert document["order"] == {"quantity": "0.99", "limitPrice": "99.70", "value": "98.70"}


def test_a_visitor_without_the_code_cannot_even_preview(ledger):
    session, document = press(ledger, None, code="AAAAA-AAAAA-AAAAA-AAAAA")
    assert session.previewed == [] and document["status"] == "refused"
    assert "pairing code" in document["message"]


@pytest.mark.parametrize("tamper", [
    {"side": "buy"}, {"ticker": "GME"}, {"amount": 100}, {"createdAt": MILLIS + 1},
    {"signature": None}, {"amount": "33"}, {"amount": True}, {"ticker": None}])
def test_an_altered_request_is_refused(ledger, tamper):
    session, document = press(ledger, None, tamper=tamper)
    assert session.previewed == [] and document["status"] == "refused"


def test_an_old_request_and_a_replay_are_refused(ledger):
    old = MILLIS - (LIMITS["web"]["request_max_age_seconds"] + 5) * 1000
    assert press(ledger, None, created=old)[0].previewed == []
    code = ledger.pairing_code()
    assert press(ledger, approve(code))[0].submitted
    assert press(ledger, approve(code))[0].previewed == []


@pytest.mark.parametrize("changes", [{"quantity": "3"}, {"limitPrice": "1.00"}])
def test_approving_something_other_than_the_real_order_places_nothing(ledger, changes):
    session, document = press(ledger, approve(ledger.pairing_code(), **changes))
    assert session.submitted == [] and document["status"] == "refused"


@pytest.mark.parametrize("person", [
    None, lambda _: {"status": "cancelled"}, lambda _: {"status": "approved"},
    lambda _: {"status": "approved", "approval": "0" * 64}])
def test_no_valid_approval_places_nothing(ledger, person):
    session, document = press(ledger, person)
    assert session.submitted == [] and document["status"] == "refused"
    assert ledger.orders() == []


@pytest.mark.parametrize("order", [
    {"side": "buy", "ticker": "TRV", "amount": 151}, {"side": "sell", "ticker": "TRV"},
    {"amount": 101}, {"side": "buy", "ticker": "BRK-B", "amount": 100}])
def test_orders_outside_the_limits_are_refused(ledger, order):
    session, document = press(ledger, None, **order)
    assert session.previewed == [] and document["status"] == "refused"


def test_closed_market_and_stop_file_apply_to_buttons_too(ledger):
    later = NOW + timedelta(hours=8)
    assert press(ledger, None, now=later, created=int(later.timestamp() * 1000))[0].previewed == []
    ledger.root.mkdir(exist_ok=True)
    ledger.stop_file.touch()
    assert press(ledger, None)[0].previewed == []


def test_an_unknown_result_is_reported_and_blocks_the_next_run(ledger):
    _, document = press(ledger, approve(ledger.pairing_code()), session=Session(UNKNOWN))
    assert document["status"] == UNKNOWN and "may be live" in document["message"]
    assert len(ledger.unresolved()) == 1


def test_fidelity_text_never_reaches_the_shared_database(ledger):
    class Mismatch(Session):
        def preview(self, order, account):
            raise FidelityError(f"the preview does not match\nFidelity showed:\n{ACCOUNT}")
    assert ACCOUNT not in json.dumps(press(ledger, None, session=Mismatch())[1])


def test_pairing_code_is_random_private_and_stable(tmp_path):
    first, second = Ledger(tmp_path / "a"), Ledger(tmp_path / "b")
    assert first.pairing_code() == first.pairing_code() != second.pairing_code()
    assert (first.root / "pairing-code").stat().st_mode & 0o077 == 0


def test_sell_signal_matches_what_the_app_shows():
    def signal(action, coverage=0.9, trim=100, **extra):
        return sell_signal({"data_coverage": coverage, **extra, "recommendation": {
            "action": action, "suggested_trim_pct": trim}})
    assert signal("SELL", analyst_target_upside=-2) == ("SELL", 100)
    assert signal("SELL", analyst_target_upside=12) == signal("SELL") == ("TRIM", 33)
    assert signal("TRIM", trim=50) == ("TRIM", 50)
    assert signal("TRIM", coverage=0.5) == ("WATCH", 0)


def test_settings_come_from_env_local(tmp_path, monkeypatch):
    monkeypatch.delenv("SOME_KEY", raising=False)
    path = tmp_path / ".env.local"
    path.write_text("# note\nSOME_KEY='{\"a\": \"b=c\"}'\n")
    assert setting("SOME_KEY", path) == '{"a": "b=c"}'
    assert setting("OTHER", path) is None
