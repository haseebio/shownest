"""Dec 17 desktop-test regressions: stale context, fresh search, no-match
labelling, single contact ask. Exact sequence Haseeb ran:
Marina 100k chat -> contact -> booking -> villas -> Downtown buy ->
Marina 40k -> viewing question.
"""

from fastapi.testclient import TestClient

from app import qualification
from app.extraction import extract_state
from app.models import Contact, ConversationMessage
from app.qualification import filter_matches
from main import app

client = TestClient(app)

LISTINGS = [
    {"id": "marina", "title": "DEMO — Marina View 2 Bed", "area": "Dubai Marina",
     "type": "apartment", "purpose": "rent", "priceAed": 95000, "beds": 2},
    {"id": "studio", "title": "DEMO — Business Bay Studio", "area": "Business Bay",
     "type": "apartment", "purpose": "rent", "priceAed": 55000, "beds": 0},
    {"id": "villa", "title": "DEMO — Arabian Ranches Villa", "area": "Arabian Ranches",
     "type": "villa", "purpose": "rent", "priceAed": 220000, "beds": 4},
    {"id": "jlt", "title": "DEMO — JLT Lake Tower 1 Bed",
     "area": "Jumeirah Lake Towers", "type": "apartment", "purpose": "rent",
     "priceAed": 67984, "beds": 1},
    {"id": "downtown", "title": "DEMO — Downtown Skyline 3 Bed",
     "area": "Downtown Dubai", "type": "apartment", "purpose": "buy",
     "priceAed": 2850000, "beds": 3},
]


def _qualify(monkeypatch, conversation, contact=None, channel="web"):
    async def fake_search(tenant_id, query, limit, settings):
        return LISTINGS, "local", "pgvector"

    monkeypatch.setattr(qualification, "search_listings_by_query", fake_search)
    return client.post(
        "/qualify",
        json={
            "tenantId": "tenant-1",
            "conversation": conversation,
            "contact": contact or {},
            "channel": channel,
        },
    ).json()


def test_type_filter_and_fresh_search_reset():
    def buyer(text):
        return ConversationMessage(role="buyer", text=text)

    state = extract_state(
        [
            buyer("I want to rent in Dubai Marina, budget 100k per year, 2 beds, move this month"),
            buyer("Show me villas for rent"),
        ],
        Contact(),
    )
    assert state.property_type == "villa"
    assert state.area is None and state.beds_needed is None
    assert state.budget_max_aed is None
    kept, closest = filter_matches(state, LISTINGS)
    assert [m["id"] for m in kept] == ["villa"]
    assert closest is False


def test_dec17_sequence_no_stale_context(monkeypatch):
    conversation = [
        {"role": "buyer",
         "text": "I want to rent in Dubai Marina, budget 100k per year, 2 beds, move this month"}
    ]
    body = _qualify(monkeypatch, conversation)
    assert body["matchedListingIds"] == ["marina"]
    assert body["matchedAreClosest"] is False
    # One contact ask only: form flag on web, no ask in the reply text.
    assert body["askContact"] is True
    assert "your name" not in body["reply"].lower()
    assert "mobile" not in body["reply"].lower()

    contact = {"name": "M. Haseeb", "phone": "+971 50 123 4567"}
    conversation += [
        {"role": "ai", "text": body["reply"]},
        {"role": "buyer", "text": "Here are my contact details."},
    ]
    body = _qualify(monkeypatch, conversation, contact)
    assert "saved your details" in body["reply"]
    assert body["askContact"] is False
    assert body["matchedListingIds"] == []  # cards not repeated

    conversation += [
        {"role": "ai", "text": body["reply"]},
        {"role": "buyer", "text": "Tomorrow at 5pm works for a viewing"},
    ]
    body = _qualify(monkeypatch, conversation, contact)
    assert body["proposedViewing"] is not None
    assert body["proposedViewing"]["listingId"] == "marina"
    assert "follow up to confirm" in body["reply"]

    conversation += [
        {"role": "ai", "text": body["reply"]},
        {"role": "buyer", "text": "Show me villas for rent"},
    ]
    body = _qualify(monkeypatch, conversation, contact)
    assert body["matchedListingIds"] == ["villa"]
    assert "Marina View" not in body["reply"]
    assert "viewing" not in body["reply"].lower()  # no stale confirmation
    assert body["proposedViewing"] is None

    conversation += [
        {"role": "ai", "text": body["reply"]},
        {"role": "buyer", "text": "I want to buy a 3 bed in Downtown, budget 3 million"},
    ]
    body = _qualify(monkeypatch, conversation, contact)
    assert body["matchedListingIds"] == ["downtown"]
    assert "viewing" not in body["reply"].lower()
    assert "100,000" not in body["reply"]  # no stale criteria summary

    conversation += [
        {"role": "ai", "text": body["reply"]},
        {"role": "buyer", "text": "I want to rent in Dubai Marina, budget 40k per year, 2 beds"},
    ]
    body = _qualify(monkeypatch, conversation, contact)
    assert body["matchedAreClosest"] is True
    assert "no exact match" in body["reply"].lower()
    assert "closest" in body["reply"].lower()
    assert "viewing" not in body["reply"].lower()

    conversation += [
        {"role": "ai", "text": body["reply"]},
        {"role": "buyer", "text": "When is my viewing?"},
    ]
    body = _qualify(monkeypatch, conversation, contact)
    assert body["reply"].startswith("Your viewing is")
    assert body["proposedViewing"] is None  # answered, not re-booked


def test_whatsapp_channel_asks_contact_in_text(monkeypatch):
    body = _qualify(
        monkeypatch,
        [{"role": "buyer",
          "text": "I want to rent in Dubai Marina, budget 100k per year, 2 beds, move this month"}],
        channel="whatsapp",
    )
    assert body["askContact"] is False
    assert "name" in body["reply"].lower()
