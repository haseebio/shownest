"""Deterministic extraction for the fallback qualification engine.

Reads buyer turns only (AI questions contain keywords that would pollute
extraction). Later explicit values override earlier ones, so corrections
("actually, rent not buy", "make it 120k") win. Everything here is plain,
testable rules — the demo path without API keys must still be genuinely
good, and it must never invent a listing, price, or fact.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from .models import Contact, ConversationMessage

# Canonical Dubai area -> aliases buyers actually type. Longest alias wins.
AREAS: list[tuple[str, list[str]]] = [
    ("Dubai Marina", ["dubai marina", "marina"]),
    ("Downtown Dubai", ["downtown dubai", "downtown"]),
    ("Business Bay", ["business bay"]),
    ("Jumeirah Lake Towers", ["jumeirah lake towers", "jlt"]),
    ("Jumeirah Beach Residence", ["jumeirah beach residence", "jbr"]),
    ("Palm Jumeirah", ["palm jumeirah", "the palm", "palm"]),
    ("Arabian Ranches", ["arabian ranches"]),
    ("Dubai Hills Estate", ["dubai hills estate", "dubai hills"]),
    ("Jumeirah Village Circle", ["jumeirah village circle", "jvc"]),
    ("Jumeirah Village Triangle", ["jumeirah village triangle", "jvt"]),
    ("Al Barsha", ["al barsha", "barsha"]),
    ("Barsha Heights", ["barsha heights", "tecom"]),
    ("Deira", ["deira"]),
    ("Bur Dubai", ["bur dubai"]),
    ("International City", ["international city"]),
    ("Dubai Silicon Oasis", ["dubai silicon oasis", "silicon oasis", "dso"]),
    ("Motor City", ["motor city"]),
    ("Dubai Sports City", ["dubai sports city", "sports city"]),
    ("DAMAC Hills", ["damac hills"]),
    ("Town Square", ["town square"]),
    ("Mudon", ["mudon"]),
    ("Remraam", ["remraam"]),
    ("Discovery Gardens", ["discovery gardens"]),
    ("The Greens", ["the greens", "greens"]),
    ("The Springs", ["the springs", "springs"]),
    ("Emirates Hills", ["emirates hills"]),
    ("Jumeirah Islands", ["jumeirah islands"]),
    ("Bluewaters Island", ["bluewaters island", "bluewaters"]),
    ("City Walk", ["city walk"]),
    ("DIFC", ["difc"]),
    ("Al Jaddaf", ["al jaddaf", "jaddaf"]),
    ("Dubai Creek Harbour", ["dubai creek harbour", "creek harbour"]),
    ("Mohammed Bin Rashid City", ["mohammed bin rashid city", "mbr city"]),
    ("Meydan", ["meydan"]),
    ("Arjan", ["arjan"]),
    ("Sobha Hartland", ["sobha hartland", "hartland"]),
    ("Dubai South", ["dubai south"]),
    ("Jebel Ali", ["jebel ali"]),
    ("Dubai Festival City", ["dubai festival city", "festival city"]),
    ("Mirdif", ["mirdif"]),
    ("Al Warqaa", ["al warqaa", "warqaa"]),
    ("Al Satwa", ["al satwa", "satwa"]),
    ("Al Karama", ["al karama", "karama"]),
    ("Oud Metha", ["oud metha"]),
    ("Zaabeel", ["zaabeel", "zabeel"]),
    ("Umm Suqeim", ["umm suqeim"]),
    ("Al Sufouh", ["al sufouh", "sufouh"]),
    ("Dubai Media City", ["dubai media city", "media city"]),
    ("Dubai Internet City", ["dubai internet city", "internet city"]),
    ("Dubai Production City", ["dubai production city", "production city", "impz"]),
    ("Dubai Studio City", ["dubai studio city", "studio city"]),
    ("Academic City", ["academic city"]),
    ("Jumeirah", ["jumeirah"]),
]

_AREA_PATTERNS: list[tuple[str, re.Pattern[str]]] = sorted(
    (
        (canonical, re.compile(rf"\b{re.escape(alias)}\b"))
        for canonical, aliases in AREAS
        for alias in aliases
    ),
    key=lambda item: -len(item[1].pattern),
)

_WORD_NUMBERS = {
    "one": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
    "ten": 10,
    "eleven": 11,
    "twelve": 12,
}

_AMOUNT = r"(?:aed\s*)?(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|m|million)?"
_MULTIPLIERS = {"k": 1_000, "thousand": 1_000, "m": 1_000_000, "million": 1_000_000}


@dataclass
class ExtractedState:
    intent: str | None = None
    budget_min_aed: int | None = None
    budget_max_aed: int | None = None
    timeline: str | None = None
    area: str | None = None
    beds_needed: int | None = None
    property_type: str | None = None
    name: str | None = None
    phone: str | None = None
    email: str | None = None
    contact_declined: bool = False

    @property
    def budget_known(self) -> bool:
        return self.budget_min_aed is not None or self.budget_max_aed is not None

    @property
    def contact_known(self) -> bool:
        return bool(self.name and self.phone)

    @property
    def complete(self) -> bool:
        return bool(
            self.intent
            and self.budget_known
            and self.area
            and self.timeline
            and (self.contact_known or self.contact_declined)
        )


def _amount_value(number: str, suffix: str | None) -> int | None:
    digits = number.replace(",", "")
    # Long digit runs starting with 0 are phone numbers, not budgets.
    if len(digits.split(".")[0]) > 9:
        return None
    if digits.startswith("0") and len(digits) >= 7:
        return None
    try:
        value = float(digits)
    except ValueError:
        return None
    if suffix:
        value *= _MULTIPLIERS[suffix]
    result = int(round(value))
    return result if result >= 1000 else None


def _parse_budget(text: str, state: ExtractedState) -> None:
    """Update budget fields from one buyer message (lowercased)."""
    # Range: "between 80k and 100k", "1.2m to 1.5m", "80-100k"
    range_match = re.search(
        rf"(?:between\s+)?{_AMOUNT}\s*(?:-|–|to|and)\s*{_AMOUNT}", text
    )
    if range_match:
        low_num, low_suffix, high_num, high_suffix = range_match.groups()
        # "80-100k": the trailing suffix applies to both sides.
        if not low_suffix and high_suffix and float(low_num.replace(",", "")) < 1000:
            low_suffix = high_suffix
        low = _amount_value(low_num, low_suffix)
        high = _amount_value(high_num, high_suffix)
        context = text[max(0, range_match.start() - 20) : range_match.end() + 20]
        has_context = bool(
            low_suffix
            or high_suffix
            or "aed" in context
            or "budget" in context
            or (low is not None and low >= 10000)
        )
        if low is not None and high is not None and has_context and low <= high:
            state.budget_min_aed = low
            state.budget_max_aed = high
            return

    # Bounds: "under 100k", "up to 1.5m", "at least 80k"
    bound_match = re.search(
        rf"\b(under|below|max(?:imum)?|up to|less than|at least|min(?:imum)?|over|above|starting from)\s+{_AMOUNT}",
        text,
    )
    if bound_match:
        keyword, number, suffix = bound_match.groups()
        value = _amount_value(number, suffix)
        if value is not None and (suffix or value >= 10000 or "aed" in text):
            if keyword in ("at least", "min", "minimum", "over", "above", "starting from"):
                state.budget_min_aed = value
            else:
                state.budget_max_aed = value
            return

    # Single amount with budget context: "budget is 1.5m", "AED 90,000",
    # "90k per year", plain "1500000".
    for match in re.finditer(_AMOUNT, text):
        number, suffix = match.groups()
        value = _amount_value(number, suffix)
        if value is None:
            continue
        window = text[max(0, match.start() - 25) : match.end() + 25]
        if re.search(r"\b(bed|bedroom|month|months|sqft|sq ft|%)\b", window) and not suffix:
            continue
        has_context = bool(
            suffix
            or "aed" in window
            or "budget" in window
            or "per year" in window
            or "yearly" in window
            or value >= 10000
        )
        if has_context:
            state.budget_min_aed = value
            state.budget_max_aed = value
            return


_INTENT_PATTERNS = [
    ("rent", re.compile(r"\b(rent|rental|renting|lease|leasing|tenant)\b")),
    ("rent", re.compile(r"\bper year\b|\byearly\b")),
    ("buy", re.compile(r"\b(buy|buying|purchase|purchasing|for investment)\b")),
]


def _parse_intent(text: str, state: ExtractedState) -> None:
    latest: tuple[int, str] | None = None
    for intent, pattern in _INTENT_PATTERNS:
        for match in pattern.finditer(text):
            if latest is None or match.start() >= latest[0]:
                latest = (match.start(), intent)
    if latest:
        state.intent = latest[1]


def _parse_area(text: str, state: ExtractedState) -> None:
    for canonical, pattern in _AREA_PATTERNS:
        if pattern.search(text):
            state.area = canonical
            return
    # Free-text fallback: "in Sobha Hartland", "around Al Furjan".
    match = re.search(
        r"\b(?:in|around|near|at)\s+([a-z][a-z' -]{2,40}?)(?:[,.!?]|$|\s+with\s|\s+for\s|\s+under\s|\s+budget\b)",
        text,
    )
    if match:
        candidate = match.group(1).strip(" -")
        words = candidate.split()
        stopwords = {
            "month", "months", "year", "bed", "bedroom", "buy", "rent",
            "asap", "budget", "aed", "viewing", "apartment", "villa",
            "a", "an", "the", "my", "this", "next", "few", "townhouse", "office", "flat",
        }
        if 1 <= len(words) <= 4 and not stopwords.intersection(words):
            state.area = candidate.title()


def _parse_timeline(text: str, state: ExtractedState) -> None:
    if re.search(r"\b(asap|immediately|urgent|right away|as soon as possible)\b", text):
        state.timeline = "asap"
        return
    if "this month" in text:
        state.timeline = "this month"
        return
    if "next month" in text:
        state.timeline = "next month"
        return
    match = re.search(
        r"\b(?:in|within|next|after)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+months?\b",
        text,
    ) or re.search(r"\b(\d+)\s+months?\b", text)
    if match:
        raw = match.group(1)
        months = int(raw) if raw.isdigit() else _WORD_NUMBERS[raw]
        state.timeline = f"{months} months" if months != 1 else "1 month"
        return
    if "few months" in text:
        state.timeline = "few months"
        return
    if re.search(r"\b(next year|in a year|within a year|a year)\b", text):
        state.timeline = "next year"


_TYPE_PATTERNS = [
    ("villa", re.compile(r"\bvillas?\b")),
    ("townhouse", re.compile(r"\btown ?houses?\b")),
    ("office", re.compile(r"\boffices?\b")),
    ("apartment", re.compile(r"\b(apartments?|flats?)\b")),
]

_SEARCH_VERB_RE = re.compile(
    r"\b(show|find|search|looking for|look for|want|need|get me)\b"
)


def _parse_property_type(text: str, state: ExtractedState) -> None:
    latest: tuple[int, str] | None = None
    for prop_type, pattern in _TYPE_PATTERNS:
        for match in pattern.finditer(text):
            if latest is None or match.start() >= latest[0]:
                latest = (match.start(), prop_type)
    if latest:
        state.property_type = latest[1]


def is_fresh_search(text: str) -> bool:
    """A new explicit search replaces the old criteria instead of merging
    with them — merging returned the previous Marina apartment for a
    villas request, and kept a stale villa type for a later Marina
    apartment request (Dec 17 desktop test). Fresh means a search verb
    plus a property type, or a search verb plus an area with budget,
    beds, or purpose restated."""
    lowered = text.lower()
    if not _SEARCH_VERB_RE.search(lowered):
        return False
    if any(pattern.search(lowered) for _t, pattern in _TYPE_PATTERNS):
        return True
    has_area = any(pattern.search(lowered) for _c, pattern in _AREA_PATTERNS)
    has_detail = bool(
        re.search(r"\b\d[\d,]*(\.\d+)?\s*(k|million|m)\b", lowered)
        or re.search(r"\b\d+\s*(beds?|bedrooms?)\b", lowered)
        or re.search(r"\b(rent|buy)\b", lowered)
    )
    return has_area and has_detail


def reset_criteria(state: ExtractedState) -> None:
    """Clear search criteria; contact and timeline survive a new search."""
    state.intent = None
    state.budget_min_aed = None
    state.budget_max_aed = None
    state.area = None
    state.beds_needed = None
    state.property_type = None


def _parse_beds(text: str, state: ExtractedState) -> None:
    latest: tuple[int, int] | None = None
    for match in re.finditer(
        r"\b(\d+|one|two|three|four|five)\s*(?:-|\s)?(?:beds?|bedrooms?|br)\b", text
    ):
        raw = match.group(1)
        beds = int(raw) if raw.isdigit() else _WORD_NUMBERS[raw]
        if latest is None or match.start() >= latest[0]:
            latest = (match.start(), beds)
    studio = re.search(r"\bstudio\b(?!\s+city)", text)
    if studio and (latest is None or studio.start() >= latest[0]):
        latest = (studio.start(), 0)
    if latest:
        state.beds_needed = latest[1]


_EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")
_PHONE_RE = re.compile(r"(?:\+\d{1,3}[\s-]?)?(?:\(?\d{2,4}\)?[\s-]?){2,4}\d{3,4}")
_NAME_RE = re.compile(
    r"(?:my name is|name is|name:|this is|i am|i'm)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})"
)
# Bare contact reply: "Ahmed Khan, +971 50 123 4567" / "Ahmed - ahmed@x.com"
_BARE_NAME_RE = re.compile(r"^([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})\s*[,:\-]")
_DECLINE_RE = re.compile(
    r"\b(no thanks|don'?t want to share|rather not share|"
    r"no contact|keep it here|just (chat|message) here|skip (the )?(contact|number|phone))\b",
    re.IGNORECASE,
)
_NAME_STOPWORDS = {
    "looking", "interested", "searching", "hoping", "planning", "moving",
    "renting", "buying", "a", "the", "in", "for",
}


def _parse_contact(original: str, state: ExtractedState) -> None:
    email = _EMAIL_RE.search(original)
    if email:
        state.email = email.group(0)
    for match in _PHONE_RE.finditer(original):
        candidate = match.group(0).strip()
        digits = re.sub(r"\D", "", candidate)
        if 7 <= len(digits) <= 15 and (
            candidate.startswith("+") or digits.startswith("0") or " " in candidate
        ):
            state.phone = candidate
            break
    name = _NAME_RE.search(original)
    if name and name.group(1).split()[0].lower() not in _NAME_STOPWORDS:
        state.name = name.group(1)
    elif (state.phone or state.email) and not state.name:
        bare = _BARE_NAME_RE.search(original.strip())
        if bare and bare.group(1).split()[0].lower() not in _NAME_STOPWORDS:
            state.name = bare.group(1)
    if _DECLINE_RE.search(original) and not (state.phone or state.email):
        # Buyer declined to share contact: never nag again this conversation.
        state.contact_declined = True


def apply_buyer_message(state: ExtractedState, original: str) -> None:
    """Fold one buyer message into state. A fresh search request first
    clears the old criteria so new explicit criteria replace, not merge."""
    if is_fresh_search(original):
        reset_criteria(state)
    text = original.lower()
    _parse_intent(text, state)
    _parse_budget(text, state)
    _parse_area(text, state)
    _parse_timeline(text, state)
    _parse_beds(text, state)
    _parse_property_type(text, state)
    _parse_contact(original, state)


def extract_state(
    conversation: list[ConversationMessage], contact: Contact
) -> ExtractedState:
    """Extract qualification state from buyer turns + supplied contact."""
    state = ExtractedState()
    for message in conversation:
        if message.role != "buyer":
            continue
        apply_buyer_message(state, message.text)
    # Explicit contact object wins over chat extraction.
    if contact.name:
        state.name = contact.name
    if contact.phone:
        state.phone = contact.phone
    if contact.email:
        state.email = contact.email
    return state
