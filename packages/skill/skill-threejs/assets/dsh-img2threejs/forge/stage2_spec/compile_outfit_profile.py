#!/usr/bin/env python3
"""Compile an `outfitProfile` into named `componentTree` panels with a build-time gate.

Panels are derived from the body's own surface: a `band` samples the body's envelope on a named
region axis (torso, arm-l/r, leg-l/r) plus ease, gather and pleats; explicit `stations` are also
accepted. Every emitted vertex is then marched outward along its radial spoke until the signed
distance to the body reaches `clearance.minGap`, capped by `clearance.maxPush`, and the stations
are refitted to the cleared vertices. `outfit_check_chain` measures those exact stations so the
gate and the factory cannot drift apart.

Phase 1 emits code-only `tapered-sweep` panels; no cloth solver is bundled. Pure Python stdlib.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from copy import deepcopy
from pathlib import Path
from typing import Any, Mapping, Sequence

sys.dont_write_bytecode = True

_FORGE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(_FORGE / "_shared"))
sys.path.insert(0, str(_FORGE / "stage2_spec"))
sys.path.insert(0, str(_FORGE / "stage4_review"))

from body_surface import BodySurface, BodySurfaceError, Point, body_surface_from_spec  # noqa: E402
from outfit_check_chain import outfit_check_chain, sweep_frames, tapered_sweep_mesh  # noqa: E402
from outfit_profile import (  # noqa: E402
    DEFAULT_BAND,
    DEFAULT_CLEARANCE,
    DEFAULT_SEAM_DEFAULTS,
    MOVEMENT_FITTED,
    MOVEMENT_RIGID,
    OutfitProfileError,
    SCHEMA_VERSION,
    validate_outfit_profile,
)

COMPILER_VERSION = 1
MARCH_STEPS = 24
MARCH_MIN_STEP = 0.001
DEFAULT_MATERIAL_COLOR = "#2f3038"
Station = dict[str, Any]


class OutfitCompileError(ValueError):
    """The profile or the compiled geometry failed a hard contract."""


def _num(value: Any, default: float = 0.0) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return default
    number = float(value)
    return number if math.isfinite(number) else default


def _add(a: Point, b: Point) -> Point:
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def _sub(a: Point, b: Point) -> Point:
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _scale(a: Point, s: float) -> Point:
    return (a[0] * s, a[1] * s, a[2] * s)


def _dot(a: Point, b: Point) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _vec3(value: Any) -> Point:
    if isinstance(value, (list, tuple)) and len(value) == 3:
        return (_num(value[0]), _num(value[1]), _num(value[2]))
    return (0.0, 0.0, 0.0)


def _hex_to_rgba(value: str) -> str:
    h = value.lstrip("#")
    if len(h) != 6:
        return "rgba(47, 48, 56, 1.0)"
    try:
        r, g, b = (int(h[i:i + 2], 16) for i in (0, 2, 4))
    except ValueError:
        return "rgba(47, 48, 56, 1.0)"
    return f"rgba({r}, {g}, {b}, 1.0)"


def _region_profile(body: BodySurface, region: str) -> tuple[Point, Point, Point, float, list[tuple[float, float, float, float, float]]]:
    """Cross-section envelope clusters along a region's axis.

    The code-generated body has ring clusters at discrete stations along a limb, so an arbitrary
    band station interpolates between the two neighbouring clusters rather than looking for
    vertices at an exact height. Each cluster is `(t, u_mid, u_half, w_mid, w_half)` in one fixed
    frame `(origin, direction, normal, binormal)`.
    """
    origin, direction, length = body.region_axis(region)
    _, normals, binormals = sweep_frames((origin, _add(origin, direction)))
    n, b = normals[0], binormals[0]
    clusters: dict[float, list[Point]] = {}
    for index in body.region_vertices(region):
        v = body.vertices[index]
        delta = _sub(v, origin)
        t = round(_dot(delta, direction) / length, 1)
        clusters.setdefault(t, []).append((_dot(delta, n), _dot(delta, b), 0.0))
    if len(clusters) < 2:
        raise OutfitCompileError(f"body region {region!r} has too few cross-section rings to fit")
    profile = []
    for t in sorted(clusters):
        samples = clusters[t]
        us = [s[0] for s in samples]
        ws = [s[1] for s in samples]
        profile.append((
            t, (min(us) + max(us)) / 2.0, max((max(us) - min(us)) / 2.0, 1e-4),
            (min(ws) + max(ws)) / 2.0, max((max(ws) - min(ws)) / 2.0, 1e-4),
        ))
    return origin, direction, n, length, profile


def _sample_profile(
    profile: Sequence[tuple[float, float, float, float, float]], t: float
) -> tuple[float, float, float, float]:
    """Linearly interpolate (or extrapolate at the ends) the cross-section envelope at `t`."""
    if t <= profile[0][0]:
        return profile[0][1:]
    if t >= profile[-1][0]:
        return profile[-1][1:]
    for lo, hi in zip(profile, profile[1:]):
        if lo[0] <= t <= hi[0]:
            span = hi[0] - lo[0]
            f = (t - lo[0]) / span if span > 1e-9 else 0.0
            return tuple(lo[k] + (hi[k] - lo[k]) * f for k in range(1, 5))  # type: ignore[return-value]
    return profile[-1][1:]


def _stations_from_band(body: BodySurface, band: Mapping[str, Any], panel: Mapping[str, Any]) -> list[Station]:
    """Sample the body's envelope along a named region axis plus ease/gather/pleats."""
    cfg = dict(DEFAULT_BAND)
    cfg.update(band)
    region = str(cfg["region"])
    origin, direction, n, length, profile = _region_profile(body, region)
    _, _, binormals = sweep_frames((origin, _add(origin, direction)))
    b = binormals[0]
    rows = int(cfg["rows"])
    ease = _num(cfg["ease"])
    gather = max(_num(cfg.get("gather")), _num(panel.get("gather")))
    pleats = max(int(cfg.get("pleats", 0)), int(panel.get("pleats", 0)))
    start, end = _num(cfg["start"]), _num(cfg["end"])
    stations: list[Station] = []
    for i in range(rows):
        t = start + (end - start) * (i / (rows - 1))
        u_mid, u_half, w_mid, w_half = _sample_profile(profile, t)
        ripple = 1.0 + gather * (0.5 + 0.5 * math.cos(2.0 * math.pi * pleats * i / max(rows - 1, 1)))
        radial_ease = ease * ripple
        pos = _add(
            _add(origin, _scale(direction, t * length)),
            _add(_scale(n, u_mid), _scale(b, w_mid)),
        )
        stations.append({
            "position": [round(v, 6) for v in pos],
            "rx": round(max(u_half + radial_ease, 1e-4), 6),
            "rz": round(max(w_half + radial_ease, 1e-4), 6),
        })
    return stations


def _stations_explicit(panel: Mapping[str, Any]) -> list[Station]:
    stations: list[Station] = []
    for st in panel["stations"]:
        entry: Station = {
            "position": [round(float(v), 6) for v in st["position"]],
            "rx": round(float(st["rx"]), 6),
            "rz": round(float(st["rz"]), 6),
        }
        if "zc" in st:
            entry["zc"] = round(float(st["zc"]), 6)
        if "twist" in st:
            entry["twist"] = round(float(st["twist"]), 6)
        stations.append(entry)
    return stations


def _body_gradient(body: BodySurface, p: Point, fallback: Point) -> Point:
    """Outward direction of steepest signed-distance increase at `p`."""
    h = 0.003
    g = tuple(
        body.signed_distance(tuple(p[k] + (h if k == axis else 0.0) for k in range(3)))
        - body.signed_distance(tuple(p[k] - (h if k == axis else 0.0) for k in range(3)))
        for axis in range(3)
    )
    norm = math.sqrt(sum(v * v for v in g))
    if norm < 1e-9:
        return fallback
    return tuple(v / norm for v in g)  # type: ignore[return-value]


def march_panel_stations(
    stations: Sequence[Station],
    radial_segments: int,
    body: BodySurface,
    clearance: float,
    max_push: float,
) -> tuple[list[Station], bool]:
    """March every emitted vertex outward to `clearance`, then expand the station rings.

    Each ring expands by the largest radial displacement any of its vertices needed, so the
    refit never pulls a cleared vertex back inside an axis-aligned bounding box dominated by
    other angles. The check is made on the exact refitted stations before declaring success.
    """
    current = [dict(st) for st in stations]
    for _ in range(5):
        component = {
            "id": "march-probe",
            "geometryDescriptor": {
                "taperedSweep": {
                    "stations": current, "radialSegments": radial_segments, "capEnds": False,
                }
            },
            "transform": {"position": [0, 0, 0], "scale": [1, 1, 1]},
        }
        mesh = tapered_sweep_mesh(component)
        if all(body.signed_distance(p) >= clearance - 1e-6 for p in mesh["vertices"]):
            return current, True
        centres = [_vec3(st["position"]) for st in current]
        _, normals, binormals = sweep_frames(centres)
        ring_radial = mesh["radialSegments"]
        max_delta = [0.0] * len(current)
        for station_index in range(len(current)):
            start = mesh["ringStart"][station_index]
            if mesh["ringLength"][station_index] <= 1:
                return current, False
            n, b = normals[station_index], binormals[station_index]
            for j in range(ring_radial):
                p0 = mesh["vertices"][start + j]
                u = _dot(_sub(p0, centres[station_index]), n)
                w = _dot(_sub(p0, centres[station_index]), b)
                radius = math.hypot(u, w)
                if radius < 1e-9:
                    return current, False
                spoke = _add(_scale(n, u / radius), _scale(b, w / radius))
                p = p0
                travelled = 0.0
                direction = spoke
                for step in range(MARCH_STEPS):
                    d = body.signed_distance(p)
                    if d >= clearance:
                        break
                    move = min(max(MARCH_MIN_STEP, clearance - d), max_push - travelled)
                    if move <= 0.0:
                        break
                    p = _add(p, _scale(direction, move))
                    travelled += move
                    if step == 0 or (step % 8 == 7 and body.signed_distance(p) < clearance - 1e-6):
                        direction = _body_gradient(body, p, spoke)
                max_delta[station_index] = max(max_delta[station_index], _dot(_sub(p, p0), spoke))
        refitted: list[Station] = []
        for station_index, delta in enumerate(max_delta):
            entry = dict(current[station_index])
            entry["rx"] = round(max(float(entry["rx"]) + delta, 1e-4), 6)
            entry["rz"] = round(max(float(entry["rz"]) + delta, 1e-4), 6)
            refitted.append(entry)
        current = refitted
    return current, False


def _skin_binding(body: BodySurface, mesh: Mapping[str, Any], rigid: bool) -> dict[str, list[int] | list[float]] | None:
    """Per-vertex skin attributes inherited from the body, matching the pose check."""
    vertices = mesh["vertices"]
    if not vertices:
        return None
    if rigid:
        centroid: Point = tuple(
            sum(p[axis] for p in vertices) / len(vertices) for axis in range(3)  # type: ignore[assignment]
        )
        bone = body.dominant_bone(centroid)
        if bone is None:
            return None
        return {
            "skinIndices": [bone, 0, 0, 0] * len(vertices),
            "skinWeights": [1.0, 0.0, 0.0, 0.0] * len(vertices),
        }
    indices: list[int] = []
    weights: list[float] = []
    has_weights = False
    for p in vertices:
        bone_ids, values = body.weights_for_point(p)
        pairs = [(int(i), float(w)) for i, w in zip(bone_ids, values) if float(w) > 0.0][:4]
        total = sum(w for _, w in pairs)
        if total <= 0.0:
            indices.extend([0, 0, 0, 0])
            weights.extend([0.0, 0.0, 0.0, 0.0])
            continue
        has_weights = True
        for slot in range(4):
            if slot < len(pairs):
                indices.append(pairs[slot][0])
                weights.append(pairs[slot][1] / total)
            else:
                indices.append(0)
                weights.append(0.0)
    return {"skinIndices": indices, "skinWeights": weights} if has_weights else None


def _panel_component(
    panel: Mapping[str, Any],
    cid: str,
    stations: Sequence[Station],
    radial: int,
    clearance: Mapping[str, Any],
    body_id: str,
    material_color: str,
) -> dict[str, Any]:
    """Build a schema-complete componentTree entry for one compiled outfit panel."""
    movement = str(panel.get("movement") or MOVEMENT_FITTED)
    fitted = movement == MOVEMENT_FITTED
    base = _hex_to_rgba(material_color)
    return {
        "id": cid,
        "name": str(panel.get("name") or panel["id"]),
        "level": "meso",
        "role": "outfit" if fitted else "panel",
        "importance": 0.8,
        "confidence": 0.9,
        "primitive": "tapered-sweep",
        "topologyClass": "conforming-shell" if fitted else "assembled-solid",
        "topologyRationale": (
            "code-generated garment panel fitted to the body envelope and cleared at build time"
            if fitted else
            "code-generated rigid accessory bound to one joint, cleared at build time"
        ),
        "parent": body_id,
        "attachment": None,
        "dimensions": {"width": 1.0, "height": 1.0, "depth": 1.0, "units": "relative", "confidence": 0.8},
        "transform": {"position": [0.0, 0.0, 0.0], "rotation": [0.0, 0.0, 0.0], "scale": [1.0, 1.0, 1.0]},
        "actionProfile": {
            "animationRole": "skinned" if fitted else "rigid",
            "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.7},
            "transformChannels": {
                "translate": True, "rotate": True, "scale": True,
                "bend": False, "twist": False, "detach": False,
                "visibility": True, "materialState": False,
            },
            "sockets": [],
            "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1],
                         "isTrigger": False, "notes": "box proxy"},
            "constraints": [],
            "destruction": {
                "breakable": False, "fractureGroup": cid, "seamRefs": [],
                "detachableFragments": [], "breakImpulse": 0.0,
                "debrisMaterial": str(panel.get("material") or "shirt"),
            },
        },
        "material": str(panel.get("material") or "shirt"),
        "side": "DoubleSide",
        "garment": {"boundaries": [{"id": "top", "closed": False}, {"id": "bottom", "closed": False}]},
        "materialLayers": [str(panel.get("material") or "shirt")],
        "deformations": [],
        "joints": [],
        "seams": [],
        "localFeatures": [],
        "surfaceDetail": {
            "macroRoughness": 0.0, "microRoughness": 0.0, "bumpAmplitude": 0.0,
            "normalPattern": "", "displacementPattern": "", "occlusionPattern": "",
            "edgeWearPattern": "", "notes": "",
        },
        "colorMaterialRecipe": {
            "dominantAlbedo": base,
            "secondaryAlbedo": base,
            "materialClass": "fabric",
            "materialClassConfidence": 0.6,
            "evidenceRefs": [],
        },
        "outfitPanel": str(panel["id"]),
        "outfitLayer": int(_num(panel.get("layer"), 0)),
        "outfitMovement": movement,
        "outfitSeamAllowance": _num(panel.get("seamAllowance", DEFAULT_SEAM_DEFAULTS["allowance"])),
        "outfitEase": _num((panel.get("band") or {}).get("ease", DEFAULT_BAND["ease"])),
        "outfitGather": _num(panel.get("gather", (panel.get("band") or {}).get("gather", 0.0))),
        "outfitPleats": int(_num(panel.get("pleats", (panel.get("band") or {}).get("pleats", 0)))),
        "outfitBaseCoverage": bool(panel.get("baseCoverage", False)),
        "outfitClearance": {
            "minGap": clearance["minGap"], "maxGap": clearance["maxGap"],
            "maxPush": clearance["maxPush"],
        },
        "geometryDescriptor": {
            "topologyIntent": "code-generated outfit panel",
            "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1},
            "deformationStack": [],
            "uvStrategy": "generated procedural coordinates",
            "normalStrategy": "smooth vertex normals",
            "taperedSweep": {
                "stations": [dict(st) for st in stations],
                "radialSegments": radial,
                "capEnds": False,
            },
        },
    }


def compile_outfit_profile(
    spec: Mapping[str, Any],
    *,
    profile: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """Return a copy of `spec` with `outfitProfile` compiled into named panels and a build gate.

    @param spec: sculpt spec carrying a body surface and (optionally) an `outfitProfile`.
    @param profile: optional profile override.
    @returns: compiled spec with `outfitBuildGate`; the caller refuses to write it on a failed gate.
    """
    outfit = deepcopy(profile if profile is not None else spec.get("outfitProfile"))
    if outfit is None:
        raise OutfitCompileError("spec has no outfitProfile to compile")
    errors, warnings = validate_outfit_profile(outfit)
    if errors:
        raise OutfitCompileError("invalid outfitProfile: " + "; ".join(errors))
    body_id = str(outfit.get("bodyComponentId"))
    try:
        body = body_surface_from_spec(spec, body_id)
    except BodySurfaceError as exc:
        raise OutfitCompileError(f"body component {body_id!r} is not measurable: {exc}") from exc
    clearance = dict(DEFAULT_CLEARANCE)
    if isinstance(outfit.get("clearance"), dict):
        clearance.update(outfit["clearance"])
    compiled = deepcopy(dict(spec))
    previous_compiler = outfit.get("compiler") if isinstance(outfit.get("compiler"), dict) else {}
    previous_ids = {str(cid) for cid in previous_compiler.get("componentIds", [])}
    previous_panels = {str(pid) for pid in previous_compiler.get("panelIds", [])}
    compiled["componentTree"] = [
        item for item in compiled.get("componentTree", [])
        if isinstance(item, dict)
        and str(item.get("id")) not in previous_ids
        and str(item.get("outfitPanel")) not in previous_panels
    ]
    materials = compiled.setdefault("materials", [])
    if not isinstance(materials, list):
        materials = []
        compiled["materials"] = materials
    material_colors = {
        str(m.get("id")): str(m.get("baseColor") or DEFAULT_MATERIAL_COLOR)
        for m in materials if isinstance(m, dict)
    }
    compiled_ids: list[str] = []
    compiled_panels: list[str] = []
    for panel in outfit.get("panels", []):
        pid = str(panel["id"])
        cid = f"outfit-{pid}"
        band = panel.get("band")
        radial = int((band or {}).get("radialSegments", 12))
        if band is not None:
            stations = _stations_from_band(body, band, panel)
        else:
            stations = _stations_explicit(panel)
            radial = int(_num(panel.get("radialSegments", 12)))
        target_gap = float(clearance["minGap"])
        max_push = float(clearance["maxPush"])
        stations, reached = march_panel_stations(stations, radial, body, target_gap, max_push)
        if not reached:
            raise OutfitCompileError(
                f"panel {pid!r} could not clear the body by {target_gap:.4f} within maxPush {max_push:.4f}"
            )
        mat_id = str(panel.get("material") or "shirt")
        if mat_id not in material_colors:
            materials.append({"id": mat_id, "baseColor": DEFAULT_MATERIAL_COLOR,
                              "roughness": {"base": 0.85, "variation": 0.08}})
            material_colors[mat_id] = DEFAULT_MATERIAL_COLOR
        component = _panel_component(
            panel, cid, stations, radial, clearance, body_id, material_colors[mat_id]
        )
        rigid = str(panel.get("movement") or MOVEMENT_FITTED) == MOVEMENT_RIGID
        binding = _skin_binding(body, tapered_sweep_mesh(component), rigid)
        if binding is not None:
            component["geometryDescriptor"]["skinBinding"] = binding
        component["outfitPanel"] = pid
        compiled["componentTree"].append(component)
        compiled_ids.append(cid)
        compiled_panels.append(pid)
        panel["outfitComponentId"] = cid
        compiled["doubleSided"] = True

    outfit["compiler"] = {
        "compiled": True,
        "compilerVersion": COMPILER_VERSION,
        "schemaVersion": SCHEMA_VERSION,
        "bodyComponentId": body_id,
        "componentIds": compiled_ids,
        "panelIds": compiled_panels,
        "clearance": clearance["minGap"],
        "maxPush": clearance["maxPush"],
    }
    compiled["outfitProfile"] = outfit
    gate = outfit_check_chain(compiled, profile=outfit, body=body)
    outfit["compiler"]["gateVerdict"] = gate["verdict"]
    compiled["outfitBuildGate"] = gate
    return compiled


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("spec", type=Path, help="sculpt spec JSON to compile")
    parser.add_argument("--profile", type=Path, help="outfitProfile JSON overriding the spec's block")
    parser.add_argument("--in-place", action="store_true", help="write back to the input spec")
    parser.add_argument("--out", type=Path, help="write the compiled spec here")
    parser.add_argument("--gate-report", type=Path, help="write the build-time gate report here")
    parser.add_argument("--allow-failed-gate", action="store_true",
                        help="write the spec even if the build-time check chain failed")
    args = parser.parse_args(argv)
    try:
        spec = json.loads(args.spec.read_text(encoding="utf-8"))
        profile = json.loads(args.profile.read_text(encoding="utf-8")) if args.profile else None
        compiled = compile_outfit_profile(spec, profile=profile)
    except (OSError, json.JSONDecodeError, OutfitCompileError, BodySurfaceError) as exc:
        print(f"outfit compile: {exc}", file=sys.stderr)
        return 2
    gate = compiled["outfitBuildGate"]
    if args.gate_report:
        args.gate_report.parent.mkdir(parents=True, exist_ok=True)
        args.gate_report.write_text(json.dumps(gate, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    if gate["verdict"] != "pass":
        print("outfit check chain FAILED:", file=sys.stderr)
        for failure in gate["hardFailures"]:
            print(f"- {failure}", file=sys.stderr)
        if not args.allow_failed_gate:
            return 1
    if args.in_place or args.out:
        output = args.spec if args.in_place else args.out
        assert output is not None
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(json.dumps(compiled, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps({
        "compiled": True,
        "componentIds": compiled["outfitProfile"]["compiler"]["componentIds"],
        "gateVerdict": gate["verdict"],
        "hardFailures": len(gate["hardFailures"]),
        "softWarnings": gate["softWarnings"],
    }, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
