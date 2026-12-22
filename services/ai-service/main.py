"""ShowNest ai-service — Phase 4 AI brain + data pipeline.

Stateless: the api orchestrates and owns all database writes; this service
never touches the DB. It qualifies buyers (including viewing-time
proposals), embeds text, searches listings through the api's internal
endpoint, scores leads, writes follow-up/reminder messages, and estimates
viewing no-show risk, cleans listing data, computes market
stats, and renders the weekly PDF report. Provider labels in every response say what actually
answered (openai / gemini / fallback for chat, openai / gemini / local
for embeddings).
"""

from __future__ import annotations

import logging

from fastapi import FastAPI, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api_client import ApiSearchError, search_listings_by_query
from app.config import get_settings
from app.embeddings import embed_text
from app.followup import generate_followup
from app.models import (
    CleanRequest,
    CleanResponse,
    EmbedRequest,
    EmbedResponse,
    EmbeddingUpsertRequest,
    EmbeddingUpsertResponse,
    FollowupRequest,
    FollowupResponse,
    HealthResponse,
    MarketStatsRequest,
    MarketStatsResponse,
    NoShowRiskRequest,
    NoShowRiskResponse,
    QualifyRequest,
    QualifyResponse,
    ScoreRequest,
    ScoreResponse,
    SearchRequest,
    SearchResponse,
)
from app.no_show import no_show_risk
from app.pipeline import clean_rows, market_stats
from app.reports import ReportUpstreamError, fetch_weekly_analytics, render_weekly_pdf
from app.vector_store import VectorStoreError, pinecone_configured, upsert_pinecone
from app.qualification import qualify
from app.scoring import score_lead

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("ai-service")

app = FastAPI(title="ShowNest ai-service", version="0.4.0")


def _error(status: int, code: str, message: str, details=None) -> JSONResponse:
    body: dict = {"error": {"code": code, "message": message}}
    if details is not None:
        body["error"]["details"] = details
    return JSONResponse(status_code=status, content=body)


@app.exception_handler(ApiSearchError)
async def _api_search_error(_request: Request, exc: ApiSearchError) -> JSONResponse:
    return _error(502, "listing_search_unavailable", str(exc))


@app.exception_handler(VectorStoreError)
async def _vector_store_error(_request: Request, exc: VectorStoreError) -> JSONResponse:
    return _error(502, "listing_search_unavailable", str(exc))


@app.exception_handler(ReportUpstreamError)
async def _report_error(_request: Request, exc: ReportUpstreamError) -> JSONResponse:
    return _error(502, "weekly_report_unavailable", str(exc))


@app.exception_handler(StarletteHTTPException)
async def _http_error(_request: Request, exc: StarletteHTTPException) -> JSONResponse:
    return _error(exc.status_code, "http_error", str(exc.detail))


@app.exception_handler(RequestValidationError)
async def _validation_error(
    _request: Request, exc: RequestValidationError
) -> JSONResponse:
    details = [
        {"field": ".".join(str(part) for part in err["loc"]), "message": err["msg"]}
        for err in exc.errors()
    ]
    return _error(422, "validation_error", "Invalid request", details)


@app.exception_handler(Exception)
async def _unhandled(_request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled error")
    return _error(500, "internal_error", "Something went wrong")


@app.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    return HealthResponse(provider=get_settings().llm_provider)


@app.post("/embed", response_model=EmbedResponse)
async def embed(request: EmbedRequest) -> EmbedResponse:
    embedding, provider = await embed_text(request.text, get_settings())
    return EmbedResponse(embedding=embedding, provider=provider)


@app.post("/search", response_model=SearchResponse)
async def search(request: SearchRequest) -> SearchResponse:
    results, provider, store = await search_listings_by_query(
        request.tenantId, request.query, request.limit, get_settings()
    )
    return SearchResponse(results=results, provider=provider, store=store)


@app.post("/score", response_model=ScoreResponse)
def score(request: ScoreRequest) -> ScoreResponse:
    value, reasons = score_lead(
        intent=request.intent,
        budget_min_aed=request.budgetMinAed,
        budget_max_aed=request.budgetMaxAed,
        timeline=request.timeline,
        area=request.area,
        beds_needed=request.bedsNeeded,
        has_contact=request.hasContact,
        matched_count=request.matchedCount,
    )
    return ScoreResponse(score=value, reasons=reasons)


@app.post("/qualify", response_model=QualifyResponse)
async def qualify_endpoint(request: QualifyRequest) -> QualifyResponse:
    return await qualify(request, get_settings())


@app.post("/followup", response_model=FollowupResponse)
async def followup(request: FollowupRequest) -> FollowupResponse:
    return await generate_followup(request, get_settings())


@app.post("/no-show-risk", response_model=NoShowRiskResponse)
def no_show(request: NoShowRiskRequest) -> NoShowRiskResponse:
    risk, reasons = no_show_risk(
        score=request.score,
        timeline=request.timeline,
        has_contact=request.hasContact,
        lead_age_hours=request.leadAgeHours,
        viewing_lead_hours=request.viewingLeadHours,
    )
    return NoShowRiskResponse(risk=risk, reasons=reasons)



@app.post("/pipeline/clean", response_model=CleanResponse)
def pipeline_clean(request: CleanRequest) -> CleanResponse:
    cleaned, flagged = clean_rows(request.rows)
    return CleanResponse(cleaned=cleaned, flagged=flagged)


@app.post("/pipeline/market-stats", response_model=MarketStatsResponse)
def pipeline_market_stats(request: MarketStatsRequest) -> MarketStatsResponse:
    listings = [listing.model_dump() for listing in request.listings]
    return MarketStatsResponse(items=market_stats(listings))


@app.get("/reports/weekly.pdf")
async def weekly_report_pdf(
    tenantId: str = Query(min_length=1, max_length=200),
) -> Response:
    payload = await fetch_weekly_analytics(tenantId, get_settings())
    pdf_bytes = render_weekly_pdf(payload)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": 'attachment; filename="shownest-weekly-report.pdf"'
        },
    )


@app.post("/embeddings/upsert", response_model=EmbeddingUpsertResponse)
async def embeddings_upsert(
    request: EmbeddingUpsertRequest,
) -> EmbeddingUpsertResponse:
    settings = get_settings()
    if not pinecone_configured(settings):
        return _error(
            503,
            "vector_store_not_configured",
            "Pinecone is not configured; the api pgvector store remains the "
            "embedding write path",
        )
    embedding, provider = await embed_text(request.text, settings)
    await upsert_pinecone(
        request.tenantId, request.listingId, request.text, embedding, settings
    )
    return EmbeddingUpsertResponse(
        listingId=request.listingId,
        store="pinecone",
        provider=provider,
        upserted=True,
    )
