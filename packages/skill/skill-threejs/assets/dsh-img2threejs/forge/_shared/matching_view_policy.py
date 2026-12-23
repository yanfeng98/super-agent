"""Shared pass-gate checks for persisted matching-view review evidence."""

from __future__ import annotations

from typing import Any

MATCHING_VIEW_KIND = "matching-view-review"
MATCHING_VIEW_EVIDENCE_MODES = frozenset({"multi-view-measurement", "plausibility-check"})


def matching_view_review_ok(entry: dict[str, Any]) -> bool:
    """Return whether one review entry carries a passing matching-view review."""
    matching = entry.get("matchingViewReview")
    return (
        isinstance(matching, dict)
        and matching.get("kind") == MATCHING_VIEW_KIND
        and matching.get("passed") is True
        and matching.get("evidenceMode") in MATCHING_VIEW_EVIDENCE_MODES
    )


def matching_view_verification_level(matching: dict[str, Any]) -> str:
    """Map a passing matching-view report to the review entry's verification level."""
    if (
        matching.get("evidenceMode") == "multi-view-measurement"
        and matching.get("measurementEvidence") is True
    ):
        return "matching-view-measurement"
    return "plausibility-check"
