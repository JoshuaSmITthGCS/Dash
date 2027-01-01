"""What each company changed in its latest annual report (10-K) against the one before.

    python pipeline/build_filing_changes.py [--minutes 45] [--tickers AAPL,MSFT]

Writes ``public/data/filings/TICKER.json`` for each company compared and
``public/data/filing-changes.json``, the small index Discover lists. ``filing_text.py`` does
the comparing. Nothing here scores a company.

One comparison reads two filings of several megabytes, so a run stops after ``--minutes`` and
the next one carries on: best-scored companies without a comparison first, then a check for
newer filings, longest unchecked first. A company is read again only when it files a new 10-K
or ``METHOD`` changes. Companies with no pair of readable 10-Ks (foreign filers, new listings)
are listed with the reason instead of being left out silently.
"""

import argparse
import os
import time
from collections import Counter
from concurrent.futures import FIRST_COMPLETED, ProcessPoolExecutor, wait
from datetime import datetime, timezone

import filing_text
import track_record_store
from common import LOG, load_json, save_json
from sec_edgar import SecEdgarClient

INDEX = "filing-changes.json"
METHOD = 2
WORKERS = 3


def companies_by_score():
    rows = track_record_store.stock_rows(load_json("report.json") or {})
    return sorted(rows, key=lambda ticker: -(rows[ticker].get("score") or 0))


def queue(tickers, index):
    """Never compared first, in score order, then whoever was checked longest ago."""
    waiting = [ticker for ticker in tickers if (index.get(ticker) or {}).get("method") != METHOD]
    done = [ticker for ticker in tickers if ticker not in set(waiting)]
    return waiting + sorted(done, key=lambda ticker: index[ticker]["checked"])


def filing_url(filing):
    return (f"https://www.sec.gov/Archives/edgar/data/{int(filing['cik'])}/"
            f"{filing['accession'].replace('-', '')}/{filing['document']}")


def describe(filing):
    return {"filed": filing["filed"], "period": filing["period"], "url": filing_url(filing)}


def summary(result):
    """One index row from a comparison. ``share_new`` is for the risk section."""
    risks = result["risks"]
    return {"status": "compared" if risks else "partial",
            "share_new": (result["sections"].get("risks") or {}).get("share_new"),
            **({"new": len(risks["new"]), "removed": len(risks["removed"]),
                "rewritten": len(risks["rewritten"]),
                "first": risks["new"][0]["heading"] if risks["new"] else None,
                "topics": sorted({topic for risk in risks["new"] for topic in risk["topics"]})}
               if risks else {})}


def look_up(sec, ticker):
    """``(newest, previous)`` 10-Ks, or the reason there is no pair."""
    filings = [row for row in sec.recent_forms(ticker, ("10-K",), limit=2) if row["document"]]
    if len(filings) == 2:
        return filings, None
    if filings:
        return None, "first-report"
    return None, "foreign" if sec.recent_forms(ticker, ("20-F", "40-F"), limit=1) else "not-found"


def run(minutes=45, only=None, sec=None):
    sec = sec or SecEdgarClient()
    universe = companies_by_score()
    if not sec.available or not universe:
        LOG.warn("Filing changes skipped: SEC_USER_AGENT is not set or no companies are published")
        return None
    index = {ticker: row for ticker, row in
             ((load_json(INDEX) or {}).get("companies") or {}).items() if ticker in universe}
    deadline = time.monotonic() + minutes * 60
    today = datetime.now(timezone.utc).date().isoformat()
    failures, compared, jobs = [], 0, {}

    def finish(done):
        nonlocal compared
        for job in done:
            ticker, filings = jobs.pop(job)
            try:
                result = job.result()
            except Exception as exc:  # noqa: BLE001 - one odd filing must not end the run
                failures.append(f"{ticker}: {type(exc).__name__}")
                continue
            newest, previous = filings
            row = {**describe(newest), "accession": newest["accession"], "checked": today,
                   "method": METHOD}
            if result["sections"]:
                index[ticker] = {**row, **summary(result)}
                save_json(f"filings/{ticker}.json", {
                    "schema_version": 1, "generated_at": datetime.now(timezone.utc).isoformat(),
                    "ticker": ticker, "filing": describe(newest), "previous": describe(previous),
                    **result})
            else:
                index[ticker] = {**row, "status": "unreadable"}
            compared += 1

    with ProcessPoolExecutor(WORKERS) as pool:
        for ticker in only or queue(universe, index):
            if time.monotonic() > deadline:
                break
            try:
                filings, reason = look_up(sec, ticker)
                known = index.get(ticker) or {}
                if reason:
                    index[ticker] = {"status": reason, "checked": today, "method": METHOD}
                elif (known.get("accession"), known.get("method")) == (filings[0]["accession"], METHOD) and not only:
                    known["checked"] = today
                else:
                    pages = [sec.filing_document(row["cik"], row["accession"], row["document"])
                             for row in filings]
                    jobs[pool.submit(filing_text.compare, *pages)] = ticker, filings
            except Exception as exc:  # noqa: BLE001 - retried next run
                failures.append(f"{ticker}: {type(exc).__name__}")
            if len(jobs) >= WORKERS * 2:
                finish(wait(jobs, return_when=FIRST_COMPLETED).done)
        finish(wait(jobs).done)

    payload = {"schema_version": 1, "generated_at": datetime.now(timezone.utc).isoformat(),
               "covered": len(universe), "waiting": len(set(universe) - set(index)),
               "companies": dict(sorted(index.items()))}
    save_json(INDEX, payload)
    LOG.info(f"Filing changes: {compared} compared, {payload['waiting']} still waiting, "
             f"{len(failures)} failed {failures[:10]}; "
             f"{dict(Counter(row['status'] for row in index.values()))}")
    return payload


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--minutes", type=float, default=45)
    parser.add_argument("--tickers", help="comma-separated; compares these and nothing else")
    options = parser.parse_args()
    run(options.minutes, options.tickers.upper().split(",") if options.tickers else None)
