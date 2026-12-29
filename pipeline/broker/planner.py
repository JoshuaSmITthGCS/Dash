"""Turn the published research file and current holdings into proposed limit orders.

Pure functions only: no network, no browser, no clock except the ``now`` passed in. Everything
here produces *proposals*. Nothing in this module can place an order.

The rules are deliberately plain, and they are not a validated strategy. The research score has
no confirmed out-of-sample record (``docs/LIMITATIONS.md``), which is why sizes are small and a
person approves each order.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from decimal import ROUND_DOWN, ROUND_HALF_UP, Decimal

# Fidelity writes share classes its own way (BRKB for BRK-B). Rather than guess a mapping and
# risk trading the wrong class, anything that is not a plain symbol is left for the person.
PLAIN_TICKER = re.compile(r"^[A-Z]{1,5}$")
SHARE_STEP = Decimal("0.001")  # Fidelity accepts fractional quantities to three decimals.
CENT = Decimal("0.01")


class PlanError(RuntimeError):
    """The inputs are not fit to plan from, so no orders are proposed at all."""


@dataclass(frozen=True)
class Order:
    side: str  # "buy" or "sell"
    ticker: str
    quantity: Decimal
    limit_price: Decimal
    reason: str

    @property
    def value(self) -> Decimal:
        return (self.quantity * self.limit_price).quantize(CENT, rounding=ROUND_HALF_UP)

    def describe(self) -> str:
        return (f"{self.side.upper()} {format_quantity(self.quantity)} {self.ticker} "
                f"limit ${self.limit_price} (about ${self.value})")


def format_quantity(quantity) -> str:
    """'5' rather than '5.000', because the preview is matched on the exact text."""
    text = format(Decimal(quantity), "f")
    return text.rstrip("0").rstrip(".") if "." in text else text


def parse_time(value) -> datetime:
    parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def check_signal(advisor, limits, now):
    """Refuse demo, undated, future-dated or stale research files."""
    if advisor.get("data_mode") != "live":
        raise PlanError(f"advisor.json is '{advisor.get('data_mode')}' data, not live")
    try:
        generated = parse_time(advisor["generated_at"])
    except (KeyError, ValueError) as error:
        raise PlanError("advisor.json has no usable generated_at time") from error
    age = now - generated
    if age < timedelta(minutes=-5):
        raise PlanError("advisor.json is dated in the future")
    if age > timedelta(hours=limits["signal"]["max_age_hours"]):
        raise PlanError(f"advisor.json is {age.total_seconds() / 3600:.0f} hours old; "
                        "pull the latest data first")


def _rows(advisor):
    rows = {row["ticker"]: row for row in advisor.get("portfolio_coverage") or []}
    rows.update({row["ticker"]: row for row in advisor.get("research") or []})
    return rows


def _action(row):
    return (row.get("recommendation") or {}).get("action")


def sell_signal(row):
    """``(action, percent)`` as the web app shows it, which is softer than the raw file.

    Mirrors ``src/lib/recommendation.js``: thin evidence only earns WATCH, and SELL becomes a
    33% TRIM unless the consensus price target is at or below the current price. Without this
    the bot would sell all of a name the app says to trim.
    """
    recommendation = row.get("recommendation") or {}
    action = recommendation.get("action")
    percent = recommendation.get("suggested_trim_pct") or 0
    structural = (row.get("analysis_v2") or {}).get("structural") or {}
    evidence = structural.get("evidence_weight_resolved")
    if (row.get("data_coverage") or 0) < 0.6 or (evidence is not None and evidence < 0.6):
        return "WATCH", 0
    if action == "SELL":
        upside = row.get("analyst_target_upside")
        return ("SELL", 100) if upside is not None and upside <= 0 else ("TRIM", 33)
    return action, percent


def _recent(history, ticker, now, days, side=None):
    """Whether the ledger holds an order for this ticker inside the window."""
    cutoff = now - timedelta(days=days)
    return any(entry["ticker"] == ticker and parse_time(entry["at"]) >= cutoff
               and (side is None or entry["side"] == side) for entry in history)


def buy_blocker(row, limits):
    """Why a published name may not be bought, or None when it may."""
    rule = limits["signal"]
    if not PLAIN_TICKER.match(row.get("ticker") or ""):
        return "share-class symbol, place it by hand"
    if row["ticker"] in rule["exclude_tickers"]:
        return "on your exclude list"
    if row.get("is_etf"):
        return "ETF"
    if (row.get("score") or 0) < rule["min_buy_score"]:
        return "score below minimum"
    if _action(row) not in rule["buy_actions"]:
        return f"model action is {_action(row)}"
    if (row.get("data_coverage") or 0) < rule["min_data_coverage"]:
        return "thin data coverage"
    if (row.get("price") or 0) < rule["min_price"]:
        return "price below minimum"
    # Foreign filers can arrive with statements in local currency against a USD market cap,
    # which inflates every cash-flow and valuation metric. TSM scored 95.6 on a 58% free cash
    # flow yield that way on 2026-12-29.
    if (row.get("free_cash_flow_yield") or 0) > rule["max_free_cash_flow_yield"]:
        return "implausible free cash flow yield, likely a currency mismatch"
    return None


def limit_price(side, quote, limits) -> Decimal:
    offset = Decimal(str(limits["pricing"]["limit_offset_pct"])) / 100
    factor = 1 + offset if side == "buy" else 1 - offset
    return (Decimal(str(quote)) * factor).quantize(CENT, rounding=ROUND_HALF_UP)


def _priced(row, side, quote_for, limits):
    """(limit price, None) or (None, reason) after checking the quote against the signal."""
    quote = quote_for(row["ticker"])
    if not quote or quote <= 0:
        return None, "no fresh quote"
    signal_price = row.get("price")
    if not signal_price or signal_price <= 0:
        return None, "no price in the research file"
    drift = abs(quote / signal_price - 1) * 100
    if drift > limits["pricing"]["max_drift_from_signal_pct"]:
        return None, f"price moved {drift:.1f}% since it was scored"
    return limit_price(side, quote, limits), None


def build_plan(advisor, holdings, cash, limits, history, quote_for, now):
    """Return ``(orders, skipped)``: proposed orders, sells first, and why others were left out.

    ``holdings`` maps ticker to shares held. ``history`` is the ledger of orders already sent.
    ``quote_for`` returns a current price, or None when there is no fresh one.
    """
    check_signal(advisor, limits, now)
    sizing, cooldown = limits["sizing"], limits["cooldown_days"]
    minimum = Decimal(str(sizing["min_order_usd"]))
    rows, orders, skipped = _rows(advisor), [], []

    for ticker, shares in sorted(holdings.items()):
        row = rows.get(ticker)
        action, percent = sell_signal(row) if row else (None, 0)
        if action not in limits["signal"]["sell_actions"]:
            continue
        recommendation = row["recommendation"]
        if action == "SELL":
            # Only the last day blocks a full exit: that covers one still waiting to fill.
            fraction, blocked = Decimal(1), _recent(history, ticker, now, 1, "sell")
        else:
            # Without this a standing TRIM would sell another slice on every run.
            fraction = Decimal(str(percent)) / 100
            blocked = _recent(history, ticker, now, cooldown)
        if blocked:
            skipped.append((ticker, f"{action}: traded recently"))
            continue
        price, problem = _priced(row, "sell", quote_for, limits)
        if problem:
            skipped.append((ticker, f"{action}: {problem}"))
            continue
        held = Decimal(str(shares))
        quantity = (held * min(fraction, Decimal(1))).quantize(SHARE_STEP, rounding=ROUND_DOWN)
        order = Order("sell", ticker, quantity, price,
                      f"{action}: {recommendation.get('summary', '')}".strip())
        if quantity <= 0 or order.value < minimum:
            skipped.append((ticker, f"{action}: too small to trade"))
        elif order.value > Decimal(str(sizing["max_sell_order_usd"])):
            skipped.append((ticker, f"{action}: ${order.value} is over the sell limit"))
        else:
            orders.append(order)

    # Sale proceeds are not counted: they are not settled, and the sell may not fill.
    available = Decimal(str(cash)) - Decimal(str(sizing["cash_reserve_usd"]))
    budget = min(Decimal(str(sizing["buy_order_usd"])), Decimal(str(sizing["max_buy_order_usd"])))
    slots = min(sizing["max_new_positions_per_run"], sizing["max_positions"] - len(holdings))
    ranked = sorted(advisor.get("research") or [], key=lambda r: -(r.get("score") or 0))
    for row in ranked:
        if slots <= 0:
            break
        ticker = row["ticker"]
        if ticker in holdings:
            continue
        problem = buy_blocker(row, limits)
        if not problem and _recent(history, ticker, now, cooldown):
            problem = "traded recently"
        if not problem and available < budget:
            skipped.append((ticker, "not enough cash after the reserve"))
            break
        if not problem:
            price, problem = _priced(row, "buy", quote_for, limits)
        if problem:
            skipped.append((ticker, problem))
            continue
        quantity = (budget / price).quantize(SHARE_STEP, rounding=ROUND_DOWN)
        order = Order("buy", ticker, quantity, price, f"score {row['score']}, {row['stance']}")
        if order.value < minimum:
            skipped.append((ticker, "too small to trade"))
            continue
        orders.append(order)
        available -= order.value
        slots -= 1
    return orders, skipped


def order_on_request(side, ticker, amount, holdings, cash, limits, quote):
    """Build the order a person asked for: dollars for a buy, percent of the holding for a sell.

    The signal rules do not apply, because the person chose the name. The size, cash and price
    rules still do. Raises ``PlanError`` with a message meant for that person.
    """
    if not PLAIN_TICKER.match(ticker):
        raise PlanError(f"{ticker} is a share-class symbol, so place it on Fidelity by hand")
    if not quote or quote <= 0:
        raise PlanError(f"no fresh price for {ticker}")
    sizing, price = limits["sizing"], limit_price(side, quote, limits)
    if side == "buy":
        if amount > sizing["max_buy_order_usd"]:
            raise PlanError(f"${amount} is over your ${sizing['max_buy_order_usd']} buy limit")
        if Decimal(str(cash)) - Decimal(str(sizing["cash_reserve_usd"])) < amount:
            raise PlanError("not enough cash after the reserve")
        quantity = (Decimal(amount) / price).quantize(SHARE_STEP, rounding=ROUND_DOWN)
    else:
        held = Decimal(str(holdings.get(ticker, 0)))
        if held <= 0:
            raise PlanError(f"you do not hold {ticker} in this Fidelity account")
        if amount > 100:
            raise PlanError("cannot sell more than 100% of a holding")
        quantity = (held * amount / 100).quantize(SHARE_STEP, rounding=ROUND_DOWN)
    order = Order(side, ticker, quantity, price, "you asked for this in the app")
    if order.value < Decimal(str(sizing["min_order_usd"])):
        raise PlanError(f"${order.value} is below the ${sizing['min_order_usd']} minimum")
    if side == "sell" and order.value > Decimal(str(sizing["max_sell_order_usd"])):
        raise PlanError(f"${order.value} is over your ${sizing['max_sell_order_usd']} sell limit")
    return order


def daily_blocker(order, history, limits, today, day_of):
    """Why this order would break a daily cap, or None. Counts every order that was sent."""
    sent = [entry for entry in history if day_of(parse_time(entry["at"])) == today]
    if len(sent) >= limits["daily"]["max_orders"]:
        return "daily order count reached"
    if order.side == "buy":
        spent = sum((Decimal(entry["value"]) for entry in sent if entry["side"] == "buy"),
                    Decimal(0))
        if spent + order.value > Decimal(str(limits["daily"]["max_buy_usd"])):
            return "daily buy limit reached"
    return None
