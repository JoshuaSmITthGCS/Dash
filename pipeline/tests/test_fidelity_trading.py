"""The approval gate, the caps and the preview check for Fidelity orders. No network."""

import copy
import json
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

import pytest

from broker import trade
from broker.fidelity_session import (
    PLACED, UNKNOWN, FidelityError, FidelitySession, preview_problems, split_positions)
from broker.ledger import Ledger
from broker.planner import Order, PlanError, build_plan

LIMITS = json.loads((Path(__file__).parents[1] / "config" / "trading_limits.json").read_text())
NOW = datetime(2026, 12, 29, 15, 0, tzinfo=timezone.utc)  # Tuesday, 10:00 in New York
ACCOUNT = "Z00000000"


def row(ticker, score=90, action="HOLD", price=50.0, trim=0, **extra):
    return {"ticker": ticker, "score": score, "price": price, "stance": "ATTRACTIVE",
            "is_etf": False, "data_coverage": 0.9, "free_cash_flow_yield": 0.05,
            "recommendation": {"action": action, "suggested_trim_pct": trim, "summary": "why"},
            **extra}


def plan(research=(), covered=(), holdings=None, cash=1000, history=(), quote=None, **advisor):
    payload = {"data_mode": "live", "generated_at": NOW.isoformat(),
               "research": list(research), "portfolio_coverage": list(covered), **advisor}
    prices = {r["ticker"]: r["price"] for r in [*covered, *research]}
    return build_plan(payload, holdings or {}, cash, LIMITS, list(history),
                      quote or prices.get, NOW)


def entry(ticker, side="buy", days=1, value="100"):
    return {"id": ticker, "ticker": ticker, "side": side, "value": value,
            "at": (NOW - timedelta(days=days)).isoformat(), "status": "placed"}


ORDER = Order("buy", "TRV", Decimal("0.281"), Decimal("355.10"), "score 87.8")
PREVIEW = (f"Account Individual ({ACCOUNT})\nSymbolTRV\nActionBuy\nQuantity0.281\n"
           "Order typeLimit at $355.10\nTime in forceDay")


# --- planning -------------------------------------------------------------------------------

def test_buys_best_unheld_names_with_a_limit_above_the_quote():
    orders, _ = plan([row("AAA", 85), row("BBB", 95), row("CCC", 99)], holdings={"CCC": 1})
    assert [order.ticker for order in orders] == ["BBB", "AAA"]
    assert orders[0].limit_price == Decimal("50.15")
    assert orders[0].value <= LIMITS["sizing"]["buy_order_usd"]


@pytest.mark.parametrize("bad", [
    {"score": 79}, {"action": "WATCH"}, {"action": "TRIM"}, {"data_coverage": 0.5},
    {"price": 4.0}, {"is_etf": True}, {"free_cash_flow_yield": 0.58}])
def test_unfit_names_are_not_bought(bad):
    orders, skipped = plan([row("AAA", **bad)])
    assert orders == [] and skipped


def test_share_class_symbols_are_left_to_the_person():
    assert plan([row("BRK-B")])[0] == []


def test_sells_follow_the_published_action():
    covered = [row("AAA", 30, "SELL", analyst_target_upside=-5), row("BBB", 60, "TRIM", trim=33), row("CCC", 60, "WATCH")]
    orders, _ = plan(covered=covered, holdings={"AAA": 2, "BBB": 3, "CCC": 1, "VOO": 1})
    assert [(o.side, o.ticker, o.quantity) for o in orders] == [
        ("sell", "AAA", Decimal("2.000")), ("sell", "BBB", Decimal("0.990"))]
    assert orders[0].limit_price == Decimal("49.85")


def test_a_standing_trim_does_not_sell_again_every_run():
    covered = [row("BBB", 60, "TRIM", trim=33)]
    assert plan(covered=covered, holdings={"BBB": 3}, history=[entry("BBB", "sell", 5)])[0] == []


def test_cash_and_position_count_bound_the_buys():
    names = [row(ticker) for ticker in ("AAA", "BBB", "CCC", "DDD", "EEE")]
    assert len(plan(names)[0]) == LIMITS["sizing"]["max_new_positions_per_run"]
    assert len(plan(names, cash=130)[0]) == 1
    assert plan(names, cash=50)[0] == []


def test_a_price_that_moved_or_is_missing_blocks_the_order():
    assert plan([row("AAA")], quote=lambda _: 60.0)[0] == []
    assert plan([row("AAA")], quote=lambda _: None)[0] == []


@pytest.mark.parametrize("override", [
    {"data_mode": "demo"}, {"generated_at": None},
    {"generated_at": (NOW - timedelta(hours=40)).isoformat()},
    {"generated_at": (NOW + timedelta(hours=1)).isoformat()}])
def test_unusable_research_file_stops_planning(override):
    with pytest.raises(PlanError):
        plan([row("AAA")], **override)


# --- Fidelity text --------------------------------------------------------------------------

def test_matching_preview_has_no_problems():
    assert preview_problems(PREVIEW, ORDER, ACCOUNT) == []


@pytest.mark.parametrize("old,new,problem", [
    ("SymbolTRV", "SymbolTRVC", "symbol"), ("ActionBuy", "ActionSell", "action"),
    ("0.281", "0.2815", "quantity"), ("355.10", "365.10", "limit price"),
    ("Limit at $355.10", "Market $355.10", "limit order"), (ACCOUNT, "Z11111111", "account")])
def test_any_difference_in_the_preview_is_caught(old, new, problem):
    assert problem in preview_problems(PREVIEW.replace(old, new), ORDER, ACCOUNT)


def test_pending_activity_counts_as_spent():
    holdings, cash = split_positions([
        {"ticker": "SPAXX**", "quantity": 1, "value": 500.0},
        {"ticker": "Pending activity", "quantity": 1, "value": 120.0},
        {"ticker": "TRV", "quantity": 0.5, "value": 170.0}])
    assert holdings == {"TRV": Decimal("0.5")} and cash == Decimal("380.0")


# --- approval -------------------------------------------------------------------------------

class FakeSession:
    def __init__(self, result=PLACED):
        self.result, self.submitted = result, []

    def preview(self, order, account):
        return PREVIEW

    def submit(self, text):
        self.submitted.append(text)
        return self.result


def run(tmp_path, answer, *, live=True, session=None, orders=(ORDER,), now=NOW, timer=lambda: 0,
        ledger=None):
    session = session or FakeSession()
    ledger = ledger or Ledger(tmp_path)
    ask = answer if callable(answer) else lambda _: answer
    trade.run_orders(session, ACCOUNT, list(orders), ledger, LIMITS, live, ask=ask,
                     now=lambda: now, timer=timer)
    return session, ledger


def test_typing_the_ticker_places_exactly_one_order(tmp_path):
    session, ledger = run(tmp_path, "trv")
    assert session.submitted == [PREVIEW]
    assert [e["status"] for e in ledger.orders()] == [PLACED]


@pytest.mark.parametrize("answer", ["", "y", "yes", "TR", "stop"])
def test_anything_else_places_nothing(tmp_path, answer):
    session, ledger = run(tmp_path, answer)
    assert session.submitted == [] and ledger.orders() == []


def test_preview_mode_never_asks_and_never_places(tmp_path):
    session, _ = run(tmp_path, lambda _: pytest.fail("asked"), live=False)
    assert session.submitted == []


def test_an_old_approval_is_refused(tmp_path):
    ticks = iter([0, LIMITS["approval_window_seconds"] + 1])
    assert run(tmp_path, "TRV", timer=lambda: next(ticks))[0].submitted == []


def test_closed_market_and_stop_file_block_live_orders(tmp_path):
    assert run(tmp_path, "TRV", now=NOW + timedelta(hours=8))[0].submitted == []
    ledger = Ledger(tmp_path)

    def stop_then_approve(_):
        ledger.stop_file.touch()
        return "TRV"
    assert run(tmp_path, stop_then_approve, ledger=ledger)[0].submitted == []


def test_an_unknown_result_ends_the_run_and_stays_unresolved(tmp_path):
    second = Order("buy", "HIG", Decimal(1), Decimal("50.00"), "")
    session, ledger = run(tmp_path, "TRV", session=FakeSession(UNKNOWN), orders=(ORDER, second))
    assert len(session.submitted) == 1
    assert [e["status"] for e in ledger.unresolved()] == [UNKNOWN]


def test_daily_buy_cap_counts_orders_already_sent(tmp_path):
    ledger = Ledger(tmp_path)
    big = Order("buy", "AAA", Decimal(5), Decimal("50.00"), "")
    ledger.finish(ledger.begin(big, NOW), PLACED)
    assert run(tmp_path, "TRV", ledger=ledger)[0].submitted == []


def test_live_mode_needs_a_keyboard(tmp_path, monkeypatch, capsys):
    advisor = tmp_path / "advisor.json"
    advisor.write_text("{}")
    monkeypatch.setattr(trade, "ADVISOR", advisor)
    monkeypatch.setenv("VALUESIGNAL_HOME", str(tmp_path))
    monkeypatch.setattr(trade.sys.stdin, "isatty", lambda: False, raising=False)
    assert trade.main(["live"]) == 1
    assert "person at the keyboard" in capsys.readouterr().err


def test_the_package_is_only_ever_asked_for_a_dry_run():
    calls = []

    class Bot:
        class page:
            goto = reload = staticmethod(lambda *a, **k: None)

        def transaction(self, *args, **kwargs):
            calls.append(kwargs)
            return False, "no"
    with pytest.raises(FidelityError):
        FidelitySession(Bot()).preview(copy.copy(ORDER), ACCOUNT)
    assert calls == [{"dry": True, "limit_price": 355.10}]
