"""Environment configuration.

Settings are read from the environment on every call so tests (and a
restarted process) always see current values. No keys live in code.
"""

from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    api_url: str = "http://api:4000"
    internal_api_key: str | None = None
    openai_api_key: str | None = None
    gemini_api_key: str | None = None
    openai_model: str = "gpt-4o-mini"
    gemini_model: str = "gemini-2.0-flash"
    openai_embedding_model: str = "text-embedding-3-small"
    gemini_embedding_model: str = "models/text-embedding-004"
    api_timeout_seconds: float = 20.0
    llm_timeout_seconds: float = 12.0
    vector_store: str = "pgvector"
    pinecone_api_key: str | None = None
    pinecone_index: str | None = None

    @property
    def llm_provider(self) -> str:
        """Which LLM would answer right now: openai, gemini, or fallback."""
        if self.openai_api_key:
            return "openai"
        if self.gemini_api_key:
            return "gemini"
        return "fallback"

    @property
    def embedding_provider(self) -> str:
        """Which embedding provider would answer: openai, gemini, or local."""
        if self.openai_api_key:
            return "openai"
        if self.gemini_api_key:
            return "gemini"
        return "local"


def _clean(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    return value or None


def _float_env(name: str, default: float) -> float:
    raw = _clean(os.environ.get(name))
    if raw is None:
        return default
    try:
        parsed = float(raw)
    except ValueError:
        return default
    return parsed if parsed > 0 else default


def get_settings() -> Settings:
    return Settings(
        api_url=(_clean(os.environ.get("API_URL")) or "http://api:4000").rstrip("/"),
        internal_api_key=_clean(os.environ.get("INTERNAL_API_KEY")),
        openai_api_key=_clean(os.environ.get("OPENAI_API_KEY")),
        gemini_api_key=_clean(os.environ.get("GEMINI_API_KEY")),
        openai_model=_clean(os.environ.get("OPENAI_MODEL")) or "gpt-4o-mini",
        gemini_model=_clean(os.environ.get("GEMINI_MODEL")) or "gemini-2.0-flash",
        openai_embedding_model=(
            _clean(os.environ.get("OPENAI_EMBEDDING_MODEL"))
            or "text-embedding-3-small"
        ),
        gemini_embedding_model=(
            _clean(os.environ.get("GEMINI_EMBEDDING_MODEL"))
            or "models/text-embedding-004"
        ),
        api_timeout_seconds=_float_env("API_TIMEOUT_SECONDS", 20.0),
        llm_timeout_seconds=_float_env("LLM_TIMEOUT_SECONDS", 12.0),
        vector_store=(_clean(os.environ.get("VECTOR_STORE")) or "pgvector").lower(),
        pinecone_api_key=_clean(os.environ.get("PINECONE_API_KEY")),
        pinecone_index=_clean(os.environ.get("PINECONE_INDEX")),
    )
