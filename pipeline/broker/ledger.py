"""Local record of orders sent, kept outside the repository because the repository is public."""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path

from broker.planner import format_quantity


def home() -> Path:
    return Path(os.environ.get("VALUESIGNAL_HOME") or Path.home() / ".valuesignal")


class Ledger:
    """Append-only JSONL. Each order has a unique id; its latest line is its current state."""

    def __init__(self, root=None):
        self.root = Path(root) if root else home()
        self.path = self.root / "orders.jsonl"
        self.stop_file = self.root / "STOP"

    def stopped(self) -> bool:
        return self.stop_file.exists()

    def orders(self):
        if not self.path.exists():
            return []
        latest = {}
        # A line that cannot be read raises: guessing at the history would loosen the caps.
        for line in self.path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                entry = json.loads(line)
                latest[entry["id"]] = {**latest.get(entry["id"], {}), **entry}
        return list(latest.values())

    def unresolved(self):
        return [entry for entry in self.orders() if entry["status"] in ("submitting", "unknown")]

    def _append(self, entry):
        self.root.mkdir(parents=True, exist_ok=True, mode=0o700)
        descriptor = os.open(self.path, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
        with os.fdopen(descriptor, "a", encoding="utf-8") as handle:
            handle.write(json.dumps(entry) + "\n")
            handle.flush()
            os.fsync(handle.fileno())

    def begin(self, order, now=None) -> str:
        """Record the order *before* the click, so a crash mid-click still leaves a trace."""
        now = now or datetime.now(timezone.utc)
        identifier = f"{now.strftime('%Y%m%dT%H%M%S%f')}-{order.ticker}"
        self._append({"id": identifier, "at": now.isoformat(), "side": order.side,
                      "ticker": order.ticker, "quantity": format_quantity(order.quantity),
                      "limit_price": str(order.limit_price), "value": str(order.value),
                      "status": "submitting"})
        return identifier

    def finish(self, identifier, status):
        self._append({"id": identifier, "status": status})
