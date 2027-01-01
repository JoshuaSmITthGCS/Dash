"""Read a 10-K's HTML as text and compare two years of it.

Pure functions, standard library only. ``build_filing_changes.py`` fetches and publishes.

The comparison asks how much of the wording is new, not whether paragraphs line up, because
companies reorder and merge risks every year. Text is cut into overlapping runs of ``RUN``
words. A risk is new when most of its runs appear nowhere in last year's section and no old
risk had a similar heading; the reverse makes it removed. Digits are blanked first, so
updating a figure or a year is not a change.
"""

import re
from collections import Counter
from html.parser import HTMLParser

RUN = 4
NEW_SHARE = 0.6
REWRITTEN_SHARE = 0.4
SENTENCE_SHARE = 0.75
SAME_HEADING = 0.5
SAME_SUBJECT = 0.6
MIN_HEADING_WORDS = 6
MAX_HEADING_WORDS = 110
MIN_RISK_WORDS = 25
MIN_RISKS = 5
MIN_SECTION_WORDS = 800
MAX_QUOTE = 420

BLOCKS = {"p", "div", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "table", "ul", "ol",
          "hr", "br", "body"}
VOID = {"br", "hr", "img", "meta", "link", "input", "col", "area", "base", "wbr"}
SKIPPED = {"script", "style", "head", "title", "ix:header"}
STRONG_TAGS = {"b", "strong", "i", "em", "u", "h1", "h2", "h3", "h4", "h5", "h6"}
STRONG_STYLE = re.compile(r"font-weight:\s*(bold|[6-9]00)|font-style:\s*italic"
                          r"|text-decoration:\s*underline", re.I)
PLAIN_WEIGHT = re.compile(r"font-weight:\s*(normal|[1-5]00)", re.I)
HIDDEN = re.compile(r"display:\s*none", re.I)

SECTIONS = {
    "business": (r"item\s*1\s*[.:\-–—]*\s*(description\s+of\s+)?business", r"item\s*1a\b"),
    # Some large companies drop the item numbers and just title the section.
    "risks": (r"(item\s*1a\s*[.:\-–—]*\s*risk\s+factors|risk\s+factors\W*$)",
              r"(item\s*(1b|1c|2)\b|(unresolved\s+staff\s+comments|cybersecurity|properties)\W*$)"),
    "legal": (r"item\s*3\s*[.:\-–—]*\s*legal\s+proceedings", r"item\s*4\b"),
    "discussion": (r"item\s*7\s*[.:\-–—]*\s*management", r"item\s*(7a|8)\b"),
}

TOPICS = {
    "AI": r"artificial intelligence|machine learning|\b(?-i:AI)\b",
    "Tariffs and trade": r"tariff|trade (war|restriction|polic|barrier|tension)|export control",
    "Cyberattacks": r"cyber|ransomware|data breach|security (breach|incident)",
    "War and politics": r"geopolit|\bwars?\b|armed conflict|military (action|conflict)|sanctions",
    "Debt and interest rates": r"indebtedness|interest rates?|refinanc|credit agreement|covenants",
    "Suppliers": r"supply chain|suppliers?\b|raw materials?|shortages?",
    "Relying on a few customers": r"(limited|small) number of (our )?customers|customer concentration"
                                  r"|largest customers?",
    "Privacy rules": r"data protection|\bprivacy\b|\bGDPR\b",
    "Climate and weather": r"climate|extreme weather|greenhouse|wildfire|hurricane",
    "Takeovers and spin-offs": r"\bmerger\b|acquisitions?\b|spin-?off|divestiture",
    "Lawsuits": r"litigation|class actions?|lawsuits?",
    "Taxes": r"\btax(es|ation)?\b",
    "Hiring and staff": r"key (personnel|employees)|labor (shortage|union|dispute)|workforce",
}
TOPICS = {name: re.compile(pattern, re.I) for name, pattern in TOPICS.items()}


class _Blocks(HTMLParser):
    """Paragraphs as ``(text, emphasised opening)``. Emphasis is bold, italic or underline."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.blocks, self.stack, self.runs = [], [], []

    def flush(self):
        text = re.sub(r"\s+", " ", "".join(run for run, _ in self.runs)).strip()
        if text:
            opening = ""
            for run, strong in self.runs:
                if not strong and run.strip():
                    break
                opening += run
            self.blocks.append((text, re.sub(r"\s+", " ", opening).strip()))
        self.runs = []

    def handle_starttag(self, tag, attrs):
        if tag in BLOCKS:
            self.flush()
            # An open <p> ends where the next block starts, closed or not.
            if any(open_tag == "p" for open_tag, *_ in self.stack[-6:]):
                self.handle_endtag("p")
        if tag in VOID:
            return
        style = next((value or "" for name, value in attrs if name == "style"), "")
        strong, hidden = self.stack[-1][1:] if self.stack else (False, False)
        if tag in STRONG_TAGS or STRONG_STYLE.search(style):
            strong = True
        elif PLAIN_WEIGHT.search(style):
            strong = False
        self.stack.append((tag, strong, hidden or tag in SKIPPED or bool(HIDDEN.search(style))))

    def handle_startendtag(self, tag, attrs):
        if tag in BLOCKS:
            self.flush()

    def handle_endtag(self, tag):
        if tag in BLOCKS:
            self.flush()
        elif tag in ("td", "th"):
            self.runs.append((" ", True))
        for position in range(len(self.stack) - 1, -1, -1):
            if self.stack[position][0] == tag:
                del self.stack[position:]
                break

    def handle_data(self, data):
        strong, hidden = self.stack[-1][1:] if self.stack else (False, False)
        if not hidden:
            self.runs.append((data, strong))


def read_blocks(html):
    parser = _Blocks()
    parser.feed(html)
    parser.close()
    parser.flush()
    return parser.blocks


def section(blocks, name):
    """The longest stretch from an item's heading to the next item, which skips the table of
    contents and passing mentions. Empty when the filing does not have one."""
    start, end = (re.compile(rf"\W*(part\s+i+\W+)?{pattern}", re.I) for pattern in SECTIONS[name])
    seen = Counter(text for text, _ in blocks)
    best = []
    opened = None
    for position, (text, _) in enumerate(blocks):
        if len(text) >= 200:
            continue
        # "Item 1A." and "Risk Factors" often sit in separate table cells.
        title = text
        if len(text) < 15 and position + 1 < len(blocks):
            title = f"{text} {blocks[position + 1][0][:150]}"
        if opened is not None and end.match(title):
            if position - opened > len(best):
                best = blocks[opened:position]
            opened = None
        # A title repeated down the section is a page header, not a second start.
        if start.match(title) and (opened is None or seen[text] < 5):
            opened = position + 1
    seen = Counter(text for text, _ in best)
    # Lines repeated on many pages and bare page numbers are furniture.
    return [(text, opening) for text, opening in best
            if not re.fullmatch(r"[\W\d]*|table of contents", text, re.I)
            and not (seen[text] > 2 and len(text) < 120)]


def words(text):
    return re.findall(r"[a-z#]+(?:['’][a-z]+)?", re.sub(r"\d[\d,.]*", "#", text.lower()))


def runs(text):
    tokens = words(text)
    return {tuple(tokens[index:index + RUN]) for index in range(len(tokens) - RUN + 1)}


def new_share(text, known):
    found = runs(text)
    return len(found - known) / len(found) if found else 0.0


# "Risks Related to Our Common Stock" names a group of risks when another heading follows it.
GROUP = re.compile(r"(?:other |general )?risks? (?:factors )?(?:related|relating|associated|pertaining)\b.*[^.?!]$",
                   re.I)


def split_risks(blocks):
    """``[{heading, body}]``. A risk starts at an emphasised sentence, alone or opening its
    paragraph. Short emphasised lines are group titles and belong to no risk."""
    risks = []
    pending = None
    for text, opening in blocks:
        count = len(words(opening))
        whole = opening == text
        # A line that opens in lower case is the rest of a sentence, not a new heading.
        if re.match(r"[a-z]+\b(?![A-Z])", opening) and not (pending and whole):
            count = 0
        if MIN_HEADING_WORDS <= count <= MAX_HEADING_WORDS and (whole or opening.endswith((".", ":", "?"))):
            # A heading broken across two lines carries on until a body paragraph arrives.
            if pending and whole and not pending["heading"].endswith((".", "?")):
                group = GROUP.match(pending["heading"]) and text[:1].isupper()
                pending["heading"] = text if group else f"{pending['heading']} {text}"
                continue
            pending = {"heading": opening, "body": [] if whole else [text[len(opening):].strip()]}
            risks.append(pending)
        elif whole and opening and not opening[0].islower():
            continue
        elif risks:
            risks[-1]["body"].append(text)
            pending = None
    return [{"heading": risk["heading"], "body": " ".join(risk["body"])} for risk in risks
            if len(words(" ".join(risk["body"]))) >= MIN_RISK_WORDS]


SMALL = set("a an and are as at be by can could for from has have if in is it its may might not of "
            "on or our that the their these this those to us we which will with would".split())


def _similar(left, right):
    left, right = (set(words(text)) - SMALL for text in (left, right))
    return len(left & right) / len(left | right) if left | right else 0.0


# Words nearly every risk heading uses, which say nothing about its subject.
STOCK = {word[:6] for word in """risk risks related relating adverse adversely affect affected effect impact harm
    business results result operations operating financial condition conditions material materially significant
    significantly future company subject including such other more than also do does been any all not no been
    increase increased failure fail unable ability change changes changing could certain various""".split()}


def _subject(heading):
    return {word[:6] for word in set(words(heading)) - SMALL} - STOCK


def match_reworded(added, removed):
    """``{position in added: position in removed}`` for risks whose headings share most of their
    subject words: the company reworded them. Each is used once, closest pairs first."""
    pairs = []
    for left, risk in enumerate(added):
        for right, other in enumerate(removed):
            one, two = _subject(risk["heading"]), _subject(other["heading"])
            shared = len(one & two)
            if shared >= 3 and shared / min(len(one), len(two)) >= SAME_SUBJECT:
                pairs.append((-shared / min(len(one), len(two)), -shared, left, right))
    matched = {}
    for *_, left, right in sorted(pairs):
        if left not in matched and right not in matched.values():
            matched[left] = right
    return matched


def sentences(text):
    return [part.strip() for part in re.split(r"(?<=[.?!])\s+(?=[A-Z“\"])", text) if part.strip()]


def quote(text):
    if len(text) <= MAX_QUOTE:
        return text
    return text[:MAX_QUOTE].rsplit(" ", 1)[0].rstrip(",;:") + "…"


def topics(text):
    return [name for name, pattern in TOPICS.items() if pattern.search(text)]


def new_passages(new_text, known, limit=3):
    """Sentences whose wording was nowhere in last year's section, longest first."""
    fresh = [part for part in sentences(new_text)
             if len(words(part)) >= 10 and new_share(part, known) >= SENTENCE_SHARE]
    keep = sorted(sorted(fresh, key=len, reverse=True)[:limit], key=fresh.index)
    return [quote(part) for part in keep]


def compare_risks(new_blocks, old_blocks):
    """New, removed and rewritten risks, or None when either year has no readable headings."""
    new, old = split_risks(new_blocks), split_risks(old_blocks)
    if min(len(new), len(old)) < MIN_RISKS:
        return None
    known_old = runs(" ".join(text for text, _ in old_blocks))
    known_new = runs(" ".join(text for text, _ in new_blocks))

    def full(risk):
        return f"{risk['heading']} {risk['body']}"

    def kept_heading(risk, others):
        return any(_similar(risk["heading"], other["heading"]) >= SAME_HEADING for other in others)

    added, rewritten = [], []

    def rewrite(risk):
        passages = new_passages(risk["body"], known_old, 2)
        if passages:
            rewritten.append({"heading": quote(risk["heading"]),
                              "share_new": round(new_share(full(risk), known_old), 2), "text": passages})

    for risk in new:
        share = new_share(full(risk), known_old)
        if share >= NEW_SHARE and not kept_heading(risk, old):
            added.append(risk)
        elif share >= REWRITTEN_SHARE:
            rewrite(risk)
    removed = [risk for risk in old
               if new_share(full(risk), known_new) >= NEW_SHARE and not kept_heading(risk, new)]
    matched = match_reworded(added, removed)
    for position in matched:
        rewrite(added[position])
    added = [{"heading": quote(risk["heading"]), "text": quote(risk["body"]),
              "topics": topics(risk["heading"])[:3]}
             for position, risk in enumerate(added) if position not in matched]
    removed = [{"heading": quote(risk["heading"])} for position, risk in enumerate(removed)
               if position not in matched.values()]
    rewritten.sort(key=lambda risk: -risk["share_new"])
    return {"count": len(new), "count_before": len(old), "new": added, "removed": removed,
            "rewritten": rewritten}


def compare(new_html, old_html):
    """Everything published about one company's two filings. ``sections`` holds the share of
    each section's wording that was not there a year ago."""
    new_blocks, old_blocks = read_blocks(new_html), read_blocks(old_html)
    sections, passages, risks = {}, {}, None
    for name in SECTIONS:
        new, old = section(new_blocks, name), section(old_blocks, name)
        new_text, old_text = (" ".join(text for text, _ in blocks) for blocks in (new, old))
        minimum = MIN_SECTION_WORDS if name in ("risks", "discussion", "business") else 40
        if min(len(words(new_text)), len(words(old_text))) < minimum:
            continue
        known = runs(old_text)
        sections[name] = {"share_new": round(new_share(new_text, known), 3),
                          "words": len(words(new_text)), "words_before": len(words(old_text))}
        if name in ("business", "legal"):
            passages[name] = new_passages(new_text, known)
        if name == "risks":
            risks = compare_risks(new, old)
    return {"sections": sections, "passages": passages, "risks": risks}
