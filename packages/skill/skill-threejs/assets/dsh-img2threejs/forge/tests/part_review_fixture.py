"""Shared fixture builders for part-and-revision review evidence in tests."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

KIND = "part-revision-review"
SCHEMA_VERSION = 1


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def part_review(
    render_bytes: bytes = b"render",
    *,
    revision_id: str = "rev-001",
    part_id: str = "body",
    verdict: str = "PASS",
    visible_differences: list[str] | None = None,
    missing_evidence: list[str] | None = None,
    evidence: list[str] | None = None,
) -> dict[str, Any]:
    """Build a structurally valid report with maker, independent critic and lead roles."""
    if verdict == "PASS":
        roles = [
            {"role": "maker", "reviewer": "maker-agent", "verdict": "PASS", "timestamp": "2026-12-23T12:00:00Z", "notes": "checked"},
            {"role": "critic", "reviewer": "critic-agent", "verdict": "PASS", "timestamp": "2026-12-23T12:01:00Z", "notes": "target first", "targetReviewedBeforeMakerNotes": True},
            {"role": "lead", "reviewer": "lead-agent", "verdict": "PASS", "timestamp": "2026-12-23T12:02:00Z", "notes": "approved"},
        ]
        visible = []
        missing = []
        ev = evidence or ["comparison-sheet.png"]
    elif verdict == "REWORK":
        roles = [
            {"role": "maker", "reviewer": "maker-agent", "verdict": "REWORK", "timestamp": "2026-12-23T12:00:00Z", "notes": "visible gap"},
            {"role": "critic", "reviewer": "critic-agent", "verdict": "REWORK", "timestamp": "2026-12-23T12:01:00Z", "notes": "confirmed", "targetReviewedBeforeMakerNotes": True},
            {"role": "lead", "reviewer": "lead-agent", "verdict": "REWORK", "timestamp": "2026-12-23T12:02:00Z", "notes": "rework"},
        ]
        visible = visible_differences if visible_differences is not None else ["visible gap"]
        missing = []
        ev = evidence or []
    else:
        roles = [
            {"role": "maker", "reviewer": "maker-agent", "verdict": "UNVERIFIED", "timestamp": "2026-12-23T12:00:00Z", "notes": "missing evidence"},
            {"role": "critic", "reviewer": "critic-agent", "verdict": "UNVERIFIED", "timestamp": "2026-12-23T12:01:00Z", "notes": "confirmed", "targetReviewedBeforeMakerNotes": True},
            {"role": "lead", "reviewer": "lead-agent", "verdict": "UNVERIFIED", "timestamp": "2026-12-23T12:02:00Z", "notes": "unverified"},
        ]
        visible = []
        missing = missing_evidence if missing_evidence is not None else ["missing side view"]
        ev = evidence or []
    return {
        "schemaVersion": SCHEMA_VERSION,
        "kind": KIND,
        "revision": {"revisionId": revision_id, "renderSha256": sha256_bytes(render_bytes)},
        "parts": [
            {
                "partId": part_id,
                "verdict": verdict,
                "visibleDifferences": visible,
                "missingEvidence": missing,
                "evidence": ev,
                "reviews": roles,
            }
        ],
    }


def write_part_review(render_path: Path, out_path: Path, **kwargs) -> Path:
    """Write a PASS report bound to the current bytes of render_path."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(part_review(render_path.read_bytes(), **kwargs), indent=2), encoding="utf-8")
    return out_path
