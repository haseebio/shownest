"""Dec 16 desktop-test regressions: matching filter, beds plural, contact."""

from fastapi.testclient import TestClient

from app import qualification
from app.extraction import extract_state
from app.models import Contact, ConversationMessage
from app.qualification import filter_matches, next_question
from main import app

client = TestClient(app)

DESKTOP_LISTINGS = [
    {"id": "marina", "title": "DEMO — Marina View 2 Bed", "area": "Dubai Marina",
     "purpose": "rent", "priceAed": 95000, "beds": 2},
    {"id": "studio", "title": "DEMO — Business Bay Studio", "area": "Business Bay",
     "purpose": "rent", "priceAed": 55000, "beds": 0},
    {"id": "villa", "title": "DEMO — Arabian Ranches Villa", "area": "Arabian Ranches",
     "purpose": "rent", "priceAed": 220000, "beds": 4},
    {"id": "jlt", "title": "DEMO — JLT Lake Tower 1 Bed",
     "area": "Jumeirah Lake Towers", "purpose": "rent", "priceAed": 67984, "beds": 1},
    {"id": "downtown", "title": "DEMO — Downtown Skyline 3 Bed",
     "area": "Downtown Dubai", "purpose": "buy", "priceAed": 2850000, "beds": 3},
]


def buyer(text):
    return ConversationMessage(role="buyer", text=text)


def test_beds_plural_extracted():
    state = extract_state(
        [buyer("I want to rent in Dubai Marina, budget 100k per year, 2 beds, move this month")],
        Contact(),
    )
    assert state.beds_needed == 2
    assert state.intent == "rent"
    assert state.timeline == "this month"


def test_filter_excludes_over_budget_and_wrong_purpose():
    state = extract_state(
        [buyer("I want to rent in Dubai Marina, budget 100k per year, 2 beds, move this month")],
        Contact(),
    )
    kept, closest = filter_matches(state, DESKTOP_LISTINGS)
    assert [m["id"] for m in kept] == ["marina"]
    assert closest is False


def test_filter_closest_labelled_when_nothing_exact():
    state = extract_state(
        [buyer("Rent in Dubai Marina, budget 40k per year, 2 beds")], Contact()
    )
    kept, closest = filter_matches(state, DESKTOP_LISTINGS)
    assert kept and closest is True
    assert all(m["purpose"] == "rent" for m in kept)


def test_next_question_asks_contact_not_known_beds():
    state = extract_state(
        [buyer("I want to rent in Dubai Marina, budget 100k per year, 2 beds, move this month")],
        Contact(),
    )
    question = next_question(state, matches_shown=True)
    assert question is not None
    assert "bedroom" not in question.lower()
    assert "name" in question.lower()


def test_contact_declined_never_reasked():
    state = extract_state(
        [
            buyer("Rent in Dubai Marina, budget 100k per year, 2 beds, move this month"),
            buyer("No thanks, don't want to share my number"),
        ],
        Contact(),
    )
    assert state.contact_declined is True
    assert next_question(state, matches_shown=True) is None
    assert state.complete is True


def test_bare_contact_reply_parsed():
    state = extract_state([buyer("Ahmed Khan, +971 50 123 4567")], Contact())
    assert state.name == "Ahmed Khan"
    assert state.phone is not None and "50" in state.phone


def test_qualify_desktop_scenario(monkeypatch):
    async def fake_search(tenant_id, query, limit, settings):
        return DESKTOP_LISTINGS, "local", "pgvector"

    monkeypatch.setattr(qualification, "search_listings_by_query", fake_search)
    body = client.post(
        "/qualify",
        json={
            "tenantId": "tenant-1",
            "conversation": [
                {"role": "buyer",
                 "text": "I want to rent in Dubai Marina, budget 100k per year, 2 beds, move this month"}
            ],
            "contact": {},
        },
    ).json()
    assert body["matchedListingIds"] == ["marina"]
    assert body["matchedAreClosest"] is False
    assert "220,000" not in body["reply"]
    assert "bedroom" not in body["reply"].lower()
    assert "name" in body["reply"].lower()

    body = client.post(
        "/qualify",
        json={
            "tenantId": "tenant-1",
            "conversation": [
                {"role": "buyer",
                 "text": "I want to rent in Dubai Marina, budget 100k per year, 2 beds, move this month"},
                {"role": "ai", "text": body["reply"]},
                {"role": "buyer", "text": "My name is Ahmed Khan, +971 50 123 4567"},
            ],
            "contact": {},
        },
    ).json()
    assert body["contact"]["name"] == "Ahmed Khan"
    assert "50" in body["contact"]["phone"]
    assert body["qualification"]["complete"] is True
