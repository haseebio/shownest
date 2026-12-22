"""Embeddings: OpenAI, Gemini, or a local deterministic fallback.

Provider selection is by environment key presence. The returned provider
label always names what actually produced the vector: if a configured
provider errors or returns the wrong dimension, we fall back to the local
embedding and label it "local" — never claim a provider that did not answer.

The local embedding is a hashing vectorizer (word unigrams + bigrams,
signed feature hashing, L2-normalized, 1536-dim to match pgvector schema).
Same text always yields the same vector; texts sharing vocabulary land
closer in cosine space. It is good enough for demo retrieval without keys
and is honestly labelled — it is not a semantic model.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import math
import re
from collections import Counter

from .config import Settings

logger = logging.getLogger("ai-service.embeddings")

EMBEDDING_DIM = 1536
_TOKEN_RE = re.compile(r"[a-z0-9]+")


def local_embedding(text: str) -> list[float]:
    tokens = _TOKEN_RE.findall(text.lower())
    features: Counter[str] = Counter(tokens)
    for first, second in zip(tokens, tokens[1:]):
        features[f"{first} {second}"] += 1

    vector = [0.0] * EMBEDDING_DIM
    for feature, count in features.items():
        digest = hashlib.blake2b(feature.encode("utf-8"), digest_size=16).digest()
        index = int.from_bytes(digest[:8], "little") % EMBEDDING_DIM
        sign = 1.0 if digest[8] % 2 == 0 else -1.0
        vector[index] += sign * (1.0 + math.log(count))
    return _normalize(vector)


def _normalize(vector: list[float]) -> list[float]:
    norm = math.sqrt(sum(value * value for value in vector))
    if norm == 0.0:
        return vector
    return [value / norm for value in vector]


async def _openai_embedding(text: str, settings: Settings) -> list[float]:
    from langchain_openai import OpenAIEmbeddings

    client = OpenAIEmbeddings(
        model=settings.openai_embedding_model,
        dimensions=EMBEDDING_DIM,
        openai_api_key=settings.openai_api_key,
        request_timeout=settings.llm_timeout_seconds,
        max_retries=1,
    )
    return await asyncio.wait_for(
        client.aembed_query(text), timeout=settings.llm_timeout_seconds + 5
    )


async def _gemini_embedding(text: str, settings: Settings) -> list[float]:
    from langchain_google_genai import GoogleGenerativeAIEmbeddings

    client = GoogleGenerativeAIEmbeddings(
        model=settings.gemini_embedding_model,
        google_api_key=settings.gemini_api_key,
    )
    return await asyncio.wait_for(
        client.aembed_query(text, output_dimensionality=EMBEDDING_DIM),
        timeout=settings.llm_timeout_seconds + 5,
    )


async def embed_text(text: str, settings: Settings) -> tuple[list[float], str]:
    """Embed text, returning (vector, provider-that-actually-answered)."""
    provider = settings.embedding_provider
    if provider == "local":
        return local_embedding(text), "local"
    try:
        if provider == "openai":
            vector = await _openai_embedding(text, settings)
        else:
            vector = await _gemini_embedding(text, settings)
    except Exception:
        logger.exception("Embedding provider %s failed; using local", provider)
        return local_embedding(text), "local"
    if len(vector) != EMBEDDING_DIM:
        logger.warning(
            "Embedding provider %s returned %d dims, expected %d; using local",
            provider,
            len(vector),
            EMBEDDING_DIM,
        )
        return local_embedding(text), "local"
    return _normalize([float(value) for value in vector]), provider
