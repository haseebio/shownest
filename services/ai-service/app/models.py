"""Pydantic request/response models — the structured JSON contract."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

Intent = Literal["buy", "rent"]


class HealthResponse(BaseModel):
    status: str = "ok"
    service: str = "ai-service"
    phase: int = 4
    provider: str


class EmbedRequest(BaseModel):
    text: str = Field(min_length=1, max_length=8000)


class EmbedResponse(BaseModel):
    embedding: list[float]
    provider: str


class SearchRequest(BaseModel):
    tenantId: str = Field(min_length=1, max_length=200)
    query: str = Field(min_length=1, max_length=2000)
    limit: int = Field(default=5, ge=1, le=20)


class SearchResponse(BaseModel):
    results: list[dict]
    provider: str
    store: str = "pgvector"


class ScoreRequest(BaseModel):
    intent: Intent | None = None
    budgetMinAed: int | None = Field(default=None, gt=0)
    budgetMaxAed: int | None = Field(default=None, gt=0)
    timeline: str | None = Field(default=None, max_length=100)
    area: str | None = Field(default=None, max_length=200)
    bedsNeeded: int | None = Field(default=None, ge=0, le=50)
    hasContact: bool = False
    matchedCount: int = Field(default=0, ge=0)

    @model_validator(mode="after")
    def _budget_order(self) -> "ScoreRequest":
        if (
            self.budgetMinAed is not None
            and self.budgetMaxAed is not None
            and self.budgetMinAed > self.budgetMaxAed
        ):
            raise ValueError("budgetMinAed must not exceed budgetMaxAed")
        return self


class ScoreResponse(BaseModel):
    score: int = Field(ge=0, le=100)
    reasons: list[str]


class ConversationMessage(BaseModel):
    role: Literal["buyer", "ai", "system"]
    text: str = Field(min_length=1, max_length=4000)


class Contact(BaseModel):
    name: str | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, max_length=50)
    email: str | None = Field(default=None, max_length=320)


class QualifyRequest(BaseModel):
    tenantId: str = Field(min_length=1, max_length=200)
    conversation: list[ConversationMessage] = Field(min_length=1, max_length=100)
    contact: Contact = Field(default_factory=Contact)
    # "web" buyers get an inline contact form, so the reply text must not
    # also ask for contact (duplicate ask, Dec 17). WhatsApp has no form:
    # the reply text asks. Default keeps older callers working.
    channel: Literal["web", "whatsapp"] = "whatsapp"


class Qualification(BaseModel):
    intent: Intent | None = None
    budgetMinAed: int | None = None
    budgetMaxAed: int | None = None
    timeline: str | None = None
    area: str | None = None
    bedsNeeded: int | None = None
    propertyType: str | None = None
    complete: bool = False


class ProposedViewing(BaseModel):
    scheduledAt: str  # ISO 8601 with timezone (Asia/Dubai, +04:00)
    listingId: str | None = None


class QualifyResponse(BaseModel):
    reply: str
    provider: str
    qualification: Qualification
    score: int = Field(ge=0, le=100)
    matchedListingIds: list[str]
    proposedViewing: ProposedViewing | None = None
    # Contact the buyer actually gave in chat (or supplied); api stores it
    # on the lead. Never invented — nulls when unknown/declined.
    contact: Contact = Field(default_factory=Contact)
    # True when shown listings are closest alternatives, not exact matches.
    matchedAreClosest: bool = False
    # True when the web chat should show its inline contact form now.
    # The reply text does not repeat the ask on web (one ask only).
    askContact: bool = False


FollowupStep = Literal["reminder_24h", "reminder_2h", "followup_next_day"]


class FollowupRequest(BaseModel):
    step: FollowupStep
    leadName: str | None = Field(default=None, max_length=200)
    listingTitle: str | None = Field(default=None, max_length=300)
    viewingAt: datetime | None = None
    agencyName: str | None = Field(default=None, max_length=200)


class FollowupResponse(BaseModel):
    message: str
    provider: str


class NoShowRiskRequest(BaseModel):
    score: int = Field(ge=0, le=100)
    timeline: str | None = Field(default=None, max_length=100)
    hasContact: bool
    leadAgeHours: float | None = Field(default=None, ge=0)
    viewingLeadHours: float | None = None


class NoShowRiskResponse(BaseModel):
    risk: int = Field(ge=0, le=100)
    reasons: list[str]



class CleanRequest(BaseModel):
    rows: list[dict] = Field(max_length=1000)


class FlaggedRow(BaseModel):
    row: dict
    reasons: list[str]


class CleanResponse(BaseModel):
    cleaned: list[dict]
    flagged: list[FlaggedRow]


class MarketListing(BaseModel):
    area: str = Field(min_length=1, max_length=200)
    type: str = Field(min_length=1, max_length=50)
    purpose: str = Field(min_length=1, max_length=50)
    priceAed: int = Field(gt=0)


class MarketStatsRequest(BaseModel):
    listings: list[MarketListing] = Field(max_length=10000)


class MarketStatItem(BaseModel):
    area: str
    type: str
    purpose: str
    medianPriceAed: int | float
    meanPriceAed: int | float
    listingCount: int


class MarketStatsResponse(BaseModel):
    items: list[MarketStatItem]


class EmbeddingUpsertRequest(BaseModel):
    tenantId: str = Field(min_length=1, max_length=200)
    listingId: str = Field(min_length=1, max_length=200)
    text: str = Field(min_length=1, max_length=8000)


class EmbeddingUpsertResponse(BaseModel):
    listingId: str
    store: str
    provider: str
    upserted: bool
