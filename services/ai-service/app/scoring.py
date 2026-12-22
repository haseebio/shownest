"""Lead scoring: a transparent weighted model now, ML pipeline ready later.

Current scorer (Phase 2): documented weights, every point explained in the
returned reasons. Weights (sum 100):

    intent clarity        15   buy/rent known
    budget clarity        20   both bounds 20, one bound 14
    area specificity      15   area known
    timeline urgency      20   asap 20, this month 18, 1-2 months 15,
                               3 months 12, 6 months 8, next year 4
    contact provided      20   phone 12, name 5, email 3
                               (the /score endpoint's hasContact = full 20)
    matched listings      10   any match earns points, more matches more

`LeadScoringPipeline` wraps a scikit-learn Pipeline (StandardScaler +
LogisticRegression) with a train/predict interface so Phase 4 can train it
on real viewing outcomes. It is deliberately NOT trained here: there is no
real outcome data yet, and training on fabricated data to claim accuracy
would be dishonest. Until trained on real data, the transparent model above
is the scorer.
"""

from __future__ import annotations

import re


def _timeline_points(timeline: str | None) -> tuple[int, str]:
    if not timeline:
        return 0, "Timeline not known yet"
    text = timeline.lower()
    if any(word in text for word in ("asap", "immediately", "urgent", "now")):
        return 20, "Timeline is urgent (as soon as possible)"
    if "this month" in text or "within a month" in text or "1 month" in text:
        return 18, "Timeline is within about a month"
    match = re.search(r"(\d+)\s*months?", text)
    if match:
        months = int(match.group(1))
        if months <= 2:
            return 15, f"Timeline is about {months} months"
        if months <= 3:
            return 12, f"Timeline is about {months} months"
        if months <= 6:
            return 8, f"Timeline is about {months} months"
        return 4, f"Timeline is about {months} months out"
    if "next month" in text:
        return 16, "Timeline is next month"
    if "next year" in text or "a year" in text:
        return 4, "Timeline is about a year out"
    if "few months" in text:
        return 10, "Timeline is a few months"
    return 6, "Timeline mentioned but not specific"


def score_lead(
    *,
    intent: str | None = None,
    budget_min_aed: int | None = None,
    budget_max_aed: int | None = None,
    timeline: str | None = None,
    area: str | None = None,
    beds_needed: int | None = None,
    has_contact: bool = False,
    contact_name: bool = False,
    contact_phone: bool = False,
    contact_email: bool = False,
    matched_count: int = 0,
) -> tuple[int, list[str]]:
    """Transparent weighted score 0-100 with an explanation per factor."""
    score = 0
    reasons: list[str] = []

    if intent in ("buy", "rent"):
        score += 15
        reasons.append(f"Intent is clear: {intent} (+15)")
    else:
        reasons.append("Intent (buy or rent) not known yet (+0)")

    if budget_min_aed is not None and budget_max_aed is not None:
        score += 20
        reasons.append("Budget range is clear (+20)")
    elif budget_min_aed is not None or budget_max_aed is not None:
        score += 14
        reasons.append("Budget bound given, range incomplete (+14)")
    else:
        reasons.append("Budget not known yet (+0)")

    if area:
        score += 15
        reasons.append(f"Area is specific: {area} (+15)")
    else:
        reasons.append("Area not known yet (+0)")

    points, label = _timeline_points(timeline)
    score += points
    reasons.append(f"{label} (+{points})")

    if has_contact and not (contact_name or contact_phone or contact_email):
        score += 20
        reasons.append("Contact details provided (+20)")
    else:
        contact_points = (
            (12 if contact_phone else 0)
            + (5 if contact_name else 0)
            + (3 if contact_email else 0)
        )
        score += contact_points
        if contact_points:
            parts = [
                name
                for name, present in (
                    ("phone", contact_phone),
                    ("name", contact_name),
                    ("email", contact_email),
                )
                if present
            ]
            reasons.append(f"Contact provided: {', '.join(parts)} (+{contact_points})")
        else:
            reasons.append("No contact details yet (+0)")

    if matched_count > 0:
        points = min(10, 4 + 2 * matched_count)
        score += points
        reasons.append(f"{matched_count} matching listing(s) found (+{points})")
    else:
        reasons.append("No matching listings yet (+0)")

    if beds_needed is not None:
        reasons.append(f"Bedrooms known: {beds_needed} (context, no points)")

    return max(0, min(100, score)), reasons


def lead_features(
    *,
    intent: str | None = None,
    budget_min_aed: int | None = None,
    budget_max_aed: int | None = None,
    timeline: str | None = None,
    area: str | None = None,
    beds_needed: int | None = None,
    has_contact: bool = False,
    matched_count: int = 0,
) -> list[float]:
    """Numeric feature vector shared by the transparent model and the ML pipeline."""
    timeline_points, _ = _timeline_points(timeline)
    return [
        1.0 if intent in ("buy", "rent") else 0.0,
        1.0 if intent == "buy" else 0.0,
        float(budget_min_aed or 0),
        float(budget_max_aed or 0),
        1.0 if budget_min_aed is not None and budget_max_aed is not None else 0.0,
        timeline_points / 20.0,
        1.0 if area else 0.0,
        float(beds_needed if beds_needed is not None else -1),
        1.0 if has_contact else 0.0,
        float(matched_count),
    ]


class LeadScoringPipeline:
    """scikit-learn pipeline ready to train on real outcomes in Phase 4.

    Interface only for now: `train(feature_rows, outcomes)` fits
    StandardScaler + LogisticRegression; `predict_score(features)` returns
    0-100. Calling predict before train raises — no fabricated model, no
    invented accuracy.
    """

    def __init__(self) -> None:
        self._pipeline = None

    @property
    def is_trained(self) -> bool:
        return self._pipeline is not None

    def train(self, feature_rows: list[list[float]], outcomes: list[int]) -> None:
        if len(feature_rows) != len(outcomes) or not feature_rows:
            raise ValueError("feature_rows and outcomes must be non-empty and aligned")
        from sklearn.linear_model import LogisticRegression
        from sklearn.pipeline import Pipeline
        from sklearn.preprocessing import StandardScaler

        pipeline = Pipeline(
            [
                ("scaler", StandardScaler()),
                ("model", LogisticRegression(max_iter=1000)),
            ]
        )
        pipeline.fit(feature_rows, outcomes)
        self._pipeline = pipeline

    def predict_score(self, features: list[float]) -> int:
        if self._pipeline is None:
            raise RuntimeError(
                "LeadScoringPipeline is not trained; train it on real "
                "viewing outcomes before predicting"
            )
        probability = float(self._pipeline.predict_proba([features])[0][1])
        return max(0, min(100, round(probability * 100)))
