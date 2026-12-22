"""Vector store selection: pgvector (default, via the api) or Pinecone.

Honest labelling contract:

- ``VECTOR_STORE=pgvector`` (default): search goes through the api's
  internal endpoint; the store label is "pgvector".
- ``VECTOR_STORE=pinecone`` with ``PINECONE_API_KEY`` and
  ``PINECONE_INDEX`` set: search queries Pinecone directly with
  namespace=tenantId; the store label is "pinecone".
- ``VECTOR_STORE=pinecone`` without both settings: falls back to the
  pgvector path and labels it "pgvector" — never claims Pinecone.

Embedding write path: the api still owns and stores pgvector embeddings.
Pinecone is an alternative read store populated explicitly through
``POST /embeddings/upsert`` (embeds the text here, upserts vector +
metadata under namespace=tenantId). Nothing dual-writes silently.

The Pinecone SDK is imported lazily, only when Pinecone is configured.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from .config import Settings

logger = logging.getLogger("ai-service.vector-store")


class VectorStoreError(Exception):
    """Vector store operation failed; message is safe to show clients."""


def pinecone_configured(settings: Settings) -> bool:
    return bool(
        settings.vector_store == "pinecone"
        and settings.pinecone_api_key
        and settings.pinecone_index
    )


def effective_store(settings: Settings) -> str:
    """The store that will actually answer: "pinecone" or "pgvector"."""
    return "pinecone" if pinecone_configured(settings) else "pgvector"


def _get_index(settings: Settings) -> Any:
    """Lazily build the Pinecone index client (SDK import stays local)."""
    from pinecone import Pinecone

    client = Pinecone(api_key=settings.pinecone_api_key)
    return client.Index(settings.pinecone_index)


def _match_to_dict(match: Any) -> dict:
    if isinstance(match, dict):
        match_id = match.get("id")
        score = match.get("score")
        metadata = match.get("metadata") or {}
    else:
        match_id = getattr(match, "id", None)
        score = getattr(match, "score", None)
        metadata = getattr(match, "metadata", None) or {}
    if not isinstance(metadata, dict):
        metadata = dict(metadata)
    return {
        "id": match_id,
        "listingId": metadata.get("listingId", match_id),
        "score": score,
        "metadata": metadata,
    }


def _query_pinecone(
    tenant_id: str, embedding: list[float], limit: int, settings: Settings
) -> list[dict]:
    index = _get_index(settings)
    response = index.query(
        vector=embedding,
        top_k=limit,
        namespace=tenant_id,
        include_metadata=True,
    )
    matches = (
        response.get("matches", [])
        if isinstance(response, dict)
        else getattr(response, "matches", []) or []
    )
    return [_match_to_dict(match) for match in matches]


def _upsert_pinecone(
    tenant_id: str,
    listing_id: str,
    text: str,
    embedding: list[float],
    settings: Settings,
) -> None:
    index = _get_index(settings)
    index.upsert(
        vectors=[
            {
                "id": listing_id,
                "values": embedding,
                "metadata": {
                    "tenantId": tenant_id,
                    "listingId": listing_id,
                    "text": text[:1000],
                },
            }
        ],
        namespace=tenant_id,
    )


async def search_pinecone(
    tenant_id: str, embedding: list[float], limit: int, settings: Settings
) -> list[dict]:
    """Query Pinecone (namespace=tenantId). Raises VectorStoreError."""
    try:
        return await asyncio.to_thread(
            _query_pinecone, tenant_id, embedding, limit, settings
        )
    except Exception as exc:
        logger.warning("Pinecone query failed: %s", exc)
        raise VectorStoreError("Listing search is unavailable") from exc


async def upsert_pinecone(
    tenant_id: str,
    listing_id: str,
    text: str,
    embedding: list[float],
    settings: Settings,
) -> None:
    """Upsert one listing vector (namespace=tenantId). Raises VectorStoreError."""
    try:
        await asyncio.to_thread(
            _upsert_pinecone, tenant_id, listing_id, text, embedding, settings
        )
    except Exception as exc:
        logger.warning("Pinecone upsert failed: %s", exc)
        raise VectorStoreError("Embedding upsert is unavailable") from exc
