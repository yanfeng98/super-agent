#!/usr/bin/env python3
"""Per-branch matching-view comparison review for an approved `reference-set.json`.

Every review branch (body, head, hair, outfit, accessory, or a custom branch) must compare the
current render against an approved reference view at the same view role, camera role, azimuth,
pose and scale, with paired images of the same pixel dimensions. The script packages one
side-by-side comparison sheet per pair, verifies the declared capture metadata against the
reference set, and requires an unexposed-angle render check for characters and complex props.

It does not score visuals. Agent vision reads the sheets and records scores with
`stage4_review/append_review.py`, which consumes this report and keeps the evidence mode honest:
a single-view or incomplete set is a plausibility check, never measurement evidence.

Pure Python 3.10+ standard library. Run from the workspace.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

sys.dont_write_bytecode = True

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "stage1_intake"))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "_shared"))

from make_comparison_sheet import create_sheet  # noqa: E402
from probe_image import probe  # noqa: E402
from reference_set import (  # noqa: E402
    ReferenceSetError,
    load_reference_set,
    normalize_role,
    sha256_file,
    validate_reference_set,
)

SCHEMA_VERSION = 1
KIND = "matching-view-review"

FULL_BODY_VIEWS = (
    "front",
    "three-quarter-right",
    "three-quarter-left",
    "profile",
    "rear-three-quarter",
    "rear",
)
HEAD_VIEWS = ("head-front", "head-three-quarter", "head-side")

BRANCH_ALIASES = {
    "anatomy": "body",
    "proportion": "body",
    "proportions": "body",
    "figure": "body",
    "prop": "body",
    "face": "head",
    "head-detail": "head",
    "clothing": "outfit",
    "garments": "outfit",
    "costume": "outfit",
    "accessories": "accessory",
    "prop-detail": "accessory",
}

# Allowed reference roles per branch. None means any approved view role.
BRANCH_VIEW_ROLES: dict[str, tuple[str, ...] | None] = {
    "body": FULL_BODY_VIEWS,
    "head": (*HEAD_VIEWS, "front", "profile"),
    "hair": (*FULL_BODY_VIEWS, *HEAD_VIEWS),
    "outfit": FULL_BODY_VIEWS,
    "accessory": None,
}

SUBJECT_REQUIRED_BRANCHES: dict[str, tuple[str, ...]] = {
    "prop": (),
    "complex-prop": (),
    "character": ("body", "head"),
}

DEFAULT_AZIMUTH_TOLERANCE = 5.0


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def normalize_branch(value: str) -> str:
    branch = str(value or "").strip().lower()
    branch = BRANCH_ALIASES.get(branch, branch)
    if not branch or any(character.isspace() for character in branch):
        raise ValueError(f"branch must be a non-empty slug without spaces: {value!r}")
    return branch


def circular_distance(left: float, right: float) -> float:
    difference = abs((float(left) - float(right)) % 360.0)
    return min(difference, 360.0 - difference)


def _capture_metadata(pair: dict[str, Any]) -> dict[str, Any]:
    capture = pair.get("capture")
    if isinstance(capture, dict):
        return {
            "cameraRole": capture.get("cameraRole", pair.get("cameraRole")),
            "azimuthDegrees": capture.get("azimuthDegrees", pair.get("azimuthDegrees")),
            "pose": capture.get("pose", pair.get("pose")),
            "scale": capture.get("scale", pair.get("scale")),
        }
    return {
        "cameraRole": pair.get("cameraRole"),
        "azimuthDegrees": pair.get("azimuthDegrees"),
        "pose": pair.get("pose"),
        "scale": pair.get("scale"),
    }


def make_matching_view_review(
    reference_set_path: Path,
    manifest_path: Path,
    *,
    out_dir: Path | None = None,
    azimuth_tolerance: float = DEFAULT_AZIMUTH_TOLERANCE,
    panel_width: int = 320,
    panel_height: int = 320,
    create_sheets: bool = True,
) -> dict[str, Any]:
    reference_set_path = Path(reference_set_path).expanduser().resolve()
    manifest_path = Path(manifest_path).expanduser().resolve()
    reference_document = load_reference_set(reference_set_path)
    reference_validation = validate_reference_set(reference_document)
    failures: list[str] = []
    warnings: list[str] = []

    failures.extend(f"reference-set: {failure}" for failure in reference_validation.get("failures", []))
    warnings.extend(f"reference-set: {warning}" for warning in reference_validation.get("warnings", []))

    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except FileNotFoundError as error:
        raise ValueError(f"matching-view manifest does not exist: {manifest_path}") from error
    except json.JSONDecodeError as error:
        raise ValueError(f"matching-view manifest is not valid JSON: {manifest_path}") from error
    if not isinstance(manifest, dict):
        raise ValueError("matching-view manifest must be a JSON object")

    reference_views: dict[str, dict[str, Any]] = {}
    for view in reference_document.get("views", []):
        if isinstance(view, dict):
            try:
                reference_views[normalize_role(view.get("role", ""))] = view
            except ReferenceSetError:
                continue

    branches_payload = manifest.get("branches")
    if not isinstance(branches_payload, list) or not branches_payload:
        raise ValueError("matching-view manifest needs a non-empty branches array")

    if out_dir is not None:
        out_dir = Path(out_dir).expanduser().resolve()
        out_dir.mkdir(parents=True, exist_ok=True)

    branches: list[dict[str, Any]] = []
    seen_branches: set[str] = set()

    for branch_index, branch_entry in enumerate(branches_payload):
        if not isinstance(branch_entry, dict):
            failures.append(f"branches[{branch_index}] must be an object")
            continue
        try:
            branch = normalize_branch(branch_entry.get("branch", ""))
        except ValueError as error:
            failures.append(f"branches[{branch_index}]: {error}")
            continue
        if branch in seen_branches:
            failures.append(f"duplicate branch {branch!r} in manifest")
            continue
        seen_branches.add(branch)
        if branch not in BRANCH_VIEW_ROLES:
            warnings.append(f"custom branch {branch!r}: no default view-role restriction applies")

        pairs_payload = branch_entry.get("pairs")
        if not isinstance(pairs_payload, list) or not pairs_payload:
            failures.append(f"branch {branch!r} has no matching-view pairs")
            continue

        allowed_roles = BRANCH_VIEW_ROLES.get(branch)
        pair_records: list[dict[str, Any]] = []
        for pair_index, pair in enumerate(pairs_payload):
            pair_label = f"branch {branch!r} pair {pair_index}"
            if not isinstance(pair, dict):
                failures.append(f"{pair_label} must be an object")
                continue
            try:
                view_role = normalize_role(pair.get("referenceView", ""))
            except ReferenceSetError as error:
                failures.append(f"{pair_label}: {error}")
                continue
            pair_failures: list[str] = []
            view = reference_views.get(view_role)
            if view is None:
                pair_failures.append(f"reference view {view_role!r} is missing from reference-set.json")
                pair_records.append(
                    {
                        "referenceView": view_role,
                        "status": "missing-reference-view",
                        "failures": pair_failures,
                    }
                )
                failures.extend(f"{pair_label}: {failure}" for failure in pair_failures)
                continue
            if allowed_roles is not None and view_role not in allowed_roles:
                pair_failures.append(
                    f"{branch!r} cannot be compared against view role {view_role!r}; "
                    f"allowed roles: {', '.join(allowed_roles)}"
                )

            render_text = pair.get("render")
            render_path: Path | None = None
            render_probe: dict[str, Any] | None = None
            if not isinstance(render_text, str) or not render_text.strip():
                pair_failures.append("render path is required")
            else:
                render_path = Path(render_text).expanduser().resolve()
                if not render_path.is_file():
                    pair_failures.append(f"render image does not exist: {render_text}")
                else:
                    render_probe = probe(render_path)
                    if render_probe.get("width") is None or render_probe.get("height") is None:
                        pair_failures.append(f"could not read render image dimensions: {render_text}")

            capture = _capture_metadata(pair)
            for field in ("cameraRole", "pose", "scale"):
                value = capture.get(field)
                if not isinstance(value, str) or not value.strip():
                    pair_failures.append(f"render capture metadata needs {field}")
            capture_azimuth = capture.get("azimuthDegrees")
            if not isinstance(capture_azimuth, (int, float)) or isinstance(capture_azimuth, bool):
                pair_failures.append("render capture metadata needs a numeric azimuthDegrees")
                capture_azimuth = None
            view_azimuth = view.get("azimuthDegrees")
            if not isinstance(view_azimuth, (int, float)) or isinstance(view_azimuth, bool):
                pair_failures.append(
                    f"reference view {view_role!r} has no numeric azimuthDegrees; re-add it with --azimuth"
                )
                view_azimuth = None

            if isinstance(capture.get("cameraRole"), str) and isinstance(view.get("cameraRole"), str):
                if capture["cameraRole"].strip().lower() != view["cameraRole"].strip().lower():
                    pair_failures.append(
                        f"camera role mismatch: reference={view['cameraRole']!r} render={capture['cameraRole']!r}"
                    )
            if isinstance(capture.get("pose"), str) and isinstance(view.get("pose"), str):
                if capture["pose"].strip().lower() != view["pose"].strip().lower():
                    pair_failures.append(
                        f"pose mismatch: reference={view['pose']!r} render={capture['pose']!r}"
                    )
            if isinstance(capture.get("scale"), str) and isinstance(view.get("scale"), str):
                if capture["scale"].strip().lower() != view["scale"].strip().lower():
                    pair_failures.append(
                        f"scale mismatch: reference={view['scale']!r} render={capture['scale']!r}"
                    )
            if capture_azimuth is not None and view_azimuth is not None:
                if circular_distance(capture_azimuth, view_azimuth) > float(azimuth_tolerance):
                    pair_failures.append(
                        f"azimuth mismatch: reference={view_azimuth} render={capture_azimuth} "
                        f"(tolerance {azimuth_tolerance} deg)"
                    )

            if render_probe and render_probe.get("width") and render_probe.get("height"):
                if (render_probe["width"], render_probe["height"]) != (view.get("width"), view.get("height")):
                    pair_failures.append(
                        f"dimension mismatch: reference={view.get('width')}x{view.get('height')} "
                        f"render={render_probe['width']}x{render_probe['height']}"
                    )

            if view.get("status") != "approved":
                pair_failures.append(f"reference view {view_role!r} is not approved")
            comparison_image = ""
            if not pair_failures and create_sheets and out_dir is not None and render_path is not None:
                reference_text = view.get("path")
                if isinstance(reference_text, str) and reference_text.strip():
                    reference_path = Path(reference_text).expanduser()
                    if reference_path.is_file():
                        comparison_path = out_dir / f"comparison-{branch}-{view_role}.png"
                        try:
                            create_sheet(
                                reference_path,
                                render_path,
                                comparison_path,
                                max(128, int(panel_width)),
                                max(128, int(panel_height)),
                                12,
                            )
                        except (OSError, ValueError) as error:
                            pair_failures.append(f"comparison sheet could not be created: {error}")
                        else:
                            comparison_image = str(comparison_path)
                    else:
                        pair_failures.append(f"reference image does not exist: {reference_text}")

            inferred = view.get("inferred") is True
            confidence = view.get("confidence")
            if inferred:
                warnings.append(
                    f"branch {branch!r} uses inferred reference view {view_role!r} "
                    f"(confidence={confidence}); it remains inferred evidence"
                )

            record = {
                "referenceView": view_role,
                "referencePath": view.get("path"),
                "referenceSha256": view.get("sha256"),
                "render": str(render_path) if render_path else "",
                "renderSha256": sha256_file(render_path) if render_path and render_path.is_file() else "",
                "cameraRole": view.get("cameraRole"),
                "azimuthDegrees": view.get("azimuthDegrees"),
                "pose": view.get("pose"),
                "scale": view.get("scale"),
                "width": view.get("width"),
                "height": view.get("height"),
                "capture": capture,
                "inferred": inferred,
                "confidence": confidence,
                "comparisonImage": comparison_image,
                "status": "ok" if not pair_failures else "mismatch",
                "failures": pair_failures,
            }
            pair_records.append(record)
            failures.extend(f"{pair_label}: {failure}" for failure in pair_failures)

        ok_pairs = [record for record in pair_records if record.get("status") == "ok"]
        if not ok_pairs:
            failures.append(f"branch {branch!r} has no matched approved reference/render pair")
        inferred_pairs = [record for record in ok_pairs if record.get("inferred")]
        branch_confidences = [
            float(record["confidence"])
            for record in inferred_pairs
            if isinstance(record.get("confidence"), (int, float))
        ]
        branches.append(
            {
                "branch": branch,
                "covered": bool(ok_pairs),
                "pairs": pair_records,
                "comparisonImages": [record["comparisonImage"] for record in pair_records if record.get("comparisonImage")],
                "inferred": bool(inferred_pairs),
                "minInferredConfidence": min(branch_confidences) if branch_confidences else None,
            }
        )

    subject = reference_validation.get("subject", reference_document.get("subject", "prop"))
    for required_branch in SUBJECT_REQUIRED_BRANCHES.get(subject, ()):
        if required_branch not in seen_branches:
            failures.append(
                f"subject {subject!r} requires a matched {required_branch!r} branch review; none was supplied"
            )

    unexposed_entries: list[Any] = []
    if "unexposedViews" in manifest:
        raw = manifest.get("unexposedViews")
        if not isinstance(raw, list):
            failures.append("unexposedViews must be an array")
        else:
            unexposed_entries.extend(raw)
    if "unexposedView" in manifest:
        unexposed_entries.append(manifest.get("unexposedView"))

    unexposed_records: list[dict[str, Any]] = []
    approved_views = [view for view in reference_views.values() if view.get("status") == "approved"]
    for index, entry in enumerate(unexposed_entries):
        label = f"unexposedViews[{index}]"
        if not isinstance(entry, dict):
            failures.append(f"{label} must be an object")
            continue
        render_text = entry.get("render", entry.get("path"))
        render_path = Path(render_text).expanduser().resolve() if isinstance(render_text, str) and render_text.strip() else None
        record_failures: list[str] = []
        render_probe = None
        if render_path is None:
            record_failures.append("render path is required")
        elif not render_path.is_file():
            record_failures.append(f"render image does not exist: {render_text}")
        else:
            render_probe = probe(render_path)
            if render_probe.get("width") is None or render_probe.get("height") is None:
                record_failures.append(f"could not read render image dimensions: {render_text}")
        capture = {
            "cameraRole": entry.get("cameraRole"),
            "azimuthDegrees": entry.get("azimuthDegrees"),
            "pose": entry.get("pose"),
            "scale": entry.get("scale"),
        }
        for field in ("cameraRole", "pose", "scale"):
            if not isinstance(capture.get(field), str) or not capture[field].strip():
                record_failures.append(f"unexposed view check needs {field}")
        azimuth = capture.get("azimuthDegrees")
        if not isinstance(azimuth, (int, float)) or isinstance(azimuth, bool):
            record_failures.append("unexposed view check needs a numeric azimuthDegrees")
            azimuth = None
        if azimuth is not None and isinstance(capture.get("cameraRole"), str):
            for view_role, view in reference_views.items():
                if view.get("status") != "approved":
                    continue
                if (
                    isinstance(view.get("cameraRole"), str)
                    and view["cameraRole"].strip().lower() == capture["cameraRole"].strip().lower()
                    and isinstance(view.get("azimuthDegrees"), (int, float))
                    and circular_distance(azimuth, float(view["azimuthDegrees"])) <= float(azimuth_tolerance)
                ):
                    record_failures.append(
                        f"unexposed view at azimuth {azimuth} duplicates approved reference view "
                        f"{view_role!r}; pick an angle not covered by the approved set"
                    )
                    break
        record = {
            "render": str(render_path) if render_path else "",
            "renderSha256": sha256_file(render_path) if render_path and render_path.is_file() else "",
            "width": render_probe.get("width") if render_probe else None,
            "height": render_probe.get("height") if render_probe else None,
            "capture": capture,
            "status": "ok" if not record_failures else "mismatch",
            "failures": record_failures,
        }
        unexposed_records.append(record)
        failures.extend(f"{label}: {failure}" for failure in record_failures)

    unexposed_required = subject in {"character", "complex-prop"}
    if unexposed_required and not unexposed_entries:
        failures.append(
            f"subject {subject!r} requires at least one unexposed view check render "
            "(an angle not among the approved reference views)"
        )
    unexposed_passed = (not unexposed_required) or (
        bool(unexposed_records) and all(record.get("status") == "ok" for record in unexposed_records)
    )

    evidence_mode = reference_validation.get("evidenceMode", "plausibility-check")
    measurement_evidence = evidence_mode == "multi-view-measurement" and reference_validation.get(
        "measurementEvidence"
    ) is True
    if evidence_mode != "multi-view-measurement":
        warnings.append(
            "matching-view review evidence mode is plausibility-check; it is not measurement evidence"
        )

    return {
        "schemaVersion": SCHEMA_VERSION,
        "kind": KIND,
        "createdAt": utc_now(),
        "referenceSet": {
            "path": str(reference_set_path),
            "sha256": sha256_file(reference_set_path),
            "subject": subject,
            "evidenceMode": evidence_mode,
            "measurementEvidence": measurement_evidence,
            "validation": reference_validation,
        },
        "azimuthTolerance": float(azimuth_tolerance),
        "branches": branches,
        "unexposedViewCheck": {
            "required": unexposed_required,
            "passed": unexposed_passed,
            "views": unexposed_records,
        },
        "evidenceMode": evidence_mode,
        "measurementEvidence": measurement_evidence,
        "failureCount": len(failures),
        "failures": failures,
        "warnings": warnings,
        "passed": not failures,
    }


def _format_summary(result: dict[str, Any]) -> str:
    lines = [
        f"matching-view review: {'PASS' if result.get('passed') else 'FAIL'}",
        f"subject: {result.get('referenceSet', {}).get('subject')}",
        f"evidenceMode: {result.get('evidenceMode')}",
        f"measurementEvidence: {result.get('measurementEvidence')}",
    ]
    for branch in result.get("branches", []):
        lines.append(
            f"branch {branch['branch']}: covered={branch['covered']} "
            f"pairs={len(branch.get('pairs', []))} inferred={branch.get('inferred')}"
        )
        for pair in branch.get("pairs", []):
            lines.append(
                f"  - view={pair.get('referenceView')} status={pair.get('status')} "
                f"comparison={pair.get('comparisonImage') or '-'}"
            )
    unexposed = result.get("unexposedViewCheck", {})
    lines.append(
        f"unexposedViewCheck: required={unexposed.get('required')} passed={unexposed.get('passed')}"
    )
    for warning in result.get("warnings", []):
        lines.append(f"warning: {warning}")
    for failure in result.get("failures", []):
        lines.append(f"failure: {failure}")
    return "\n".join(lines)


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reference-set", type=Path, required=True)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, help="write one comparison sheet per matched pair here")
    parser.add_argument("--out", type=Path, help="write the review report JSON here")
    parser.add_argument("--azimuth-tolerance", type=float, default=DEFAULT_AZIMUTH_TOLERANCE)
    parser.add_argument("--panel-width", type=int, default=320)
    parser.add_argument("--panel-height", type=int, default=320)
    parser.add_argument("--no-sheets", action="store_true", help="validate pairs without writing sheets")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)

    try:
        result = make_matching_view_review(
            args.reference_set,
            args.manifest,
            out_dir=args.out_dir,
            azimuth_tolerance=args.azimuth_tolerance,
            panel_width=args.panel_width,
            panel_height=args.panel_height,
            create_sheets=not args.no_sheets,
        )
    except (OSError, ReferenceSetError, ValueError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2

    if args.out:
        target = args.out.expanduser().resolve()
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    if args.json:
        print(json.dumps(result, indent=2, ensure_ascii=False))
    else:
        print(_format_summary(result))
    return 0 if result["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
