"""Client for the api's internal listing search.

The api owns the database (pgvector); ai-service only sends an embedding
and receives tenant-scoped results. Every call has a timeout and failures
raise ApiSearchError with a clean message — never a stack trace to clients.
"""

from __future__ import annotations

import logging

import httpx

from .config import Settings
from .embeddings import embed_text
from .vector_store import effective_store, search_pinecone

logger = logging.getLogger("ai-service.api-client")


class ApiSearchError(Exception):
    """Upstream api search failed; message is safe to show clients."""


async def search_listings(
    tenant_id: str,
    embedding: list[float],
    limit: int,
    settings: Settings,
    transport: httpx.AsyncBaseTransport | None = None,
) -> list[dict]:
    """POST {API_URL}/internal/search {tenantId, embedding, limit}.

    Authenticated with the x-internal-key header when INTERNAL_API_KEY is
    configured. Accepts either {"results": [...]} or a bare list back.
    """
    headers = {"content-type": "application/json"}
    if settings.internal_api_key:
        headers["x-internal-key"] = settings.internal_api_key
    try:
        # trust_env=False: internal service calls must never route through
        # HTTP_PROXY-style environment proxies.
        async with httpx.AsyncClient(
            timeout=settings.api_timeout_seconds,
            transport=transport,
            trust_env=False,
        ) as client:
            response = await client.post(
                f"{settings.api_url}/internal/search",
                json={"tenantId": tenant_id, "embedding": embedding, "limit": limit},
                headers=headers,
            )
    except httpx.InvalidURL as exc:
        logger.warning("Api search URL invalid: %s", exc)
        raise ApiSearchError("Listing search is unavailable") from exc
    except httpx.TimeoutException as exc:
        raise ApiSearchError("Listing search timed out") from exc
    except httpx.HTTPError as exc:
        logger.warning("Api search request failed: %s", exc)
        raise ApiSearchError("Listing search is unavailable") from exc

    if response.status_code != 200:
        logger.warning(
            "Api search returned %s: %s", response.status_code, response.text[:200]
        )
        raise ApiSearchError("Listing search is unavailable")
    try:
        payload = response.json()
    except ValueError as exc:
        raise ApiSearchError("Listing search returned an invalid response") from exc

    results = payload.get("results") if isinstance(payload, dict) else payload
    if not isinstance(results, list):
        raise ApiSearchError("Listing search returned an invalid response")
    return [item for item in results if isinstance(item, dict)]


async def search_listings_by_query(
    tenant_id: str, query: str, limit: int, settings: Settings
) -> tuple[list[dict], str, str]:
    """Embed the query, search, return (results, provider, store).

    Store is "pinecone" only when Pinecone is fully configured; otherwise
    the api pgvector path answers and is labelled "pgvector".
    """
    embedding, provider = await embed_text(query, settings)
    if effective_store(settings) == "pinecone":
        results = await search_pinecone(tenant_id, embedding, limit, settings)
        return results, provider, "pinecone"
    results = await search_listings(tenant_id, embedding, limit, settings)
    return results, provider, "pgvector"
