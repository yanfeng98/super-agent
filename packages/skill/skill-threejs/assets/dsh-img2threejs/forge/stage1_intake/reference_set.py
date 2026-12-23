#!/usr/bin/env python3
"""Build, approve and validate the multi-view `reference-set.json` artifact.

Before a character or complex prop is reconstructed, the approved turnaround reference set is
established here: front/profile/rear views (plus head or hand detail when needed), who approved
each view after seeing it, which views are observed versus inferred or generated, and the
confidence for inferred views and hidden regions. A set with fewer than two approved observed
views, or with a required view still missing, validates as `plausibility-check`: it can still be
compared honestly, but it is never measurement evidence.

Pure Python 3.10+ standard library. Run from the workspace; write the artifact into the
workspace, never into the read-only skill directory.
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
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "_shared"))

from check_reference_admission import check_admission  # noqa: E402

SCHEMA_VERSION = 1
KIND = "reference-set"

# Six full-body views plus three head controls, aligned with the standard character capture batch
# (grimoire/readiness/standard_character_pipeline.md). Names are canonical; only the full-body
# six and the head controls carry default camera geometry.
CANONICAL_VIEWS: dict[str, dict[str, Any]] = {
    "front": {"cameraRole": "full-body", "azimuthDegrees": 0.0, "scale": "full-body"},
    "three-quarter-right": {"cameraRole": "full-body", "azimuthDegrees": 35.0, "scale": "full-body"},
    "three-quarter-left": {"cameraRole": "full-body", "azimuthDegrees": -35.0, "scale": "full-body"},
    "profile": {"cameraRole": "full-body", "azimuthDegrees": 90.0, "scale": "full-body"},
    "rear-three-quarter": {"cameraRole": "full-body", "azimuthDegrees": 135.0, "scale": "full-body"},
    "rear": {"cameraRole": "full-body", "azimuthDegrees": 180.0, "scale": "full-body"},
    "head-front": {"cameraRole": "head", "azimuthDegrees": 0.0, "scale": "head"},
    "head-three-quarter": {"cameraRole": "head", "azimuthDegrees": 35.0, "scale": "head"},
    "head-side": {"cameraRole": "head", "azimuthDegrees": 90.0, "scale": "head"},
}

ROLE_ALIASES: dict[str, str] = {
    "side": "profile",
    "back": "rear",
    "head-hero": "head-front",
    "head-profile": "head-side",
    "3/4": "three-quarter-right",
    "three-quarter": "three-quarter-right",
}

SUBJECT_REQUIRED_VIEWS: dict[str, tuple[str, ...]] = {
    "prop": ("front",),
    "complex-prop": ("front", "profile", "rear"),
    "character": ("front", "profile", "rear"),
}

SUBJECT_RECOMMENDED_VIEWS: dict[str, tuple[str, ...]] = {
    "prop": ("front", "profile", "rear"),
    "complex-prop": ("front", "three-quarter-right", "three-quarter-left", "profile", "rear-three-quarter", "rear"),
    "character": (
        "front",
        "three-quarter-right",
        "three-quarter-left",
        "profile",
        "rear-three-quarter",
        "rear",
        "head-front",
        "head-three-quarter",
        "head-side",
    ),
}

SOURCE_ALIASES: dict[str, str] = {
    "user": "user-provided",
    "user-provided": "user-provided",
    "generated": "generated",
    "inferred": "inferred",
}

DEFAULT_POSE = "neutral"


class ReferenceSetError(ValueError):
    """A malformed reference-set operation or argument."""


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def normalize_role(value: str) -> str:
    role = str(value or "").strip().lower()
    role = ROLE_ALIASES.get(role, role)
    if not role or any(character.isspace() for character in role):
        raise ReferenceSetError(f"view role must be a non-empty slug without spaces: {value!r}")
    return role


def normalize_subject(value: str | None) -> str | None:
    """Map a profile or subject label to a stored subject, or None for `auto`/`generic`."""
    if value is None:
        return None
    label = str(value).strip().lower()
    if label in {"", "auto", "generic"}:
        return None
    if label == "animated-character":
        return "character"
    if label not in SUBJECT_REQUIRED_VIEWS:
        raise ReferenceSetError(
            f"unknown subject/profile {value!r}; expected prop, complex-prop, character, animated-character or generic"
        )
    return label


def default_view_geometry(role: str) -> dict[str, Any]:
    canonical = CANONICAL_VIEWS.get(role)
    if canonical is not None:
        return {
            "cameraRole": canonical["cameraRole"],
            "azimuthDegrees": canonical["azimuthDegrees"],
            "scale": canonical["scale"],
        }
    return {"cameraRole": "detail", "azimuthDegrees": None, "scale": "detail"}


def parse_hidden_region(raw: str) -> dict[str, Any]:
    if "=" not in raw:
        raise ReferenceSetError(f"--hidden-region expects REGION=CONFIDENCE, got {raw!r}")
    region, confidence_text = raw.split("=", 1)
    region = region.strip()
    if not region:
        raise ReferenceSetError(f"--hidden-region needs a non-empty region name: {raw!r}")
    try:
        confidence = float(confidence_text)
    except ValueError as error:
        raise ReferenceSetError(f"--hidden-region confidence must be a number: {raw!r}") from error
    if not 0.0 <= confidence <= 1.0:
        raise ReferenceSetError("--hidden-region confidence must be from 0 to 1")
    return {"region": region, "inferred": True, "confidence": confidence}


def load_reference_set(path: Path) -> dict[str, Any]:
    try:
        document = json.loads(Path(path).expanduser().read_text(encoding="utf-8"))
    except FileNotFoundError as error:
        raise ReferenceSetError(f"reference-set file does not exist: {path}") from error
    except json.JSONDecodeError as error:
        raise ReferenceSetError(f"reference-set is not valid JSON: {path}") from error
    if not isinstance(document, dict):
        raise ReferenceSetError("reference-set must be a JSON object")
    return document


def save_reference_set(path: Path, document: dict[str, Any]) -> None:
    target = Path(path).expanduser().resolve()
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(document, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def _new_document(subject: str) -> dict[str, Any]:
    return {
        "schemaVersion": SCHEMA_VERSION,
        "kind": KIND,
        "subject": subject,
        "views": [],
        "missingViews": [],
        "history": [],
        "updatedAt": utc_now(),
    }


def _ok_number(value: Any, lower: float = 0.0, upper: float = 1.0) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and lower <= float(value) <= upper


def validate_reference_set(document: dict[str, Any], expected_subject: str | None = None) -> dict[str, Any]:
    """Validate one reference-set document and return a summary with the evidence mode.

    The summary is a derived view; nothing about the input document is changed.
    """
    failures: list[str] = []
    warnings: list[str] = []

    if not isinstance(document, dict):
        return {
            "valid": False,
            "evidenceMode": "plausibility-check",
            "measurementEvidence": False,
            "failures": ["reference-set must be a JSON object"],
            "warnings": [],
        }
    if document.get("schemaVersion") != SCHEMA_VERSION:
        failures.append(f"unsupported reference-set schemaVersion: {document.get('schemaVersion')!r}")
    if document.get("kind") != KIND:
        failures.append(f"reference-set kind must be {KIND!r}")

    stored_subject = document.get("subject")
    if stored_subject not in SUBJECT_REQUIRED_VIEWS:
        failures.append(
            f"reference-set subject must be one of {sorted(SUBJECT_REQUIRED_VIEWS)}; got {stored_subject!r}"
        )
        stored_subject = "prop"

    requested_subject: str | None = None
    if expected_subject is not None:
        try:
            requested_subject = normalize_subject(expected_subject)
        except ReferenceSetError as error:
            failures.append(str(error))
            requested_subject = None
    effective_subject = stored_subject
    if requested_subject is not None and requested_subject != stored_subject:
        failures.append(
            f"reference-set subject is {stored_subject!r} but the run requires {requested_subject!r}; "
            f"build the set with --subject {requested_subject} or remove the conflicting views first"
        )
        effective_subject = requested_subject
    elif requested_subject is not None:
        effective_subject = requested_subject

    views = document.get("views", [])
    if not isinstance(views, list):
        failures.append("reference-set views must be an array")
        views = []

    missing_views = document.get("missingViews", [])
    if not isinstance(missing_views, list):
        failures.append("reference-set missingViews must be an array")
        missing_views = []

    approved_by_role: dict[str, dict[str, Any]] = {}
    view_roles: set[str] = set()
    inferred_views: list[dict[str, Any]] = []
    approved_views: list[dict[str, Any]] = []
    hidden_regions: list[dict[str, Any]] = []

    for index, view in enumerate(views):
        label = f"views[{index}]"
        if not isinstance(view, dict):
            failures.append(f"{label} must be an object")
            continue
        try:
            role = normalize_role(view.get("role", ""))
        except ReferenceSetError as error:
            failures.append(f"{label}: {error}")
            continue
        label = f"view {role!r}"
        if role in view_roles:
            failures.append(f"duplicate view role {role!r}")
            continue
        view_roles.add(role)

        path_text = view.get("path")
        file_path: Path | None = None
        if not isinstance(path_text, str) or not path_text.strip():
            failures.append(f"{label} needs a non-empty path")
        else:
            file_path = Path(path_text).expanduser()
            if not file_path.is_file():
                failures.append(f"{label} image does not exist: {path_text}")
            else:
                recorded_hash = view.get("sha256")
                actual_hash = sha256_file(file_path)
                if not isinstance(recorded_hash, str) or not recorded_hash:
                    failures.append(f"{label} has no recorded sha256; re-add the view")
                elif actual_hash != recorded_hash:
                    failures.append(
                        f"{label} image changed after it was added (sha256 mismatch); re-add and re-approve it"
                    )

        for key in ("width", "height"):
            if not isinstance(view.get(key), int) or isinstance(view.get(key), bool) or view[key] <= 0:
                failures.append(f"{label} {key} must be a positive integer")
        camera_role = view.get("cameraRole")
        if not isinstance(camera_role, str) or not camera_role.strip():
            failures.append(f"{label} needs a non-empty cameraRole")
        azimuth = view.get("azimuthDegrees")
        if azimuth is not None and not isinstance(azimuth, (int, float)):
            failures.append(f"{label} azimuthDegrees must be a number or null")
        pose = view.get("pose")
        if not isinstance(pose, str) or not pose.strip():
            failures.append(f"{label} needs a non-empty pose")
        scale = view.get("scale")
        if not isinstance(scale, str) or not scale.strip():
            failures.append(f"{label} needs a non-empty scale")

        source = view.get("source")
        if source not in {"user-provided", "generated", "inferred"}:
            failures.append(f"{label} source must be user-provided, generated or inferred")
        inferred = view.get("inferred")
        if not isinstance(inferred, bool):
            failures.append(f"{label} inferred must be true or false")
            inferred = True
        if source in {"generated", "inferred"} and not inferred:
            failures.append(f"{label} source {source!r} must set inferred=true")
        confidence = view.get("confidence")
        if inferred:
            if not _ok_number(confidence):
                failures.append(f"{label} is inferred and requires a numeric confidence from 0 to 1")
        elif confidence is not None and not _ok_number(confidence):
            failures.append(f"{label} confidence must be a number from 0 to 1")
        if inferred:
            inferred_views.append({"role": role, "source": source, "confidence": confidence})

        regions = view.get("hiddenRegions", [])
        if not isinstance(regions, list):
            failures.append(f"{label} hiddenRegions must be an array")
            regions = []
        for region_index, region in enumerate(regions):
            region_label = f"{label} hiddenRegions[{region_index}]"
            if not isinstance(region, dict):
                failures.append(f"{region_label} must be an object")
                continue
            name = region.get("region")
            if not isinstance(name, str) or not name.strip():
                failures.append(f"{region_label} needs a non-empty region name")
                continue
            if region.get("inferred") is not True:
                failures.append(f"{region_label} must set inferred=true")
            if not _ok_number(region.get("confidence")):
                failures.append(f"{region_label} requires a numeric confidence from 0 to 1")
            hidden_regions.append({"role": role, "region": name, "confidence": region.get("confidence")})

        status = view.get("status")
        if status != "approved":
            failures.append(
                f"{label} is not approved (status={status!r}); approve it only after the user confirms the view"
            )
        else:
            approval = view.get("approval")
            if not isinstance(approval, dict):
                failures.append(f"{label} has no approval record")
            else:
                if not isinstance(approval.get("approvedBy"), str) or not approval["approvedBy"].strip():
                    failures.append(f"{label} approval needs approvedBy")
                if approval.get("userConfirmed") is not True:
                    failures.append(f"{label} approval needs userConfirmed=true")
                if not isinstance(approval.get("approvedAt"), str) or not approval["approvedAt"].strip():
                    failures.append(f"{label} approval needs approvedAt")
            approved_by_role[role] = view
            approved_views.append(view)

    missing_by_role: dict[str, dict[str, Any]] = {}
    for index, entry in enumerate(missing_views):
        label = f"missingViews[{index}]"
        if not isinstance(entry, dict):
            failures.append(f"{label} must be an object")
            continue
        try:
            role = normalize_role(entry.get("role", ""))
        except ReferenceSetError as error:
            failures.append(f"{label}: {error}")
            continue
        label = f"missing view {role!r}"
        if role in missing_by_role:
            failures.append(f"duplicate missing view role {role!r}")
            continue
        if role in view_roles:
            failures.append(f"{label} is both present in views and declared missing")
            continue
        if entry.get("inferred") is not True:
            failures.append(f"{label} must set inferred=true")
        if not _ok_number(entry.get("confidence")):
            failures.append(f"{label} requires a numeric confidence from 0 to 1")
        missing_by_role[role] = entry

    required_roles = SUBJECT_REQUIRED_VIEWS.get(effective_subject, SUBJECT_REQUIRED_VIEWS["prop"])
    recommended_roles = SUBJECT_RECOMMENDED_VIEWS.get(effective_subject, SUBJECT_RECOMMENDED_VIEWS["prop"])
    missing_required: list[str] = []
    for role in required_roles:
        if role in approved_by_role:
            continue
        missing_required.append(role)
        if role in missing_by_role:
            warnings.append(
                f"required view {role!r} is declared missing "
                f"(confidence={missing_by_role[role].get('confidence')}); only a plausibility check is possible"
            )
        elif role in view_roles:
            failures.append(f"required view {role!r} is present but not approved")
        else:
            failures.append(
                f"required view {role!r} is neither approved nor declared missing; add it "
                f"(reference_set.py add) or declare it (reference_set.py missing --role {role} --confidence 0..1)"
            )
    missing_recommended = [role for role in recommended_roles if role not in approved_by_role and role not in missing_by_role]
    if missing_recommended:
        warnings.append("recommended views not supplied or declared: " + ", ".join(missing_recommended))

    if not approved_views:
        failures.append("reference set has no approved views")

    observed_approved = [view for view in approved_views if view.get("inferred") is False]
    if inferred_views:
        warnings.append(
            "inferred views never count as observed measurement evidence: "
            + ", ".join(f"{item['role']} (confidence={item['confidence']})" for item in inferred_views)
        )
    if hidden_regions:
        warnings.append(
            "hidden regions are inferred, not observed: "
            + ", ".join(f"{item['role']}:{item['region']} (confidence={item['confidence']})" for item in hidden_regions)
        )
    if missing_required:
        warnings.append(
            "required views not fully approved observed coverage: " + ", ".join(missing_required)
        )

    measurement = bool(approved_views) and not missing_required and len(observed_approved) >= 2
    if not measurement and approved_views:
        warnings.append(
            "evidence mode is plausibility-check: fewer than two approved observed views or a missing "
            "required view; this cannot be treated as measurement evidence"
        )
    evidence_mode = "multi-view-measurement" if measurement else "plausibility-check"

    visible_views = [
        {
            "role": normalize_role(view.get("role", "")),
            "status": view.get("status"),
            "inferred": view.get("inferred"),
            "confidence": view.get("confidence"),
            "source": view.get("source"),
            "cameraRole": view.get("cameraRole"),
            "azimuthDegrees": view.get("azimuthDegrees"),
            "pose": view.get("pose"),
            "scale": view.get("scale"),
            "width": view.get("width"),
            "height": view.get("height"),
        }
        for view in approved_views
    ]

    return {
        "schemaVersion": SCHEMA_VERSION,
        "kind": "reference-set-validation",
        "valid": not failures,
        "subject": effective_subject,
        "requiredViews": list(required_roles),
        "recommendedViews": list(recommended_roles),
        "approvedViews": visible_views,
        "inferredViews": inferred_views,
        "hiddenRegions": hidden_regions,
        "missingRequiredViews": missing_required,
        "missingRecommendedViews": missing_recommended,
        "missingViews": [
            {"role": role, "confidence": entry.get("confidence"), "note": entry.get("note", "")}
            for role, entry in missing_by_role.items()
        ],
        "evidenceMode": evidence_mode,
        "measurementEvidence": measurement,
        "failureCount": len(failures),
        "failures": failures,
        "warnings": warnings,
    }


def _view_by_role(document: dict[str, Any], role: str) -> dict[str, Any] | None:
    for view in document.get("views", []):
        if isinstance(view, dict):
            try:
                if normalize_role(view.get("role", "")) == role:
                    return view
            except ReferenceSetError:
                continue
    return None


def _history_append(document: dict[str, Any], action: str, details: dict[str, Any]) -> None:
    history = document.setdefault("history", [])
    if not isinstance(history, list):
        history = []
        document["history"] = history
    history.append({"at": utc_now(), "action": action, **details})


def cmd_init(args: argparse.Namespace) -> int:
    target = args.path.expanduser().resolve()
    if target.exists() and not args.force:
        raise ReferenceSetError(f"refusing to overwrite existing reference-set: {target}")
    subject = normalize_subject(args.subject) or "prop"
    document = _new_document(subject)
    _history_append(document, "init", {"subject": subject})
    save_reference_set(target, document)
    print(json.dumps({"referenceSet": str(target), "subject": subject}, indent=2, ensure_ascii=False))
    return 0


def cmd_add(args: argparse.Namespace) -> int:
    target = args.path.expanduser().resolve()
    document = load_reference_set(target)
    role = normalize_role(args.role)
    image_path = args.image.expanduser().resolve()
    if not image_path.is_file():
        raise ReferenceSetError(f"view image does not exist: {image_path}")

    source = SOURCE_ALIASES.get(str(args.source).strip().lower())
    if source is None:
        raise ReferenceSetError(f"unknown --source {args.source!r}; expected user, generated or inferred")
    inferred = source in {"generated", "inferred"} or bool(args.inferred)
    confidence: float | None
    if inferred:
        if args.confidence is None:
            raise ReferenceSetError(
                f"inferred/generated view {role!r} requires --confidence (0 to 1); "
                "inferred views must not masquerade as observed evidence"
            )
        confidence = float(args.confidence)
        if not 0.0 <= confidence <= 1.0:
            raise ReferenceSetError("--confidence must be from 0 to 1")
    else:
        confidence = float(args.confidence) if args.confidence is not None else 1.0
        if not 0.0 <= confidence <= 1.0:
            raise ReferenceSetError("--confidence must be from 0 to 1")

    hidden_regions = [parse_hidden_region(raw) for raw in args.hidden_region or []]

    geometry = default_view_geometry(role)
    camera_role = args.camera_role.strip() if args.camera_role else geometry["cameraRole"]
    scale = args.scale.strip() if args.scale else geometry["scale"]
    pose = args.pose.strip() if args.pose else DEFAULT_POSE
    azimuth = args.azimuth if args.azimuth is not None else geometry["azimuthDegrees"]

    against_hashes: list[int] = []
    for existing in document.get("views", []):
        if not isinstance(existing, dict):
            continue
        try:
            existing_role = normalize_role(existing.get("role", ""))
        except ReferenceSetError:
            continue
        if existing_role == role:
            continue
        if isinstance(existing.get("pHash"), int):
            against_hashes.append(existing["pHash"])

    admission = check_admission(image_path, role, against_hashes)
    if not admission.get("admitted"):
        payload = {
            "admitted": False,
            "role": role,
            "reasons": admission.get("reasons", []),
            "provenance": admission.get("provenance", {}),
        }
        print(json.dumps(payload, indent=2, ensure_ascii=False))
        return 1
    provenance = admission["provenance"]

    entry = {
        "role": role,
        "path": str(image_path),
        "sha256": sha256_file(image_path),
        "width": provenance["width"],
        "height": provenance["height"],
        "cameraRole": camera_role,
        "azimuthDegrees": azimuth,
        "pose": pose,
        "scale": scale,
        "source": source,
        "inferred": inferred,
        "confidence": confidence,
        "hiddenRegions": hidden_regions,
        "pHash": provenance.get("pHash"),
        "admission": {
            "admitted": True,
            "reasons": [],
            "foregroundCoverage": provenance.get("foregroundCoverage"),
            "largestComponentFraction": provenance.get("largestComponentFraction"),
        },
        "status": "pending",
        "approval": None,
        "addedAt": utc_now(),
    }

    views = document.setdefault("views", [])
    if not isinstance(views, list):
        raise ReferenceSetError("reference-set views must be an array")
    replaced = False
    for index, existing in enumerate(views):
        if isinstance(existing, dict):
            try:
                if normalize_role(existing.get("role", "")) == role:
                    views[index] = entry
                    replaced = True
                    break
            except ReferenceSetError:
                continue
    if not replaced:
        views.append(entry)

    missing_views = document.setdefault("missingViews", [])
    if isinstance(missing_views, list):
        document["missingViews"] = [
            item
            for item in missing_views
            if not (
                isinstance(item, dict)
                and str(item.get("role", "")).strip().lower() in {role, *[k for k, v in ROLE_ALIASES.items() if v == role]}
            )
        ]

    document["updatedAt"] = utc_now()
    _history_append(
        document,
        "replace" if replaced else "add",
        {"role": role, "path": str(image_path), "source": source, "inferred": inferred, "status": "pending"},
    )
    save_reference_set(target, document)
    print(
        json.dumps(
            {
                "referenceSet": str(target),
                "role": role,
                "status": "pending",
                "inferred": inferred,
                "confidence": confidence,
                "next": "approve only after the user has seen and confirmed this view",
            },
            indent=2,
            ensure_ascii=False,
        )
    )
    return 0


def cmd_approve(args: argparse.Namespace) -> int:
    target = args.path.expanduser().resolve()
    document = load_reference_set(target)
    if not args.user_confirmed:
        raise ReferenceSetError(
            "approval requires --user-confirmed after the user explicitly approves the view; "
            "never mark a generated or supplied view approved on your own"
        )
    approved_by = str(args.approved_by or "").strip()
    if not approved_by:
        raise ReferenceSetError("--approved-by must name the person who approved the view")
    views = document.get("views", [])
    if not isinstance(views, list):
        raise ReferenceSetError("reference-set views must be an array")
    if args.all:
        if not views:
            raise ReferenceSetError("reference set has no views to approve")
        targets = [normalize_role(view.get("role", "")) for view in views if isinstance(view, dict)]
    else:
        if not args.role:
            raise ReferenceSetError("approve needs at least one --role or --all")
        targets = [normalize_role(role) for role in args.role]

    approved_roles: list[str] = []
    for role in targets:
        view = _view_by_role(document, role)
        if view is None:
            raise ReferenceSetError(f"view {role!r} is not in the reference set")
        approval = {
            "approvedBy": approved_by,
            "approvedAt": utc_now(),
            "userConfirmed": True,
            "note": args.note or "",
        }
        view["status"] = "approved"
        view["approval"] = approval
        approved_roles.append(role)
        _history_append(document, "approve", {"role": role, "approvedBy": approved_by})

    document["updatedAt"] = utc_now()
    save_reference_set(target, document)
    print(json.dumps({"referenceSet": str(target), "approved": approved_roles}, indent=2, ensure_ascii=False))
    return 0


def cmd_missing(args: argparse.Namespace) -> int:
    target = args.path.expanduser().resolve()
    document = load_reference_set(target)
    role = normalize_role(args.role)
    if _view_by_role(document, role) is not None:
        raise ReferenceSetError(f"view {role!r} is present in the reference set; not declaring it missing")
    confidence = float(args.confidence)
    if not 0.0 <= confidence <= 1.0:
        raise ReferenceSetError("--confidence must be from 0 to 1")
    missing_views = document.setdefault("missingViews", [])
    if not isinstance(missing_views, list):
        raise ReferenceSetError("reference-set missingViews must be an array")
    entry = {
        "role": role,
        "inferred": True,
        "confidence": confidence,
        "note": args.note or "",
        "declaredAt": utc_now(),
    }
    replaced = False
    for index, existing in enumerate(missing_views):
        if isinstance(existing, dict) and str(existing.get("role", "")).strip().lower() == role:
            missing_views[index] = entry
            replaced = True
            break
    if not replaced:
        missing_views.append(entry)
    document["updatedAt"] = utc_now()
    _history_append(document, "declare-missing", {"role": role, "confidence": confidence})
    save_reference_set(target, document)
    print(json.dumps({"referenceSet": str(target), "missingView": entry}, indent=2, ensure_ascii=False))
    return 0


def _format_summary(result: dict[str, Any]) -> str:
    lines = [
        f"reference-set: {'VALID' if result.get('valid') else 'INVALID'}",
        f"subject: {result.get('subject')}",
        f"evidenceMode: {result.get('evidenceMode')}",
        f"measurementEvidence: {result.get('measurementEvidence')}",
    ]
    approved = result.get("approvedViews", [])
    lines.append("approved views: " + (", ".join(view["role"] for view in approved) if approved else "none"))
    if result.get("missingRequiredViews"):
        lines.append("missing required views: " + ", ".join(result["missingRequiredViews"]))
    for warning in result.get("warnings", []):
        lines.append(f"warning: {warning}")
    for failure in result.get("failures", []):
        lines.append(f"failure: {failure}")
    return "\n".join(lines)


def cmd_validate(args: argparse.Namespace) -> int:
    target = args.path.expanduser().resolve()
    document = load_reference_set(target)
    result = validate_reference_set(document, args.subject)
    result["referenceSet"] = str(target)
    payload = json.dumps(result, indent=2, ensure_ascii=False)
    if args.json:
        print(payload)
    else:
        print(_format_summary(result))
    if not result.get("valid"):
        return 1
    if args.require_measurement and not result.get("measurementEvidence"):
        return 1
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)

    init = commands.add_parser("init", help="create a new empty reference-set.json")
    init.add_argument("path", type=Path)
    init.add_argument("--subject", default="prop", help="character, complex-prop or prop")
    init.add_argument("--force", action="store_true")
    init.set_defaults(handler=cmd_init)

    add = commands.add_parser("add", help="admit one view and require later user approval")
    add.add_argument("path", type=Path)
    add.add_argument("--role", required=True, help="front, profile, rear, head-front, head-side, ...")
    add.add_argument("--image", "--path", dest="image", type=Path, required=True)
    add.add_argument("--source", default="user", help="user, generated or inferred")
    add.add_argument("--inferred", action="store_true", help="mark the view inferred (requires --confidence)")
    add.add_argument("--confidence", type=float, help="0 to 1; required for inferred/generated views")
    add.add_argument("--camera-role", help="full-body, head or detail (derived from the role by default)")
    add.add_argument("--azimuth", type=float, help="camera azimuth in degrees (derived from the role by default)")
    add.add_argument("--pose", help="pose label; default neutral")
    add.add_argument("--scale", help="framing/scale label; default follows cameraRole")
    add.add_argument(
        "--hidden-region",
        action="append",
        default=[],
        help="REGION=CONFIDENCE repeated for each unseen region; stored as inferred=true",
    )
    add.set_defaults(handler=cmd_add)

    approve = commands.add_parser("approve", help="record explicit user approval for view(s)")
    approve.add_argument("path", type=Path)
    approve.add_argument("--role", action="append", default=[])
    approve.add_argument("--all", action="store_true")
    approve.add_argument("--approved-by", required=True)
    approve.add_argument("--user-confirmed", action="store_true")
    approve.add_argument("--note", default="")
    approve.set_defaults(handler=cmd_approve)

    missing = commands.add_parser("missing", help="declare a required view missing with inferred confidence")
    missing.add_argument("path", type=Path)
    missing.add_argument("--role", required=True)
    missing.add_argument("--confidence", type=float, required=True)
    missing.add_argument("--note", default="")
    missing.set_defaults(handler=cmd_missing)

    validate = commands.add_parser("validate", help="validate approval, required views and evidence mode")
    validate.add_argument("path", type=Path)
    validate.add_argument("--subject", help="expected profile/subject; generic/auto uses the stored subject")
    validate.add_argument("--require-measurement", action="store_true")
    validate.add_argument("--json", action="store_true")
    validate.set_defaults(handler=cmd_validate)
    return parser


def main(argv: list[str]) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        return int(args.handler(args))
    except (OSError, ReferenceSetError, ValueError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
