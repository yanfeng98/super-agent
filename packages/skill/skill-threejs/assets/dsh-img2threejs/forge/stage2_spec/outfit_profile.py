#!/usr/bin/env python3
"""Editable outfit pattern contract and validation for the code-only check chain.

`outfitProfile` is the parameter layer: panels (bodice, sleeve, collar, trouser or rigid prop),
seams (paired panel edges with allowance, ease and gather), clearance bounds, base-layer coverage
and pose samples. `compile_outfit_profile.py` turns it into named `componentTree` entries and
`outfit_check_chain.py` measures those exact emitted vertices.

Phase 1 emits panels and checks geometry in pure code. `solver` is fixed to `"none"`: a local cloth
solver is a separate, explicitly-labelled adapter decision and is never bundled here.

Pure Python 3.10+ standard library.
"""
from __future__ import annotations

import math
from typing import Any

SCHEMA_VERSION = 1

SOLVER_NONE = "none"
MOVEMENT_FITTED = "cross-joint-fitted"
MOVEMENT_RIGID = "rigid-prop"
VALID_MOVEMENTS = frozenset({MOVEMENT_FITTED, MOVEMENT_RIGID})
VALID_KINDS = frozenset({"bodice", "sleeve", "collar", "skirt", "trouser", "rigid-prop"})
VALID_REGIONS = frozenset({"torso", "arm-l", "arm-r", "leg-l", "leg-r"})
VALID_AXES = frozenset({"x", "y", "z"})

DEFAULT_CLEARANCE = {
    "minGap": 0.004,
    "maxGap": 0.045,
    "tolerance": 0.0015,
    "maxPush": 0.06,
    "layerMinGap": 0.002,
}
DEFAULT_SEAM_DEFAULTS = {
    "allowance": 0.008,
    "maxLengthRatio": 1.25,
    "maxGap": 0.035,
}
DEFAULT_BAND = {
    "rows": 6,
    "ease": 0.012,
    "radialSegments": 12,
    "gather": 0.0,
    "pleats": 0,
}
MAX_GAIN = 0.6
MAX_RADIAL_SEGMENTS = 48
MAX_POSE_SAMPLES = 24
MAX_ROTATIONS_PER_POSE = 12


class OutfitProfileError(ValueError):
    """The outfit profile violates a hard contract."""


def _number(value: Any, label: str, *, positive: bool = False, minimum: float | None = None) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise OutfitProfileError(f"{label} must be a number, got {value!r}")
    number = float(value)
    if not math.isfinite(number):
        raise OutfitProfileError(f"{label} must be finite, got {value!r}")
    if positive and number <= 0.0:
        raise OutfitProfileError(f"{label} must be positive, got {number!r}")
    if minimum is not None and number < minimum:
        raise OutfitProfileError(f"{label} must be >= {minimum}, got {number!r}")
    return number


def _int(value: Any, label: str, *, minimum: int = 0, maximum: int | None = None) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise OutfitProfileError(f"{label} must be an integer, got {value!r}")
    if value < minimum:
        raise OutfitProfileError(f"{label} must be >= {minimum}, got {value!r}")
    if maximum is not None and value > maximum:
        raise OutfitProfileError(f"{label} must be <= {maximum}, got {value!r}")
    return value


def _mapping(value: Any, label: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise OutfitProfileError(f"{label} must be an object")
    return value


def _unique_ids(items: Any, label: str) -> list[dict[str, Any]]:
    if not isinstance(items, list) or not items:
        raise OutfitProfileError(f"{label} must be a non-empty array")
    seen: set[str] = set()
    for index, item in enumerate(items):
        entry = _mapping(item, f"{label}[{index}]")
        cid = entry.get("id")
        if not isinstance(cid, str) or not cid.strip():
            raise OutfitProfileError(f"{label}[{index}].id must be a non-empty string")
        if cid in seen:
            raise OutfitProfileError(f"duplicate {label} id {cid!r}")
        seen.add(cid)
    return items


def _merge_defaults(value: Any, defaults: dict[str, Any], label: str) -> dict[str, Any]:
    merged = dict(defaults)
    if value is not None:
        merged.update(_mapping(value, label))
    return merged


def validate_outfit_profile(profile: Any) -> tuple[list[str], list[str]]:
    """Validate an `outfitProfile` document and return `(errors, warnings)`.

    @param profile: the parsed profile document.
    @returns: hard errors and advisory warnings; callers refuse to compile when errors exist.
    """
    errors: list[str] = []
    warnings: list[str] = []
    if not isinstance(profile, dict):
        return ["outfitProfile must be an object"], warnings
    try:
        version = _int(profile.get("schemaVersion", SCHEMA_VERSION), "outfitProfile.schemaVersion", minimum=1)
        if version != SCHEMA_VERSION:
            raise OutfitProfileError(f"unsupported outfitProfile.schemaVersion {version}; expected {SCHEMA_VERSION}")
        body_id = profile.get("bodyComponentId")
        if not isinstance(body_id, str) or not body_id.strip():
            raise OutfitProfileError("outfitProfile.bodyComponentId is required")
        solver = profile.get("solver", SOLVER_NONE)
        if solver != SOLVER_NONE:
            raise OutfitProfileError(
                f"outfitProfile.solver {solver!r} is not available in the pure-code phase; "
                "an optional cloth solver is a separate adapter decision and is not bundled here"
            )
        clearance = _merge_defaults(profile.get("clearance"), DEFAULT_CLEARANCE, "outfitProfile.clearance")
        min_gap = _number(clearance["minGap"], "outfitProfile.clearance.minGap", positive=True)
        max_gap = _number(clearance["maxGap"], "outfitProfile.clearance.maxGap", positive=True)
        tolerance = _number(clearance["tolerance"], "outfitProfile.clearance.tolerance", minimum=0.0)
        max_push = _number(clearance["maxPush"], "outfitProfile.clearance.maxPush", positive=True)
        layer_min_gap = _number(clearance["layerMinGap"], "outfitProfile.clearance.layerMinGap", minimum=0.0)
        if max_gap < min_gap:
            raise OutfitProfileError("outfitProfile.clearance.maxGap must be >= minGap")
        if max_push < max_gap:
            raise OutfitProfileError("outfitProfile.clearance.maxPush must be >= maxGap")
        if tolerance >= min_gap:
            raise OutfitProfileError("outfitProfile.clearance.tolerance must be below minGap")

        seam_defaults = _merge_defaults(
            profile.get("seamDefaults"), DEFAULT_SEAM_DEFAULTS, "outfitProfile.seamDefaults"
        )
        _number(seam_defaults["allowance"], "outfitProfile.seamDefaults.allowance", positive=True)
        _number(seam_defaults["maxLengthRatio"], "outfitProfile.seamDefaults.maxLengthRatio", minimum=1.0)
        _number(seam_defaults["maxGap"], "outfitProfile.seamDefaults.maxGap", positive=True)

        panels = _unique_ids(profile.get("panels"), "outfitProfile.panels")
        panel_ids: set[str] = set()
        for panel in panels:
            pid = panel["id"]
            panel_ids.add(pid)
            kind = str(panel.get("kind") or "bodice")
            if kind not in VALID_KINDS:
                raise OutfitProfileError(f"panel {pid!r} has unsupported kind {kind!r}")
            movement = str(panel.get("movement") or (
                MOVEMENT_RIGID if kind == "rigid-prop" else MOVEMENT_FITTED
            ))
            if movement not in VALID_MOVEMENTS:
                raise OutfitProfileError(f"panel {pid!r} has unsupported movement {movement!r}")
            if kind == "rigid-prop" and movement != MOVEMENT_RIGID:
                raise OutfitProfileError(f"panel {pid!r} kind 'rigid-prop' must declare movement 'rigid-prop'")
            material = panel.get("material")
            if not isinstance(material, str) or not material.strip():
                raise OutfitProfileError(f"panel {pid!r} needs a material id")
            layer = _int(panel.get("layer", 0), f"panel {pid!r} layer", minimum=0)
            _number(panel.get("seamAllowance", seam_defaults["allowance"]),
                    f"panel {pid!r} seamAllowance", positive=True)
            gather = _number(panel.get("gather", 0.0), f"panel {pid!r} gather", minimum=0.0)
            if gather > MAX_GAIN:
                raise OutfitProfileError(f"panel {pid!r} gather exceeds {MAX_GAIN}")
            _int(panel.get("pleats", 0), f"panel {pid!r} pleats", minimum=0)
            _number(panel.get("meshBudget", 2000), f"panel {pid!r} meshBudget", positive=True)
            if bool(panel.get("baseCoverage", False)) and movement != MOVEMENT_FITTED:
                raise OutfitProfileError(f"panel {pid!r} is a rigid prop and cannot provide base coverage")
            band, stations = panel.get("band"), panel.get("stations")
            if (band is None) == (stations is None):
                raise OutfitProfileError(f"panel {pid!r} needs exactly one of 'band' or 'stations'")
            if band is not None:
                cfg = _merge_defaults(band, DEFAULT_BAND, f"panel {pid!r} band")
                region = cfg.get("region")
                if region not in VALID_REGIONS:
                    raise OutfitProfileError(f"panel {pid!r} band.region {region!r} is unsupported")
                start = _number(cfg.get("start"), f"panel {pid!r} band.start", minimum=0.0)
                end = _number(cfg.get("end"), f"panel {pid!r} band.end", positive=True)
                if start >= end or end > 1.0:
                    raise OutfitProfileError(f"panel {pid!r} band needs 0 <= start < end <= 1")
                _int(cfg["rows"], f"panel {pid!r} band.rows", minimum=2, maximum=64)
                _number(cfg["ease"], f"panel {pid!r} band.ease", minimum=0.0)
                _int(cfg["radialSegments"], f"panel {pid!r} band.radialSegments",
                     minimum=6, maximum=MAX_RADIAL_SEGMENTS)
                band_gather = _number(cfg["gather"], f"panel {pid!r} band.gather", minimum=0.0)
                if band_gather > MAX_GAIN:
                    raise OutfitProfileError(f"panel {pid!r} band.gather exceeds {MAX_GAIN}")
                _int(cfg["pleats"], f"panel {pid!r} band.pleats", minimum=0)
            else:
                if not isinstance(stations, list) or len(stations) < 2:
                    raise OutfitProfileError(f"panel {pid!r} stations need at least two entries")
                _int(panel.get("radialSegments", 12),
                     f"panel {pid!r} radialSegments", minimum=6, maximum=MAX_RADIAL_SEGMENTS)
                for index, station in enumerate(stations):
                    st = _mapping(station, f"panel {pid!r} stations[{index}]")
                    pos = st.get("position")
                    if not isinstance(pos, (list, tuple)) or len(pos) != 3:
                        raise OutfitProfileError(f"panel {pid!r} stations[{index}].position must be [x, y, z]")
                    for axis, value in enumerate(pos):
                        _number(value, f"panel {pid!r} stations[{index}].position[{axis}]")
                    _number(st.get("rx"), f"panel {pid!r} stations[{index}].rx", positive=True)
                    _number(st.get("rz"), f"panel {pid!r} stations[{index}].rz", positive=True)
                    if "zc" in st:
                        _number(st["zc"], f"panel {pid!r} stations[{index}].zc")
                    if "twist" in st:
                        _number(st["twist"], f"panel {pid!r} stations[{index}].twist")

        if not any(bool(p.get("baseCoverage", False)) for p in panels):
            warnings.append("outfitProfile: no panel declares baseCoverage; body occlusion is unverified")

        seams = profile.get("seams", [])
        if not isinstance(seams, list):
            raise OutfitProfileError("outfitProfile.seams must be an array")
        seam_ids: set[str] = set()
        referenced: set[str] = set()
        for index, seam in enumerate(seams):
            entry = _mapping(seam, f"outfitProfile.seams[{index}]")
            sid = entry.get("id")
            if not isinstance(sid, str) or not sid.strip():
                raise OutfitProfileError(f"outfitProfile.seams[{index}].id must be a non-empty string")
            if sid in seam_ids:
                raise OutfitProfileError(f"duplicate seam id {sid!r}")
            seam_ids.add(sid)
            a, b = entry.get("panelA"), entry.get("panelB")
            if a not in panel_ids or b not in panel_ids:
                raise OutfitProfileError(f"seam {sid!r} references missing panel(s): {a!r}, {b!r}")
            if a == b:
                raise OutfitProfileError(f"seam {sid!r} joins panel {a!r} to itself")
            referenced.update((a, b))
            for edge in ("edgeA", "edgeB"):
                edge_obj = _mapping(entry.get(edge), f"seam {sid!r}.{edge}")
                _int(edge_obj.get("station"), f"seam {sid!r}.{edge}.station", minimum=0)
            _number(entry.get("allowance", seam_defaults["allowance"]),
                    f"seam {sid!r}.allowance", positive=True)
            _number(entry.get("maxLengthRatio", seam_defaults["maxLengthRatio"]),
                    f"seam {sid!r}.maxLengthRatio", minimum=1.0)
            _number(entry.get("maxGap", seam_defaults["maxGap"]),
                    f"seam {sid!r}.maxGap", positive=True)
            _number(entry.get("gather", 0.0), f"seam {sid!r}.gather", minimum=0.0)
        for panel in panels:
            if not panel.get("standalone", False) and panel["id"] not in referenced:
                errors.append(f"panel {panel['id']!r} is isolated: no seam joins it and it is not standalone")

        poses = profile.get("poseSamples", [])
        if not isinstance(poses, list) or len(poses) > MAX_POSE_SAMPLES:
            raise OutfitProfileError(f"outfitProfile.poseSamples must be an array of at most {MAX_POSE_SAMPLES}")
        pose_ids: set[str] = set()
        for index, pose in enumerate(poses):
            entry = _mapping(pose, f"outfitProfile.poseSamples[{index}]")
            pid = entry.get("id")
            if not isinstance(pid, str) or not pid.strip():
                raise OutfitProfileError(f"poseSamples[{index}].id must be a non-empty string")
            if pid in pose_ids:
                raise OutfitProfileError(f"duplicate poseSample id {pid!r}")
            pose_ids.add(pid)
            rotations = entry.get("rotations")
            if not isinstance(rotations, list) or not rotations or len(rotations) > MAX_ROTATIONS_PER_POSE:
                raise OutfitProfileError(f"pose {pid!r} needs 1..{MAX_ROTATIONS_PER_POSE} rotations")
            for rot_index, rotation in enumerate(rotations):
                rot = _mapping(rotation, f"pose {pid!r}.rotations[{rot_index}]")
                bone = rot.get("bone")
                if not isinstance(bone, str) or not bone.strip():
                    raise OutfitProfileError(f"pose {pid!r}.rotations[{rot_index}].bone is required")
                if rot.get("axis") not in VALID_AXES:
                    raise OutfitProfileError(f"pose {pid!r}.rotations[{rot_index}].axis must be x, y or z")
                degrees = _number(rot.get("degrees"), f"pose {pid!r}.rotations[{rot_index}].degrees")
                if abs(degrees) > 180.0:
                    raise OutfitProfileError(f"pose {pid!r}.rotations[{rot_index}].degrees exceeds 180")
        if not poses:
            warnings.append("outfitProfile: no poseSamples; pose-dependent penetration is unverified")
    except OutfitProfileError as exc:
        errors.append(str(exc))
    return errors, warnings


def default_outfit_profile(body_component_id: str = "humanoid-body") -> dict[str, Any]:
    """Return a minimal, valid pattern with a base bodice and one arm-lowering pose sample.

    @param body_component_id: component id of the body surface to fit against.
    @returns: a fresh outfitProfile document ready for editing.
    """
    return {
        "schemaVersion": SCHEMA_VERSION,
        "bodyComponentId": body_component_id,
        "solver": SOLVER_NONE,
        "clearance": dict(DEFAULT_CLEARANCE),
        "seamDefaults": dict(DEFAULT_SEAM_DEFAULTS),
        "panels": [
            {
                "id": "bodice", "name": "Bodice", "kind": "bodice",
                "movement": MOVEMENT_FITTED, "layer": 0, "material": "shirt",
                "baseCoverage": True, "standalone": True,
                "seamAllowance": DEFAULT_SEAM_DEFAULTS["allowance"],
                "band": {
                    "region": "torso", "start": 0.05, "end": 0.95, "rows": 6,
                    "ease": 0.024, "radialSegments": 12,
                    "gather": 0.0, "pleats": 0,
                },
            }
        ],
        "seams": [],
        "poseSamples": [
            {
                "id": "arm-lower",
                "rotations": [
                    {"bone": "upper-arm-l", "axis": "z", "degrees": -20.0},
                    {"bone": "upper-arm-r", "axis": "z", "degrees": 20.0},
                ],
            }
        ],
    }
