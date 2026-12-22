"""Phase 2 ai-service tests: fallback engine, scoring, embeddings, endpoints.

All provider keys are cleared by conftest, so these tests prove the
no-keys demo path. Api search is mocked; no network, no fabricated
accuracy claims.
"""

import asyncio
import json
import math

import httpx
import pytest
from fastapi.testclient import TestClient

import main
from app import qualification
from app.api_client import ApiSearchError, search_listings
from app.config import Settings
from app.embeddings import EMBEDDING_DIM, local_embedding
from app.extraction import extract_state
from app.models import Contact, ConversationMessage
from app.scoring import LeadScoringPipeline, lead_features, score_lead

client = TestClient(main.app)

FAKE_LISTINGS = [
    {
        "id": "listing-1",
        "title": "Marina View Apartment",
        "area": "Dubai Marina",
        "purpose": "rent",
        "priceAed": 85000,
        "beds": 2,
    },
    {
        "id": "listing-2",
        "title": "Harbour Light Apartment",
        "area": "Dubai Marina",
        "purpose": "rent",
        "priceAed": 92000,
        "beds": 2,
    },
]


def buyer(text):
    return ConversationMessage(role="buyer", text=text)


def state_of(*texts, contact=None):
    return extract_state([buyer(t) for t in texts], contact or Contact())


# ---------------------------------------------------------------- extraction


@pytest.mark.parametrize(
    "text,expected_min,expected_max",
    [
        ("My budget is 1.5m", 1_500_000, 1_500_000),
        ("Budget AED 1,500,000", 1_500_000, 1_500_000),
        ("I can do 90k per year", 90_000, 90_000),
        ("between 80k and 100k", 80_000, 100_000),
        ("80-100k yearly", 80_000, 100_000),
        ("1.2m to 1.5m", 1_200_000, 1_500_000),
        ("under 120k", None, 120_000),
        ("up to 2 million", None, 2_000_000),
        ("at least 1 million", 1_000_000, None),
        ("budget 1500000", 1_500_000, 1_500_000),
    ],
)
def test_budget_formats(text, expected_min, expected_max):
    state = state_of(text)
    assert state.budget_min_aed == expected_min
    assert state.budget_max_aed == expected_max


def test_beds_area_and_no_false_budget():
    state = state_of("I want a 2 bed in Marina")
    assert state.beds_needed == 2
    assert state.area == "Dubai Marina"
    assert state.budget_min_aed is None and state.budget_max_aed is None


def test_studio_and_alias_area():
    state = state_of("studio in JVC")
    assert state.beds_needed == 0
    assert state.area == "Jumeirah Village Circle"


def test_free_text_area():
    state = state_of("looking around Al Furjan")
    assert state.area == "Al Furjan"


@pytest.mark.parametrize(
    "text,expected",
    [
        ("I need it asap", "asap"),
        ("moving this month", "this month"),
        ("in 3 months", "3 months"),
        ("within six months", "6 months"),
        ("next year sometime", "next year"),
    ],
)
def test_timeline(text, expected):
    assert state_of(text).timeline == expected


def test_intent_correction_wins():
    state = state_of("I want to rent", "actually I want to buy")
    assert state.intent == "buy"


def test_phone_is_not_a_budget():
    state = state_of("call me on 0501234567")
    assert state.phone is not None
    assert state.budget_min_aed is None and state.budget_max_aed is None


def test_contact_extraction():
    state = state_of("My name is Ahmed Khan, my number is +971 50 123 4567")
    assert state.name == "Ahmed Khan"
    assert state.phone is not None and "50" in state.phone


# ------------------------------------------------------------------- scoring


def test_score_empty_is_low_with_reasons():
    score, reasons = score_lead()
    assert score == 0
    assert len(reasons) >= 6


def test_score_full_is_100():
    score, reasons = score_lead(
        intent="rent",
        budget_min_aed=80000,
        budget_max_aed=100000,
        timeline="asap",
        area="Dubai Marina",
        beds_needed=2,
        has_contact=True,
        matched_count=3,
    )
    assert score == 100
    assert any("+20" in reason for reason in reasons)


def test_score_partial_bounds():
    score, _ = score_lead(intent="buy", budget_max_aed=1500000, matched_count=1)
    assert 0 < score < 100


def test_pipeline_untrained_raises_and_features_shape():
    pipeline = LeadScoringPipeline()
    features = lead_features(intent="rent", area="Dubai Marina", has_contact=True)
    assert len(features) == 10
    assert not pipeline.is_trained
    with pytest.raises(RuntimeError):
        pipeline.predict_score(features)


def test_pipeline_interface_smoke():
    # Interface smoke only: verifies train/predict wiring and bounds.
    # No accuracy claim — real training waits for real outcomes (Phase 4).
    rows = [[float(i)] * 10 for i in range(20)]
    outcomes = [0] * 10 + [1] * 10
    pipeline = LeadScoringPipeline()
    pipeline.train(rows, outcomes)
    assert pipeline.is_trained
    assert 0 <= pipeline.predict_score([15.0] * 10) <= 100


# ---------------------------------------------------------------- embeddings


def _cosine(a, b):
    return sum(x * y for x, y in zip(a, b))


def test_local_embedding_dimension_determinism_norm():
    first = local_embedding("2 bed apartment in Dubai Marina")
    second = local_embedding("2 bed apartment in Dubai Marina")
    assert len(first) == EMBEDDING_DIM == 1536
    assert first == second
    assert math.isclose(math.sqrt(sum(v * v for v in first)), 1.0, rel_tol=1e-6)


def test_local_embedding_similarity_ordering():
    base = local_embedding("apartment for rent in Dubai Marina")
    similar = local_embedding("rent apartment Dubai Marina")
    different = local_embedding("villa garden Arabian Ranches purchase")
    assert _cosine(base, similar) > _cosine(base, different) + 0.05


# ----------------------------------------------------------------- endpoints


def test_health_fallback_provider():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "ai-service",
        "phase": 4,
        "provider": "fallback",
    }


def test_embed_endpoint_local():
    response = client.post("/embed", json={"text": "villa in Arabian Ranches"})
    assert response.status_code == 200
    body = response.json()
    assert body["provider"] == "local"
    assert len(body["embedding"]) == 1536


def test_score_endpoint():
    response = client.post(
        "/score",
        json={
            "intent": "rent",
            "budgetMinAed": 80000,
            "budgetMaxAed": 100000,
            "timeline": "this month",
            "area": "Dubai Marina",
            "bedsNeeded": 2,
            "hasContact": True,
            "matchedCount": 2,
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert 0 <= body["score"] <= 100
    assert body["reasons"]


def test_validation_error_is_clean_json():
    response = client.post("/embed", json={"text": ""})
    assert response.status_code == 422
    body = response.json()
    assert body["error"]["code"] == "validation_error"
    assert "Traceback" not in response.text


def test_search_endpoint_mocked(monkeypatch):
    async def fake_search(tenant_id, query, limit, settings):
        assert tenant_id == "tenant-1"
        assert limit == 3
        return FAKE_LISTINGS, "local", "pgvector"

    monkeypatch.setattr(main, "search_listings_by_query", fake_search)
    response = client.post(
        "/search", json={"tenantId": "tenant-1", "query": "marina rent", "limit": 3}
    )
    assert response.status_code == 200
    body = response.json()
    assert body["provider"] == "local"
    assert [r["id"] for r in body["results"]] == ["listing-1", "listing-2"]


def test_search_upstream_failure_clean_502(monkeypatch):
    async def failing_search(tenant_id, query, limit, settings):
        raise ApiSearchError("Listing search is unavailable")

    monkeypatch.setattr(main, "search_listings_by_query", failing_search)
    response = client.post(
        "/search", json={"tenantId": "tenant-1", "query": "marina rent"}
    )
    assert response.status_code == 502
    assert response.json()["error"]["code"] == "listing_search_unavailable"
    assert "Traceback" not in response.text


def test_api_client_sends_internal_key_and_body():
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["key"] = request.headers.get("x-internal-key")
        seen["body"] = request.read().decode()
        return httpx.Response(200, json={"results": FAKE_LISTINGS})

    settings = Settings(
        api_url="http://api:4000", internal_api_key="test-internal-key"
    )
    results = asyncio.run(
        search_listings(
            "tenant-1",
            [0.0] * 1536,
            5,
            settings,
            transport=httpx.MockTransport(handler),
        )
    )
    assert [r["id"] for r in results] == ["listing-1", "listing-2"]
    assert seen["url"] == "http://api:4000/internal/search"
    assert seen["key"] == "test-internal-key"
    sent = json.loads(seen["body"])
    assert sent["tenantId"] == "tenant-1"
    assert sent["limit"] == 5
    assert len(sent["embedding"]) == 1536


def test_api_client_upstream_500_raises_clean_error():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, text="boom with stack trace details")

    with pytest.raises(ApiSearchError) as excinfo:
        asyncio.run(
            search_listings(
                "tenant-1",
                [0.0] * 1536,
                5,
                Settings(api_url="http://api:4000"),
                transport=httpx.MockTransport(handler),
            )
        )
    assert "stack" not in str(excinfo.value)


# ------------------------------------------------------------------ qualify


@pytest.fixture
def mock_qualify_search(monkeypatch):
    async def fake_search(tenant_id, query, limit, settings):
        return FAKE_LISTINGS, "local", "pgvector"

    monkeypatch.setattr(qualification, "search_listings_by_query", fake_search)


def qualify_payload(conversation, contact=None):
    return {
        "tenantId": "tenant-1",
        "conversation": conversation,
        "contact": contact or {},
    }


def test_qualify_multi_turn_reaches_complete(mock_qualify_search):
    conversation = [{"role": "buyer", "text": "Hi, I want to rent a place"}]
    response = client.post("/qualify", json=qualify_payload(conversation))
    body = response.json()
    assert body["provider"] == "fallback"
    assert body["qualification"]["intent"] == "rent"
    assert "budget" in body["reply"].lower()
    assert body["qualification"]["complete"] is False

    conversation += [
        {"role": "ai", "text": body["reply"]},
        {"role": "buyer", "text": "My budget is 90k per year"},
    ]
    body = client.post("/qualify", json=qualify_payload(conversation)).json()
    assert body["qualification"]["budgetMaxAed"] == 90000
    assert "area" in body["reply"].lower()

    conversation += [
        {"role": "ai", "text": body["reply"]},
        {"role": "buyer", "text": "Dubai Marina please"},
    ]
    body = client.post("/qualify", json=qualify_payload(conversation)).json()
    assert body["qualification"]["area"] == "Dubai Marina"
    assert body["matchedListingIds"] == ["listing-1", "listing-2"]
    assert "Marina View Apartment" in body["reply"]
    assert "AED 85,000" in body["reply"]
    assert "move" in body["reply"].lower()

    conversation += [
        {"role": "ai", "text": body["reply"]},
        {"role": "buyer", "text": "I need to move this month"},
    ]
    body = client.post("/qualify", json=qualify_payload(conversation)).json()
    assert body["qualification"]["timeline"] == "this month"
    assert "bedroom" in body["reply"].lower()

    conversation += [
        {"role": "ai", "text": body["reply"]},
        {"role": "buyer", "text": "2 bed"},
    ]
    body = client.post("/qualify", json=qualify_payload(conversation)).json()
    assert body["qualification"]["bedsNeeded"] == 2
    assert "name" in body["reply"].lower()

    conversation += [
        {"role": "ai", "text": body["reply"]},
        {
            "role": "buyer",
            "text": "My name is Ahmed Khan, my number is +971 50 123 4567",
        },
    ]
    body = client.post("/qualify", json=qualify_payload(conversation)).json()
    assert body["qualification"]["complete"] is True
    assert body["score"] >= 80
    # Dec 17: cards are not repeated on a turn that presents no new
    # listings, and contact is acknowledged once by name.
    assert body["matchedListingIds"] == []
    assert "Ahmed Khan" in body["reply"]
    assert "saved your details" in body["reply"]


def test_qualify_no_matches_is_honest(monkeypatch):
    async def empty_search(tenant_id, query, limit, settings):
        return [], "local", "pgvector"

    monkeypatch.setattr(qualification, "search_listings_by_query", empty_search)
    body = client.post(
        "/qualify",
        json=qualify_payload(
            [{"role": "buyer", "text": "I want to buy in Palm Jumeirah, budget 500k"}]
        ),
    ).json()
    assert body["matchedListingIds"] == []
    assert "no matches" in body["reply"].lower()
    assert "adjust" in body["reply"].lower()


def test_qualify_search_failure_never_invents(monkeypatch):
    async def failing_search(tenant_id, query, limit, settings):
        raise ApiSearchError("Listing search is unavailable")

    monkeypatch.setattr(qualification, "search_listings_by_query", failing_search)
    body = client.post(
        "/qualify",
        json=qualify_payload(
            [{"role": "buyer", "text": "Rent in Dubai Marina, budget 90k per year"}]
        ),
    ).json()
    assert body["provider"] == "fallback"
    assert body["matchedListingIds"] == []
    assert "could not check live listings" in body["reply"].lower()
    assert "AED" not in body["reply"].split("could not")[0][-50:]


def test_api_client_ignores_proxy_env(monkeypatch):
    # Regression: a garbage HTTP_PROXY in the environment must not break
    # internal api calls (httpx trust_env would parse it and explode).
    monkeypatch.setenv("HTTP_PROXY", "http://[::1]:99999")
    monkeypatch.setenv("HTTPS_PROXY", "http://[::1]:99999")

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"results": []})

    results = asyncio.run(
        search_listings(
            "tenant-1",
            [0.0] * 1536,
            5,
            Settings(api_url="http://api:4000"),
            transport=httpx.MockTransport(handler),
        )
    )
    assert results == []
