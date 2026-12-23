#!/usr/bin/env python3
"""Build-time geometry gate for compiled hair.

WHY THIS EXISTS. The original `scalp_exposure.py` measured spec-derived points while the runtime
`applyStandProud` march displaced vertices in the browser. The gate therefore did not measure the
geometry that shipped, and a component could exhaust `maxPush` and stay inside the skull with no
build failing over it. `compile_hair_profile.py` now runs the same march in Python and stores the
cleared vertices in the component's stations; this module reconstructs the exact vertices the
factory emits, verifies per-vertex clearance, and runs `scalp_exposure` on those same vertices.

The geometry reconstruction here mirrors `generate_threejs_factory.py`'s `buildTaperedSweepGeometry`,
`buildLatheGeometry` and `geometry.scale` + `node.position.set` so the gate and the emitted factory
cannot drift apart silently. Pure Python 3.10+ standard library.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Any, Sequence

sys.dont_write_bytecode = True

_FORGE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(_FORGE / "_shared"))
sys.path.insert(0, str(_FORGE / "stage2_spec"))
sys.path.insert(0, str(_FORGE / "stage3_build"))

from scalp_field import ScalpField, field_from_component  # noqa: E402
from scalp_exposure import (  # noqa: E402
    DEFAULT_HARD_MAX,
    largest_exposed_run,
    scalp_exposure,
)
from subdivision import SPHERE_HEIGHT_SEGMENTS, SPHERE_WIDTH_SEGMENTS  # noqa: E402

Point = tuple[float, float, float]

# `applyStandProud` in the factory uses the same 24-step bound and the same 0.002 floor.
MARCH_STEPS = 24
MARCH_MIN_STEP = 0.002
# Geometric tolerance for the first-order signed-distance estimate and station re-fitting.
CLEARANCE_TOLERANCE = 0.0015
# A bare strip wider than this fraction of the azimuth ring is a parting or bald line, not noise.
DEFAULT_MAX_EXPOSED_RUN = 8
# Uncalibrated derived bounds for lock geometry, replaced by a multipart-GLB calibration when one
# is supplied. Taper follows TAPER_RATIO_MAX; the rest follow the head-height parameter contract.
DERIVED_LOCK_LIMITS = {
    "taperRatioMax": 0.55,
    "crossSectionAspectMin": 0.35,
    "crossSectionAspectMax": 2.5,
    "tipRadiusMax": 0.03,
}

GATE_SCHEMA_VERSION = 1


def _num(value: Any, default: float = 0.0) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return default
    return float(value)


def _vec3(value: Any) -> Point:
    if isinstance(value, (list, tuple)) and len(value) == 3:
        return (_num(value[0]), _num(value[1]), _num(value[2]))
    return (0.0, 0.0, 0.0)


def _sub(a: Point, b: Point) -> Point:
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _add(a: Point, b: Point) -> Point:
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def _scale(a: Point, s: float) -> Point:
    return (a[0] * s, a[1] * s, a[2] * s)


def _dot(a: Point, b: Point) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _cross(a: Point, b: Point) -> Point:
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def _unit(a: Point) -> Point:
    length = math.sqrt(_dot(a, a))
    if length < 1e-12:
        return (0.0, 1.0, 0.0)
    return _scale(a, 1.0 / length)


def stand_proud_march(
    point: Point,
    field: ScalpField,
    clearance: float,
    max_push: float,
) -> tuple[Point, bool]:
    """Python port of `applyStandProud`'s per-vertex march in the target's local frame.

    Returns the marched point and whether it reached `clearance`. The spoke is the vertex's own
    radial direction in the target frame, or axial on the axis, matching the factory exactly.
    """
    x, y, z = point
    # The axis of a ring stack with z offsets is (0, zc(y)), not (0, 0). This matches
    # `ringStackZCentre` in the factory's `applyStandProud`.
    dz = z - field.section(y)[2]
    spoke_length = math.hypot(x, dz)
    on_axis = spoke_length < 1e-9
    mid_height = (field.y_min + field.y_max) / 2.0
    sx = 0.0 if on_axis else x / spoke_length
    sz = 0.0 if on_axis else dz / spoke_length
    sy = (1.0 if y >= mid_height else -1.0) if on_axis else 0.0

    travelled = 0.0
    for _ in range(MARCH_STEPS):
        gap = field.distance(x, y, z)
        if gap >= clearance:
            break
        move = min(max(MARCH_MIN_STEP, clearance - gap), max_push - travelled)
        if move <= 0.0:
            break
        x += sx * move
        y += sy * move
        z += sz * move
        travelled += move
    return (x, y, z), field.distance(x, y, z) >= clearance - 1e-9


def tapered_sweep_vertices(
    stations: Sequence[dict[str, Any]],
    radial_segments: int = 10,
) -> list[Point]:
    """The exact ring vertices `buildTaperedSweepGeometry` emits for `stations`."""
    if len(stations) < 2:
        return []
    centres = [_vec3(st.get("position")) for st in stations]
    tangents: list[Point] = []
    for i in range(len(centres)):
        diff = _sub(centres[min(i + 1, len(centres) - 1)], centres[max(i - 1, 0)])
        tangents.append(_unit(diff) if _dot(diff, diff) >= 1e-12 else (0.0, 1.0, 0.0))

    ref: Point = (0.0, 0.0, 1.0)
    if abs(_dot(tangents[0], ref)) > 0.9:
        ref = (1.0, 0.0, 0.0)
    carried = _unit(_sub(ref, _scale(tangents[0], _dot(ref, tangents[0]))))

    normals: list[Point] = []
    binormals: list[Point] = []
    for tangent in tangents:
        candidate = _sub(carried, _scale(tangent, _dot(carried, tangent)))
        if _dot(candidate, candidate) < 1e-12:
            fallback: Point = (1.0, 0.0, 0.0) if abs(tangent[1]) > 0.9 else (0.0, 1.0, 0.0)
            candidate = _sub(fallback, _scale(tangent, _dot(fallback, tangent)))
        n = _unit(candidate)
        normals.append(n)
        binormals.append(_unit(_cross(tangent, n)))
        carried = n

    radial = max(3, int(radial_segments))
    out: list[Point] = []
    for i, st in enumerate(stations):
        rx = _num(st.get("rx"))
        rz = _num(st.get("rz"))
        if rx <= 1e-6 and rz <= 1e-6:
            out.append(centres[i])
            continue
        twist = math.radians(_num(st.get("twist")))
        for j in range(radial + 1):
            theta = (j / radial) * 2.0 * math.pi + twist
            offset = _add(
                _scale(normals[i], math.cos(theta) * rx),
                _scale(binormals[i], math.sin(theta) * rz),
            )
            out.append(_add(centres[i], offset))
    return out


def lathe_vertices(
    profile: dict[str, Any],
    segments: int = 24,
    position: Point = (0.0, 0.0, 0.0),
) -> list[Point]:
    """The exact vertices `buildLatheGeometry` emits, with `node.position` applied."""
    points = profile.get("points", []) if isinstance(profile, dict) else []
    if not isinstance(points, list) or len(points) < 2:
        return []
    seg = max(3, int(segments))
    out: list[Point] = []
    for pair in points:
        if not isinstance(pair, (list, tuple)) or len(pair) < 2:
            continue
        radius = max(0.0001, _num(pair[0]))
        y = _num(pair[1])
        for j in range(seg + 1):
            phi = (j / seg) * 2.0 * math.pi
            out.append((
                radius * math.sin(phi) + position[0],
                y + position[1],
                radius * math.cos(phi) + position[2],
            ))
    return out


def ellipsoid_vertices(component: dict[str, Any]) -> list[Point]:
    """Sample the unit sphere geometry `geometry_for` emits, scaled by the component's dimensions."""
    transform = component.get("transform") if isinstance(component.get("transform"), dict) else {}
    dims = component.get("dimensions") if isinstance(component.get("dimensions"), dict) else {}
    if "scale" in transform and isinstance(transform["scale"], (list, tuple)) and len(transform["scale"]) == 3:
        sx, sy, sz = (_num(v, 1.0) for v in transform["scale"])
    else:
        sx = _num(dims.get("width", dims.get("radius", 0.5) * 2 if "radius" in dims else 1.0), 1.0)
        sy = _num(dims.get("height", dims.get("length", 1.0)), 1.0)
        sz = _num(dims.get("depth", dims.get("radius", 0.5) * 2 if "radius" in dims else 1.0), 1.0)
    position = _vec3(transform.get("position"))
    width = min(SPHERE_WIDTH_SEGMENTS, 24)
    height = min(SPHERE_HEIGHT_SEGMENTS, 16)
    out: list[Point] = []
    for iy in range(height + 1):
        v = iy / height
        phi = v * math.pi
        for ix in range(width + 1):
            u = ix / width
            theta = u * 2.0 * math.pi
            # Three.js SphereGeometry(0.5) convention.
            x = -0.5 * math.cos(theta) * math.sin(phi)
            y = 0.5 * math.cos(phi)
            z = 0.5 * math.sin(theta) * math.sin(phi)
            out.append((x * sx + position[0], y * sy + position[1], z * sz + position[2]))
    return out


def component_vertices(component: dict[str, Any]) -> list[Point]:
    """Exact vertices emitted for one component, in its parent's frame."""
    primitive = str(component.get("primitive") or "")
    descriptor = component.get("geometryDescriptor") if isinstance(component.get("geometryDescriptor"), dict) else {}
    transform = component.get("transform") if isinstance(component.get("transform"), dict) else {}
    position = _vec3(transform.get("position"))
    if primitive == "tapered-sweep":
        sweep = descriptor.get("taperedSweep") if isinstance(descriptor.get("taperedSweep"), dict) else {}
        stations = sweep.get("stations") if isinstance(sweep.get("stations"), list) else []
        return [
            _add(p, position)
            for p in tapered_sweep_vertices(stations, int(sweep.get("radialSegments", 10) or 10))
        ]
    if primitive == "lathe":
        profile = descriptor.get("latheProfile") if isinstance(descriptor.get("latheProfile"), dict) else {}
        return lathe_vertices(profile, int(profile.get("segments", 24) or 24), position)
    if primitive in {"ellipsoid", "sphere"}:
        return ellipsoid_vertices(component)
    return []


def component_scale(component: dict[str, Any]) -> tuple[float, float, float]:
    """`scale_triple` from the generator: the factors baked into geometry.scale."""
    transform = component.get("transform") if isinstance(component.get("transform"), dict) else {}
    if "scale" in transform:
        values = transform["scale"]
        if isinstance(values, (list, tuple)) and len(values) == 3:
            return (_num(values[0], 1.0), _num(values[1], 1.0), _num(values[2], 1.0))
        return (1.0, 1.0, 1.0)
    dims = component.get("dimensions") if isinstance(component.get("dimensions"), dict) else {}
    if isinstance(dims, dict):
        return (
            _num(dims.get("width", 1.0), 1.0),
            _num(dims.get("height", dims.get("length", 1.0)), 1.0),
            _num(dims.get("depth", 1.0), 1.0),
        )
    return (1.0, 1.0, 1.0)


def scaled_scalp_field(component: dict[str, Any]) -> ScalpField:
    """The scalp field in the head component's local frame, matching its scaled geometry.

    Prefers the component's own ring stack. A generated head is an ellipsoid with no ring stack, so
    it falls back to the same 12-slice unit sphere `stand_proud_ring_stack` gives the runtime march,
    scaled by `scale_triple`. Compiler, gate and generated factory then describe one surface.
    """
    sx, sy, sz = component_scale(component)
    descriptor = component.get("geometryDescriptor")
    stack = descriptor.get("ringStack") if isinstance(descriptor, dict) else None
    if isinstance(stack, dict) and isinstance(stack.get("rings"), list) and stack["rings"]:
        field = field_from_component(component)
        return ScalpField([
            (ring[0] * sy, ring[1] * sx, ring[2] * sz, ring[3] * sz)
            for ring in field.rings
        ])
    if component.get("primitive") in {"ellipsoid", "sphere", "capsule"}:
        rings = []
        for index in range(13):
            y = -0.5 + index / 12.0
            radius = max(math.sqrt(max(0.0, 0.25 - y * y)), 1e-4)
            rings.append((y * sy, radius * sx, radius * sz, 0.0))
        return ScalpField(rings)
    raise ValueError(
        f"scalp component {component.get('id')!r} has no ringStack and is not an ellipsoid; "
        "hair roots need a described scalp surface"
    )


def hairline_v_low(profile: dict[str, Any]) -> float:
    """The lowest scalp v that should be covered, from the hairline or the shell's vLow."""
    shell = profile.get("shell") if isinstance(profile.get("shell"), dict) else {}
    if shell.get("vLow") is not None:
        return _num(shell["vLow"], 0.55)
    hairline = profile.get("hairline") if isinstance(profile.get("hairline"), dict) else {}
    points = hairline.get("controlPoints") if isinstance(hairline.get("controlPoints"), list) else []
    values = [
        _num(p.get("v"), 0.55)
        for p in points
        if isinstance(p, dict) and isinstance(p.get("v"), (int, float))
    ]
    return max(values) if values else 0.55


def _calibration_limits(calibration: dict[str, Any] | None) -> tuple[dict[str, Any], bool]:
    if calibration is None:
        return dict(DERIVED_LOCK_LIMITS), False
    limits = dict(DERIVED_LOCK_LIMITS)
    measured = calibration.get("thresholds") if isinstance(calibration.get("thresholds"), dict) else {}
    for key in limits:
        if key in measured:
            limits[key] = measured[key]
    return limits, bool(calibration.get("calibrated") is True)


def hair_geometry_gate(
    spec: dict[str, Any],
    *,
    profile: dict[str, Any] | None = None,
    calibration: dict[str, Any] | None = None,
    clearance_tolerance: float = CLEARANCE_TOLERANCE,
) -> dict[str, Any]:
    """Measure the hair vertices that ship and grade them against hard and soft checks.

    Hard failures are unresolved `standProud` clearance, exposed scalp area above `hard_max`, a bare
    azimuth run, absolute roots, or a missing scalp component. Lock-shape bounds are soft until a
    multipart GLB calibration is supplied, and say so in the report.
    """
    hair_profile = profile if profile is not None else spec.get("hairProfile")
    compiler = hair_profile.get("compiler") if isinstance(hair_profile, dict) and isinstance(hair_profile.get("compiler"), dict) else {}
    scalp_id = str(
        (hair_profile.get("scalpComponentId") if isinstance(hair_profile, dict) else None)
        or compiler.get("scalpComponentId")
        or ""
    )
    components = [
        item for item in spec.get("componentTree", [])
        if isinstance(item, dict)
    ]
    by_id = {str(item.get("id")): item for item in components if item.get("id")}
    scalp = by_id.get(scalp_id)
    if scalp is None:
        return {
            "schemaVersion": GATE_SCHEMA_VERSION,
            "kind": "hair-geometry-build-gate",
            "verdict": "fail",
            "hardFailures": [f"scalp component {scalp_id!r} is missing from componentTree"],
            "softWarnings": [],
            "calibrated": False,
        }

    try:
        field = scaled_scalp_field(scalp)
    except ValueError as exc:
        return {
            "schemaVersion": GATE_SCHEMA_VERSION,
            "kind": "hair-geometry-build-gate",
            "verdict": "fail",
            "hardFailures": [f"scalp component {scalp_id!r} cannot describe a hair surface: {exc}"],
            "softWarnings": [],
            "calibrated": False,
        }
    hair_ids: list[str] = []
    seen_hair_ids: set[str] = set()
    candidates = (
        [str(cid) for cid in compiler.get("componentIds", []) if str(cid) in by_id]
        if compiler.get("componentIds")
        else [str(item["id"]) for item in components if str(item.get("role") or "").lower() == "hair"]
    )
    for cid in candidates:
        if cid not in seen_hair_ids:
            seen_hair_ids.add(cid)
            hair_ids.append(cid)
    hard: list[str] = []
    soft: list[str] = []
    all_points: list[Point] = []
    unresolved_total = 0
    per_component: dict[str, Any] = {}
    limits, calibrated = _calibration_limits(calibration)
    if not calibrated:
        soft.append(
            "lock shape limits are derived from the head-height parameter contract, not measured "
            "on a separated hair mesh; supply a multipart-GLB hairCalibration to calibrate them"
        )

    for cid in hair_ids:
        component = by_id[cid]
        points = component_vertices(component)
        if not points:
            hard.append(f"hair component {cid!r} emits no measurable vertices")
            continue
        all_points.extend(points)
        proud = component.get("standProud") if isinstance(component.get("standProud"), dict) else {}
        clearance = _num(proud.get("clearance"), _num(compiler.get("clearance"), 0.012))
        max_push = _num(proud.get("maxPush"), _num(compiler.get("maxPush"), 0.04))
        unresolved = sum(1 for p in points if field.distance(*p) < clearance - clearance_tolerance)
        unresolved_total += unresolved
        if unresolved:
            hard.append(
                f"hair component {cid!r} has {unresolved}/{len(points)} vertices below "
                f"standProud clearance {clearance} within maxPush {max_push}"
            )
        root = component.get("hairRoot") if isinstance(component.get("hairRoot"), dict) else None
        if root is not None:
            if "position" in root or "xyz" in root or "u" not in root or "v" not in root:
                hard.append(f"hair component {cid!r} carries an absolute root instead of scalp (u, v)")
            else:
                bound = field.sample(_num(root["u"]), _num(root["v"]))
                if field.distance(*bound) > 1e-6:
                    hard.append(f"hair component {cid!r} root is off the scalp surface")
        descriptor = component.get("geometryDescriptor")
        sweep = descriptor.get("taperedSweep") if isinstance(descriptor, dict) else None
        if isinstance(sweep, dict) and isinstance(sweep.get("stations"), list):
            stations = sweep["stations"]
            radii = [
                max(_num(st.get("rx")), _num(st.get("rz")))
                for st in stations if isinstance(st, dict)
            ]
            if radii:
                tip, root_radius = min(radii), max(radii)
                taper_ratio = tip / root_radius if root_radius > 0 else 0.0
                tip_fraction = tip / (field.y_max - field.y_min)
                if calibrated and tip_fraction > _num(limits["tipRadiusMax"], 0.03):
                    hard.append(
                        f"hair component {cid!r} tip radius {round(tip_fraction, 4)} of skull height "
                        f"exceeds the calibrated maximum {limits['tipRadiusMax']}"
                    )
                if calibrated and taper_ratio > _num(limits["taperRatioMax"], 0.55):
                    soft.append(
                        f"hair component {cid!r} taper ratio {round(taper_ratio, 4)} exceeds "
                        f"the calibrated {limits['taperRatioMax']}"
                    )
                if calibrated:
                    aspects = [
                        _num(st.get("rx")) / _num(st.get("rz"))
                        for st in stations
                        if isinstance(st, dict) and _num(st.get("rz")) > 1e-9
                    ]
                    if aspects and (
                        min(aspects) < _num(limits["crossSectionAspectMin"], 0.35)
                        or max(aspects) > _num(limits["crossSectionAspectMax"], 2.5)
                    ):
                        soft.append(
                            f"hair component {cid!r} cross-section aspect "
                            f"{round(min(aspects), 3)}..{round(max(aspects), 3)} is outside the "
                            f"calibrated {limits['crossSectionAspectMin']}.."
                            f"{limits['crossSectionAspectMax']}"
                        )
        per_component[cid] = {
            "vertexCount": len(points),
            "unresolved": unresolved,
            "standProudClearance": clearance,
        }

    v_low = hairline_v_low(hair_profile) if isinstance(hair_profile, dict) else 0.55
    exposure = scalp_exposure(field, all_points, v_range=(v_low, 1.0))
    largest_run = largest_exposed_run(exposure)
    if exposure["verdict"] == "fail":
        hard.append(
            f"scalp exposure {exposure['exposedFraction']} above v={v_low} exceeds hard max "
            f"{exposure['hardMax']}"
        )
    if largest_run > DEFAULT_MAX_EXPOSED_RUN:
        hard.append(f"largest exposed azimuth run {largest_run} exceeds {DEFAULT_MAX_EXPOSED_RUN}")

    return {
        "schemaVersion": GATE_SCHEMA_VERSION,
        "kind": "hair-geometry-build-gate",
        "verdict": "fail" if hard else "pass",
        "hardFailures": hard,
        "softWarnings": soft,
        "calibrated": calibrated,
        "lockLimits": limits,
        "scalpComponentId": scalp_id,
        "hairComponentIds": hair_ids,
        "hairVertexCount": len(all_points),
        "unresolvedStandProud": unresolved_total,
        "exposedFraction": exposure["exposedFraction"],
        "largestExposedRun": largest_run,
        "vRange": [v_low, 1.0],
        "hardMax": DEFAULT_HARD_MAX,
        "hardMaxUncalibrated": True,
        "perComponent": per_component,
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("spec", type=Path, help="compiled sculpt spec JSON")
    parser.add_argument("--profile", type=Path, help="hairProfile JSON overriding the spec's block")
    parser.add_argument("--calibration", type=Path, help="multipart-GLB hairCalibration JSON")
    parser.add_argument("--out", type=Path, help="also write the gate report here")
    args = parser.parse_args(argv)

    spec = json.loads(args.spec.read_text(encoding="utf-8"))
    profile = json.loads(args.profile.read_text(encoding="utf-8")) if args.profile else None
    calibration = json.loads(args.calibration.read_text(encoding="utf-8")) if args.calibration else None
    report = hair_geometry_gate(spec, profile=profile, calibration=calibration)
    text = json.dumps(report, indent=2, ensure_ascii=False)
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(text + "\n", encoding="utf-8")
    print(text)
    return 0 if report["verdict"] == "pass" else 1


if __name__ == "__main__":
    raise SystemExit(main())
