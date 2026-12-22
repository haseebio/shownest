import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))


@pytest.fixture(autouse=True)
def no_provider_keys(monkeypatch):
    """Tests run the fallback/local paths: no real keys, ever."""
    for name in ("OPENAI_API_KEY", "GEMINI_API_KEY", "INTERNAL_API_KEY",
             "VECTOR_STORE", "PINECONE_API_KEY", "PINECONE_INDEX"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("API_URL", "http://api:4000")
