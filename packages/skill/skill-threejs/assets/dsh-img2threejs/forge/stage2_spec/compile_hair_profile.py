#!/usr/bin/env python3
"""Compile a `hairProfile` into a named, readable `componentTree` hair layer.

THE CONTRACT. The profile is the editable parameter layer: region, fringe, flow, length, curl and
strand count live in `hairProfile.groups` (or the legacy `hairProfile.masses`). This compiler owns
topology and emits a finite set of named components with `tapered-sweep` stations and a conforming
scalp shell. Every root is bound to `scalpField.sample(u, v)` on the head component's own ring
stack; no absolute root is ever constructed.

WHY THE MARCH IS HERE. `docs/HAIR_PIPELINE.md` records the last open gap in this subsystem: the
`standProud` clearance march ran in the emitted TypeScript at load time while `scalp_exposure`
measured spec-derived points at build time, so the gate did not measure the geometry that shipped.
This module runs the exact same march in Python, fits the emitted stations to the cleared vertices,
and then runs `hair_geometry_gate` on the reconstructed final vertices. The gate and the geometry
are the same points.

Pure Python 3.10+ standard library.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import sys
from copy import deepcopy
from pathlib import Path
from typing import Any, Sequence

sys.dont_write_bytecode = True

_FORGE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(_FORGE / "_shared"))
sys.path.insert(0, str(_FORGE / "stage2_spec"))
sys.path.insert(0, str(_FORGE / "stage3_build"))
sys.path.insert(0, str(_FORGE / "stage4_review"))

from hair_geometry_gate import (  # noqa: E402
    CLEARANCE_TOLERANCE,
    hair_geometry_gate,
    hairline_v_low,
    scaled_scalp_field,
    stand_proud_march,
    tapered_sweep_vertices,
)
from hair_profile import (  # noqa: E402
    DEFAULT_GROUP,
    DEFAULT_SHELL,
    DEFAULT_STAND_PROUD,
    HEX_COLOR,
    validate_hair_profile,
)
from scalp_field import ScalpField  # noqa: E402

COMPILER_VERSION = 1
DEFAULT_MATERIAL = "hair"
DEFAULT_RADIAL_SEGMENTS = 10
STATION_FRACTIONS = (0.0, 0.33, 0.66, 1.0)


class HairCompileError(ValueError):
    """The profile or the compiled geometry failed a hard contract."""


def _num(value: Any, default: float = 0.0) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return default
    return float(value)


def _vec3(value: Any) -> tuple[float, float, float]:
    if isinstance(value, (list, tuple)) and len(value) == 3:
        return (_num(value[0]), _num(value[1]), _num(value[2]))
    return (0.0, 0.0, 0.0)


def _add(a: tuple[float, float, float], b: tuple[float, float, float]) -> tuple[float, float, float]:
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def _sub(a: tuple[float, float, float], b: tuple[float, float, float]) -> tuple[float, float, float]:
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _scale(a: tuple[float, float, float], s: float) -> tuple[float, float, float]:
    return (a[0] * s, a[1] * s, a[2] * s)


def _dot(a: tuple[float, float, float], b: tuple[float, float, float]) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _cross(a: tuple[float, float, float], b: tuple[float, float, float]) -> tuple[float, float, float]:
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def _unit(a: tuple[float, float, float]) -> tuple[float, float, float]:
    length = math.sqrt(_dot(a, a))
    if length < 1e-12:
        return (0.0, 1.0, 0.0)
    return _scale(a, 1.0 / length)


def _deterministic_jitter(key: str, index: int) -> float:
    """A stable value in [-1, 1] so fanned locks vary without a random seed."""
    digest = hashlib.sha256(f"{key}:{index}".encode("utf-8")).digest()
    return (int.from_bytes(digest[:4], "big") / 0xFFFFFFFF) * 2.0 - 1.0


def _flow_direction(
    field: ScalpField,
    u: float,
    v: float,
    flow_field: dict[str, Any],
    group_flow: dict[str, Any],
) -> tuple[float, float, float]:
    """Tangent direction at a scalp root from the shared flow field plus group overrides.

    The part line pushes hair away from `partLine.u`; gravity pulls along -Y; sweep adds an
    azimuthal component; whorls add a local swirl. Orthogonalising against the surface normal keeps
    the guide curve on the scalp at its root instead of digging into the skull.
    """
    gravity = _num(group_flow.get("gravity", flow_field.get("gravity", 0.6)), 0.6)
    sweep = _num(group_flow.get("sweep", flow_field.get("sweep", 0.0)), 0.0)
    part = group_flow.get("partLine", flow_field.get("partLine"))
    part_u = _num(part.get("u"), 0.5) if isinstance(part, dict) else 0.5

    point = field.sample(u, v)
    normal = field.normal(u, v)
    theta = 2.0 * math.pi * u
    away_from_part = 1.0 if u >= part_u else -1.0
    lateral = (-math.sin(theta), 0.0, math.cos(theta))
    direction = _add(
        _add(_scale(lateral, away_from_part * 0.45 + sweep), (0.0, -(0.35 + 0.65 * gravity), 0.0)),
        _scale(normal, 0.25),
    )

    whorls = flow_field.get("whorls") if isinstance(flow_field.get("whorls"), list) else []
    for whorl in whorls:
        if not isinstance(whorl, dict):
            continue
        wu, wv = _num(whorl.get("u")), _num(whorl.get("v"))
        strength = _num(whorl.get("strength"), 0.0)
        du = ((u - wu + 0.5) % 1.0) - 0.5
        dv = v - wv
        if strength > 0.0 and (du * du + dv * dv) < 0.15:
            direction = _add(direction, _scale((-dv, 0.0, du), strength * 3.0))

    projected = _sub(direction, _scale(normal, _dot(direction, normal)))
    if _dot(projected, projected) < 1e-9:
        projected = _sub((0.0, -1.0, 0.0), _scale(normal, _dot((0.0, -1.0, 0.0), normal)))
    return _unit(projected)


def _frame_for_stations(
    stations: Sequence[dict[str, Any]],
) -> list[tuple[tuple[float, float, float], tuple[float, float, float]]]:
    """The parallel-transport frame used by `buildTaperedSweepGeometry`."""
    centres = [_vec3(st.get("position")) for st in stations]
    tangents: list[tuple[float, float, float]] = []
    for i in range(len(centres)):
        diff = _sub(centres[min(i + 1, len(centres) - 1)], centres[max(i - 1, 0)])
        tangents.append(_unit(diff) if _dot(diff, diff) >= 1e-12 else (0.0, 1.0, 0.0))
    ref: tuple[float, float, float] = (0.0, 0.0, 1.0)
    if abs(_dot(tangents[0], ref)) > 0.9:
        ref = (1.0, 0.0, 0.0)
    carried = _unit(_sub(ref, _scale(tangents[0], _dot(ref, tangents[0]))))
    frames = []
    for tangent in tangents:
        candidate = _sub(carried, _scale(tangent, _dot(carried, tangent)))
        if _dot(candidate, candidate) < 1e-12:
            fallback: tuple[float, float, float] = (
                (1.0, 0.0, 0.0) if abs(tangent[1]) > 0.9 else (0.0, 1.0, 0.0)
            )
            candidate = _sub(fallback, _scale(tangent, _dot(fallback, tangent)))
        n = _unit(candidate)
        frames.append((n, _unit(_cross(tangent, n))))
        carried = n
    return frames


def march_stations_proud(
    stations: list[dict[str, Any]],
    field: ScalpField,
    clearance: float,
    max_push: float,
    radial_segments: int = DEFAULT_RADIAL_SEGMENTS,
    *,
    rounds: int = 6,
) -> list[dict[str, Any]]:
    """Bake `applyStandProud` into the station centres and radii at build time.

    Each round reconstructs the exact ring vertices the factory will emit and measures the clearance
    deficit. The station CENTRE marches outward along its own radial spoke first -- inflating a
    station's radius instead pushes the inner side of the ring through the skull, which is the
    recorded failure this clearance check exists to prevent. A bounded radius increase handles ring
    tilt and skull curvature after the centre is clear. The final vertices are re-measured by
    `hair_geometry_gate`, which fails loudly on anything still sunk.
    """
    out = deepcopy(stations)
    initial_radii = [max(_num(st.get("rx")), _num(st.get("rz"))) for st in stations]
    for _ in range(rounds):
        vertices = tapered_sweep_vertices(out, radial_segments)
        deficits = [clearance - field.distance(*p) for p in vertices]
        if max(deficits, default=0.0) <= CLEARANCE_TOLERANCE:
            break
        cursor = 0
        changed = False
        for index, st in enumerate(out):
            rx = _num(st.get("rx"))
            rz = _num(st.get("rz"))
            if rx <= 1e-6 and rz <= 1e-6:
                point, _ = stand_proud_march(vertices[cursor], field, clearance, max_push)
                if _dot(_sub(point, vertices[cursor]), _sub(point, vertices[cursor])) > 1e-12:
                    st["position"] = [round(v, 6) for v in point]
                    changed = True
                cursor += 1
                continue
            count = radial_segments + 1
            worst = max(deficits[cursor:cursor + count])
            centre = _vec3(st["position"])
            # Push the centre far enough that the whole ring clears, not just the centre: a swept
            # ring is tangent to a convex skull, so its inner side sinks by roughly the ring's own
            # radius even when the centre is already clear. A spine on the skull's axis (the scalp
            # shell) has no radial spoke to march and must grow its radii instead, or it would slide
            # axially up through the crown and leave the lower hairline bare.
            on_axis = math.hypot(centre[0], centre[2] - field.section(centre[1])[2]) < 1e-9
            if not on_axis:
                target = clearance + max(rx, rz) + max(worst, 0.0)
                marched, _ = stand_proud_march(centre, field, target, max_push)
                delta = _sub(marched, centre)
                if _dot(delta, delta) > 1e-12:
                    st["position"] = [round(v, 6) for v in marched]
                    changed = True
            if worst > CLEARANCE_TOLERANCE:
                cap = initial_radii[index] * (1.6 if on_axis else 1.1)
                push = min(worst + 0.0008, 0.01) if on_axis else min(worst * 0.1, 0.002)
                new_rx = min(rx + push, cap) if cap > 0 else rx
                new_rz = min(rz + push, cap) if cap > 0 else rz
                if abs(new_rx - rx) > 1e-6 or abs(new_rz - rz) > 1e-6:
                    st["rx"] = round(max(new_rx, 1e-5), 6)
                    st["rz"] = round(max(new_rz, 1e-5), 6)
                    changed = True
            cursor += count
        if not changed:
            break
    return out


def _guide_stations(
    field: ScalpField,
    root: dict[str, float],
    group: dict[str, Any],
    flow_field: dict[str, Any],
    clearance: float,
    *,
    length_scale: float = 1.0,
    width_scale: float = 1.0,
    jitter: float = 0.0,
) -> list[dict[str, Any]]:
    """Deterministic stations from a scalp (u, v) root along the flow field with curl and taper."""
    u = _num(root.get("u"), 0.5)
    v = _num(root.get("v"), 0.8)
    height = field.y_max - field.y_min
    length = _num(group.get("length"), DEFAULT_GROUP["length"]) * height * length_scale
    width = _num(group.get("width"), DEFAULT_GROUP["width"]) * height * width_scale
    thickness = _num(group.get("thickness"), DEFAULT_GROUP["thickness"]) * height * width_scale
    taper = _num(group.get("taper"), DEFAULT_GROUP["taper"])
    gravity = _num(group.get("flow", {}).get("gravity", flow_field.get("gravity", 0.6)), 0.6)

    curl = group.get("curl") if isinstance(group.get("curl"), dict) else {}
    amplitude = _num(curl.get("amplitude"), 0.0) * height
    frequency = _num(curl.get("frequency"), 0.0)
    twist_degrees = _num(curl.get("twistDegrees"), 0.0)

    anchor = field.sample(u, v)
    normal = field.normal(u, v)
    direction = _flow_direction(field, u, v, flow_field, group.get("flow") if isinstance(group.get("flow"), dict) else {})
    side = _unit(_cross(direction, normal))
    start = _add(anchor, _scale(normal, clearance + 0.002))

    stations: list[dict[str, Any]] = []
    for t in STATION_FRACTIONS:
        travel = length * t
        curl_offset = amplitude * math.sin(2.0 * math.pi * frequency * t + jitter * 0.3) * t
        centre = _add(
            _add(start, _scale(direction, travel)),
            _add(_scale(side, curl_offset), (0.0, -gravity * length * 0.35 * t * t, 0.0)),
        )
        # Taper reaches a true point at the tip; `taper` is the tip/root ratio when non-zero.
        if t >= 1.0 - 1e-9:
            rx = rz = 0.0
        else:
            falloff = (1.0 - t) ** 0.7
            root_ratio = 1.0 - taper * t
            rx = max(0.5 * width * falloff * root_ratio, 1e-5)
            rz = max(0.5 * thickness * falloff * root_ratio, 1e-5)
        stations.append({
            "position": [round(v, 6) for v in centre],
            "rx": round(rx, 6),
            "rz": round(rz, 6),
            "twist": round(twist_degrees * t + jitter * 4.0 * t, 4),
        })
    return stations


def _shell_component(
    profile: dict[str, Any],
    field: ScalpField,
    scalp_id: str,
    clearance: float,
    max_push: float,
    material: str,
) -> dict[str, Any]:
    """A faceted, code-only scalp shell above the hairline, conforming to the skull ring stack.

    Built as a `tapered-sweep` rather than a `lathe` because each ring needs its own z centre and
    independent rx/rz: a lathe is a revolve, so it cannot follow the head's z offsets at all without
    floating clear of the skull in some rows and sinking into it in others -- the measured failure
    that produced the bare crown strip.
    """
    shell = dict(DEFAULT_SHELL)
    if isinstance(profile.get("shell"), dict):
        shell.update(profile["shell"])
    v_low = hairline_v_low(profile)
    segments = int(shell["radialSegments"])
    thickness = _num(shell["thickness"], DEFAULT_SHELL["thickness"])
    offset = clearance + 0.3 * thickness
    height = field.y_max - field.y_min
    rows = 6

    spine: list[dict[str, Any]] = []
    for index in range(rows + 1):
        v = v_low + (1.0 - v_low) * (index / rows)
        y = field.y_min + height * v
        rx, rz, zc = field.section(y)
        spine.append({
            "position": [0.0, round(y, 6), round(zc, 6)],
            "rx": round(rx + offset, 6),
            "rz": round(rz + offset, 6),
        })
    top_zc = field.section(field.y_max)[2]
    cap_x, cap_z = spine[-1]["rx"], spine[-1]["rz"]
    # Close the crown with concentric shrinking rings. They must sit ABOVE y_max + clearance:
    # inside the top ring's radius the field's distance is axial, so a lower dome can grow its
    # radius indefinitely and still never reach clearance. A single apex point would also leave the
    # top disc of the scalp farther than `scalp_exposure`'s lateral reach away.
    cap_base = field.y_max + offset
    for index, scale in enumerate((1.0, 0.66, 0.33, 0.0)):
        spine.append({
            "position": [0.0, round(cap_base + index * 0.001, 6), round(top_zc, 6)],
            "rx": round(cap_x * scale, 6),
            "rz": round(cap_z * scale, 6),
        })
    frames = _frame_for_stations(spine)
    # Ring offsets are n*cos(theta)*rx + b*sin(theta)*rz, so the world X and Z semi-axes are
    # sqrt((rx*nx)^2 + (rz*bx)^2) and sqrt((rx*nz)^2 + (rz*bz)^2). Solve that 2x2 system for rx
    # and rz so the shell matches the skull's own rx and rz at each row.
    for station, (n, b) in zip(spine, frames):
        if station["rx"] <= 1e-6:
            continue
        rx_target, rz_target = station["rx"], station["rz"]
        det = (n[0] * b[2] - b[0] * n[2]) ** 2
        if det < 1e-6:
            station["rx"] = station["rz"] = round(max(rx_target, rz_target), 6)
            continue
        u = (rx_target ** 2 * b[2] ** 2 - b[0] ** 2 * rz_target ** 2) / det
        w = (n[0] ** 2 * rz_target ** 2 - n[2] ** 2 * rx_target ** 2) / det
        if u <= 0.0 or w <= 0.0:
            station["rx"] = station["rz"] = round(max(rx_target, rz_target), 6)
            continue
        station["rx"] = round(math.sqrt(u), 6)
        station["rz"] = round(math.sqrt(w), 6)

    spine = march_stations_proud(spine, field, clearance, max_push, segments)
    return {
        "id": "hair-shell",
        "name": "Hair shell",
        "primitive": "tapered-sweep",
        "material": material,
        "role": "hair",
        "parent": scalp_id,
        "level": "macro",
        "topologyClass": "conforming-shell",
        "topologyRationale": "a faceted code-only scalp layer conforming to the skull ring stack",
        "hairGroup": "shell",
        "standProud": {"againstComponentId": scalp_id, "clearance": clearance, "maxPush": max_push},
        "rootTipGradient": {"rootColor": "#1a1310", "tipColor": "#4a3a2c", "axis": "y"},
        "transform": {"position": [0.0, 0.0, 0.0], "scale": [1.0, 1.0, 1.0]},
        "geometryDescriptor": {
            "taperedSweep": {
                "stations": spine,
                "radialSegments": segments,
                "capEnds": False,
            },
        },
    }


def _group_as_dict(group: dict[str, Any]) -> dict[str, Any]:
    """Normalise a legacy profile mass into the editable group shape."""
    if "roots" in group or "curl" in group or "flow" in group or "fringe" in group:
        return deepcopy(group)
    out = deepcopy(group)
    out.setdefault("strandCount", 1)
    return out


def _roots_for_group(group: dict[str, Any], count: int) -> list[dict[str, float]]:
    roots = group.get("roots")
    if isinstance(roots, list) and roots:
        return [{"u": _num(r.get("u"), 0.5), "v": _num(r.get("v"), 0.8)} for r in roots]
    root = group.get("root") or {}
    u, v = _num(root.get("u"), 0.5), _num(root.get("v"), 0.8)
    if count <= 1:
        return [{"u": u, "v": v}]
    return [
        {"u": (u + (index - (count - 1) / 2.0) * 0.022) % 1.0, "v": v}
        for index in range(count)
    ]


def compile_hair_profile(
    spec: dict[str, Any],
    *,
    profile: dict[str, Any] | None = None,
    calibration: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Return a copy of `spec` with `hairProfile` compiled into named hair components.

    Rejects invalid profiles with `HairCompileError`. The compiled spec carries `hairBuildGate`,
    measured on the exact emitted vertices; a failing verdict is recorded there and the CLI refuses
    to write it. Existing `role: hair` components are replaced so recompilation is idempotent.
    """
    hair_profile = deepcopy(profile if profile is not None else spec.get("hairProfile"))
    if hair_profile is None:
        raise HairCompileError("spec has no hairProfile to compile")
    errors: list[str] = []
    warnings: list[str] = []
    validate_hair_profile(hair_profile, errors, warnings)
    if errors:
        raise HairCompileError("invalid hairProfile: " "; ".join(errors))

    scalp_id = str(hair_profile.get("scalpComponentId") or "")
    components = [
        item for item in spec.get("componentTree", []) if isinstance(item, dict)
    ]
    scalp = next((item for item in components if str(item.get("id")) == scalp_id), None)
    if scalp is None:
        raise HairCompileError(f"scalp component {scalp_id!r} is missing from componentTree")
    try:
        field = scaled_scalp_field(scalp)
    except ValueError as exc:
        raise HairCompileError(f"scalp component {scalp_id!r} cannot describe a hair surface: {exc}") from exc
    height = field.y_max - field.y_min
    if height <= 0.0:
        raise HairCompileError("scalp component has no height")

    global_proud = dict(DEFAULT_STAND_PROUD)
    if isinstance(hair_profile.get("standProud"), dict):
        global_proud.update(hair_profile["standProud"])
    clearance = _num(global_proud["clearance"])
    max_push = _num(global_proud["maxPush"])
    if max_push < clearance:
        raise HairCompileError("hairProfile.standProud.maxPush must be at least clearance")
    material = str(hair_profile.get("materialId") or DEFAULT_MATERIAL)
    flow_field = hair_profile.get("flowField") if isinstance(hair_profile.get("flowField"), dict) else {}
    tier = str(hair_profile.get("representationTier") or "shell")

    groups = hair_profile.get("groups")
    if groups is None and hair_profile.get("masses") is not None:
        groups = [_group_as_dict(m) for m in hair_profile["masses"]]
    groups = groups or []
    unsupported = [
        str(group.get("primitive"))
        for group in groups
        if isinstance(group, dict) and group.get("primitive") not in (None, "tapered-sweep")
    ]
    if unsupported:
        raise HairCompileError(
            "compile_hair_profile only emits 'tapered-sweep' stations; unsupported group "
            f"primitive(s): {', '.join(sorted(set(unsupported)))}"
        )

    compiled = deepcopy(spec)
    previous_compiler = hair_profile.get("compiler") if isinstance(hair_profile.get("compiler"), dict) else {}
    previous_ids = {str(cid) for cid in previous_compiler.get("componentIds", [])}
    compiled["componentTree"] = [
        item for item in components
        if str(item.get("role") or "").lower() != "hair"
        and str(item.get("id")) not in previous_ids
    ]
    materials = compiled.setdefault("materials", [])
    if not isinstance(materials, list):
        materials = []
        compiled["materials"] = materials
    existing_material_ids = {
        str(m.get("id")) for m in materials if isinstance(m, dict)
    }

    shell = _shell_component(hair_profile, field, scalp_id, clearance, max_push, material)
    compiled["componentTree"].append(shell)
    compiled_ids = [str(shell["id"])]

    for group in groups:
        gid = str(group.get("id") or "hair-group")
        region = str(group.get("region") or "crown")
        group_proud = dict(global_proud)
        if isinstance(group.get("standProud"), dict):
            group_proud.update(group["standProud"])
        group_clearance = _num(group_proud["clearance"])
        group_max_push = _num(group_proud["maxPush"])
        explicit_roots = group.get("roots")
        if isinstance(explicit_roots, list) and explicit_roots:
            strand_count = len(explicit_roots)
        else:
            strand_count = max(1, int(group.get("strandCount", 1)))
        roots = _roots_for_group(group, strand_count)
        for index, root in enumerate(roots):
            suffix = f"-{index + 1}" if strand_count > 1 else ""
            component_id = f"hair-{gid}{suffix}"
            jitter = _deterministic_jitter(gid, index)
            length_scale = 1.0 + 0.08 * jitter if strand_count > 1 else 1.0
            width_scale = 1.0 + 0.06 * jitter if strand_count > 1 else 1.0
            stations = _guide_stations(
                field, root, group, flow_field, group_clearance,
                length_scale=length_scale, width_scale=width_scale, jitter=jitter,
            )
            stations = march_stations_proud(
                stations, field, group_clearance, group_max_push, DEFAULT_RADIAL_SEGMENTS
            )
            group_material = material
            color = group.get("color")
            if isinstance(color, str) and HEX_COLOR.match(color):
                group_material = f"hair-{gid}"
                if group_material not in existing_material_ids:
                    materials.append({"id": group_material, "baseColor": color})
                    existing_material_ids.add(group_material)
            component = {
                "id": component_id,
                "name": f"Hair {gid}{suffix}".strip(),
                "primitive": str(group.get("primitive") or "tapered-sweep"),
                "material": group_material,
                "role": "hair",
                "parent": scalp_id,
                "level": "meso",
                "topologyClass": "assembled-solid",
                "topologyRationale": "a tapered hair mass bound to a scalp (u, v) root and cleared at build time",
                "hairGroup": gid,
                "hairRegion": region,
                "hairRoot": {"u": round(root["u"], 6), "v": round(root["v"], 6)},
                "standProud": {
                    "againstComponentId": scalp_id,
                    "clearance": group_clearance,
                    "maxPush": group_max_push,
                },
                "rootTipGradient": {"rootColor": "#1a1310", "tipColor": "#4a3a2c", "axis": "y"},
                "transform": {"position": [0.0, 0.0, 0.0], "scale": [1.0, 1.0, 1.0]},
                "geometryDescriptor": {
                    "taperedSweep": {
                        "stations": stations,
                        "radialSegments": DEFAULT_RADIAL_SEGMENTS,
                        "capEnds": False,
                    },
                },
            }
            if group.get("fringe") is not None:
                component["hairFringe"] = deepcopy(group["fringe"])
            compiled["componentTree"].append(component)
            compiled_ids.append(component_id)

    hair_profile["compiler"] = {
        "compiled": True,
        "compilerVersion": COMPILER_VERSION,
        "scalpComponentId": scalp_id,
        "componentIds": compiled_ids,
        "clearance": clearance,
        "maxPush": max_push,
        "calibrated": bool(calibration and calibration.get("calibrated") is True),
    }
    compiled["hairProfile"] = hair_profile
    gate = hair_geometry_gate(compiled, profile=hair_profile, calibration=calibration)
    hair_profile["compiler"]["gateVerdict"] = gate["verdict"]
    compiled["hairBuildGate"] = gate
    return compiled


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("spec", type=Path, help="sculpt spec JSON to compile")
    parser.add_argument("--profile", type=Path, help="hairProfile JSON overriding the spec's block")
    parser.add_argument("--calibration", type=Path, help="multipart-GLB hairCalibration JSON")
    parser.add_argument("--in-place", action="store_true", help="write back to the input spec")
    parser.add_argument("--out", type=Path, help="write the compiled spec here")
    parser.add_argument("--gate-report", type=Path, help="write the build-time gate report here")
    parser.add_argument("--allow-failed-gate", action="store_true",
                        help="write the spec even if the build-time geometry gate failed")
    args = parser.parse_args(argv)

    spec = json.loads(args.spec.read_text(encoding="utf-8"))
    profile = json.loads(args.profile.read_text(encoding="utf-8")) if args.profile else None
    calibration = json.loads(args.calibration.read_text(encoding="utf-8")) if args.calibration else None
    try:
        compiled = compile_hair_profile(spec, profile=profile, calibration=calibration)
    except HairCompileError as exc:
        print(f"hair compile: {exc}", file=sys.stderr)
        return 1

    gate = compiled["hairBuildGate"]
    if args.gate_report:
        args.gate_report.parent.mkdir(parents=True, exist_ok=True)
        args.gate_report.write_text(json.dumps(gate, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    if gate["verdict"] != "pass":
        print("hair geometry gate FAILED:", file=sys.stderr)
        for failure in gate["hardFailures"]:
            print(f"- {failure}", file=sys.stderr)
        if not args.allow_failed_gate:
            return 1
    output = args.spec if args.in_place else (args.out or args.spec)
    if args.in_place or args.out:
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(json.dumps(compiled, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps({
        "compiled": True,
        "componentIds": compiled["hairProfile"]["compiler"]["componentIds"],
        "gateVerdict": gate["verdict"],
        "exposedFraction": gate["exposedFraction"],
        "unresolvedStandProud": gate["unresolvedStandProud"],
        "warnings": gate["softWarnings"],
    }, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
