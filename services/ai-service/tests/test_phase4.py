"""Phase 4 tests: pipeline cleaning/stats, weekly PDF, Pinecone store.

All external services are mocked — no live Pinecone, no live api.
"""

import asyncio

import httpx
import pytest
from fastapi.testclient import TestClient

import main
from app import vector_store
from app.config import Settings
from app.pipeline import clean_rows, market_stats, normalize_area, parse_price
from app.reports import ReportUpstreamError, fetch_weekly_analytics, render_weekly_pdf

client = TestClient(main.app)


# ------------------------------------------------------------------ cleaning


def test_area_aliases():
    assert normalize_area("  marina ") == "Dubai Marina"
    assert normalize_area("JLT") == "JLT"
    assert normalize_area("jlt") == "JLT"
    assert normalize_area("downtown") == "Downtown Dubai"
    assert normalize_area("jvc") == "Jumeirah Village Circle"
    assert normalize_area("Some  New   Area") == "Some New Area"
    assert normalize_area("") is None
    assert normalize_area(None) is None


def test_price_formats():
    assert parse_price("90k") == 90_000
    assert parse_price("1.5m") == 1_500_000
    assert parse_price("AED 90,000") == 90_000
    assert parse_price("90,000 per year") == 90_000
    assert parse_price(120000) == 120_000
    assert parse_price("2 million") == 2_000_000
    assert parse_price(0) is None
    assert parse_price(-5) is None
    assert parse_price("free") is None
    assert parse_price(None) is None
    assert parse_price(True) is None


def test_clean_rows_normalizes():
    cleaned, flagged = clean_rows(
        [
            {
                "title": "  Bright   flat ",
                "area": "marina",
                "type": "Flat",
                "purpose": "RENTAL",
                "price": "90k",
                "beds": "studio",
                "baths": 1,
                "description": " Sea   view ",
            },
            {
                "title": "Villa",
                "area": "downtown",
                "type": "villa",
                "purpose": "sale",
                "price_aed": "AED 1,500,000",
                "beds": 4,
                "baths": "3",
            },
        ]
    )
    assert flagged == []
    assert cleaned[0] == {
        "title": "Bright flat",
        "area": "Dubai Marina",
        "type": "apartment",
        "purpose": "rent",
        "priceAed": 90_000,
        "beds": 0,
        "baths": 1,
        "description": "Sea view",
    }
    assert cleaned[1]["area"] == "Downtown Dubai"
    assert cleaned[1]["purpose"] == "buy"
    assert cleaned[1]["priceAed"] == 1_500_000
    assert cleaned[1]["baths"] == 3


def test_clean_rows_flags_invalid_with_reasons():
    row = {
        "title": "",
        "area": "",
        "type": "castle",
        "purpose": "borrow",
        "price": "free",
        "beds": -1,
        "baths": "many",
    }
    cleaned, flagged = clean_rows([row])
    assert cleaned == []
    assert flagged[0]["row"] == row
    reasons = flagged[0]["reasons"]
    assert "title is required" in reasons
    assert "area is required" in reasons
    assert any("type" in reason for reason in reasons)
    assert any("purpose" in reason for reason in reasons)
    assert any("price" in reason for reason in reasons)
    assert any("beds" in reason for reason in reasons)
    assert any("baths" in reason for reason in reasons)


def test_clean_rows_dedupe_keeps_first():
    row = {
        "title": "Same Flat",
        "area": "marina",
        "type": "apartment",
        "purpose": "rent",
        "price": "90k",
        "beds": 2,
        "baths": 2,
    }
    dupe = {**row, "area": "Dubai Marina", "price_aed": 90_000}
    del dupe["price"]
    cleaned, flagged = clean_rows([row, dupe])
    assert len(cleaned) == 1
    assert flagged == [{"row": dupe, "reasons": ["duplicate"]}]


def test_clean_endpoint():
    response = client.post(
        "/pipeline/clean",
        json={
            "rows": [
                {
                    "title": "Flat",
                    "area": "jlt",
                    "type": "flat",
                    "purpose": "rent",
                    "price": "75k",
                    "beds": 1,
                    "baths": 1,
                },
                {"title": "Bad"},
            ]
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["cleaned"][0]["area"] == "JLT"
    assert body["cleaned"][0]["priceAed"] == 75_000
    assert len(body["flagged"]) == 1
    assert body["flagged"][0]["reasons"]


# -------------------------------------------------------------- market stats


def test_market_stats_median_even_and_odd():
    listings = [
        {"area": "Dubai Marina", "type": "apartment", "purpose": "rent", "priceAed": p}
        for p in (80_000, 90_000, 100_000, 110_000)
    ] + [
        {"area": "JLT", "type": "apartment", "purpose": "rent", "priceAed": p}
        for p in (60_000, 70_000, 200_000)
    ]
    items = market_stats(listings)
    assert items[0]["area"] == "Dubai Marina"  # count desc
    assert items[0]["listingCount"] == 4
    assert items[0]["medianPriceAed"] == 95_000  # even: mean of middle two
    assert items[0]["meanPriceAed"] == 95_000
    assert items[1]["medianPriceAed"] == 70_000
    assert items[1]["meanPriceAed"] == 110_000


def test_market_stats_endpoint_and_empty():
    response = client.post(
        "/pipeline/market-stats",
        json={
            "listings": [
                {
                    "area": "Dubai Marina",
                    "type": "apartment",
                    "purpose": "rent",
                    "priceAed": 90000,
                }
            ]
        },
    )
    assert response.status_code == 200
    assert response.json()["items"][0]["medianPriceAed"] == 90000

    empty = client.post("/pipeline/market-stats", json={"listings": []})
    assert empty.status_code == 200
    assert empty.json() == {"items": []}


# ---------------------------------------------------------------- weekly PDF

WEEKLY_PAYLOAD = {
    "dateFrom": "2026-12-06",
    "dateTo": "2026-12-12",
    "leadsDaily": [
        {"date": "2026-12-06", "count": 2},
        {"date": "2026-12-07", "count": 5},
        {"date": "2026-12-08", "count": 3},
    ],
    "leadsByStatus": [
        {"status": "new", "count": 4},
        {"status": "qualified", "count": 6},
    ],
    "viewingsByStatus": {"scheduled": 3, "completed": 2, "no_show": 1},
}


def test_render_weekly_pdf_bytes():
    pdf = render_weekly_pdf(WEEKLY_PAYLOAD)
    assert pdf.startswith(b"%PDF")
    assert len(pdf) > 1000


def test_render_weekly_pdf_empty_data():
    pdf = render_weekly_pdf({})
    assert pdf.startswith(b"%PDF")
    assert len(pdf) > 500


def test_fetch_weekly_analytics_sends_key_and_tenant():
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["key"] = request.headers.get("x-internal-key")
        return httpx.Response(200, json=WEEKLY_PAYLOAD)

    settings = Settings(api_url="http://api:4000", internal_api_key="k")
    payload = asyncio.run(
        fetch_weekly_analytics(
            "tenant-1", settings, transport=httpx.MockTransport(handler)
        )
    )
    assert payload == WEEKLY_PAYLOAD
    assert seen["url"] == "http://api:4000/internal/analytics/weekly?tenantId=tenant-1"
    assert seen["key"] == "k"


def test_fetch_weekly_analytics_upstream_failure():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, text="boom")

    with pytest.raises(ReportUpstreamError):
        asyncio.run(
            fetch_weekly_analytics(
                "tenant-1",
                Settings(api_url="http://api:4000"),
                transport=httpx.MockTransport(handler),
            )
        )


def test_weekly_pdf_endpoint_mocked_api(monkeypatch):
    async def fake_fetch(tenant_id, settings):
        assert tenant_id == "tenant-1"
        return WEEKLY_PAYLOAD

    monkeypatch.setattr(main, "fetch_weekly_analytics", fake_fetch)
    response = client.get("/reports/weekly.pdf", params={"tenantId": "tenant-1"})
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/pdf"
    assert response.content.startswith(b"%PDF")


def test_weekly_pdf_endpoint_upstream_502(monkeypatch):
    async def failing_fetch(tenant_id, settings):
        raise ReportUpstreamError("Weekly report data is unavailable")

    monkeypatch.setattr(main, "fetch_weekly_analytics", failing_fetch)
    response = client.get("/reports/weekly.pdf", params={"tenantId": "tenant-1"})
    assert response.status_code == 502
    assert response.json()["error"]["code"] == "weekly_report_unavailable"
    assert "Traceback" not in response.text


# ------------------------------------------------------------------ pinecone


class FakePineconeIndex:
    def __init__(self):
        self.queries = []
        self.upserts = []

    def query(self, vector, top_k, namespace, include_metadata):
        self.queries.append(
            {
                "vector_len": len(vector),
                "top_k": top_k,
                "namespace": namespace,
                "include_metadata": include_metadata,
            }
        )
        return {
            "matches": [
                {
                    "id": "listing-9",
                    "score": 0.91,
                    "metadata": {"listingId": "listing-9", "tenantId": namespace},
                }
            ]
        }

    def upsert(self, vectors, namespace):
        self.upserts.append({"vectors": vectors, "namespace": namespace})


def _pinecone_env(monkeypatch):
    monkeypatch.setenv("VECTOR_STORE", "pinecone")
    monkeypatch.setenv("PINECONE_API_KEY", "test-key")
    monkeypatch.setenv("PINECONE_INDEX", "shownest-test")


def test_search_pinecone_mode_labelled(monkeypatch):
    _pinecone_env(monkeypatch)
    fake = FakePineconeIndex()
    monkeypatch.setattr(vector_store, "_get_index", lambda settings: fake)
    response = client.post(
        "/search", json={"tenantId": "tenant-1", "query": "marina rent", "limit": 3}
    )
    assert response.status_code == 200
    body = response.json()
    assert body["store"] == "pinecone"
    assert body["results"][0]["id"] == "listing-9"
    assert fake.queries[0]["namespace"] == "tenant-1"
    assert fake.queries[0]["top_k"] == 3
    assert fake.queries[0]["vector_len"] == 1536


def test_search_pinecone_without_keys_falls_back_pgvector(monkeypatch):
    monkeypatch.setenv("VECTOR_STORE", "pinecone")
    monkeypatch.delenv("PINECONE_API_KEY", raising=False)
    monkeypatch.delenv("PINECONE_INDEX", raising=False)

    async def fake_pgvector(tenant_id, query, limit, settings):
        # The real function would call the api; label must stay pgvector.
        from app.api_client import search_listings_by_query as real

        assert vector_store.effective_store(settings) == "pgvector"
        return [{"id": "listing-1"}], "local", "pgvector"

    monkeypatch.setattr(main, "search_listings_by_query", fake_pgvector)
    response = client.post(
        "/search", json={"tenantId": "tenant-1", "query": "marina rent"}
    )
    assert response.status_code == 200
    assert response.json()["store"] == "pgvector"


def test_effective_store_labelling():
    assert vector_store.effective_store(Settings()) == "pgvector"
    assert (
        vector_store.effective_store(Settings(vector_store="pinecone")) == "pgvector"
    )
    assert (
        vector_store.effective_store(
            Settings(
                vector_store="pinecone",
                pinecone_api_key="k",
                pinecone_index="idx",
            )
        )
        == "pinecone"
    )


def test_embeddings_upsert_mocked_pinecone(monkeypatch):
    _pinecone_env(monkeypatch)
    fake = FakePineconeIndex()
    monkeypatch.setattr(vector_store, "_get_index", lambda settings: fake)
    response = client.post(
        "/embeddings/upsert",
        json={
            "tenantId": "tenant-1",
            "listingId": "listing-9",
            "text": "2 bed apartment in Dubai Marina",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body == {
        "listingId": "listing-9",
        "store": "pinecone",
        "provider": "local",
        "upserted": True,
    }
    assert fake.upserts[0]["namespace"] == "tenant-1"
    vector = fake.upserts[0]["vectors"][0]
    assert vector["id"] == "listing-9"
    assert len(vector["values"]) == 1536
    assert vector["metadata"]["tenantId"] == "tenant-1"


def test_embeddings_upsert_not_configured_503():
    response = client.post(
        "/embeddings/upsert",
        json={"tenantId": "tenant-1", "listingId": "l1", "text": "flat"},
    )
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "vector_store_not_configured"


# -------------------------------------------------------------------- health


def test_health_phase_4():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["phase"] == 4
