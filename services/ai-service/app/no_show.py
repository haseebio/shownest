"""No-show risk for a booked viewing (Phase 3).

Transparent weighted model, same honesty rules as lead scoring: every
point is explained in the returned reasons, weights are documented here,
and there is no accuracy claim — there is no real no-show outcome data
yet to validate against. When Phase 4 trains on real outcomes, this model
is the baseline to beat.

Weights (sum 100, higher = more likely to no-show):

    lead score inverse     40   40 * (1 - score/100): a weak lead is the
                                strongest single signal available
    no contact details     20   cannot be reminded or reached
    vague timeline         15   scaled from the scoring timeline points
                                (asap 0 ... missing/next year 15)
    far-future viewing     15   <=24h 0, <=72h 5, <=1 week 10,
                                <=2 weeks 13, beyond 15, unknown 5
    stale lead             10   age <=24h 0, <=72h 3, <=1 week 6,
                                older 10, unknown 0

Monotonic by construction: worse inputs never lower the risk.
"""

from __future__ import annotations

from .scoring import _timeline_points


def _viewing_lead_points(hours: float | None) -> tuple[int, str]:
    if hours is None:
        return 5, "Viewing lead time not known (+5)"
    if hours <= 24:
        return 0, "Viewing is within 24 hours (+0)"
    if hours <= 72:
        return 5, "Viewing is 1-3 days away (+5)"
    if hours <= 168:
        return 10, "Viewing is up to a week away (+10)"
    if hours <= 336:
        return 13, "Viewing is 1-2 weeks away (+13)"
    return 15, "Viewing is more than 2 weeks away (+15)"


def _lead_age_points(hours: float | None) -> tuple[int, str]:
    if hours is None:
        return 0, "Lead age not known (+0)"
    if hours <= 24:
        return 0, "Lead is fresh, under a day old (+0)"
    if hours <= 72:
        return 3, "Lead is 1-3 days old (+3)"
    if hours <= 168:
        return 6, "Lead is up to a week old (+6)"
    return 10, "Lead is over a week old (+10)"


def no_show_risk(
    *,
    score: int,
    timeline: str | None = None,
    has_contact: bool = False,
    lead_age_hours: float | None = None,
    viewing_lead_hours: float | None = None,
) -> tuple[int, list[str]]:
    """Risk 0-100 with an explanation per factor."""
    reasons: list[str] = []

    score_points = round(40 * (1 - max(0, min(100, score)) / 100))
    reasons.append(f"Lead score {score}/100 (+{score_points})")

    contact_points = 0 if has_contact else 20
    reasons.append(
        "Contact details provided, can be reminded (+0)"
        if has_contact
        else "No contact details, cannot be reminded (+20)"
    )

    timeline_points, timeline_label = _timeline_points(timeline)
    timeline_risk = round((20 - timeline_points) / 20 * 15)
    reasons.append(f"{timeline_label} (+{timeline_risk})")

    viewing_points, viewing_label = _viewing_lead_points(viewing_lead_hours)
    reasons.append(viewing_label)

    age_points, age_label = _lead_age_points(lead_age_hours)
    reasons.append(age_label)

    risk = (
        score_points
        + contact_points
        + timeline_risk
        + viewing_points
        + age_points
    )
    return max(0, min(100, risk)), reasons
