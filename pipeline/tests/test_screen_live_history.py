import json

import screen_inputs
from cache import DiskCache
from edgar_sue import announcement_age_trading_days


PINNED = {"dates": ["2026-08-05", "2026-08-06", "2026-08-07"], "closes": [40.0, 45.0, 50.0],
          "raw_closes": [41.0, 46.0, 51.0], "volumes": [1, 2, 3], "income": {"kept": True}}
FRESH = {"dates": ["2026-08-06", "2026-08-07", "2026-12-28", "2026-12-29"],
         "closes": [90.0, 100.0, 120.0, 121.0], "volumes": [20, 30, 40, 50]}


def test_pinned_history_is_carried_forward_without_a_jump_at_the_join():
    joined = screen_inputs.join_history(PINNED, FRESH)
    assert joined["dates"] == ["2026-08-05", "2026-08-06", "2026-08-07", "2026-12-28", "2026-12-29"]
    # Half the price scale on the pinned side: a split or dividend adjustment since.
    assert joined["closes"] == [80.0, 90.0, 100.0, 120.0, 121.0]
    assert joined["volumes"] == [1, 2, 30, 40, 50]
    assert joined["income"] == {"kept": True}
    assert "raw_closes" not in joined
    assert PINNED["closes"] == [40.0, 45.0, 50.0]


def test_join_leaves_the_entry_alone_when_nothing_is_newer_or_nothing_overlaps():
    assert screen_inputs.join_history(PINNED, None) is PINNED
    assert screen_inputs.join_history(PINNED, {"dates": ["2026-08-07"], "closes": [1.0]}) is PINNED
    assert screen_inputs.join_history(PINNED, {"dates": ["2026-12-29"], "closes": [1.0]}) is PINNED


def test_a_company_missing_from_the_pinned_cache_uses_the_fresh_series():
    joined = screen_inputs.join_history(None, FRESH)
    assert joined["dates"] == FRESH["dates"] and joined["closes"] == FRESH["closes"]


def test_fresh_history_reads_an_expired_cache_entry_and_prefers_the_newest(tmp_path, monkeypatch):
    cache = DiskCache(root=str(tmp_path), enabled=True)
    cache.set("price_history", "ABC:2y", FRESH)
    path = cache.path("price_history", "ABC:2y")
    entry = json.load(open(path))
    json.dump({**entry, "fetched_at": "2020-01-01T00:00:00+00:00"}, open(path, "w"))
    monkeypatch.setattr(screen_inputs.price_archive, "load_series", lambda ticker: {
        "dates": ["2026-08-07"], "closes": [100.0], "volumes": [1]})
    assert screen_inputs.fresh_history("ABC", cache)["dates"][-1] == "2026-12-29"
    assert screen_inputs.fresh_history("OTHER", cache)["dates"] == ["2026-08-07"]


def test_a_frozen_series_is_not_current_however_new_the_price():
    assert not screen_inputs.is_current(PINNED, "2026-12-29T23:00:00+00:00")
    assert screen_inputs.is_current(FRESH, "2026-12-29T23:00:00+00:00")
    assert not screen_inputs.is_current({}, "2026-12-29")


def test_an_old_announcement_no_longer_looks_like_yesterdays():
    """The bug: one new price on a frozen series made every announcement one session old."""
    frozen = screen_inputs.with_current_price(PINNED, 121.0, "2026-12-29")
    assert announcement_age_trading_days("2026-11-05", frozen["dates"]) == 1
    sessions = [f"2026-11-{day:02d}" for day in range(1, 29)]
    fresh = {"dates": ["2026-08-07", *sessions], "closes": [100.0] * 29}
    joined = screen_inputs.join_history(PINNED, fresh)
    assert announcement_age_trading_days("2026-11-05", joined["dates"]) == 23
