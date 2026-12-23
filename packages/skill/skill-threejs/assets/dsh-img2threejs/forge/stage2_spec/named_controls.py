#!/usr/bin/env python3
"""Named character controls with physical units, bounds, defaults and locks.

The character spec carries a small set of high-value control quantities (stature, head height,
shoulder width, chest depth, waist-to-hip ratio, hip width, leg length, face width and nose
length). Each control declares a physical unit (`mm` or `percent`), an allowed range, a default
and a lock flag. The control values are the editable input; this module derives the head-unit
`anatomy` ratios, physical millimetre measurements and face-landmark positions that the
procedural humanoid template consumes, so the same numbers drive measurement, fitting and
geometry instead of being tuned by eye in several places.

A locked control is never proposed by the fitting loop. Controls are validated at load and at
`validate_sculpt_spec.py` time; malformed units, inverted bounds, out-of-range values and
duplicate names fail loud rather than silently falling back to a default.
"""

from __future__ import annotations

import argparse
import copy
import json
import math
import sys
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Final

sys.dont_write_bytecode = True

SCHEMA_VERSION: Final = 1
KIND: Final = "named-character-controls"
UNIT_MM: Final = "mm"
UNIT_PERCENT: Final = "percent"
VALID_UNITS: Final = (UNIT_MM, UNIT_PERCENT)


@dataclass(frozen=True, slots=True)
class ControlDefinition:
    name: str
    label: str
    unit: str
    default: float
    minimum: float
    maximum: float
    description: str


CANONICAL_CONTROLS: Final[dict[str, ControlDefinition]] = {
    "height": ControlDefinition(
        "height",
        "Stature",
        UNIT_MM,
        1750.0,
        1200.0,
        2200.0,
        "Standing height from foot sole to crown.",
    ),
    "headHeight": ControlDefinition(
        "headHeight",
        "Head height",
        UNIT_PERCENT,
        12.5,
        8.0,
        25.0,
        "Head height as a percentage of total stature (100 / head-to-body ratio).",
    ),
    "shoulderWidth": ControlDefinition(
        "shoulderWidth",
        "Shoulder width",
        UNIT_PERCENT,
        25.0,
        12.0,
        45.0,
        "Biacromial shoulder width as a percentage of total stature.",
    ),
    "chestDepth": ControlDefinition(
        "chestDepth",
        "Chest depth",
        UNIT_PERCENT,
        16.0,
        8.0,
        30.0,
        "Front-to-back chest thickness as a percentage of total stature.",
    ),
    "waistHipRatio": ControlDefinition(
        "waistHipRatio",
        "Waist-to-hip width ratio",
        UNIT_PERCENT,
        80.0,
        45.0,
        115.0,
        "Waist width expressed as a percentage of hip width.",
    ),
    "hipWidth": ControlDefinition(
        "hipWidth",
        "Hip width",
        UNIT_PERCENT,
        18.75,
        8.0,
        35.0,
        "Bicristal hip width as a percentage of total stature.",
    ),
    "legLength": ControlDefinition(
        "legLength",
        "Leg length",
        UNIT_PERCENT,
        50.0,
        30.0,
        70.0,
        "Hip-line height above the sole as a percentage of total stature.",
    ),
    "faceWidth": ControlDefinition(
        "faceWidth",
        "Face width",
        UNIT_PERCENT,
        75.0,
        50.0,
        95.0,
        "Face width as a percentage of head height.",
    ),
    "noseLength": ControlDefinition(
        "noseLength",
        "Nose length",
        UNIT_PERCENT,
        25.0,
        10.0,
        40.0,
        "Eye-line-to-nose-base distance as a percentage of head height.",
    ),
}

CANONICAL_CONTROL_NAMES: Final = tuple(CANONICAL_CONTROLS)
CONTROL_RECORD_FIELDS: Final = (
    "name",
    "label",
    "value",
    "unit",
    "min",
    "max",
    "default",
    "locked",
    "source",
    "description",
)


class NamedControlError(ValueError):
    """A malformed named-control document or argument."""


def _is_number(value: object) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool) and math.isfinite(float(value))


def _number(record: Mapping[str, Any], field: str, where: str) -> float:
    if field not in record:
        raise NamedControlError(f"{where}.{field} is required")
    value = record[field]
    if not _is_number(value):
        raise NamedControlError(f"{where}.{field} must be a finite non-boolean number, got {value!r}")
    return float(value)


def _string(record: Mapping[str, Any], field: str, where: str, *, required: bool = False) -> str | None:
    if field not in record or record[field] is None:
        if required:
            raise NamedControlError(f"{where}.{field} is required")
        return None
    value = record[field]
    if not isinstance(value, str):
        raise NamedControlError(f"{where}.{field} must be a string, got {value!r}")
    text = value.strip()
    if required and not text:
        raise NamedControlError(f"{where}.{field} must be a non-empty string")
    return text


def _validate_name(name: object, where: str) -> str:
    if not isinstance(name, str) or not name.strip():
        raise NamedControlError(f"{where}.name must be a non-empty string")
    if name != name.strip():
        raise NamedControlError(f"{where}.name must not contain leading or trailing whitespace: {name!r}")
    if any(character.isspace() for character in name):
        raise NamedControlError(f"{where}.name must not contain whitespace: {name!r}")
    if not name[0].isalpha():
        raise NamedControlError(f"{where}.name must start with a letter: {name!r}")
    if any(not (character.isalnum() or character in "_-") for character in name):
        raise NamedControlError(f"{where}.name may contain only letters, digits, '_' and '-': {name!r}")
    return name


def default_control_records() -> list[dict[str, Any]]:
    return [
        {
            "name": definition.name,
            "label": definition.label,
            "value": float(definition.default),
            "unit": definition.unit,
            "min": float(definition.minimum),
            "max": float(definition.maximum),
            "default": float(definition.default),
            "locked": False,
            "source": "canon-default",
            "description": definition.description,
        }
        for definition in CANONICAL_CONTROLS.values()
    ]


def default_controls_payload() -> dict[str, Any]:
    return {
        "schemaVersion": SCHEMA_VERSION,
        "kind": KIND,
        "controls": default_control_records(),
    }


def _normalize_control_record(record: Any, index: int) -> dict[str, Any]:
    where = f"controls[{index}]"
    if not isinstance(record, Mapping):
        raise NamedControlError(f"{where} must be an object")
    unknown = sorted(set(record) - set(CONTROL_RECORD_FIELDS))
    if unknown:
        raise NamedControlError(f"{where} has unknown key(s): {', '.join(unknown)}")
    name = _validate_name(record.get("name"), where)
    definition = CANONICAL_CONTROLS.get(name)
    where = f"controls[{index}] ({name})"

    unit = _string(record, "unit", where, required=True)
    if unit not in VALID_UNITS:
        raise NamedControlError(f"{where}.unit must be one of {', '.join(VALID_UNITS)}, got {unit!r}")
    if definition is not None and unit != definition.unit:
        raise NamedControlError(
            f"{where}.unit must be {definition.unit!r} for canonical control {name!r}, got {unit!r}"
        )

    minimum = _number(record, "min", where)
    maximum = _number(record, "max", where)
    default = _number(record, "default", where)
    value = _number(record, "value", where)
    if minimum < 0.0:
        raise NamedControlError(f"{where}.min must be non-negative, got {minimum}")
    if minimum >= maximum:
        raise NamedControlError(f"{where}.min must be smaller than max ({minimum} >= {maximum})")
    if definition is not None:
        if minimum < definition.minimum or maximum > definition.maximum:
            raise NamedControlError(
                f"{where} bounds [{minimum}, {maximum}] exceed the canonical range "
                f"[{definition.minimum}, {definition.maximum}] for {name!r}"
            )
    if not minimum <= default <= maximum:
        raise NamedControlError(f"{where}.default {default} must be within [{minimum}, {maximum}]")
    if not minimum <= value <= maximum:
        raise NamedControlError(f"{where}.value {value} must be within [{minimum}, {maximum}]")

    locked = record.get("locked")
    if not isinstance(locked, bool):
        raise NamedControlError(f"{where}.locked must be a boolean, got {locked!r}")
    source = _string(record, "source", where)
    label = _string(record, "label", where) or (definition.label if definition else name)
    description = _string(record, "description", where) or (definition.description if definition else "")
    return {
        "name": name,
        "label": label,
        "value": value,
        "unit": unit,
        "min": minimum,
        "max": maximum,
        "default": default,
        "locked": locked,
        "source": source or "user",
        "description": description,
    }


def normalize_control_payload(payload: Any, *, require_canonical: bool = True) -> dict[str, Any]:
    """Validate one control document and return its canonical form.

    Raises `NamedControlError` with the offending record field named. Canonical controls are all
    required unless `require_canonical=False`; custom controls are allowed in addition when they
    declare their own unit, bounds, default and lock.
    """
    if isinstance(payload, list | tuple):
        raw_controls: Any = list(payload)
    elif isinstance(payload, Mapping):
        unknown = sorted(set(payload) - {"schemaVersion", "kind", "controls"})
        if unknown:
            raise NamedControlError(f"control payload has unknown key(s): {', '.join(unknown)}")
        if "schemaVersion" in payload and payload["schemaVersion"] != SCHEMA_VERSION:
            raise NamedControlError(
                f"unsupported controls schemaVersion {payload['schemaVersion']!r}; expected {SCHEMA_VERSION}"
            )
        if "kind" in payload and payload["kind"] != KIND:
            raise NamedControlError(f"controls kind must be {KIND!r}, got {payload['kind']!r}")
        raw_controls = payload.get("controls")
    else:
        raise NamedControlError("controls must be an object or an array of control records")
    if not isinstance(raw_controls, list) or not raw_controls:
        raise NamedControlError("controls must be a non-empty array")

    normalized: list[dict[str, Any]] = []
    seen: set[str] = set()
    for index, record in enumerate(raw_controls):
        normalized_record = _normalize_control_record(record, index)
        name = normalized_record["name"]
        if name in seen:
            raise NamedControlError(f"duplicate control name {name!r}")
        seen.add(name)
        normalized.append(normalized_record)
    if require_canonical:
        missing = [name for name in CANONICAL_CONTROL_NAMES if name not in seen]
        if missing:
            raise NamedControlError(f"controls are missing canonical control(s): {', '.join(missing)}")
    return {
        "schemaVersion": SCHEMA_VERSION,
        "kind": KIND,
        "controls": normalized,
    }


def control_values(payload: Any) -> dict[str, float]:
    normalized = normalize_control_payload(payload)
    return {record["name"]: float(record["value"]) for record in normalized["controls"]}


def locked_control_names(payload: Any) -> list[str]:
    normalized = normalize_control_payload(payload)
    return [record["name"] for record in normalized["controls"] if record["locked"]]


def _round(value: float, digits: int = 4) -> float:
    return round(float(value), digits)


def derive_anatomy_fields(controls: Mapping[str, float]) -> dict[str, Any]:
    """Derive head-unit proportions, physical measurements and face landmarks from control values.

    The values are treated as physical: stature is millimetres, the other canonical controls are
    percentages of stature or of head height. No default is substituted for a missing control.
    """
    required = (*CANONICAL_CONTROL_NAMES,)
    missing = [name for name in required if name not in controls]
    if missing:
        raise NamedControlError(f"cannot derive anatomy; missing control(s): {', '.join(missing)}")

    def value(name: str) -> float:
        raw = controls[name]
        if not _is_number(raw):
            raise NamedControlError(f"control {name!r} must be a finite non-boolean number, got {raw!r}")
        return float(raw)

    height_mm = value("height")
    head_percent = value("headHeight")
    shoulder_percent = value("shoulderWidth")
    chest_percent = value("chestDepth")
    waist_hip_percent = value("waistHipRatio")
    hip_percent = value("hipWidth")
    leg_percent = value("legLength")
    face_percent = value("faceWidth")
    nose_percent = value("noseLength")
    if head_percent <= 0.0 or leg_percent + 1.3 * head_percent >= 100.0:
        raise NamedControlError(
            "headHeight and legLength percentages must leave room for a neck and torso "
            f"(head={head_percent}, leg={leg_percent})"
        )

    head_mm = height_mm * head_percent / 100.0
    shoulder_mm = height_mm * shoulder_percent / 100.0
    chest_mm = height_mm * chest_percent / 100.0
    hip_mm = height_mm * hip_percent / 100.0
    leg_mm = height_mm * leg_percent / 100.0
    waist_mm = hip_mm * waist_hip_percent / 100.0
    face_mm = head_mm * face_percent / 100.0
    nose_mm = head_mm * nose_percent / 100.0
    head_units = 100.0 / head_percent

    return {
        "styleHeads": _round(head_units),
        "proportions": {
            "headUnit": _round(head_percent / 100.0),
            "torso": _round((100.0 - leg_percent - head_percent) / head_percent),
            "legs": _round(leg_percent / head_percent),
            "shoulderWidth": _round(shoulder_percent / head_percent),
            "hipWidth": _round(hip_percent / head_percent),
            "chestDepth": _round(chest_percent / head_percent),
            "waistWidth": _round(waist_mm / (height_mm / head_units) if height_mm else 0.0),
            "faceWidth": _round(face_percent / 100.0),
            "noseLength": _round(nose_percent / 100.0),
        },
        "measurements": {
            "heightMm": _round(height_mm),
            "headHeightMm": _round(head_mm),
            "shoulderWidthMm": _round(shoulder_mm),
            "chestDepthMm": _round(chest_mm),
            "hipWidthMm": _round(hip_mm),
            "waistWidthMm": _round(waist_mm),
            "legLengthMm": _round(leg_mm),
            "faceWidthMm": _round(face_mm),
            "noseLengthMm": _round(nose_mm),
            "headUnits": _round(head_units),
            "waistHipRatioPercent": _round(waist_hip_percent),
        },
        "faceLandmarks": {
            "eyeLine": 0.5,
            "noseBase": _round(min(0.95, 0.5 + nose_percent / 100.0)),
            "mouthLine": _round(max(min(0.95, 0.5 + nose_percent / 100.0 + 0.1), 0.85)),
        },
    }


def apply_controls_to_anatomy(anatomy: Mapping[str, Any] | None, payload: Any) -> dict[str, Any]:
    """Return a copy of `anatomy` with normalized controls and their derived fields written in.

    Existing pose, feature and confidence fields are preserved. Face landmarks already recorded
    in the anatomy keep their observed eye/mouth positions while `noseBase` follows the
    `noseLength` control.
    """
    normalized = normalize_control_payload(payload)
    updated: dict[str, Any] = copy.deepcopy(dict(anatomy or {}))
    values = {record["name"]: float(record["value"]) for record in normalized["controls"]}
    derived = derive_anatomy_fields(values)

    existing_landmarks = updated.get("faceLandmarks")
    landmarks: dict[str, Any] = dict(existing_landmarks) if isinstance(existing_landmarks, Mapping) else {}
    eye_line = landmarks.get("eyeLine")
    if not _is_number(eye_line) or not 0.0 <= float(eye_line) <= 0.95:
        eye_line = derived["faceLandmarks"]["eyeLine"]
    eye_line = float(eye_line)
    nose_base = min(0.98, eye_line + values["noseLength"] / 100.0)
    mouth_line = landmarks.get("mouthLine")
    if not _is_number(mouth_line) or not nose_base < float(mouth_line) <= 1.0:
        mouth_line = derived["faceLandmarks"]["mouthLine"]
        if float(mouth_line) <= nose_base:
            mouth_line = min(1.0, nose_base + 0.05)
    hairline = landmarks.get("hairline")
    if not _is_number(hairline):
        hairline = 0.05
    landmarks.update(
        {
            "eyeLine": _round(eye_line),
            "noseBase": _round(nose_base),
            "mouthLine": _round(mouth_line),
            "hairline": _round(hairline),
        }
    )
    updated.update(
        {
            "applies": True,
            "controls": normalized,
            "styleHeads": derived["styleHeads"],
            "proportions": {**derived["proportions"], **_extra_proportions(updated.get("proportions"))},
            "measurements": derived["measurements"],
            "faceLandmarks": landmarks,
            "controlsApplied": True,
        }
    )
    return updated


def _extra_proportions(existing: object) -> dict[str, Any]:
    """Keep unsourced/extra proportion keys the controls do not overwrite."""
    if not isinstance(existing, Mapping):
        return {}
    owned = {
        "headUnit",
        "torso",
        "legs",
        "shoulderWidth",
        "hipWidth",
        "chestDepth",
        "waistWidth",
        "faceWidth",
        "noseLength",
    }
    return {key: value for key, value in existing.items() if key not in owned}


def controls_from_anatomy(
    anatomy: Mapping[str, Any] | None,
    *,
    height_mm: float | None = None,
) -> dict[str, Any]:
    """Build a canonical control document from measured anatomy ratios where they exist.

    Values absent from the anatomy keep the canonical default and carry `source: "canon-default"`;
    values derived from recorded proportions carry `source: "derived-from-anatomy"`.
    """
    raw = dict(anatomy or {})
    existing = raw.get("controls")
    if existing is not None and height_mm is None:
        try:
            return normalize_control_payload(existing)
        except NamedControlError:
            pass
    records = default_control_records()
    if existing is not None:
        try:
            records = normalize_control_payload(existing)["controls"]
        except NamedControlError:
            pass
    by_name = {record["name"]: record for record in records}
    if height_mm is not None:
        if not _is_number(height_mm):
            raise NamedControlError(f"height_mm must be a finite non-boolean number, got {height_mm!r}")
        definition = CANONICAL_CONTROLS["height"]
        if not definition.minimum <= float(height_mm) <= definition.maximum:
            raise NamedControlError(
                f"height_mm must be within [{definition.minimum}, {definition.maximum}], got {height_mm}"
            )
        by_name["height"]["value"] = float(height_mm)
        by_name["height"]["source"] = "user"

    style_heads = raw.get("styleHeads")
    proportions = raw.get("proportions") if isinstance(raw.get("proportions"), Mapping) else {}
    head_units = float(style_heads) if _is_number(style_heads) and float(style_heads) > 0 else None
    if head_units is not None:
        head_height = 100.0 / head_units
        if 8.0 <= head_height <= 25.0:
            by_name["headHeight"]["value"] = _round(head_height, 3)
            by_name["headHeight"]["source"] = "derived-from-anatomy"
        for key, control_name, fallback in (
            ("shoulderWidth", "shoulderWidth", 25.0),
            ("hipWidth", "hipWidth", 18.75),
            ("legs", "legLength", 50.0),
        ):
            ratio = proportions.get(key)
            if _is_number(ratio) and float(ratio) > 0:
                definition = CANONICAL_CONTROLS[control_name]
                candidate = float(ratio) / head_units * 100.0
                by_name[control_name]["value"] = _round(
                    max(definition.minimum, min(definition.maximum, candidate)), 3
                )
                by_name[control_name]["source"] = "derived-from-anatomy"

    face_landmarks = raw.get("faceLandmarks") if isinstance(raw.get("faceLandmarks"), Mapping) else {}
    eye_line = face_landmarks.get("eyeLine")
    nose_base = face_landmarks.get("noseBase")
    if _is_number(eye_line) and _is_number(nose_base) and 0.0 <= float(eye_line) < float(nose_base) <= 1.0:
        definition = CANONICAL_CONTROLS["noseLength"]
        nose_percent = (float(nose_base) - float(eye_line)) * 100.0
        by_name["noseLength"]["value"] = _round(
            max(definition.minimum, min(definition.maximum, nose_percent)), 3
        )
        by_name["noseLength"]["source"] = "derived-from-anatomy"

    return normalize_control_payload({"schemaVersion": SCHEMA_VERSION, "kind": KIND, "controls": records})


def apply_controls_to_spec(spec: Mapping[str, Any], payload: Any) -> dict[str, Any]:
    """Return a copy of a spec with controls written into `preSpecAssessment.anatomy`."""
    updated = copy.deepcopy(dict(spec))
    assessment = updated.get("preSpecAssessment")
    if not isinstance(assessment, dict):
        assessment = {}
        updated["preSpecAssessment"] = assessment
    anatomy = assessment.get("anatomy")
    assessment["anatomy"] = apply_controls_to_anatomy(anatomy if isinstance(anatomy, Mapping) else None, payload)
    return updated


def _parse_assignment(raw: str) -> tuple[str, float]:
    if "=" not in raw:
        raise NamedControlError(f"--set expects NAME=VALUE, got {raw!r}")
    name, value_text = raw.split("=", 1)
    try:
        value = float(value_text)
    except ValueError as error:
        raise NamedControlError(f"--set value for {name!r} must be a number, got {value_text!r}") from error
    if not math.isfinite(value):
        raise NamedControlError(f"--set value for {name!r} must be finite, got {value_text!r}")
    return name, value


def _init_payload(args: argparse.Namespace) -> dict[str, Any]:
    payload = default_controls_payload()
    by_name = {record["name"]: record for record in payload["controls"]}
    for raw in args.set or []:
        name, value = _parse_assignment(raw)
        if name not in by_name:
            raise NamedControlError(f"unknown control name in --set: {name!r}")
        by_name[name]["value"] = value
        by_name[name]["source"] = "user"
    for name in args.lock or []:
        if name not in by_name:
            raise NamedControlError(f"unknown control name in --lock: {name!r}")
        by_name[name]["locked"] = True
    for name in args.unlock or []:
        if name not in by_name:
            raise NamedControlError(f"unknown control name in --unlock: {name!r}")
        by_name[name]["locked"] = False
    return normalize_control_payload(payload)


def _load_json(path: Path, label: str) -> Any:
    try:
        return json.loads(path.expanduser().read_text(encoding="utf-8"))
    except FileNotFoundError as error:
        raise NamedControlError(f"{label} does not exist: {path}") from error
    except json.JSONDecodeError as error:
        raise NamedControlError(f"{label} is not valid JSON: {path}") from error


def _write_json(path: Path | None, payload: Any) -> None:
    text = json.dumps(payload, indent=2, ensure_ascii=False) + "\n"
    if path is None:
        sys.stdout.write(text)
        return
    target = path.expanduser().resolve()
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(text, encoding="utf-8")


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="command", required=True)

    init_parser = sub.add_parser("init", help="write a canonical named-controls document")
    init_parser.add_argument("--out", type=Path, help="output controls JSON path (default: stdout)")
    init_parser.add_argument("--set", action="append", metavar="NAME=VALUE", help="override a control value")
    init_parser.add_argument("--lock", action="append", metavar="NAME", help="lock a control against fitting")
    init_parser.add_argument("--unlock", action="append", metavar="NAME", help="explicitly unlock a control")
    init_parser.add_argument("--json", action="store_true", help="emit JSON (always true for this command)")

    validate_parser = sub.add_parser("validate", help="validate a named-controls document")
    validate_parser.add_argument("path", type=Path)
    validate_parser.add_argument("--json", action="store_true")

    apply_parser = sub.add_parser("apply", help="apply controls to a character spec anatomy block")
    apply_parser.add_argument("spec", type=Path)
    apply_parser.add_argument("--controls", type=Path, required=True)
    apply_parser.add_argument("--out", type=Path, help="write the updated spec here (default: stdout)")
    apply_parser.add_argument("--in-place", action="store_true", help="overwrite the spec file")
    apply_parser.add_argument("--json", action="store_true")

    from_parser = sub.add_parser("from-anatomy", help="seed controls from an anatomy block")
    from_parser.add_argument("spec", type=Path)
    from_parser.add_argument("--height-mm", type=float)
    from_parser.add_argument("--out", type=Path)
    from_parser.add_argument("--json", action="store_true")

    args = parser.parse_args(argv)
    try:
        if args.command == "init":
            _write_json(args.out, _init_payload(args))
            return 0
        if args.command == "validate":
            payload = normalize_control_payload(_load_json(args.path, "controls"))
            result = {"valid": True, "controls": len(payload["controls"]), "locked": locked_control_names(payload)}
            if args.json:
                print(json.dumps(result, ensure_ascii=False))
            else:
                print(f"valid: {result['controls']} controls; locked={', '.join(result['locked']) or '-'}")
            return 0
        if args.command == "apply":
            spec = _load_json(args.spec, "spec")
            if not isinstance(spec, Mapping):
                raise NamedControlError("spec must be a JSON object")
            controls = normalize_control_payload(_load_json(args.controls, "controls"))
            updated = apply_controls_to_spec(spec, controls)
            destination = args.spec if args.in_place else args.out
            if args.out and args.in_place:
                raise NamedControlError("use either --out or --in-place, not both")
            _write_json(destination, updated)
            if destination is not None and not args.json:
                print(destination.expanduser().resolve())
            return 0
        if args.command == "from-anatomy":
            spec = _load_json(args.spec, "spec")
            if not isinstance(spec, Mapping):
                raise NamedControlError("spec must be a JSON object")
            assessment = spec.get("preSpecAssessment")
            anatomy = assessment.get("anatomy") if isinstance(assessment, Mapping) else None
            payload = controls_from_anatomy(anatomy if isinstance(anatomy, Mapping) else None, height_mm=args.height_mm)
            _write_json(args.out, payload)
            return 0
    except NamedControlError as error:
        print(f"error: {error}", file=sys.stderr)
        return 2
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
