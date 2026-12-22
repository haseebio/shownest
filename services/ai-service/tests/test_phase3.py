"""Phase 3 ai-service tests: viewing proposals, follow-ups, no-show risk.

Provider keys are cleared by conftest, so these prove the fallback path.
Viewing-time parsing is tested against a fixed "now" (Wednesday
2026-12-16 10:00 Asia/Dubai) so results are deterministic.
"""

from datetime import datetime

import pytest
from fastapi.testclient import TestClient

import main
from app import qualification
from app.followup import template_followup
from app.no_show import no_show_risk
from app.viewing import DUBAI, format_viewing_words, parse_viewing_proposal

client = TestClient(main.app)

NOW = datetime(2026, 12, 16, 10, 0, tzinfo=DUBAI)  # Wednesday


def parse(*texts):
    return parse_viewing_proposal(list(texts), NOW)


# ------------------------------------------------------- viewing extraction


@pytest.mark.parametrize(
    "text,expected",
    [
        ("Can I view it tomorrow at 5pm?", datetime(2026, 12, 17, 17, 0, tzinfo=DUBAI)),
        ("Saturday 11am works for me", datetime(2026, 12, 19, 11, 0, tzinfo=DUBAI)),
        ("today evening please", datetime(2026, 12, 16, 18, 0, tzinfo=DUBAI)),
        ("next Monday 3:30", datetime(2026, 12, 21, 15, 30, tzinfo=DUBAI)),
        ("20 December at 5pm", datetime(2026, 12, 20, 17, 0, tzinfo=DUBAI)),
        ("Dec 20, 17:00", datetime(2026, 12, 20, 17, 0, tzinfo=DUBAI)),
        ("20/12 at 5pm", datetime(2026, 12, 20, 17, 0, tzinfo=DUBAI)),
        ("2026-12-20 17:00", datetime(2026, 12, 20, 17, 0, tzinfo=DUBAI)),
        ("tomorrow morning", datetime(2026, 12, 17, 10, 0, tzinfo=DUBAI)),
        ("in 2 days at 6pm", datetime(2026, 12, 18, 18, 0, tzinfo=DUBAI)),
        ("5pm works", datetime(2026, 12, 16, 17, 0, tzinfo=DUBAI)),
        ("9am works", datetime(2026, 12, 17, 9, 0, tzinfo=DUBAI)),  # past -> tomorrow
        ("5 January at 5pm", datetime(2027, 1, 5, 17, 0, tzinfo=DUBAI)),
    ],
)
def test_viewing_time_extraction(text, expected):
    result = parse(text)
    assert result == expected
    assert result.utcoffset().total_seconds() == 4 * 3600  # Asia/Dubai


@pytest.mark.parametrize(
    "text",
    [
        "I want to rent a 2 bed in Dubai Marina",
        "Saturday",  # day with no time invents nothing
        "tomorrow",  # same
        "20 December",  # date with no time
        "today at 9am",  # already past, never silently moved
        "10 December at 5pm",  # explicit past date
        "my budget is 90k per year",
    ],
)
def test_no_viewing_proposal(text):
    assert parse(text) is None


def test_latest_proposal_wins():
    result = parse("tomorrow at 5pm", "actually Saturday 11am is better")
    assert result == datetime(2026, 12, 19, 11, 0, tzinfo=DUBAI)


def test_format_viewing_words():
    assert (
        format_viewing_words(datetime(2026, 12, 17, 17, 0, tzinfo=DUBAI), NOW)
        == "tomorrow, Thursday 17 December at 5:00 PM"
    )
    assert (
        format_viewing_words(datetime(2026, 12, 16, 18, 0, tzinfo=DUBAI), NOW)
        == "today, Wednesday 16 December at 6:00 PM"
    )


# ------------------------------------------------------------ qualify field


@pytest.fixture
def fixed_now(monkeypatch):
    monkeypatch.setattr(qualification, "now_dubai", lambda: NOW)


@pytest.fixture
def mock_search(monkeypatch):
    async def fake_search(tenant_id, query, limit, settings):
        return [
            {
                "id": "listing-1",
                "title": "Marina View Apartment",
                "area": "Dubai Marina",
                "purpose": "rent",
                "priceAed": 85000,
                "beds": 2,
            }
            ], "local", "pgvector"

    monkeypatch.setattr(qualification, "search_listings_by_query", fake_search)


def qualify_body(*buyer_texts):
    return client.post(
        "/qualify",
        json={
            "tenantId": "tenant-1",
            "conversation": [{"role": "buyer", "text": t} for t in buyer_texts],
            "contact": {},
        },
    ).json()


def test_qualify_proposes_viewing_with_matched_listing(fixed_now, mock_search):
    body = qualify_body(
        "I want to rent in Dubai Marina, budget 90k per year. "
        "Can I view tomorrow at 5pm?"
    )
    assert body["provider"] == "fallback"
    assert body["proposedViewing"] == {
        "scheduledAt": "2026-12-17T17:00:00+04:00",
        "listingId": "listing-1",
    }
    # Reply confirms the proposed time in words, without claiming booked.
    assert "tomorrow, Thursday 17 December at 5:00 PM" in body["reply"]
    assert "booked" not in body["reply"].lower()


def test_qualify_proposes_viewing_without_budget(fixed_now):
    # Intent + area is enough; no matched listing yet -> listingId null.
    body = qualify_body("I want to rent in Dubai Marina, Saturday 11am?")
    assert body["proposedViewing"] == {
        "scheduledAt": "2026-12-19T11:00:00+04:00",
        "listingId": None,
    }
    assert "Saturday 19 December at 11:00 AM" in body["reply"]
    assert "budget" in body["reply"].lower()  # qualification continues


def test_qualify_time_before_qualification_not_proposed(fixed_now):
    body = qualify_body("tomorrow at 5pm")
    assert body["proposedViewing"] is None
    assert "buy or rent" in body["reply"].lower()


def test_qualify_no_time_proposed_viewing_null(fixed_now, mock_search):
    body = qualify_body("I want to rent in Dubai Marina, budget 90k per year")
    assert "proposedViewing" in body
    assert body["proposedViewing"] is None


# ----------------------------------------------------------------- followup


@pytest.mark.parametrize(
    "step,must_contain",
    [
        ("reminder_24h", ["reminder", "Ahmed", "Marina View Apartment"]),
        ("reminder_2h", ["2 hours", "Ahmed", "Marina View Apartment"]),
        ("followup_next_day", ["STOP", "opt out", "Ahmed"]),
    ],
)
def test_followup_templates(step, must_contain):
    response = client.post(
        "/followup",
        json={
            "step": step,
            "leadName": "Ahmed",
            "listingTitle": "Marina View Apartment",
            # 13:00Z is 17:00 in Dubai; message must show Dubai time.
            "viewingAt": "2026-12-19T13:00:00Z",
            "agencyName": "Example Realty",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["provider"] == "fallback"
    for fragment in must_contain:
        assert fragment in body["message"]
    assert "Saturday 19 December at 5:00 PM" in body["message"]
    assert "Example Realty" in body["message"]


def test_followup_minimal_fields():
    body = client.post("/followup", json={"step": "reminder_24h"}).json()
    assert body["provider"] == "fallback"
    assert body["message"].startswith("Hi there,")


def test_followup_template_function_opt_out_only_next_day():
    assert "STOP" in template_followup("followup_next_day")
    assert "STOP" not in template_followup("reminder_24h")
    assert "STOP" not in template_followup("reminder_2h")


def test_followup_invalid_step_is_422():
    response = client.post("/followup", json={"step": "reminder_1h"})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"


# -------------------------------------------------------------- no-show risk


def test_no_show_risk_bounds():
    best, reasons = no_show_risk(
        score=100,
        timeline="asap",
        has_contact=True,
        lead_age_hours=2,
        viewing_lead_hours=12,
    )
    assert best == 0
    assert len(reasons) == 5

    worst, reasons = no_show_risk(
        score=0,
        timeline=None,
        has_contact=False,
        lead_age_hours=500,
        viewing_lead_hours=500,
    )
    assert worst == 100
    assert len(reasons) == 5


def test_no_show_risk_monotonic():
    base = dict(
        score=60,
        timeline="this month",
        has_contact=True,
        lead_age_hours=10,
        viewing_lead_hours=48,
    )
    base_risk, _ = no_show_risk(**base)
    worse_variants = [
        {**base, "score": 20},  # weaker lead
        {**base, "has_contact": False},  # unreachable
        {**base, "timeline": None},  # vaguer timeline
        {**base, "timeline": "next year"},  # farther timeline
        {**base, "viewing_lead_hours": 400},  # far-future viewing
        {**base, "lead_age_hours": 400},  # stale lead
    ]
    for variant in worse_variants:
        risk, _ = no_show_risk(**variant)
        assert risk > base_risk, variant
    better, _ = no_show_risk(**{**base, "score": 95})
    assert better < base_risk


def test_no_show_risk_endpoint():
    response = client.post(
        "/no-show-risk",
        json={
            "score": 35,
            "timeline": "few months",
            "hasContact": False,
            "leadAgeHours": 100,
            "viewingLeadHours": 200,
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert 0 <= body["risk"] <= 100
    assert body["risk"] >= 50  # weak, unreachable, far viewing: high risk
    assert len(body["reasons"]) == 5

    invalid = client.post(
        "/no-show-risk", json={"score": 101, "hasContact": True}
    )
    assert invalid.status_code == 422
