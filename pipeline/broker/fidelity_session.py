"""The only module that touches Fidelity, through the unofficial ``fidelity-api`` package.

Three choices keep the risk down:

* You sign in yourself, in the visible browser window. This code never asks for, sees or stores
  a username, password or one-time code, and saves no cookies.
* The package's own ``transaction`` is only ever called with ``dry=True``, which stops at
  Fidelity's preview screen. The one real click lives in ``submit``, below.
* The preview text is checked against the order, including the limit price, which the package
  does not check. Anything unexpected means no order.
"""

from __future__ import annotations

import contextlib
import re
import tempfile
from decimal import Decimal, InvalidOperation
from importlib import metadata

from broker.planner import format_quantity

SUPPORTED_VERSION = "0.0.17"
SIGN_IN_URL = "https://digital.fidelity.com/prgw/digital/signin/retail"
TICKET_URL = "https://digital.fidelity.com/ftgw/digital/trade-equity/index/orderEntry"
SIGNED_IN = re.compile(r"/ftgw/digital/portfolio")

PLACED, UNKNOWN = "placed", "unknown"


class FidelityError(RuntimeError):
    """Fidelity did not behave as expected. No order was sent when this is raised."""


def preview_problems(text, order, account):
    """Every way the preview differs from the order. Empty means it matches."""
    flat = re.sub(r"\s+", " ", text or "")
    quantity = re.escape(format_quantity(order.quantity))
    price = re.escape(f"{order.limit_price:,.2f}")
    expected = {
        "account": re.escape(account),
        "symbol": rf"Symbol\s*:?\s*{re.escape(order.ticker)}(?![A-Z])",
        "action": rf"Action\s*:?\s*{order.side.title()}(?!\s*to\b)",
        "quantity": rf"Quantity\s*:?\s*{quantity}(?![\d,]|\.\d)",
        "limit order": r"Limit",
        "limit price": rf"\$\s*{price}(?!\d)",
    }
    return [name for name, pattern in expected.items() if not re.search(pattern, flat)]


def split_positions(stocks):
    """``(holdings, cash)`` from the package's list of position rows.

    Core cash positions carry a ``**`` suffix (SPAXX**). The package strips the minus sign from
    pending activity, so a pending amount is always treated as money already spent.
    """
    holdings, cash = {}, Decimal(0)
    for row in stocks:
        ticker = str(row.get("ticker") or "").strip().upper()
        try:
            value = Decimal(str(row.get("value")))
            quantity = Decimal(str(row.get("quantity")))
        except InvalidOperation as error:
            raise FidelityError(f"could not read the {ticker or 'unnamed'} position") from error
        if "PENDING" in ticker:
            cash -= abs(value)
        elif ticker.endswith("**"):
            cash += value
        elif ticker and quantity > 0:
            holdings[ticker] = holdings.get(ticker, Decimal(0)) + quantity
    return holdings, cash


class FidelitySession:
    def __init__(self, bot=None):
        self._bot = bot or self._start()

    @staticmethod
    def _start():
        try:
            version = metadata.version("fidelity-api")
        except metadata.PackageNotFoundError as error:
            raise FidelityError(
                "fidelity-api is not installed; see docs/FIDELITY-TRADING.md") from error
        if version != SUPPORTED_VERSION:
            raise FidelityError(f"fidelity-api {version} is installed, but only "
                                f"{SUPPORTED_VERSION} has been reviewed")
        from fidelity import fidelity
        return fidelity.FidelityAutomation(headless=False, save_state=False)

    def sign_in(self, timeout_minutes=5):
        page = self._bot.page
        page.goto(SIGN_IN_URL)
        print("Sign in to Fidelity in the browser window. This program does not see your "
              "password.")
        page.wait_for_url(SIGNED_IN, timeout=timeout_minutes * 60 * 1000)

    def signed_out(self):
        """Fidelity signs an idle session out and sends the page back to its sign-in screen."""
        return "signin" in self._bot.page.url or "login" in self._bot.page.url

    def accounts(self):
        """Account number to position rows. Accounts with no positions are not listed."""
        # The package saves the positions CSV into the working directory, so run it somewhere
        # disposable instead of inside the repository.
        with tempfile.TemporaryDirectory() as scratch, contextlib.chdir(scratch):
            info = self._bot.getAccountInfo()
        if not info:
            raise FidelityError("could not read your positions from Fidelity")
        return {number: details["stocks"] for number, details in info.items()}

    def preview(self, order, account):
        """Fill in the ticket, stop at the preview, and return its text once it matches."""
        page = self._bot.page
        try:
            page.goto(TICKET_URL)
            page.reload()  # The package needs a fresh page whenever the symbol changes.
        except Exception as error:  # noqa: BLE001 - Playwright raises many types here
            raise FidelityError(f"the trade page did not load: {error}") from error
        quantity = (int(order.quantity) if order.quantity == order.quantity.to_integral_value()
                    else float(order.quantity))
        ok, message = self._bot.transaction(
            order.ticker, quantity, order.side, account, dry=True,
            limit_price=float(order.limit_price))
        if not ok:
            raise FidelityError(f"Fidelity did not accept the ticket: {message}")
        text = self._preview_text()
        problems = preview_problems(text, order, account)
        if problems:
            raise FidelityError("the preview does not match the order: " + ", ".join(problems)
                                + f"\nFidelity showed:\n{text}\n")
        return text

    def _preview_text(self):
        try:
            return self._bot.page.locator("preview").first.inner_text(timeout=5000)
        except Exception as error:  # noqa: BLE001 - Playwright raises many types here
            raise FidelityError(f"could not read the preview: {error}") from error

    def submit(self, approved_text):
        """Click Place order once, for the exact preview that was approved.

        Returns PLACED, or UNKNOWN when the click happened but no confirmation was seen. An
        UNKNOWN order may be live, so the caller must stop and never retry it.
        """
        if self._preview_text() != approved_text:
            raise FidelityError("the preview changed after you approved it")
        button = self._bot.page.get_by_role("button", name="Place order", exact=False).first
        if not button.is_visible():
            raise FidelityError("the Place order button is gone")
        try:
            button.click()
            self._bot.page.get_by_text("Order received", exact=True).wait_for(
                timeout=30000, state="visible")
            return PLACED
        except Exception:  # noqa: BLE001 - after the click, any failure means "unknown"
            return UNKNOWN

    def close(self):
        self._bot.close_browser()
