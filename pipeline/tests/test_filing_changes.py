"""The two filings below are invented. They follow the shapes 10-K HTML comes in: a table of
contents that repeats every item title, page furniture, emphasised risk headings on their own
line or opening a paragraph, and hidden inline-XBRL data."""

import build_filing_changes as build
import filing_text

SUBJECTS = ["harbor pilots", "copper wiring", "seasonal orchards", "satellite ground stations",
            "refrigerated trucks", "municipal permits", "ceramic coatings"]


def body(subject, extra=""):
    return (f"We depend on {subject} in most of the regions where we operate, and any loss of "
            f"{subject} could interrupt deliveries for several weeks. Past interruptions of "
            f"{subject} raised our costs in 2024 by 12.5% and delayed two openings. {extra}")


def risk(subject, extra="", run_in=False):
    heading = f"Losing access to {subject} could interrupt our business and raise costs."
    if run_in:
        return f'<p><b><i>{heading}</i></b> {body(subject, extra)}</p>'
    return (f'<div><span style="font-weight:700">{heading}</span></div>'
            f'<div><span style="font-weight:400">{body(subject, extra)}</span></div>')


FILLER = "<div>" + " ".join(f"Plain statement number{chr(97 + i % 26)} about ordinary operations "
                            f"in region {chr(97 + i // 26)}{chr(97 + i % 26)}." for i in range(120)) + "</div>"


def filing(risks):
    return f"""<html><head><title>Item 1A. Risk Factors</title></head><body>
    <div style="display:none">Item 1A. Risk Factors hidden data</div>
    <table><tr><td>Item 1A.</td><td>Risk Factors</td><td>12</td></tr>
    <tr><td>Item 1B.</td><td>Unresolved Staff Comments</td><td>30</td></tr></table>
    <div><b>Item 1A.&#160;Risk Factors</b></div><div><b>Risks About Operations</b></div>{FILLER}
    {''.join(f'{item}<div>Table of Contents</div><div>{number}</div>' for number, item in enumerate(risks))}
    <div><b>Item 1B. Unresolved Staff Comments</b></div><div>None.</div>
    <div>Item 3. Legal Proceedings</div><div>{body('court calendars')} {body('mediation rooms')}</div>
    <div>Item 4. Mine Safety Disclosures</div></body></html>"""


DROPPED = ('<div><b>Stadium closures would leave our ticketing division without income.</b></div><div>Our '
           'ticketing division sells only through eleven venues, whose owners may cancel on thirty '
           'days of notice without paying us any compensation for bookings already made.</div>')
OLD = filing([*[risk(subject) for subject in SUBJECTS], DROPPED])


def test_finds_new_removed_and_rewritten_risks():
    rewrite = ("Beginning this spring a regulator opened an inquiry into how we choose vendors, and "
               "the outcome might force us to rebid every contract we hold in four states. "
               "Competitors with deeper pockets have already signed exclusive agreements covering "
               "much of the remaining supply near our largest plants.")
    invented = ('<div><span style="font-weight:700">Our growing use of artificial intelligence may '
                'expose customers to mistakes.</span></div><div>Automated tools now answer support '
                'questions and draft invoices, and errors they make can reach people before anyone '
                'on staff notices or corrects them properly.</div>')
    new = filing([risk(SUBJECTS[1], rewrite), risk(SUBJECTS[0]).replace("2024", "2025").replace("12.5", "9.1"),
                  *[risk(subject) for subject in SUBJECTS[2:]], invented])
    result = filing_text.compare(new, OLD)
    risks = result["risks"]
    assert [item["heading"] for item in risks["new"]] == [
        "Our growing use of artificial intelligence may expose customers to mistakes."]
    assert risks["new"][0]["topics"] == ["AI"]
    assert [item["heading"] for item in risks["removed"]] == [
        "Stadium closures would leave our ticketing division without income."]
    assert [SUBJECTS[1] in item["heading"] for item in risks["rewritten"]] == [True]
    assert "regulator opened an inquiry" in risks["rewritten"][0]["text"][0]
    assert (risks["count"], risks["count_before"]) == (8, 8)
    assert 0 < result["sections"]["risks"]["share_new"] < 0.3
    assert result["sections"]["legal"]["share_new"] == 0


def test_new_figures_and_a_new_order_are_not_changes():
    new = filing([risk(subject, run_in=True).replace("2024", "2025").replace("12.5%", "1,204%")
                  for subject in reversed(SUBJECTS)] + [DROPPED])
    result = filing_text.compare(new, OLD)
    assert result["risks"]["new"] == result["risks"]["removed"] == result["risks"]["rewritten"] == []
    assert result["sections"]["risks"]["share_new"] < 0.05


def test_risks_without_headings_are_reported_as_unreadable_not_unchanged():
    plain = filing([f"<div>{body(subject)}</div>" for subject in SUBJECTS])
    result = filing_text.compare(plain, OLD)
    assert result["risks"] is None and result["sections"]["risks"]
    assert build.summary(result)["status"] == "partial"
    assert filing_text.compare("<p>See our annual report.</p>", OLD)["sections"] == {}


class FakeSec:
    available = True

    def __init__(self, pages):
        self.pages, self.read = pages, []

    def recent_forms(self, ticker, forms, limit=2):
        if ticker == "FOR":
            return [{"form": "20-F"}] if "20-F" in forms else []
        return [{"cik": "0000000001", "accession": name, "document": "a.htm", "filed": "2026-02-01",
                 "period": "2025-12-31"} for name in self.pages][:limit]

    def filing_document(self, cik, accession, document):
        self.read.append(accession)
        return self.pages[accession]


def test_reads_each_filing_once_and_says_why_a_company_is_missing(monkeypatch):
    saved = {}
    monkeypatch.setattr(build, "companies_by_score", lambda: ["DOM", "FOR"])
    monkeypatch.setattr(build, "load_json", lambda name: saved.get(name))
    monkeypatch.setattr(build, "save_json", saved.__setitem__)
    sec = FakeSec({"0-2": filing([risk(subject) for subject in SUBJECTS[1:]]), "0-1": OLD})
    first = build.run(sec=sec)
    assert first["companies"]["FOR"]["status"] == "foreign"
    assert first["companies"]["DOM"]["status"] == "compared" and first["waiting"] == 0
    assert saved["filings/DOM.json"]["filing"]["url"] == "https://www.sec.gov/Archives/edgar/data/1/02/a.htm"
    build.run(sec=sec)
    assert sec.read == ["0-2", "0-1"]


def test_companies_never_compared_go_first():
    index = {"A": {"method": build.METHOD, "checked": "2026-02-02"},
             "B": {"method": build.METHOD, "checked": "2026-01-01"}, "C": {"method": 0, "checked": "2026-01-01"}}
    assert build.queue(["A", "B", "C", "D"], index) == ["C", "D", "B", "A"]


def test_reads_a_section_titled_in_table_cells_with_a_header_on_every_page():
    items = [f"<p>Risk Factors<p>{risk(subject)}" for subject in SUBJECTS]
    page = filing(items).replace("<div><b>Item 1A.&#160;Risk Factors</b></div>",
                                 "<table><tr><td><div>Item 1A.</div></td><td><div>Risk Factors</div></td></tr></table>")
    blocks = filing_text.section(filing_text.read_blocks(page), "risks")
    assert len(filing_text.split_risks(blocks)) == len(SUBJECTS)
    assert not any(text == "Risk Factors" for text, _ in blocks)


def test_a_group_title_is_not_glued_to_the_risk_below_it():
    blocks = [("Risks Related to Our Common Stock",) * 2, ("Our share price may swing widely after earnings.",) * 2,
              (body("trading venues"), ""), ("Our growth depends on leases we may not be able",) * 2,
              ("to renew when they expire next year.",) * 2, (body("leases"), "")]
    assert [item["heading"] for item in filing_text.split_risks(blocks)] == [
        "Our share price may swing widely after earnings.",
        "Our growth depends on leases we may not be able to renew when they expire next year."]


def test_a_line_opening_in_lower_case_is_not_a_heading():
    blocks = [("Our share price may swing widely after earnings.",) * 2, (body("trading venues"), ""),
              ("products and services, or lead to claims for damages.",) * 2, (body("claims"), "")]
    risks = filing_text.split_risks(blocks)
    assert [item["heading"] for item in risks] == ["Our share price may swing widely after earnings."]
    assert "lead to claims" in risks[0]["body"]


def test_a_reworded_risk_is_rewritten_not_new_and_removed():
    def heading(text, body_text):
        return f'<div><b>{text}</b></div><div>{body_text}</div>'
    before = heading("Labor disputes and union activities may adversely affect our business.",
                     "Many warehouse crews belong to unions, and strikes have closed several sites for days at a "
                     "time. Talks over the next contract start in spring and could fail without warning.")
    after = heading("Work stoppages caused by union activities or labor shortages could disrupt plants.",
                    "Organized employees staff most of our larger factories today. A walkout during peak season would leave "
                    "orders unfilled, and replacement hiring takes months under current agreements nationwide.")
    common = [risk(subject) for subject in SUBJECTS]
    risks = filing_text.compare(filing([*common, after]), filing([*common, before]))["risks"]
    assert (risks["new"], risks["removed"]) == ([], [])
    assert ["union activities" in item["heading"] for item in risks["rewritten"]] == [True]
