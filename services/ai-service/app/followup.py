"""Follow-up / reminder message templates (Phase 3).

Short, friendly, WhatsApp-appropriate. Templates use only facts the caller
supplied (name, listing title, viewing time, agency) — nothing invented.
The next-day follow-up always carries an opt-out line. When an LLM key is
configured the LLM writes the message under the same contract (see
app/llm.py); on any LLM failure these templates answer and the provider is
labelled "fallback".
"""

from __future__ import annotations

import logging
from datetime import datetime

from .config import Settings
from .llm import llm_followup
from .models import FollowupRequest, FollowupResponse
from .viewing import DUBAI, format_viewing_words

logger = logging.getLogger("ai-service.followup")

STEPS = ("reminder_24h", "reminder_2h", "followup_next_day")

OPT_OUT_LINE = "Reply STOP to opt out."


def _greeting(lead_name: str | None) -> str:
    name = (lead_name or "").strip()
    return f"Hi {name}," if name else "Hi there,"


def _sign_off(agency_name: str | None) -> str:
    agency = (agency_name or "").strip()
    return f" — {agency}" if agency else ""


def template_followup(
    step: str,
    lead_name: str | None = None,
    listing_title: str | None = None,
    viewing_at: datetime | None = None,
    agency_name: str | None = None,
) -> str:
    """Deterministic message for one follow-up step."""
    greeting = _greeting(lead_name)
    title = (listing_title or "").strip()
    property_phrase = f" of {title}" if title else ""
    when = ""
    if viewing_at is not None:
        when = f" on {format_viewing_words(viewing_at.astimezone(DUBAI))}"
    sign_off = _sign_off(agency_name)

    if step == "reminder_24h":
        return (
            f"{greeting} a quick reminder about your viewing"
            f"{property_phrase}{when}. Reply here if you need to "
            f"reschedule.{sign_off}"
        )
    if step == "reminder_2h":
        return (
            f"{greeting} see you soon — your viewing{property_phrase} "
            f"is in about 2 hours{when}. Reply here if anything "
            f"changes.{sign_off}"
        )
    if step == "followup_next_day":
        return (
            f"{greeting} hope your viewing{property_phrase}{when} went "
            f"well. Would you like to take the next step, or shall I "
            f"send similar options?{sign_off} {OPT_OUT_LINE}"
        )
    raise ValueError(f"Unknown follow-up step: {step}")


async def generate_followup(
    request: FollowupRequest, settings: Settings
) -> FollowupResponse:
    """LLM message when a key is configured, template otherwise.

    Any LLM failure (or an empty reply) falls back to the template and is
    labelled "fallback" — the provider always says what actually wrote it.
    """
    viewing_at = request.viewingAt
    if viewing_at is not None and viewing_at.tzinfo is None:
        viewing_at = viewing_at.replace(tzinfo=DUBAI)
    provider = settings.llm_provider
    if provider != "fallback":
        try:
            message = await llm_followup(
                {
                    "step": request.step,
                    "leadName": request.leadName,
                    "listingTitle": request.listingTitle,
                    "viewingAtWords": (
                        format_viewing_words(viewing_at)
                        if viewing_at is not None
                        else None
                    ),
                    "agencyName": request.agencyName,
                },
                settings,
            )
            if not message:
                raise ValueError("LLM returned an empty message")
            if request.step == "followup_next_day" and "STOP" not in message:
                message = f"{message} {OPT_OUT_LINE}"
            return FollowupResponse(message=message, provider=provider)
        except Exception:
            logger.exception("LLM follow-up failed; using template")
    return FollowupResponse(
        message=template_followup(
            request.step,
            lead_name=request.leadName,
            listing_title=request.listingTitle,
            viewing_at=viewing_at,
            agency_name=request.agencyName,
        ),
        provider="fallback",
    )
