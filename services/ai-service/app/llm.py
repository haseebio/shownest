"""LangChain LLM path (OpenAI or Gemini), imported lazily.

Only constructed when the matching API key is configured. Structured
output extracts qualification fields into a pydantic schema; reply
generation is grounded in retrieved listings supplied in the prompt.
Any failure here is caught by the caller, which falls back to the
deterministic engine and labels the provider "fallback" honestly.
"""

from __future__ import annotations

import asyncio
import json
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from .config import Settings
from .models import ConversationMessage
from .viewing import DUBAI, now_dubai


# Reply length standard (Haseeb, Dec 16): short and to the point, no
# exaggeration. Prompt rules state it; the token cap enforces a hard
# ceiling on top. 55 words is ~75 tokens, but listing titles/prices are
# token-heavy, so the cap leaves headroom without allowing a paragraph.
REPLY_MAX_SENTENCES = 3
REPLY_MAX_WORDS = 55
REPLY_MAX_TOKENS = 180

REPLY_STYLE_RULES = (
    f"Length limit: at most {REPLY_MAX_SENTENCES} short sentences and "
    f"about {REPLY_MAX_WORDS} words in total. Plain, factual tone — no "
    "hype or exaggeration, no adjectives like stunning, amazing, "
    "perfect or incredible, no exclamation marks. Mention at most 3 "
    "listings, each with title, area, price and beds only. "
)


class LLMExtraction(BaseModel):
    """Structured qualification extraction schema for the LLM."""

    intent: Literal["buy", "rent"] | None = None
    budgetMinAed: int | None = Field(default=None, gt=0)
    budgetMaxAed: int | None = Field(default=None, gt=0)
    timeline: str | None = None
    area: str | None = None
    bedsNeeded: int | None = Field(default=None, ge=0, le=50)
    propertyType: Literal["apartment", "villa", "townhouse", "office"] | None = None
    contactName: str | None = None
    contactPhone: str | None = None
    contactEmail: str | None = None
    # ISO 8601 with timezone, only when the buyer proposed a viewing time.
    proposedViewingAt: str | None = None


def build_chat_model(settings: Settings, max_output_tokens: int | None = None):
    """Construct the configured LangChain chat model (lazy imports).

    max_output_tokens caps reply generation (extraction stays uncapped:
    structured output must not be truncated mid-schema).
    """
    if settings.llm_provider == "openai":
        from langchain_openai import ChatOpenAI

        return ChatOpenAI(
            model=settings.openai_model,
            openai_api_key=settings.openai_api_key,
            temperature=0,
            max_retries=1,
            max_tokens=max_output_tokens,
        )
    if settings.llm_provider == "gemini":
        from langchain_google_genai import ChatGoogleGenerativeAI

        return ChatGoogleGenerativeAI(
            model=settings.gemini_model,
            google_api_key=settings.gemini_api_key,
            temperature=0,
            timeout=settings.llm_timeout_seconds,
            max_retries=1,
            max_output_tokens=max_output_tokens,
        )
    raise RuntimeError("No LLM provider configured")


def _transcript(conversation: list[ConversationMessage]) -> str:
    return "\n".join(f"{message.role}: {message.text}" for message in conversation)


async def llm_extract(
    conversation: list[ConversationMessage],
    settings: Settings,
    now: datetime | None = None,
) -> LLMExtraction:
    from langchain_core.messages import HumanMessage, SystemMessage

    current = (now or now_dubai()).astimezone(DUBAI)
    model = build_chat_model(settings)
    structured = model.with_structured_output(LLMExtraction)
    result = await asyncio.wait_for(
        structured.ainvoke(
            [
                SystemMessage(
                    content=(
                        "Extract real-estate buyer qualification fields from the "
                        "conversation. The buyer's LATEST explicit criteria "
                        "win: a new search (for example 'show me villas for "
                        "rent') replaces earlier area, budget and beds that "
                        "it does not restate. Use only what the buyer actually said; "
                        "leave unknown fields null. Budgets are in AED (rent is "
                        "yearly). Never invent values. "
                        f"The current time in Dubai is {current.isoformat()} "
                        "(Asia/Dubai). If the buyer proposed a viewing time "
                        "(for example 'tomorrow at 5pm' or 'Saturday 11am'), "
                        "set proposedViewingAt to that moment as ISO 8601 "
                        "with timezone offset +04:00, resolved relative to "
                        "the current Dubai time. A day with no time is not "
                        "a proposal; leave proposedViewingAt null then."
                    )
                ),
                HumanMessage(content=_transcript(conversation)),
            ]
        ),
        timeout=settings.llm_timeout_seconds + 5,
    )
    if isinstance(result, LLMExtraction):
        return result
    return LLMExtraction.model_validate(result)


async def llm_reply(context: dict, settings: Settings) -> str:
    from langchain_core.messages import HumanMessage, SystemMessage

    model = build_chat_model(settings, max_output_tokens=REPLY_MAX_TOKENS)
    response = await asyncio.wait_for(
        model.ainvoke(
            [
                SystemMessage(
                    content=REPLY_STYLE_RULES + (
                        "You are ShowNest's qualification assistant for a Dubai "
                        "real-estate agent, replying on WhatsApp. Rules: ask at "
                        "most ONE question; if nextQuestion is provided, ask it "
                        "exactly as the question — never ask about a field "
                        "already present in qualification (intent, budget, "
                        "area, timeline, bedsNeeded), the buyer already "
                        "answered it. "
                        "Mention listings ONLY from matchedListings, using their "
                        "exact title, area and price — never invent listings, "
                        "prices or facts. If matchedAreClosest is true, say "
                        "honestly there is no exact match and these are the "
                        "closest options; never claim they fit the budget or "
                        "criteria. If matchedListings is empty and "
                        "coreKnown is true and criteriaChanged is true, say "
                        "honestly that no current listings match and ask "
                        "whether to adjust budget or area. Never summarise "
                        "or repeat the buyer's criteria back. Never mention "
                        "a viewing unless bookingThisTurn is true or "
                        "viewingAnswer is provided; if viewingAnswer is "
                        "provided, answer with it and nothing else. If "
                        "contactJustSaved is true, thank the buyer by "
                        "contactName once for saving their details. If "
                        "proposedViewing is provided, confirm that exact "
                        "proposed time in words and say the agent will "
                        "confirm the viewing; never claim it is already "
                        "booked."
                    )
                ),
                HumanMessage(content=json.dumps(context, ensure_ascii=False)),
            ]
        ),
        timeout=settings.llm_timeout_seconds + 5,
    )
    return _response_text(response)


def _response_text(response) -> str:
    content = response.content
    if isinstance(content, str):
        return content.strip()
    parts = [
        part.get("text", "") if isinstance(part, dict) else str(part)
        for part in content
    ]
    return "".join(parts).strip()


async def llm_followup(context: dict, settings: Settings) -> str:
    """Write one follow-up/reminder WhatsApp message from supplied facts."""
    from langchain_core.messages import HumanMessage, SystemMessage

    model = build_chat_model(settings, max_output_tokens=REPLY_MAX_TOKENS)
    response = await asyncio.wait_for(
        model.ainvoke(
            [
                SystemMessage(
                    content=REPLY_STYLE_RULES + (
                        "You write one short WhatsApp follow-up "
                        "message for a Dubai real-estate agent. The step is "
                        "reminder_24h (viewing in about a day), reminder_2h "
                        "(viewing in about 2 hours), or followup_next_day "
                        "(the day after a viewing). Use ONLY the facts "
                        "provided (leadName, listingTitle, viewingAtWords, "
                        "agencyName); never invent a listing, price, time, "
                        "or name. If viewingAtWords is provided, include it "
                        "exactly. For followup_next_day, end with an "
                        "opt-out line: 'Reply STOP to opt out.' Keep it to "
                        "2-3 short sentences, no markdown, no emojis. "
                        "Output only the message text."
                    )
                ),
                HumanMessage(content=json.dumps(context, ensure_ascii=False)),
            ]
        ),
        timeout=settings.llm_timeout_seconds + 5,
    )
    return _response_text(response)
