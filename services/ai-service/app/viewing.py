"""Deterministic viewing-time extraction from buyer messages (Phase 3).

Hand-rolled on purpose: python-dateutil is only an unpinned transitive
dependency here, and a viewing proposal must resolve the same way every
time. All times are Asia/Dubai (UTC+4, no DST).

Understood proposals (buyer turns only, latest proposal wins):
    "tomorrow at 5pm"            -> tomorrow 17:00
    "Saturday 11am"              -> upcoming Saturday 11:00
    "today evening"              -> today 18:00
    "next Monday 3:30"           -> coming Monday 15:30
    "20 December at 5pm"         -> explicit date
    "Dec 20, 17:00" / "20/12 at 5pm" (day-first) / "2026-12-20 17:00"
    "in 2 days at 6pm", "tonight", "tomorrow morning", "at 5pm" (today,
    or tomorrow if already past)

Rules, documented because they are judgement calls:
- A day with no time or daypart ("Saturday", "tomorrow") is NOT a
  proposal — inventing an hour would be guessing.
- Dayparts: morning 10:00, afternoon 15:00, evening 18:00, tonight 19:00,
  noon 12:00. An explicit time beats a daypart in the same message.
- Bare hours without am/pm ("3:30", "at 5"): 1-7 are read as PM (a 3:30am
  viewing is implausible), 8-11 as AM, 12 as noon, 13-23 as 24-hour.
- Bare/this weekday: the upcoming occurrence (today if the time is still
  ahead, otherwise next week). "Next <weekday>": the coming occurrence,
  except today itself rolls to next week.
- Explicit dates without a year use the current year, rolling to next
  year when the month has already passed (saying "5 January" in December
  means next January). A proposal that resolves into the past is dropped
  (None) rather than silently moved — the agent can re-ask.
"""

from __future__ import annotations

import re
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

DUBAI = ZoneInfo("Asia/Dubai")

_WEEKDAYS = {
    "monday": 0,
    "tuesday": 1,
    "wednesday": 2,
    "thursday": 3,
    "friday": 4,
    "saturday": 5,
    "sunday": 6,
}

_MONTHS = {
    "january": 1, "jan": 1,
    "february": 2, "feb": 2,
    "march": 3, "mar": 3,
    "april": 4, "apr": 4,
    "may": 5,
    "june": 6, "jun": 6,
    "july": 7, "jul": 7,
    "august": 8, "aug": 8,
    "september": 9, "sep": 9, "sept": 9,
    "october": 10, "oct": 10,
    "november": 11, "nov": 11,
    "december": 12, "dec": 12,
}

_WORD_HOURS = {
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6,
    "seven": 7, "eight": 8, "nine": 9, "ten": 10, "eleven": 11,
    "twelve": 12,
}

_DAYPARTS = {
    "morning": (10, 0),
    "afternoon": (15, 0),
    "evening": (18, 0),
    "tonight": (19, 0),
    "noon": (12, 0),
    "midday": (12, 0),
}

_MONTH_NAME = "|".join(sorted(_MONTHS, key=len, reverse=True))
_WEEKDAY_NAME = "|".join(_WEEKDAYS)
_WORD_HOUR = "|".join(_WORD_HOURS)

# Explicit dates. Each returns (day, month, year|None) via groups.
_ISO_DATE_RE = re.compile(r"\b(\d{4})-(\d{1,2})-(\d{1,2})\b")
_DAY_MONTH_RE = re.compile(
    rf"\b(\d{{1,2}})(?:st|nd|rd|th)?\s+(?:of\s+)?({_MONTH_NAME})\b(?:\s*,?\s*(\d{{4}}))?"
)
_MONTH_DAY_RE = re.compile(
    rf"\b({_MONTH_NAME})\.?\s+(\d{{1,2}})(?:st|nd|rd|th)?\b(?:\s*,?\s*(\d{{4}}))?"
)
_SLASH_DATE_RE = re.compile(r"\b(\d{1,2})/(\d{1,2})(?:/(\d{2,4}))?\b")

_RELATIVE_RE = re.compile(
    r"\b(day after tomorrow|tomorrow|today|tonight)\b"
)
_IN_DAYS_RE = re.compile(r"\bin\s+(\d{1,2})\s+days?\b")
_WEEKDAY_RE = re.compile(rf"\b(next|this)?\s*({_WEEKDAY_NAME})\b")
_DAYPART_RE = re.compile(
    r"\b(this\s+)?(morning|afternoon|evening|tonight|noon|midday)\b"
)

# Time tokens, most explicit first.
_TIME_PATTERNS = [
    # 5pm, 5:30 pm, 11 am
    re.compile(r"\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b"),
    # five pm, five thirty pm is not supported; five pm is
    re.compile(rf"\b({_WORD_HOUR})\s*(am|pm)\b"),
    # 17:00, 3:30
    re.compile(r"\b(\d{1,2}):(\d{2})\b"),
    # at 5, at five (bare hour; not "at 90k" / "at 5 bed")
    re.compile(r"\bat\s+(\d{1,2})(?![\dk])\b(?!\s*(?:bed|bedroom|k\b|million))"),
    re.compile(rf"\bat\s+({_WORD_HOUR})\b"),
]


def now_dubai() -> datetime:
    return datetime.now(DUBAI)


def _resolve_hour(hour: int, meridiem: str | None) -> int | None:
    """Map a parsed hour to 0-23, or None if implausible."""
    if meridiem:
        if not 1 <= hour <= 12:
            return None
        if meridiem == "am":
            return 0 if hour == 12 else hour
        return 12 if hour == 12 else hour + 12
    if hour > 23:
        return None
    if 1 <= hour <= 7:
        return hour + 12  # bare "3:30" / "at 5" means PM for viewings
    return hour


def _find_time(text: str) -> tuple[int, int] | None:
    """First explicit clock time in the message as (hour, minute)."""
    for index, pattern in enumerate(_TIME_PATTERNS):
        match = pattern.search(text)
        if not match:
            continue
        groups = match.groups()
        if index == 0:
            hour = _resolve_hour(int(groups[0]), groups[2])
            minute = int(groups[1]) if groups[1] else 0
        elif index == 1:
            hour = _resolve_hour(_WORD_HOURS[groups[0]], groups[1])
            minute = 0
        elif index == 2:
            hour = _resolve_hour(int(groups[0]), None)
            minute = int(groups[1])
        elif index == 3:
            hour = _resolve_hour(int(groups[0]), None)
            minute = 0
        else:
            hour = _resolve_hour(_WORD_HOURS[groups[0]], None)
            minute = 0
        if hour is None or minute > 59:
            continue
        return hour, minute
    return None


def _find_daypart(text: str) -> tuple[int, int] | None:
    match = _DAYPART_RE.search(text)
    if not match:
        return None
    return _DAYPARTS[match.group(2)]


def _explicit_date(text: str, now: datetime) -> datetime | None:
    """Resolve an explicit calendar date (midnight), or None."""
    found: tuple[int, int, int | None] | None = None
    match = _ISO_DATE_RE.search(text)
    if match:
        found = (int(match.group(3)), int(match.group(2)), int(match.group(1)))
    if found is None:
        match = _DAY_MONTH_RE.search(text)
        if match:
            found = (
                int(match.group(1)),
                _MONTHS[match.group(2)],
                int(match.group(3)) if match.group(3) else None,
            )
    if found is None:
        match = _MONTH_DAY_RE.search(text)
        if match:
            found = (
                int(match.group(2)),
                _MONTHS[match.group(1)],
                int(match.group(3)) if match.group(3) else None,
            )
    if found is None:
        match = _SLASH_DATE_RE.search(text)
        if match:
            day, month = int(match.group(1)), int(match.group(2))
            if month > 12 and day <= 12:
                day, month = month, day  # only swap when day-first is impossible
            year = int(match.group(3)) if match.group(3) else None
            if year is not None and year < 100:
                year += 2000
            found = (day, month, year)
    if found is None:
        return None
    day, month, year = found
    if year is None:
        year = now.year + 1 if month < now.month else now.year
    try:
        return datetime(year, month, day, tzinfo=DUBAI)
    except ValueError:
        return None


def _anchor_date(text: str, now: datetime) -> tuple[datetime, bool] | None:
    """Resolve a relative/weekday day anchor.

    Returns (midnight of that day, roll_forward_if_past). Weekday anchors
    roll a week when today's time has passed; today/tonight never roll.
    """
    today = now.replace(hour=0, minute=0, second=0, microsecond=0)

    match = _RELATIVE_RE.search(text)
    if match:
        word = match.group(1)
        if word == "day after tomorrow":
            return today + timedelta(days=2), False
        if word == "tomorrow":
            return today + timedelta(days=1), False
        return today, False  # today / tonight

    match = _IN_DAYS_RE.search(text)
    if match:
        return today + timedelta(days=int(match.group(1))), False

    match = _WEEKDAY_RE.search(text)
    if match:
        qualifier, name = match.group(1), match.group(2)
        delta = (_WEEKDAYS[name] - now.weekday()) % 7
        if qualifier == "next" and delta == 0:
            delta = 7
        return today + timedelta(days=delta), qualifier != "next"

    # "this evening" / "tonight" with no other anchor means today.
    if _DAYPART_RE.search(text):
        return today, False
    return None


def parse_viewing_proposal(
    texts: list[str], now: datetime | None = None
) -> datetime | None:
    """Latest buyer viewing-time proposal as an aware Asia/Dubai datetime.

    `texts` are buyer messages in order. Returns None when no message
    carries a day + time (or daypart), or the proposal is in the past.
    """
    now = (now or now_dubai()).astimezone(DUBAI)
    proposal: datetime | None = None
    for raw in texts:
        parsed = _parse_message(raw.lower(), now)
        if parsed is not None:
            proposal = parsed  # latest explicit proposal wins
    return proposal


def _parse_message(text: str, now: datetime) -> datetime | None:
    clock = _find_time(text)
    daypart = _find_daypart(text)
    time_of_day = clock or daypart

    explicit = _explicit_date(text, now)
    if explicit is not None:
        if time_of_day is None:
            return None  # a date with no time is not a proposal
        candidate = explicit.replace(hour=time_of_day[0], minute=time_of_day[1])
        return candidate if candidate > now else None

    anchor = _anchor_date(text, now)
    if anchor is not None:
        if time_of_day is None:
            return None  # "Saturday" alone does not invent an hour
        day, roll_forward = anchor
        candidate = day.replace(hour=time_of_day[0], minute=time_of_day[1])
        if candidate <= now and roll_forward:
            candidate += timedelta(days=7)
        return candidate if candidate > now else None

    if clock is not None:
        # Time only ("5pm works for me"): today if still ahead, else tomorrow.
        candidate = now.replace(
            hour=clock[0], minute=clock[1], second=0, microsecond=0
        )
        if candidate <= now:
            candidate += timedelta(days=1)
        return candidate
    return None


def format_viewing_words(moment: datetime, now: datetime | None = None) -> str:
    """Human words for a viewing time, Asia/Dubai: 'tomorrow, Friday 19
    December at 5:00 PM'. Used in replies and follow-up messages."""
    moment = moment.astimezone(DUBAI)
    now = (now or now_dubai()).astimezone(DUBAI)
    prefix = ""
    if moment.date() == now.date():
        prefix = "today, "
    elif moment.date() == (now + timedelta(days=1)).date():
        prefix = "tomorrow, "
    hour12 = moment.hour % 12 or 12
    meridiem = "AM" if moment.hour < 12 else "PM"
    year = f" {moment.year}" if moment.year != now.year else ""
    return (
        f"{prefix}{moment:%A} {moment.day} {moment:%B}{year} "
        f"at {hour12}:{moment.minute:02d} {meridiem}"
    )
