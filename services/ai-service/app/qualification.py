"""Qualification orchestration: extraction, grounded search, reply, score.

Flow per turn: extract state from the conversation -> if intent, budget and
area are known, search tenant listings through the api -> compose a reply
grounded only in returned listings -> ask one question for the next missing
field (intent -> budget -> area -> timeline -> beds -> contact) -> score.

With an LLM key configured, LangChain extraction merges over the rule-based
state and the LLM writes the reply from the same grounded context. If the
LLM path fails for any reason, the deterministic engine answers and the
provider is labelled "fallback" — the label always says what answered.
"""

from __future__ import annotations

import logging
import re
from datetime import datetime, timedelta

from .api_client import ApiSearchError, search_listings_by_query
from .vector_store import VectorStoreError
from .config import Settings
from .extraction import (
    ExtractedState,
    apply_buyer_message,
    extract_state,
    is_fresh_search,
    reset_criteria,
)
from .llm import REPLY_MAX_WORDS, LLMExtraction, llm_extract, llm_reply
from .models import (
    Contact,
    ProposedViewing,
    Qualification,
    QualifyRequest,
    QualifyResponse,
)
from .scoring import score_lead
from .viewing import DUBAI, format_viewing_words, now_dubai, parse_viewing_proposal

logger = logging.getLogger("ai-service.qualification")


def _format_aed(value: int) -> str:
    return f"AED {value:,}"


def _listing_line(listing: dict) -> str:
    """One grounded line from a search result; only fields actually present."""
    title = listing.get("title") or "Listing"
    parts = [str(title)]
    if listing.get("area"):
        parts.append(str(listing["area"]))
    price = listing.get("priceAed", listing.get("price_aed", listing.get("price")))
    if isinstance(price, (int, float)) and price > 0:
        suffix = " / year" if listing.get("purpose") == "rent" else ""
        parts.append(f"{_format_aed(int(price))}{suffix}")
    beds = listing.get("beds")
    if isinstance(beds, int):
        parts.append("studio" if beds == 0 else f"{beds} bed")
    return " — ".join(parts)


def _price(listing: dict) -> float | None:
    price = listing.get("priceAed", listing.get("price_aed", listing.get("price")))
    return float(price) if isinstance(price, (int, float)) and price > 0 else None


def filter_matches(
    state: ExtractedState, matches: list[dict]
) -> tuple[list[dict], bool]:
    """Hard-filter semantic search results against known criteria.

    Semantic search alone returned every active listing (a 220k villa and a
    2.85M buy listing for a 100k rent query, Dec 16 desktop test). Rules:
    purpose must match when known; price over budget is excluded (up to
    +10% counts as a labelled stretch, ranked last); exact beds win when
    any exist; requested area ranks first. Returns (kept, are_closest):
    are_closest=True when nothing exact survived and these are the nearest
    same-purpose alternatives, which the reply must label honestly.
    """
    pool = list(matches)
    if state.intent:
        pool = [
            m for m in pool if m.get("purpose") in (None, state.intent)
        ]
    if state.property_type:
        typed = [m for m in pool if m.get("type") == state.property_type]
        # Only hard-filter when the pool actually carries type data; a
        # typeless result set must not silently empty the reply.
        if typed or any(m.get("type") for m in pool):
            pool = typed
    cap = state.budget_max_aed or state.budget_min_aed
    exact: list[dict] = []
    stretch: list[dict] = []
    for listing in pool:
        price = _price(listing)
        if cap is None or price is None or price <= cap:
            exact.append(listing)
        elif price <= cap * 1.10:
            stretch.append(listing)
    kept = exact + stretch
    are_closest = bool(stretch) and not exact

    if state.beds_needed is not None:
        exact_beds = [m for m in kept if m.get("beds") == state.beds_needed]
        if exact_beds:
            kept = exact_beds
            are_closest = are_closest or any(m in stretch for m in kept)
        elif kept:
            are_closest = True

    if not kept and pool:
        # Nothing within budget/beds: nearest same-purpose alternatives,
        # cheapest first, clearly labelled closest by the reply.
        kept = sorted(pool, key=lambda m: (_price(m) or float("inf")))
        are_closest = True

    def rank(listing: dict) -> tuple:
        area_hit = (
            0
            if state.area
            and str(listing.get("area", "")).lower() == state.area.lower()
            else 1
        )
        over = 1 if listing in stretch else 0
        beds_off = (
            abs((listing.get("beds") or 0) - state.beds_needed)
            if state.beds_needed is not None and isinstance(listing.get("beds"), int)
            else 0
        )
        return (area_hit, over, beds_off)

    kept.sort(key=rank)  # stable: semantic order breaks remaining ties
    return kept[:5], are_closest and bool(kept)


def _contact_question(state: ExtractedState) -> str | None:
    if state.contact_declined:
        return None
    if not state.name and not state.phone and not state.email:
        return "Your name and mobile/WhatsApp number (or email)?"
    if not state.phone and not state.email:
        return "Best mobile/WhatsApp number (or email) for the agent?"
    if not state.name:
        return "What name should the agent ask for?"
    return None


def wants_contact(
    state: ExtractedState, viewing_proposed: bool = False
) -> bool:
    """Contact is due: booking moment, or core criteria all known."""
    if _contact_question(state) is None:
        return False
    if viewing_proposed:
        return True
    return bool(
        state.intent
        and state.budget_known
        and state.area
        and state.timeline
        and state.beds_needed is not None
    )


def next_question(
    state: ExtractedState,
    matches_shown: bool = False,
    viewing_proposed: bool = False,
    contact_in_text: bool = True,
) -> str | None:
    """The single next question. Never re-asks an answered field.

    Contact is asked once matches have been shown or a viewing is being
    booked (the moment it is actually needed), not held to the very end.
    """
    if state.complete:
        return None
    if not state.intent:
        return "Are you looking to buy or rent?"
    if not state.budget_known:
        if state.intent == "rent":
            return "What yearly rent budget should I work with, in AED?"
        return "What budget should I work with, in AED?"
    if not state.area:
        return "Which area in Dubai do you prefer?"
    if viewing_proposed and contact_in_text:
        # Booking moment: contact details are what the agent needs next,
        # ahead of any remaining qualification fields. On web the inline
        # form asks instead, so the text must not repeat it.
        contact_q = _contact_question(state)
        if contact_q:
            return contact_q
    if not state.timeline:
        return "When are you hoping to move?"
    if state.beds_needed is None:
        return "How many bedrooms do you need?"
    # Matches have been shown and the core criteria are known: ask for
    # contact now rather than holding it to the very end.
    return _contact_question(state) if contact_in_text else None


def _budget_phrase(state: ExtractedState) -> str:
    if state.budget_min_aed is not None and state.budget_max_aed is not None:
        if state.budget_min_aed == state.budget_max_aed:
            return _format_aed(state.budget_min_aed)
        return f"{_format_aed(state.budget_min_aed)} to {_format_aed(state.budget_max_aed)}"
    if state.budget_max_aed is not None:
        return f"up to {_format_aed(state.budget_max_aed)}"
    if state.budget_min_aed is not None:
        return f"from {_format_aed(state.budget_min_aed)}"
    return "your budget"


def fallback_reply(
    state: ExtractedState,
    matches: list[dict],
    search_failed: bool = False,
    proposed_viewing: datetime | None = None,
    now: datetime | None = None,
    are_closest: bool = False,
    show_matches: bool = True,
    contact_in_text: bool = True,
    contact_just_saved: bool = False,
    viewing_answer: str | None = None,
    search_attempted: bool = True,
) -> str:
    """Deterministic reply, held to the same limit as the LLM path:
    at most ~55 words, short sentences, max 3 listings in text, one
    question.

    Stale-context rules (Dec 17): the viewing confirmation is stated
    only on the booking turn (proposed_viewing is that turn's parse),
    criteria are never re-summarised, and listings are re-listed only
    when show_matches (new/changed criteria or an explicit request).
    A no-exact-match result is always labelled closest.
    """
    if viewing_answer:
        return viewing_answer
    question = next_question(
        state,
        matches_shown=bool(matches),
        viewing_proposed=proposed_viewing is not None,
        contact_in_text=contact_in_text,
    )
    parts: list[tuple[str, bool]] = []  # (text, is_listing_line)

    nothing_known = not (
        state.intent or state.budget_known or state.area or state.timeline
    )
    if nothing_known:
        parts.append(("Hi, happy to help you find a place in Dubai.", False))
    elif contact_just_saved:
        thanks = f"Thanks {state.name}, saved your details." if state.name else "Thanks, saved your details."
        parts.append((thanks, False))

    if show_matches and matches:
        if are_closest:
            parts.append(("No exact match. Closest option(s):", False))
        else:
            parts.append((f"{len(matches)} option(s) match:", False))
        for index, listing in enumerate(matches[:3], start=1):
            parts.append((f"{index}) {_listing_line(listing)}", True))
    elif search_attempted and search_failed and show_matches:
        parts.append(
            ("I could not check live listings just now. Please try again in a moment.", False)
        )
    elif search_attempted and show_matches and not matches and state.intent and (state.area or state.property_type):
        where = state.area or "Dubai"
        parts.append(
            (f"No matches to {state.intent} in {where} around {_budget_phrase(state)}.", False)
        )
        if proposed_viewing is None:
            parts.append(("Adjust the budget or the area?", False))
            return _cap_parts(parts)

    if proposed_viewing is not None:
        parts.append(
            (
                f"Noted — viewing {format_viewing_words(proposed_viewing, now)}. "
                "The agent will follow up to confirm it.",
                False,
            )
        )
    if question:
        parts.append((question, False))
    if not parts:
        parts.append(("Anything else you would like to change?", False))
    return _cap_parts(parts)


def _cap_parts(parts: list[tuple[str, bool]]) -> str:
    """Join reply parts in order, dropping trailing listing lines until
    the reply fits REPLY_MAX_WORDS. Never drops question/confirmation."""
    kept = list(parts)
    while True:
        text = " ".join(text for text, _is_listing in kept)
        listing_indexes = [i for i, (_t, is_listing) in enumerate(kept) if is_listing]
        if len(text.split()) <= REPLY_MAX_WORDS or len(listing_indexes) <= 1:
            return text
        kept.pop(listing_indexes[-1])


def _search_query(state: ExtractedState) -> str:
    parts = [state.intent or "", state.property_type or "listing"]
    if state.beds_needed is not None:
        parts.append("studio" if state.beds_needed == 0 else f"{state.beds_needed} bed")
    if state.area:
        parts.append(f"in {state.area}")
    if state.budget_known:
        parts.append(f"budget {_budget_phrase(state)}")
    return " ".join(part for part in parts if part)


def _merge_llm_extraction(state: ExtractedState, extracted: LLMExtraction) -> None:
    if extracted.intent:
        state.intent = extracted.intent
    if extracted.budgetMinAed is not None:
        state.budget_min_aed = extracted.budgetMinAed
    if extracted.budgetMaxAed is not None:
        state.budget_max_aed = extracted.budgetMaxAed
    if (
        state.budget_min_aed is not None
        and state.budget_max_aed is not None
        and state.budget_min_aed > state.budget_max_aed
    ):
        state.budget_min_aed, state.budget_max_aed = (
            state.budget_max_aed,
            state.budget_min_aed,
        )
    if extracted.timeline:
        state.timeline = extracted.timeline
    if extracted.area:
        state.area = extracted.area
    if extracted.bedsNeeded is not None:
        state.beds_needed = extracted.bedsNeeded
    if extracted.propertyType:
        state.property_type = extracted.propertyType
    if extracted.contactName and not state.name:
        state.name = extracted.contactName
    if extracted.contactPhone and not state.phone:
        state.phone = extracted.contactPhone
    if extracted.contactEmail and not state.email:
        state.email = extracted.contactEmail


def _parse_llm_viewing(value: str | None, now: datetime) -> datetime | None:
    """Validate an LLM-extracted viewing time; invalid/past means ignore it
    and keep the deterministic parse (never trust it blindly)."""
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=DUBAI)
    parsed = parsed.astimezone(DUBAI)
    if parsed <= now or parsed > now + timedelta(days=366):
        return None
    return parsed


_VIEWING_QUESTION_RE = re.compile(
    r"\b(when|what time|which day)\b[^.?!]*\b(viewing|visit)\b"
    r"|\bmy viewing\b|\bviewing\b[^.?!]*\b(when|booked|confirmed)\b",
    re.IGNORECASE,
)
_TIME_CUE_RE = re.compile(
    r"\b(tomorrow|today|tonight|monday|tuesday|wednesday|thursday|friday|"
    r"saturday|sunday|morning|afternoon|evening|noon|\d{1,2}(:\d{2})?\s*(am|pm)?)\b",
    re.IGNORECASE,
)
_SEARCH_VERB_RE = re.compile(
    r"\b(show|find|search|looking for|look for|any|options?|listings?)\b",
    re.IGNORECASE,
)


def _criteria(state: ExtractedState) -> tuple:
    return (
        state.intent,
        state.budget_min_aed,
        state.budget_max_aed,
        state.area,
        state.beds_needed,
        state.property_type,
    )


def _searchable(state: ExtractedState) -> bool:
    return bool(state.intent and (state.area or state.property_type))


async def qualify(
    request: QualifyRequest,
    settings: Settings,
    now: datetime | None = None,
) -> QualifyResponse:
    now = (now or now_dubai()).astimezone(DUBAI)
    state = extract_state(request.conversation, request.contact)
    buyer_messages = [m for m in request.conversation if m.role == "buyer"]
    latest_buyer = buyer_messages[-1].text if buyer_messages else ""
    # State before the latest buyer turn: detects criteria changes and
    # contact just saved, so replies never repeat stale summaries.
    prev_conversation = list(request.conversation)
    for index in range(len(prev_conversation) - 1, -1, -1):
        if prev_conversation[index].role == "buyer":
            del prev_conversation[index]
            break
    prev_state = extract_state(prev_conversation, Contact())
    criteria_changed = _criteria(state) != _criteria(prev_state)
    contact_just_saved = bool(
        (state.name and not prev_state.name)
        or (state.phone and not prev_state.phone)
        or (state.email and not prev_state.email)
    )
    # A viewing is proposed only by the LATEST buyer message. Parsing the
    # whole history re-confirmed the same viewing every later turn and
    # suppressed the closest-match label (Dec 17 desktop test).
    proposed_at = parse_viewing_proposal([latest_buyer], now)
    historical_viewing = parse_viewing_proposal(
        [m.text for m in buyer_messages], now
    )
    viewing_answer = None
    if (
        proposed_at is None
        and historical_viewing is not None
        and _VIEWING_QUESTION_RE.search(latest_buyer)
    ):
        viewing_answer = (
            f"Your viewing is {format_viewing_words(historical_viewing, now)} "
            "(Dubai time). The agent will confirm it."
        )
    provider = settings.llm_provider
    llm_ok = provider != "fallback"

    # Speed: deterministic extraction already covers intent/area/budget/beds
    # (110-test engine). A second sequential LLM call per message doubled
    # latency past 60s on free hosting. Only ask the LLM to extract when
    # deterministic found no core criteria at all.
    core_known = bool(
        state.intent or state.area or state.budget_max_aed or state.beds_needed
    )
    if llm_ok and not core_known:
        try:
            extracted = await llm_extract(request.conversation, settings, now)
            _merge_llm_extraction(state, extracted)
            if is_fresh_search(latest_buyer):
                # LLM extraction reads the whole history and would merge
                # the old criteria back over a fresh search; the latest
                # message's deterministic criteria win.
                reset_criteria(state)
                apply_buyer_message(state, latest_buyer)
            # LLM viewing only when the latest message actually carries a
            # time cue — never resurrect an earlier turn's proposal.
            llm_viewing = _parse_llm_viewing(extracted.proposedViewingAt, now)
            if llm_viewing is not None and _TIME_CUE_RE.search(latest_buyer):
                proposed_at = llm_viewing
            # Explicit contact object still wins over any extraction.
            if request.contact.name:
                state.name = request.contact.name
            if request.contact.phone:
                state.phone = request.contact.phone
            if request.contact.email:
                state.email = request.contact.email
        except Exception:
            logger.exception("LLM extraction failed; using fallback engine")
            llm_ok = False
            provider = "fallback"

    matches: list[dict] = []
    are_closest = False
    search_failed = False
    search_attempted = _searchable(state)
    if search_attempted:
        try:
            # Wider semantic pool, then hard-filter on known criteria —
            # semantic ranking alone shows over-budget/wrong-purpose stock.
            raw_matches, _embedding_provider, _store = (
                await search_listings_by_query(
                    request.tenantId, _search_query(state), 20, settings
                )
            )
            matches, are_closest = filter_matches(state, raw_matches)
        except (ApiSearchError, VectorStoreError):
            logger.warning("Listing search failed during qualify")
            search_failed = True

    # A viewing is only proposed once the buyer is qualified enough to act
    # on (intent + area) or a listing actually matched. A time mentioned
    # before that stays unproposed and qualification continues.
    if proposed_at is not None and not (_searchable(state) or matches):
        proposed_at = None
    proposed_listing_id: str | None = None
    if proposed_at is not None and matches:
        best = matches[0]
        if "id" in best or "listingId" in best:
            proposed_listing_id = str(
                best["id"] if "id" in best else best["listingId"]
            )

    contact_in_text = request.channel != "web"
    ask_contact = bool(
        request.channel == "web"
        and wants_contact(state, viewing_proposed=proposed_at is not None)
    )
    show_matches = bool(
        criteria_changed
        or not _searchable(prev_state)
        or _SEARCH_VERB_RE.search(latest_buyer)
    )
    reply_kwargs = dict(
        show_matches=show_matches,
        contact_in_text=contact_in_text,
        contact_just_saved=contact_just_saved,
        viewing_answer=viewing_answer,
        search_attempted=search_attempted,
    )

    if llm_ok:
        try:
            reply = await llm_reply(
                {
                    "conversation": [
                        {"role": m.role, "text": m.text}
                        for m in request.conversation
                    ],
                    "qualification": {
                        "intent": state.intent,
                        "budgetMinAed": state.budget_min_aed,
                        "budgetMaxAed": state.budget_max_aed,
                        "timeline": state.timeline,
                        "area": state.area,
                        "bedsNeeded": state.beds_needed,
                        "propertyType": state.property_type,
                        "complete": state.complete,
                    },
                    "coreKnown": search_attempted,
                    "matchedListings": matches[:3] if show_matches else [],
                    "matchedAreClosest": are_closest,
                    "searchFailed": search_failed,
                    "criteriaChanged": criteria_changed,
                    "bookingThisTurn": proposed_at is not None,
                    "contactJustSaved": contact_just_saved,
                    "contactName": state.name,
                    "viewingAnswer": viewing_answer,
                    "nextQuestion": next_question(
                        state,
                        matches_shown=bool(matches),
                        viewing_proposed=proposed_at is not None,
                        contact_in_text=contact_in_text,
                    ),
                    "proposedViewing": (
                        {
                            "scheduledAt": proposed_at.isoformat(),
                            "scheduledAtWords": format_viewing_words(
                                proposed_at, now
                            ),
                            "listingId": proposed_listing_id,
                        }
                        if proposed_at is not None
                        else None
                    ),
                },
                settings,
            )
            if not reply:
                raise ValueError("LLM returned an empty reply")
        except Exception:
            logger.exception("LLM reply failed; using fallback engine")
            provider = "fallback"
            reply = fallback_reply(
                state, matches, search_failed, proposed_at, now, are_closest,
                **reply_kwargs,
            )
    else:
        reply = fallback_reply(
            state, matches, search_failed, proposed_at, now, are_closest,
            **reply_kwargs,
        )

    score, _reasons = score_lead(
        intent=state.intent,
        budget_min_aed=state.budget_min_aed,
        budget_max_aed=state.budget_max_aed,
        timeline=state.timeline,
        area=state.area,
        beds_needed=state.beds_needed,
        contact_name=bool(state.name),
        contact_phone=bool(state.phone),
        contact_email=bool(state.email),
        matched_count=len(matches),
    )

    return QualifyResponse(
        reply=reply,
        provider=provider,
        qualification=Qualification(
            intent=state.intent,  # type: ignore[arg-type]
            budgetMinAed=state.budget_min_aed,
            budgetMaxAed=state.budget_max_aed,
            timeline=state.timeline,
            area=state.area,
            bedsNeeded=state.beds_needed,
            propertyType=state.property_type,
            complete=state.complete,
        ),
        score=score,
        # Cards only on turns that actually present listings; repeating
        # the same cards every turn reads as stale context.
        matchedListingIds=[
            str(listing["id"] if "id" in listing else listing["listingId"])
            for listing in (matches if show_matches else [])
            if "id" in listing or "listingId" in listing
        ],
        proposedViewing=(
            ProposedViewing(
                scheduledAt=proposed_at.isoformat(),
                listingId=proposed_listing_id,
            )
            if proposed_at is not None
            else None
        ),
        contact=Contact(name=state.name, phone=state.phone, email=state.email),
        matchedAreClosest=are_closest and show_matches,
        askContact=ask_contact,
    )
