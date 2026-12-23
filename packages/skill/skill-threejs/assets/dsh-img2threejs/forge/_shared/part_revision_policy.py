"""Part-and-revision-bound review verdicts with explicit user exception carry-forward.

Every verdict is bound to one part and one revision of its evidence (render or model hash).
`PASS` requires maker, independent critic and lead records in order on that revision; the critic
must inspect the original target before the maker's notes. `REWORK` records a visible difference
and `UNVERIFIED` records the missing evidence. Only a user can accept a non-PASS part as an
exception, and that exception travels with the spec to the final artifact without becoming a
quality `PASS`.
"""

from __future__ import annotations

import hashlib
import re
from pathlib import Path
from typing import Any

KIND = "part-revision-review"
SCHEMA_VERSION = 1
EXCEPTION_KIND = "user-acceptance-exception"

VERDICTS = ("REWORK", "UNVERIFIED", "PASS")
VERDICT_RANK = {"PASS": 0, "UNVERIFIED": 1, "REWORK": 2}
ROLES = ("maker", "critic", "lead")
ROLE_ORDER = {"maker": 0, "critic": 1, "lead": 2}
HEX64 = re.compile(r"^[0-9a-f]{64}$")
SLUG = re.compile(r"^[a-z0-9][a-z0-9._-]*$")


class PartRevisionReviewError(ValueError):
    """Raised when a part review report or user exception is invalid or stale."""


def sha256_file(path: Path) -> str:
    """Return the lowercase SHA-256 of a local file."""
    return hashlib.sha256(path.read_bytes()).hexdigest()


def is_sha256(value: object) -> bool:
    return isinstance(value, str) and bool(HEX64.match(value.strip().lower()))


def normalize_verdict(value: object) -> str:
    """Return the uppercase verdict or raise for an unknown value."""
    if not isinstance(value, str) or value.strip().upper() not in VERDICTS:
        raise PartRevisionReviewError(f"verdict must be one of {', '.join(VERDICTS)}: {value!r}")
    return value.strip().upper()


def normalize_part_id(value: object) -> str:
    """Return a lowercase part slug without whitespace."""
    if not isinstance(value, str):
        raise PartRevisionReviewError(f"partId must be a non-empty slug: {value!r}")
    part = value.strip().lower()
    if not part or not SLUG.match(part) or any(char.isspace() for char in part):
        raise PartRevisionReviewError(f"partId must be a non-empty slug without spaces: {value!r}")
    return part


def combine_verdicts(verdicts: list[str] | tuple[str, ...]) -> str:
    """Return the most conservative verdict; no verdicts means UNVERIFIED."""
    if not verdicts:
        return "UNVERIFIED"
    return max((normalize_verdict(value) for value in verdicts), key=lambda value: VERDICT_RANK[value])


def _string_array(value: object, label: str, failures: list[str]) -> list[str]:
    if value is None:
        return []
    if not isinstance(value, list) or not all(isinstance(item, str) and item.strip() for item in value):
        failures.append(f"{label} must be an array of non-empty strings")
        return []
    return [item.strip() for item in value]


def validate_revision(revision: object, label: str = "revision") -> list[str]:
    """Validate the revision binding of a part review report."""
    failures: list[str] = []
    if not isinstance(revision, dict):
        return [f"{label} must be an object"]
    if not isinstance(revision.get("revisionId"), str) or not revision["revisionId"].strip():
        failures.append(f"{label}.revisionId is required")
    for field in ("renderSha256", "modelSha256", "referenceSetSha256"):
        value = revision.get(field)
        if value is not None and not is_sha256(value):
            failures.append(f"{label}.{field} must be a 64-character lowercase hex SHA-256")
    if not (is_sha256(revision.get("renderSha256")) or is_sha256(revision.get("modelSha256"))):
        failures.append(f"{label} must bind at least one of renderSha256 or modelSha256")
    if revision.get("passId") is not None and not isinstance(revision.get("passId"), str):
        failures.append(f"{label}.passId must be a string")
    return failures


def validate_part_review_report(report: object) -> list[str]:
    """Validate a part-revision-review report; return an empty list when valid."""
    failures: list[str] = []
    if not isinstance(report, dict):
        return ["part review report must be a JSON object"]
    if report.get("kind") != KIND:
        failures.append(f"part review report kind must be {KIND!r}")
    if report.get("schemaVersion") != SCHEMA_VERSION:
        failures.append(f"part review report schemaVersion must be {SCHEMA_VERSION}")
    failures.extend(validate_revision(report.get("revision")))
    parts = report.get("parts")
    if not isinstance(parts, list) or not parts:
        failures.append("part review report needs a non-empty parts array")
        return failures
    seen_parts: set[str] = set()
    for index, part in enumerate(parts):
        label = f"parts[{index}]"
        if not isinstance(part, dict):
            failures.append(f"{label} must be an object")
            continue
        try:
            part_id = normalize_part_id(part.get("partId"))
        except PartRevisionReviewError as error:
            failures.append(f"{label}.{error}")
            part_id = ""
        if part_id:
            if part_id in seen_parts:
                failures.append(f"duplicate part {part_id!r} in part review report")
            seen_parts.add(part_id)
        declared = part.get("verdict")
        if declared not in VERDICTS:
            failures.append(f"{label}.verdict must be one of {', '.join(VERDICTS)}")
        visible = _string_array(part.get("visibleDifferences"), f"{label}.visibleDifferences", failures)
        missing = _string_array(part.get("missingEvidence"), f"{label}.missingEvidence", failures)
        evidence = _string_array(part.get("evidence"), f"{label}.evidence", failures)
        if part.get("reason") is not None and not isinstance(part.get("reason"), str):
            failures.append(f"{label}.reason must be a string")
        reviews = part.get("reviews")
        if not isinstance(reviews, list) or not reviews:
            failures.append(f"{label}.reviews must be a non-empty array")
            continue
        role_order: list[int] = []
        reviewers: dict[str, str] = {}
        role_verdicts: list[str] = []
        for r_index, review in enumerate(reviews):
            r_label = f"{label}.reviews[{r_index}]"
            if not isinstance(review, dict):
                failures.append(f"{r_label} must be an object")
                continue
            role = review.get("role")
            if role not in ROLE_ORDER:
                failures.append(f"{r_label}.role must be one of {', '.join(ROLES)}")
                continue
            role_order.append(ROLE_ORDER[role])
            reviewer = review.get("reviewer")
            if not isinstance(reviewer, str) or not reviewer.strip():
                failures.append(f"{r_label}.reviewer is required")
            else:
                identity = reviewer.strip().casefold()
                if identity in reviewers and reviewers[identity] != role:
                    failures.append(
                        f"{label} reuses reviewer {reviewer!r} for {reviewers[identity]!r} and {role!r}"
                    )
                reviewers[identity] = role
            r_verdict = review.get("verdict")
            if r_verdict not in VERDICTS:
                failures.append(f"{r_label}.verdict must be one of {', '.join(VERDICTS)}")
            else:
                role_verdicts.append(r_verdict)
            if not isinstance(review.get("timestamp"), str) or not review["timestamp"].strip():
                failures.append(f"{r_label}.timestamp is required")
            if review.get("notes") is not None and not isinstance(review.get("notes"), str):
                failures.append(f"{r_label}.notes must be a string")
            if role == "critic" and review.get("targetReviewedBeforeMakerNotes") is not True:
                failures.append(f"{r_label}.critic must set targetReviewedBeforeMakerNotes=true")
        if role_order != sorted(role_order):
            failures.append(f"{label}.reviews must follow maker -> critic -> lead order")
        if len(role_order) != len(set(role_order)):
            failures.append(f"{label} records duplicate review roles")
        rollup = combine_verdicts(role_verdicts)
        if declared in VERDICTS and declared != rollup:
            failures.append(
                f"{label}.verdict {declared!r} disagrees with the conservative role verdict {rollup!r}"
            )
        if declared == "PASS":
            if set(role_order) != set(ROLE_ORDER.values()):
                failures.append(f"{label} PASS needs maker, independent critic and lead reviews")
            if not is_sha256((report.get("revision") or {}).get("renderSha256")):
                failures.append(f"{label} PASS must bind renderSha256 on the revision")
            if visible or missing:
                failures.append(f"{label} PASS cannot carry visibleDifferences or missingEvidence")
            if not evidence:
                failures.append(f"{label} PASS needs evidence for the current revision")
        elif declared == "REWORK" and not visible:
            failures.append(f"{label} REWORK needs visibleDifferences")
        elif declared == "UNVERIFIED" and not missing:
            failures.append(f"{label} UNVERIFIED needs missingEvidence")
    return failures


def check_report_freshness(
    report: dict[str, Any],
    *,
    render_sha256: str | None = None,
    render_path: Path | str | None = None,
    reference_set_sha256: str | None = None,
    model_sha256: str | None = None,
) -> list[str]:
    """Reject a report whose bound revision hashes no longer describe the current artifacts."""
    failures: list[str] = []
    revision = report.get("revision")
    if not isinstance(revision, dict):
        return ["part review report has no revision binding"]
    expected_render = render_sha256
    if expected_render is None and render_path is not None:
        candidate = Path(render_path).expanduser()
        if candidate.is_file():
            expected_render = sha256_file(candidate)
    bound_render = revision.get("renderSha256")
    if is_sha256(bound_render):
        if not expected_render:
            failures.append("part review is stale: current render hash is required to check revision")
        elif expected_render.strip().lower() != bound_render.strip().lower():
            failures.append("part review is stale: render changed; re-review the current revision")
    bound_model = revision.get("modelSha256")
    if is_sha256(bound_model):
        if not model_sha256:
            failures.append("part review is stale: current model hash is required")
        elif model_sha256.strip().lower() != bound_model.strip().lower():
            failures.append("part review is stale: model changed; re-review the current revision")
    bound_reference = revision.get("referenceSetSha256")
    if is_sha256(bound_reference):
        if not reference_set_sha256:
            failures.append("part review is stale: current reference-set hash is required")
        elif reference_set_sha256.strip().lower() != bound_reference.strip().lower():
            failures.append("part review is stale: reference-set.json changed; re-review the current revision")
    return failures


def validate_user_exception(exception: object) -> list[str]:
    """Validate a user-accepted exception; it must never be recorded as a quality PASS."""
    failures: list[str] = []
    if not isinstance(exception, dict):
        return ["user exception must be a JSON object"]
    if exception.get("kind") != EXCEPTION_KIND:
        failures.append(f"user exception kind must be {EXCEPTION_KIND!r}")
    try:
        normalize_part_id(exception.get("partId"))
    except PartRevisionReviewError as error:
        failures.append(f"user exception {error}")
    if not isinstance(exception.get("revisionId"), str) or not exception["revisionId"].strip():
        failures.append("user exception revisionId is required")
    for field in ("renderSha256", "modelSha256", "referenceSetSha256"):
        value = exception.get(field)
        if value not in (None, "") and not is_sha256(value):
            failures.append(f"user exception {field} must be a 64-character lowercase hex SHA-256")
    if not (is_sha256(exception.get("renderSha256")) or is_sha256(exception.get("modelSha256"))):
        failures.append("user exception must bind at least one of renderSha256 or modelSha256")
    verdict = exception.get("acceptedVerdict")
    if verdict not in {"REWORK", "UNVERIFIED"}:
        failures.append("user exception acceptedVerdict must be REWORK or UNVERIFIED, never PASS")
    if exception.get("qualityVerdict") != verdict:
        failures.append("user exception qualityVerdict must equal acceptedVerdict")
    if exception.get("acceptedAs") != "user":
        failures.append("user exception acceptedAs must be 'user'")
    if exception.get("userConfirmed") is not True:
        failures.append("user exception requires userConfirmed=true")
    if exception.get("carriedToFinal") is not True:
        failures.append("user exception requires carriedToFinal=true")
    if not isinstance(exception.get("acceptedBy"), str) or not exception["acceptedBy"].strip():
        failures.append("user exception acceptedBy is required")
    if not isinstance(exception.get("reason"), str) or not exception["reason"].strip():
        failures.append("user exception reason is required")
    if not isinstance(exception.get("acceptedAt"), str) or not exception["acceptedAt"].strip():
        failures.append("user exception acceptedAt is required")
    unfinished = exception.get("unfinishedChecks")
    if unfinished is not None and (
        not isinstance(unfinished, list)
        or not all(isinstance(item, str) and item.strip() for item in unfinished)
    ):
        failures.append("user exception unfinishedChecks must be an array of strings")
    return failures


def exception_matches_revision(exception: dict[str, Any], revision: dict[str, Any]) -> bool:
    """Return whether every hash bound on the exception still matches the revision."""
    for field in ("renderSha256", "modelSha256", "referenceSetSha256"):
        bound = exception.get(field)
        current = revision.get(field)
        bound_hash = bound.strip().lower() if is_sha256(bound) else None
        current_hash = current.strip().lower() if is_sha256(current) else None
        if bound_hash != current_hash and (bound_hash is not None or current_hash is not None):
            return False
    return True


def accepted_exception_for(
    exceptions: list[dict[str, Any]],
    *,
    part_id: str,
    revision_id: str,
    verdict: str,
    revision: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    """Return the current user exception covering this part, revision and verdict."""
    for exception in exceptions:
        if not isinstance(exception, dict) or validate_user_exception(exception):
            continue
        if (
            exception["partId"] == part_id
            and exception["revisionId"] == revision_id
            and exception["acceptedVerdict"] == verdict
            and (revision is None or exception_matches_revision(exception, revision))
        ):
            return exception
    return None


def part_review_gate_failures(
    report: dict[str, Any],
    exceptions: list[dict[str, Any]] | None = None,
) -> list[str]:
    """Return blocking failures for non-PASS parts without a matching user exception."""
    failures = validate_part_review_report(report)
    if failures:
        return failures
    revision_id = report["revision"]["revisionId"]
    carried = exceptions or []
    for part in report["parts"]:
        verdict = part["verdict"]
        if verdict == "PASS":
            continue
        part_id = normalize_part_id(part["partId"])
        if accepted_exception_for(carried, part_id=part_id, revision_id=revision_id, verdict=verdict, revision=report["revision"]):
            continue
        failures.append(f"part {part_id!r} is {verdict} on revision {revision_id!r}")
    return failures


def quality_verdict(
    report: dict[str, Any],
    exceptions: list[dict[str, Any]] | None = None,
) -> str:
    """Return the honest quality verdict; a user exception never upgrades to PASS."""
    failures = part_review_gate_failures(report, exceptions)
    if failures:
        return combine_verdicts([part["verdict"] for part in report.get("parts", []) if isinstance(part, dict)])
    return "PASS" if all(part["verdict"] == "PASS" for part in report["parts"]) else "EXCEPTION-ACCEPTED"


def refresh_part_review_summary(
    spec: dict[str, Any],
    report: dict[str, Any],
    exceptions: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Persist the current part verdicts and carried exceptions on the spec."""
    revision = report["revision"]
    revision_id = revision["revisionId"]
    existing = spec.get("userReviewExceptions", [])
    if not isinstance(existing, list):
        existing = []
    merged = [item for item in existing if isinstance(item, dict)]
    for exception in exceptions or []:
        if validate_user_exception(exception):
            raise PartRevisionReviewError("; ".join(validate_user_exception(exception)))
        key = (
            exception["partId"],
            exception["revisionId"],
            exception["acceptedVerdict"],
            str(exception.get("renderSha256") or "").strip().lower(),
            str(exception.get("modelSha256") or "").strip().lower(),
            str(exception.get("referenceSetSha256") or "").strip().lower(),
        )
        if not any(
            (
                item.get("partId"),
                item.get("revisionId"),
                item.get("acceptedVerdict"),
                str(item.get("renderSha256") or "").strip().lower(),
                str(item.get("modelSha256") or "").strip().lower(),
                str(item.get("referenceSetSha256") or "").strip().lower(),
            ) == key
            for item in merged
        ):
            merged.append(dict(exception))
    spec["userReviewExceptions"] = merged
    verdict = quality_verdict(report, merged)
    carried = [
        exception
        for exception in merged
        if exception.get("revisionId") == revision_id
        and exception_matches_revision(exception, revision)
        and any(
            exception.get("partId") == part.get("partId")
            and exception.get("acceptedVerdict") == part.get("verdict")
            for part in report["parts"]
        )
    ]
    parts = []
    for part in report["parts"]:
        part_id = normalize_part_id(part["partId"])
        exception = accepted_exception_for(
            carried, part_id=part_id, revision_id=revision_id, verdict=part["verdict"], revision=revision
        )
        parts.append(
            {
                "partId": part_id,
                "verdict": part["verdict"],
                "acceptedByUser": exception is not None,
                "exceptionReason": exception["reason"] if exception else "",
            }
        )
    summary = {
        "kind": "part-review-summary",
        "schemaVersion": SCHEMA_VERSION,
        "revisionId": revision_id,
        "renderSha256": revision.get("renderSha256", ""),
        "modelSha256": revision.get("modelSha256", ""),
        "referenceSetSha256": revision.get("referenceSetSha256", ""),
        "parts": parts,
        "qualityVerdict": verdict,
        "carriedExceptions": carried,
        "stale": False,
    }
    spec["partReviewSummary"] = summary
    return summary


def part_review_ok(entry: dict[str, Any]) -> bool:
    """Return whether a review entry carries a passing or user-exception-accepted part review."""
    report = entry.get("partReview")
    if not isinstance(report, dict) or validate_part_review_report(report):
        return False
    verdict = entry.get("qualityVerdict")
    exceptions = entry.get("partReviewExceptions", [])
    if verdict not in {"PASS", "EXCEPTION-ACCEPTED"}:
        return False
    if not isinstance(exceptions, list) or any(validate_user_exception(item) for item in exceptions):
        return False
    if verdict != quality_verdict(report, exceptions):
        return False
    return not part_review_gate_failures(report, exceptions)


def stale_summary_failures(
    summary: object,
    *,
    revision_id: str | None = None,
    render_sha256: str | None = None,
    model_sha256: str | None = None,
    reference_set_sha256: str | None = None,
) -> list[str]:
    """Report prior verdicts invalidated by a new revision or changed artifact hash."""
    if not isinstance(summary, dict):
        return []
    failures: list[str] = []
    if revision_id is not None and summary.get("revisionId") != revision_id:
        failures.append(
            f"part review is stale: revision {summary.get('revisionId')!r} is not the current revision {revision_id!r}"
        )
    bound_render = summary.get("renderSha256")
    if is_sha256(bound_render) and render_sha256 is not None:
        if bound_render.lower() != render_sha256.lower():
            failures.append("part review is stale: render changed; re-review the current revision")
    bound_model = summary.get("modelSha256")
    if is_sha256(bound_model) and model_sha256 is not None:
        if bound_model.lower() != model_sha256.lower():
            failures.append("part review is stale: model changed; re-review the current revision")
    bound_reference = summary.get("referenceSetSha256")
    if is_sha256(bound_reference) and reference_set_sha256 is not None:
        if bound_reference.lower() != reference_set_sha256.lower():
            failures.append("part review is stale: reference-set.json changed; re-review the current revision")
    return failures
