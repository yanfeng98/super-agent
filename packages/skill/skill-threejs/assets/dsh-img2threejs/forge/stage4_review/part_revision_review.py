#!/usr/bin/env python3
"""Record, validate and carry part-and-revision-bound REWORK/UNVERIFIED/PASS verdicts.

Reports are consumed by `stage4_review/append_review.py` alongside matching-view evidence. Every
verdict names one part and binds to one revision (render and/or model SHA-256). `PASS` requires
maker, independent critic and lead records on that revision; a non-PASS part blocks the review
unless a user explicitly accepts it as a carried exception, which never becomes a quality PASS.
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

sys.dont_write_bytecode = True

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "_shared"))
from part_revision_policy import (  # noqa: E402
    EXCEPTION_KIND,
    KIND,
    SCHEMA_VERSION,
    PartRevisionReviewError,
    accepted_exception_for,
    check_report_freshness,
    exception_matches_revision,
    is_sha256,
    normalize_part_id,
    normalize_verdict,
    part_review_gate_failures,
    quality_verdict,
    refresh_part_review_summary,
    sha256_file,
    stale_summary_failures,
    validate_part_review_report,
    validate_user_exception,
)


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def load_json(path: Path, label: str) -> dict[str, Any]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ValueError(f"{label} must be a JSON object")
    return payload


def load_spec(path: Path) -> dict[str, Any]:
    spec = load_json(path, "spec")
    if not isinstance(spec.get("reviewHistory", []), list):
        raise ValueError("spec.reviewHistory must be an array")
    return spec


def spec_exceptions(spec: dict[str, Any]) -> list[dict[str, Any]]:
    values = spec.get("userReviewExceptions", [])
    return [item for item in values if isinstance(item, dict)] if isinstance(values, list) else []


def build_report(manifest: dict[str, Any], args: argparse.Namespace) -> dict[str, Any]:
    revision = dict(manifest.get("revision") or {})
    if args.revision_id is not None:
        revision["revisionId"] = args.revision_id
    if args.pass_id is not None:
        revision["passId"] = args.pass_id
    if args.render is not None:
        render_path = Path(args.render).expanduser()
        if not render_path.is_file():
            raise FileNotFoundError(f"--render does not exist: {render_path}")
        revision["renderSha256"] = sha256_file(render_path)
    if args.reference_set is not None:
        reference_path = Path(args.reference_set).expanduser()
        if not reference_path.is_file():
            raise FileNotFoundError(f"--reference-set does not exist: {reference_path}")
        revision["referenceSetSha256"] = sha256_file(reference_path)
    if args.model_sha256 is not None:
        revision["modelSha256"] = args.model_sha256.strip().lower()
    return {
        "schemaVersion": SCHEMA_VERSION,
        "kind": KIND,
        "createdAt": utc_now(),
        "revision": revision,
        "parts": manifest.get("parts", []),
    }


def cmd_record(args: argparse.Namespace) -> int:
    manifest = load_json(Path(args.manifest).expanduser(), "--manifest")
    report = build_report(manifest, args)
    failures = validate_part_review_report(report)
    if failures:
        payload = {"ok": False, "failures": failures}
        print(json.dumps(payload, indent=2, ensure_ascii=False))
        return 1
    exceptions = spec_exceptions(load_spec(args.spec)) if args.spec else []
    gate_failures = part_review_gate_failures(report, exceptions)
    verdict = quality_verdict(report, exceptions)
    if args.out:
        output = Path(args.out).expanduser()
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(json.dumps({"ok": True, "qualityVerdict": verdict, "gateFailures": gate_failures, "out": str(output)}, indent=2, ensure_ascii=False))
    else:
        print(json.dumps(report, indent=2, ensure_ascii=False))
    return 0


def cmd_validate(args: argparse.Namespace) -> int:
    report = load_json(Path(args.report).expanduser(), "--report")
    failures = validate_part_review_report(report)
    render_path = args.render
    reference_path = args.reference_set
    if args.spec:
        spec = load_spec(args.spec)
        exceptions = spec_exceptions(spec)
        visual = [
            entry.get("visualEvidence")
            for entry in spec.get("reviewHistory", [])
            if isinstance(entry, dict) and isinstance(entry.get("visualEvidence"), dict)
        ]
        if render_path is None and visual:
            render_path = visual[-1].get("renderScreenshot") or None
        if reference_path is None and visual:
            reference_path = visual[-1].get("referenceSet") or None
    else:
        exceptions = []
    reference_sha256 = None
    if reference_path and Path(reference_path).expanduser().is_file():
        reference_sha256 = sha256_file(Path(reference_path).expanduser())
    failures.extend(
        check_report_freshness(
            report,
            render_sha256=args.render_sha256,
            render_path=render_path,
            reference_set_sha256=reference_sha256,
            model_sha256=args.model_sha256,
        )
    )
    failures.extend(part_review_gate_failures(report, exceptions))
    payload = {
        "ok": not failures,
        "qualityVerdict": quality_verdict(report, exceptions) if not validate_part_review_report(report) else "UNVERIFIED",
        "failures": failures,
    }
    print(json.dumps(payload, indent=2, ensure_ascii=False))
    return 0 if not failures else 1


def cmd_accept_exception(args: argparse.Namespace) -> int:
    if args.user_confirmed is not True:
        raise ValueError("accept-exception requires --user-confirmed")
    verdict = normalize_verdict(args.verdict)
    if verdict not in {"REWORK", "UNVERIFIED"}:
        raise ValueError("only REWORK or UNVERIFIED can be accepted as a user exception, never PASS")
    spec = load_spec(args.spec)
    report = load_json(Path(args.report).expanduser(), "--report") if args.report else None
    if report is not None and validate_part_review_report(report):
        raise ValueError("; ".join(validate_part_review_report(report)))
    part_id = normalize_part_id(args.part_id)
    revision = (report or {}).get("revision") or {}
    revision_id = args.revision_id or revision.get("revisionId")
    if not isinstance(revision_id, str) or not revision_id.strip():
        raise ValueError("--revision-id is required")
    part_record = next(
        (part for part in (report or {}).get("parts", []) if isinstance(part, dict) and normalize_part_id(part.get("partId")) == part_id),
        None,
    )
    if part_record is not None and part_record.get("verdict") != verdict:
        raise ValueError(
            f"part {part_id!r} has verdict {part_record.get('verdict')!r}, not {verdict!r}"
        )
    unfinished = []
    if part_record:
        unfinished = list(part_record.get("visibleDifferences") or []) + list(part_record.get("missingEvidence") or [])
    render_sha256 = (args.render_sha256 or revision.get("renderSha256", "") or "").strip().lower()
    model_sha256 = (args.model_sha256 or revision.get("modelSha256", "") or "").strip().lower()
    reference_sha256 = (
        args.reference_set_sha256 or revision.get("referenceSetSha256", "") or ""
    ).strip().lower()
    for field, value in (
        ("renderSha256", render_sha256),
        ("modelSha256", model_sha256),
        ("referenceSetSha256", reference_sha256),
    ):
        if value and not is_sha256(value):
            raise ValueError(f"{field} must be a 64-character lowercase hex SHA-256")
        bound = revision.get(field)
        if value and is_sha256(bound) and value != bound.strip().lower():
            raise ValueError(f"{field} disagrees with the report revision; re-review the current revision")
    exception = {
        "kind": EXCEPTION_KIND,
        "partId": part_id,
        "revisionId": revision_id,
        "renderSha256": render_sha256,
        "modelSha256": model_sha256,
        "referenceSetSha256": reference_sha256,
        "acceptedVerdict": verdict,
        "qualityVerdict": verdict,
        "acceptedAs": "user",
        "userConfirmed": True,
        "carriedToFinal": True,
        "acceptedBy": args.accepted_by.strip(),
        "acceptedAt": utc_now(),
        "reason": args.reason.strip(),
        "unfinishedChecks": unfinished,
    }
    failures = validate_user_exception(exception)
    if failures:
        raise ValueError("; ".join(failures))
    exceptions = spec_exceptions(spec)
    key = (part_id, revision_id, verdict, render_sha256, model_sha256, reference_sha256)
    if not any(
        (
            item.get("partId"),
            item.get("revisionId"),
            item.get("acceptedVerdict"),
            str(item.get("renderSha256") or "").strip().lower(),
            str(item.get("modelSha256") or "").strip().lower(),
            str(item.get("referenceSetSha256") or "").strip().lower(),
        ) == key
        for item in exceptions
    ):
        exceptions.append(exception)
    spec["userReviewExceptions"] = exceptions
    if report is not None:
        summary = refresh_part_review_summary(spec, report, exceptions)
    else:
        summary = spec.get("partReviewSummary")
        if isinstance(summary, dict) and summary.get("revisionId") == revision_id:
            summary_parts = summary.get("parts")
            if not isinstance(summary_parts, list) or not any(
                isinstance(part, dict)
                and part.get("partId") == part_id
                and part.get("verdict") == verdict
                for part in summary_parts
            ):
                raise ValueError(
                    f"no {verdict} verdict for part {part_id!r} in partReviewSummary; "
                    "supply --report to accept an exception"
                )
            summary["carriedExceptions"] = [
                item for item in exceptions if item.get("revisionId") == revision_id
                and exception_matches_revision(item, summary)
            ]
            summary["qualityVerdict"] = "EXCEPTION-ACCEPTED"
            for part in summary_parts:
                if not isinstance(part, dict):
                    continue
                match = accepted_exception_for(
                    exceptions,
                    part_id=part.get("partId"),
                    revision_id=revision_id,
                    verdict=part.get("verdict"),
                    revision=summary,
                )
                part["acceptedByUser"] = match is not None
                part["exceptionReason"] = match["reason"] if match else ""
    output = args.spec if args.in_place else (args.out.expanduser().resolve() if args.out else None)
    payload = json.dumps(spec, indent=2, ensure_ascii=False) + "\n"
    if output:
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(payload, encoding="utf-8")
        print(output)
    else:
        print(payload, end="")
    return 0


def cmd_status(args: argparse.Namespace) -> int:
    spec = load_spec(args.spec)
    summary = spec.get("partReviewSummary")
    exceptions = spec_exceptions(spec)
    current_revision = summary.get("revisionId", "") if isinstance(summary, dict) else ""
    summary_revision = summary if isinstance(summary, dict) else {}
    carried = [
        item
        for item in exceptions
        if item.get("revisionId") == current_revision
        and exception_matches_revision(item, summary_revision)
    ]
    stale = [item for item in exceptions if item not in carried]
    stale_history = []
    for entry in spec.get("reviewHistory", []):
        if not isinstance(entry, dict) or not isinstance(entry.get("partReview"), dict):
            continue
        report = entry["partReview"]
        revision = report.get("revision") or {}
        if revision.get("revisionId") != current_revision:
            stale_history.append(
                {
                    "passId": entry.get("passId", ""),
                    "revisionId": revision.get("revisionId", ""),
                    "qualityVerdict": entry.get("qualityVerdict", "UNVERIFIED"),
                }
            )
    staleness = stale_summary_failures(
        summary,
        render_sha256=args.render_sha256,
        model_sha256=args.model_sha256,
        reference_set_sha256=args.reference_set_sha256,
    )
    payload = {
        "kind": "part-review-status",
        "schemaVersion": SCHEMA_VERSION,
        "revisionId": current_revision,
        "qualityVerdict": (summary or {}).get("qualityVerdict", "UNVERIFIED") if isinstance(summary, dict) else "UNVERIFIED",
        "parts": (summary or {}).get("parts", []) if isinstance(summary, dict) else [],
        "carriedExceptions": carried,
        "staleExceptions": stale,
        "staleReviews": stale_history,
        "stalenessFailures": staleness,
    }
    text = json.dumps(payload, indent=2, ensure_ascii=False) + "\n"
    if args.game_studio_out:
        out = Path(args.game_studio_out).expanduser()
        out.parent.mkdir(parents=True, exist_ok=True)
        lines = [
            "# 3D part review summary",
            "",
            f"Revision: {current_revision or '(none)'}",
            f"Render SHA-256: {summary_revision.get('renderSha256') or '(none)'}",
            f"Model SHA-256: {summary_revision.get('modelSha256') or '(none)'}",
            f"Reference-set SHA-256: {summary_revision.get('referenceSetSha256') or '(none)'}",
            f"Quality verdict: {payload['qualityVerdict']}",
            "",
            "## Parts",
        ]
        for part in payload["parts"]:
            lines.append(
                f"- {part['partId']}: {part['verdict']}"
                + (" (user exception carried to final)" if part.get("acceptedByUser") else "")
            )
        lines.extend(["", "## Carried user exceptions"])
        for exception in carried:
            lines.append(
                f"- {exception['partId']} on {exception['revisionId']}: "
                f"{exception['acceptedVerdict']} accepted by {exception['acceptedBy']} — {exception['reason']}"
            )
            unfinished = exception.get("unfinishedChecks") or []
            lines.append(
                f"  Unfinished checks: {'; '.join(unfinished) if unfinished else '(none)'}"
            )
        if not carried:
            lines.append("- (none)")
        if stale or stale_history or staleness:
            lines.extend(["", "## Stale evidence"])
            for item in (
                staleness
                + [f"stale exception on {item.get('revisionId')}" for item in stale]
                + [
                    f"stale review on {item.get('passId') or '(unknown pass)'} "
                    f"revision {item.get('revisionId') or '(none)'}: {item.get('qualityVerdict')}"
                    for item in stale_history
                ]
            ):
                lines.append(f"- {item}")
        out.write_text("\n".join(lines) + "\n", encoding="utf-8")
    if args.out:
        out = Path(args.out).expanduser()
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(text, encoding="utf-8")
        print(out)
    else:
        print(text, end="")
    return 1 if staleness else 0


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)

    record = sub.add_parser("record", help="Build and validate a part review report from a manifest")
    record.add_argument("manifest", type=Path, help="JSON object with revision and parts")
    record.add_argument("--revision-id", help="Override revision.revisionId")
    record.add_argument("--pass-id", help="Override revision.passId")
    record.add_argument("--render", help="Render screenshot path; hashes into revision.renderSha256")
    record.add_argument("--reference-set", help="reference-set.json path; hashes into revision.referenceSetSha256")
    record.add_argument("--model-sha256", help="Model/GLB SHA-256 for revision.modelSha256")
    record.add_argument("--spec", type=Path, help="Spec carrying existing userReviewExceptions")
    record.add_argument("--out", type=Path, help="Write the validated report envelope here")
    record.set_defaults(func=cmd_record)

    validate = sub.add_parser("validate", help="Validate structure, freshness and exceptions of a report")
    validate.add_argument("report", type=Path)
    validate.add_argument("--spec", type=Path, help="Spec carrying userReviewExceptions and review history")
    validate.add_argument("--render", help="Current render screenshot path")
    validate.add_argument("--render-sha256", help="Current render screenshot SHA-256")
    validate.add_argument("--reference-set", help="Current reference-set.json path")
    validate.add_argument("--model-sha256", help="Current model/GLB SHA-256")
    validate.set_defaults(func=cmd_validate)

    accept = sub.add_parser("accept-exception", help="Record a user-accepted REWORK/UNVERIFIED exception")
    accept.add_argument("spec", type=Path)
    accept.add_argument("--part-id", required=True)
    accept.add_argument("--revision-id", help="Revision this exception is bound to")
    accept.add_argument("--verdict", required=True, choices=("REWORK", "UNVERIFIED"))
    accept.add_argument("--report", type=Path, help="Part review report supplying revision and unfinished checks")
    accept.add_argument("--reason", required=True)
    accept.add_argument("--accepted-by", required=True, help="Name of the user accepting the draft")
    accept.add_argument("--render-sha256", help="Bound render SHA-256")
    accept.add_argument("--model-sha256", help="Bound model SHA-256")
    accept.add_argument("--reference-set-sha256", help="Bound reference-set SHA-256")
    accept.add_argument("--user-confirmed", action="store_true", help="Explicit user confirmation")
    accept.add_argument("--in-place", action="store_true")
    accept.add_argument("--out", type=Path)
    accept.set_defaults(func=cmd_accept_exception)

    status = sub.add_parser("status", help="Summarize current and stale part verdicts on a spec")
    status.add_argument("spec", type=Path)
    status.add_argument("--render-sha256", help="Current render SHA-256 for staleness check")
    status.add_argument("--model-sha256", help="Current model SHA-256 for staleness check")
    status.add_argument("--reference-set-sha256", help="Current reference-set SHA-256 for staleness check")
    status.add_argument("--game-studio-out", type=Path, help="Write a Game Studio readable summary here")
    status.add_argument("--out", type=Path, help="Write the JSON status here")
    status.set_defaults(func=cmd_status)

    args = parser.parse_args(argv)
    try:
        return args.func(args)
    except (ValueError, OSError, PartRevisionReviewError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
