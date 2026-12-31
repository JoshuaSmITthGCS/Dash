import build_strategy_lab_early as early


def path(*moves, start=100):
    closes = [start]
    for move in moves:
        closes.append(closes[-1] * (1 + move))
    return closes


WAVE = path(.05, -.03, .08, .01, -.06, .04, .02, -.01, .07, .03)
OTHER = path(-.05, .06, .01, -.02, .09, -.08, .03, .05, -.04, .02)


def test_a_renamed_company_is_found_by_its_prices():
    # Half the price level, as a later split leaves it, and a new ticker.
    assert early.match({"META": [value / 2 for value in WAVE]}, {"FB": WAVE, "XYZ": OTHER}) == {"META": "FB"}


def test_a_ticker_handed_to_another_company_is_not_joined():
    assert early.match({"S": WAVE}, {"S": OTHER}) == {}


def test_a_short_overlap_is_not_enough_to_call_two_histories_the_same():
    assert early.match({"NEW": [None] * 5 + WAVE[5:]}, {"NEW": WAVE}) == {}


def test_only_the_most_traded_are_ranked_and_only_while_this_file_is_in_charge():
    months = [("2005-04-29", "2005-05-02"), ("2005-05-31", "2005-06-01"), ("2016-11-30", "2016-12-01")]
    rows = {name: [{"dollars": size} for _ in months] for name, size in (("BIG", 9), ("SMALL", 1))}
    early.rank(rows, months)
    assert [row.get("traded") for row in rows["BIG"]] == [None, 1, None]
    assert [row.get("traded") for row in rows["SMALL"]] == [None, 2, None]


def test_a_filing_rule_waits_until_most_companies_can_be_read():
    months, tickers = [None] * 4, {name: {"traded": [0, [1, 1, 1, 1]]} for name in "ABCD"}
    filed = {"A": {"ey": [0, [1, 1, 1, 1]]}, "B": {"ey": [2, [1, 1]]}, "C": {"ey": [2, [1, 1]]}, "D": {"ey": [3, [1]]}}
    assert early.facts_from(filed, tickers, months, 3)["ey"] == 2


def test_read_prices_skips_rows_it_cannot_read(tmp_path):
    source = tmp_path / "a.us.txt"
    source.write_text("Date,Open,High,Low,Close,Volume,OpenInt\n2005-02-25,1,1,1,10,5,0\nbroken\n2005-02-28,1,1,1,0,5,0\n2005-03-01,1,1,1,11,6,0\n")
    assert early.read_prices(str(source)) == (["2005-02-25", "2005-03-01"], [10.0, 11.0], [5.0, 6.0])
