"""Reply limits (Dec 16): short, to the point, no exaggeration.

Fallback replies must fit REPLY_MAX_WORDS with at most 3 listings in
text; the LLM prompt must carry the limit rules and reply generation
must run under the output-token cap on both provider paths.
"""

import asyncio
from datetime import datetime, timedelta

from app import llm
from app.config import Settings
from app.extraction import extract_state
from app.models import Contact, ConversationMessage
from app.qualification import fallback_reply
from app.viewing import DUBAI

LISTINGS = [
    {"id": str(i), "title": f"DEMO — Marina View Apartment Number {i}",
     "area": "Dubai Marina", "purpose": "rent", "priceAed": 90000 + i,
     "beds": 2}
    for i in range(5)
]


def buyer(text):
    return ConversationMessage(role="buyer", text=text)


def words(text):
    return len(text.split())


def test_fallback_matches_reply_within_word_cap():
    state = extract_state(
        [buyer("Rent in Dubai Marina, budget 100k per year, 2 beds, "
               "move this month")],
        Contact(),
    )
    reply = fallback_reply(state, LISTINGS, search_failed=False)
    assert words(reply) <= llm.REPLY_MAX_WORDS
    # At most 3 listings named in text, however many matched.
    assert reply.count("DEMO") <= 3
    assert "name" in reply.lower()  # contact still asked


def test_fallback_booking_reply_within_word_cap():
    state = extract_state(
        [buyer("Rent in Dubai Marina, budget 100k per year, 2 beds, "
               "move this month")],
        Contact(),
    )
    now = datetime(2026, 12, 16, 21, 0, tzinfo=DUBAI)
    reply = fallback_reply(
        state, LISTINGS, search_failed=False,
        proposed_viewing=now + timedelta(days=1), now=now,
    )
    assert words(reply) <= llm.REPLY_MAX_WORDS
    assert "follow up to confirm" in reply
    assert "booked" not in reply.lower()


def test_fallback_greeting_and_no_match_short():
    state = extract_state([buyer("hi")], Contact())
    assert words(fallback_reply(state, [], search_failed=False)) <= 20

    state = extract_state(
        [buyer("Rent in Dubai Marina, budget 40k per year")], Contact()
    )
    reply = fallback_reply(state, [], search_failed=False)
    assert words(reply) <= llm.REPLY_MAX_WORDS
    assert "no matches" in reply.lower()


def test_prompt_carries_limit_rules():
    rules = llm.REPLY_STYLE_RULES.lower()
    assert f"{llm.REPLY_MAX_SENTENCES} short sentences" in rules
    assert f"{llm.REPLY_MAX_WORDS} words" in rules
    assert "no hype" in rules
    assert "at most 3" in rules


def test_llm_reply_uses_token_cap(monkeypatch):
    captured = {}

    class FakeResponse:
        content = "One option matches. Your name and number?"

    class FakeModel:
        async def ainvoke(self, messages):
            captured["system"] = messages[0].content
            return FakeResponse()

    def fake_build(settings, max_output_tokens=None):
        captured["max_output_tokens"] = max_output_tokens
        return FakeModel()

    monkeypatch.setattr(llm, "build_chat_model", fake_build)
    reply = asyncio.run(llm.llm_reply({}, Settings()))
    assert reply.startswith("One option")
    assert captured["max_output_tokens"] == llm.REPLY_MAX_TOKENS
    assert "Length limit" in captured["system"]
