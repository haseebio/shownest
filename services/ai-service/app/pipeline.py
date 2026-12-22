"""Phase 4 data pipeline: listing cleaning + market stats.

Pure functions, no I/O. Shared cleaning rules (documented contract):

- Whitespace is trimmed and collapsed in every text field.
- Areas normalize through the same Dubai alias knowledge as extraction
  (``app.extraction.AREAS``), e.g. "marina" -> "Dubai Marina",
  "downtown" -> "Downtown Dubai", "jlt" -> "JLT". Unknown areas are kept
  as cleaned text (never dropped or invented).
- ``type`` / ``purpose`` are lowercased and validated against the listing
  enums (apartment|villa|townhouse|office, buy|rent) with synonyms
  (flat/apt -> apartment, rental/lease -> rent, sale/purchase -> buy).
- Prices parse from numbers or strings ("90k", "1.5m", "AED 90,000",
  "90,000 per year") to a positive int of AED; anything else flags the row.
- ``beds`` / ``baths`` must be integers >= 0 ("studio" beds -> 0).
- ``title`` is required, 1-200 chars after cleaning.
- Exact duplicates on (title, area, price) after normalization keep the
  first row; later copies are flagged with reason "duplicate".

Rows that fail any rule are returned in ``flagged`` with the original row
and every reason that applies; valid rows are returned normalized in
``cleaned`` with keys title, area, type, purpose, priceAed, beds, baths,
description. Nothing is silently dropped or guessed.
"""

from __future__ import annotations

import re
import statistics
from collections import defaultdict

from .extraction import AREAS

# alias (lowercase) -> canonical area. Built from the extraction knowledge,
# with abbreviation overrides the pipeline contract specifies.
_AREA_ALIASES: dict[str, str] = {}
for _canonical, _aliases in AREAS:
    _AREA_ALIASES[_canonical.lower()] = _canonical
    for _alias in _aliases:
        _AREA_ALIASES[_alias.lower()] = _canonical
_AREA_ALIASES["jlt"] = "JLT"
_AREA_ALIASES["jumeirah lake towers"] = "JLT"

_TYPE_SYNONYMS = {
    "apartment": "apartment",
    "flat": "apartment",
    "apt": "apartment",
    "villa": "villa",
    "house": "villa",
    "townhouse": "townhouse",
    "town house": "townhouse",
    "office": "office",
}

_PURPOSE_SYNONYMS = {
    "buy": "buy",
    "sale": "buy",
    "for sale": "buy",
    "purchase": "buy",
    "rent": "rent",
    "rental": "rent",
    "for rent": "rent",
    "lease": "rent",
}

_PRICE_RE = re.compile(
    r"^(?:aed\s*)?(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|m|million)?"
    r"(?:\s*(?:aed|per\s+year|/year|pa|p\.a\.))?$"
)
_MULTIPLIERS = {"k": 1_000, "thousand": 1_000, "m": 1_000_000, "million": 1_000_000}


def _clean_text(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = " ".join(value.split())
    return cleaned or None


def normalize_area(value: object) -> str | None:
    """Canonical Dubai area for known aliases; cleaned text otherwise."""
    cleaned = _clean_text(value)
    if cleaned is None:
        return None
    return _AREA_ALIASES.get(cleaned.lower(), cleaned)


def parse_price(value: object) -> int | None:
    """Parse a price to positive int AED, or None if not a valid price."""
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return int(round(value)) if value > 0 else None
    cleaned = _clean_text(value)
    if cleaned is None:
        return None
    match = _PRICE_RE.match(cleaned.lower())
    if not match:
        return None
    number, suffix = match.groups()
    try:
        amount = float(number.replace(",", ""))
    except ValueError:
        return None
    if suffix:
        amount *= _MULTIPLIERS[suffix]
    result = int(round(amount))
    return result if result > 0 else None


def parse_count(value: object, *, allow_studio: bool = False) -> int | None:
    """Parse beds/baths to int >= 0 ("studio" beds -> 0), else None."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value if value >= 0 else None
    if isinstance(value, float):
        return int(value) if value >= 0 and value.is_integer() else None
    cleaned = _clean_text(value)
    if cleaned is None:
        return None
    lowered = cleaned.lower()
    if allow_studio and lowered == "studio":
        return 0
    match = re.fullmatch(r"(\d+)(?:\s*(?:bed|beds|bedroom|bedrooms|bath|baths|bathroom|bathrooms))?", lowered)
    if not match:
        return None
    return int(match.group(1))


def clean_rows(rows: list[dict]) -> tuple[list[dict], list[dict]]:
    """Split raw rows into (cleaned, flagged) per the documented rules."""
    cleaned: list[dict] = []
    flagged: list[dict] = []
    seen: set[tuple[str, str, int]] = set()

    def flag(row, reasons):
        entry = {"row": row, "reasons": reasons}
        # Echo the caller's row id when present so verdicts map back to
        # source rows even after cleaned/flagged splitting.
        if isinstance(row, dict) and isinstance(row.get("row"), int):
            entry["rowNumber"] = row["row"]
        flagged.append(entry)

    for row in rows:
        if not isinstance(row, dict):
            flag(row, ["row is not an object"])
            continue
        reasons: list[str] = []

        title = _clean_text(row.get("title"))
        if title is None:
            reasons.append("title is required")
        elif len(title) > 200:
            reasons.append("title exceeds 200 characters")

        area = normalize_area(row.get("area"))
        if area is None:
            reasons.append("area is required")

        raw_type = _clean_text(row.get("type"))
        listing_type = _TYPE_SYNONYMS.get(raw_type.lower()) if raw_type else None
        if listing_type is None:
            reasons.append("type must be apartment, villa, townhouse, or office")

        raw_purpose = _clean_text(row.get("purpose"))
        purpose = _PURPOSE_SYNONYMS.get(raw_purpose.lower()) if raw_purpose else None
        if purpose is None:
            reasons.append("purpose must be buy or rent")

        raw_price = row.get("price_aed", row.get("priceAed", row.get("price")))
        price = parse_price(raw_price)
        if price is None:
            reasons.append("price must be a positive amount")

        beds = parse_count(row.get("beds"), allow_studio=True)
        if beds is None:
            reasons.append("beds must be an integer >= 0")

        baths = parse_count(row.get("baths"))
        if baths is None:
            reasons.append("baths must be an integer >= 0")

        description = _clean_text(row.get("description"))

        if reasons:
            flag(row, reasons)
            continue

        key = (title.lower(), area, price)
        if key in seen:
            flag(row, ["duplicate"])
            continue
        seen.add(key)

        entry = {
                "title": title,
                "area": area,
                "type": listing_type,
                "purpose": purpose,
                "priceAed": price,
                "beds": beds,
                "baths": baths,
                "description": description,
            }
        if isinstance(row.get("row"), int):
            entry["rowNumber"] = row["row"]
        cleaned.append(entry)

    return cleaned, flagged


def _number(value: float) -> int | float:
    rounded = round(value, 2)
    return int(rounded) if float(rounded).is_integer() else rounded


def market_stats(listings: list[dict]) -> list[dict]:
    """Median/mean price grouped by (area, type, purpose), count desc.

    Median is the standard statistical median (mean of the two middle
    values for even counts). Only caller-supplied listings are counted.
    """
    groups: dict[tuple[str, str, str], list[float]] = defaultdict(list)
    for listing in listings:
        area = _clean_text(listing.get("area"))
        listing_type = _clean_text(listing.get("type"))
        purpose = _clean_text(listing.get("purpose"))
        price = listing.get("priceAed")
        if not area or not listing_type or not purpose:
            continue
        if isinstance(price, bool) or not isinstance(price, (int, float)) or price <= 0:
            continue
        groups[(area, listing_type.lower(), purpose.lower())].append(float(price))

    items = [
        {
            "area": area,
            "type": listing_type,
            "purpose": purpose,
            "medianPriceAed": _number(statistics.median(prices)),
            "meanPriceAed": _number(statistics.fmean(prices)),
            "listingCount": len(prices),
        }
        for (area, listing_type, purpose), prices in groups.items()
    ]
    items.sort(key=lambda item: (-item["listingCount"], item["area"], item["type"], item["purpose"]))
    return items
