#!/usr/bin/env python3
"""Build-time outfit check chain: pattern, seam, gap, penetration and pose.

Every measurement is taken on the exact vertices the factory emits from the compiled
`tapered-sweep` stations. The body surface is the spec's own parametric mesh (or ring-stack loft),
and pose samples apply the rig's bone rotations to both body and garment vertices with linear-blend
skinning. No cloth solver is involved: this phase is pure code geometry checking.

Exit codes: 0 clean, 1 gate failure, 2 input error.
Pure Python 3.10+ standard library.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Any, Mapping, Sequence

sys.dont_write_bytecode = True

_FORGE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(_FORGE / "_shared"))
sys.path.insert(0, str(_FORGE / "stage2_spec"))
sys.path.insert(0, str(_FORGE / "stage4_review"))

from body_surface import BodySurface, BodySurfaceError, Point, body_surface_from_spec  # noqa: E402
from outfit_profile import (  # noqa: E402
    DEFAULT_CLEARANCE,
    DEFAULT_SEAM_DEFAULTS,
    MOVEMENT_RIGID,
    SOLVER_NONE,
)
from self_intersection import analyze_meshes  # noqa: E402

GATE_SCHEMA_VERSION = 1
DEFAULT_RADIAL_SEGMENTS = 12


def _num(value: Any, default: float = 0.0) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return default
    number = float(value)
    return number if math.isfinite(number) else default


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
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _unit(a: Point) -> Point:
    length = math.sqrt(_dot(a, a))
    if length < 1e-12:
        return (0.0, 1.0, 0.0)
    return _scale(a, 1.0 / length)


def _distance(a: Point, b: Point) -> float:
    return math.sqrt(_dot(_sub(a, b), _sub(a, b)))


def sweep_frames(centres: Sequence[Point]) -> tuple[list[Point], list[Point], list[Point]]:
    """The parallel-transport frames `buildTaperedSweepGeometry` uses."""
    tangents = [
        _unit(_sub(centres[min(i + 1, len(centres) - 1)], centres[max(i - 1, 0)]))
        for i in range(len(centres))
    ]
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
    return tangents, normals, binormals


def tapered_sweep_mesh(component: Mapping[str, Any]) -> dict[str, Any]:
    """Reconstruct the exact vertices and triangles `buildTaperedSweepGeometry` emits.

    @param component: a compiled `tapered-sweep` component with stations in `geometryDescriptor`.
    @returns: `{id, vertices, indices, ringStart, ringLength, stations}` in world coordinates.
    """
    descriptor = component.get("geometryDescriptor") or {}
    sweep = descriptor.get("taperedSweep") if isinstance(descriptor, dict) else None
    stations = sweep.get("stations", []) if isinstance(sweep, dict) else []
    radial = max(3, int(_num(sweep.get("radialSegments"), DEFAULT_RADIAL_SEGMENTS))) if isinstance(sweep, dict) else DEFAULT_RADIAL_SEGMENTS
    cap_ends = bool(sweep.get("capEnds", True)) if isinstance(sweep, dict) else True
    transform = component.get("transform") if isinstance(component.get("transform"), dict) else {}
    position = _vec3(transform.get("position"))
    scale_raw = transform.get("scale")
    scale = _vec3(scale_raw) if isinstance(scale_raw, (list, tuple)) and len(scale_raw) == 3 else (1.0, 1.0, 1.0)
    centres = [_add(_vec3(st.get("position")), position) for st in stations]
    _, normals, binormals = sweep_frames(centres)
    vertices: list[Point] = []
    ring_start: list[int] = []
    ring_length: list[int] = []
    is_point: list[bool] = []
    for i, st in enumerate(stations):
        rx, rz = _num(st.get("rx")), _num(st.get("rz"))
        ring_start.append(len(vertices))
        if rx <= 1e-6 and rz <= 1e-6:
            is_point.append(True)
            ring_length.append(1)
            vertices.append(centres[i])
            continue
        is_point.append(False)
        ring_length.append(radial + 1)
        twist = math.radians(_num(st.get("twist")))
        for j in range(radial + 1):
            theta = (j / radial) * 2.0 * math.pi + twist
            offset = _add(_scale(normals[i], math.cos(theta) * rx), _scale(binormals[i], math.sin(theta) * rz))
            p = _add(centres[i], offset)
            vertices.append((p[0] * scale[0], p[1] * scale[1], p[2] * scale[2]))
    indices: list[list[int]] = []
    for i in range(len(stations) - 1):
        a0, b0 = ring_start[i], ring_start[i + 1]
        if is_point[i] and is_point[i + 1]:
            continue
        for j in range(radial):
            if is_point[i]:
                indices.append([a0, b0 + j + 1, b0 + j])
            elif is_point[i + 1]:
                indices.append([a0 + j, a0 + j + 1, b0])
            else:
                indices.append([a0 + j, a0 + j + 1, b0 + j])
                indices.append([a0 + j + 1, b0 + j + 1, b0 + j])
    if cap_ends:
        for end in (0, len(stations) - 1):
            if is_point[end]:
                continue
            centre = len(vertices)
            vertices.append((centres[end][0] * scale[0], centres[end][1] * scale[1], centres[end][2] * scale[2]))
            base = ring_start[end]
            for j in range(radial):
                if end == 0:
                    indices.append([centre, base + j + 1, base + j])
                else:
                    indices.append([centre, base + j, base + j + 1])
    return {
        "id": str(component.get("id") or "panel"),
        "name": str(component.get("id") or "panel"),
        "vertices": vertices,
        "indices": indices,
        "ringStart": ring_start,
        "ringLength": ring_length,
        "radialSegments": radial,
        "stations": stations,
    }


def ring_vertices(mesh: Mapping[str, Any], station: int) -> list[Point]:
    """The unique ring vertices at `station` (dropping the duplicated UV seam column)."""
    count = mesh["ringLength"][station]
    start = mesh["ringStart"][station]
    if count <= 1:
        return [mesh["vertices"][start]]
    radial = mesh["radialSegments"]
    return [mesh["vertices"][start + j] for j in range(radial)]


def _edge_station(edge: Any) -> int:
    """Read a seam edge's station index, rejecting non-object edges as a structured failure."""
    if not isinstance(edge, dict):
        return -1
    station = edge.get("station", -1)
    if isinstance(station, bool) or not isinstance(station, int):
        return -1
    return station


def _gate_clearance(outfit: Mapping[str, Any]) -> dict[str, float]:
    """Validate the clearance bounds the gate measures, so bad profiles fail loudly."""
    merged = dict(DEFAULT_CLEARANCE)
    given = outfit.get("clearance")
    if given is not None and not isinstance(given, dict):
        raise BodySurfaceError("outfitProfile.clearance must be an object")
    if isinstance(given, dict):
        merged.update(given)
    values: dict[str, float] = {}
    for key in ("minGap", "maxGap", "tolerance", "maxPush", "layerMinGap"):
        value = merged[key]
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(float(value)):
            raise BodySurfaceError(f"outfitProfile.clearance.{key} must be a finite number")
        values[key] = float(value)
    if values["minGap"] <= 0.0 or values["maxGap"] < values["minGap"]:
        raise BodySurfaceError("outfitProfile.clearance needs 0 < minGap <= maxGap")
    if values["tolerance"] < 0.0 or values["tolerance"] >= values["minGap"]:
        raise BodySurfaceError("outfitProfile.clearance.tolerance must be in [0, minGap)")
    if values["maxPush"] < values["maxGap"] or values["layerMinGap"] < 0.0:
        raise BodySurfaceError("outfitProfile.clearance needs maxPush >= maxGap and layerMinGap >= 0")
    return values


def _rigid_weights(body: BodySurface, vertices: Sequence[Point]) -> list[tuple[list[int], list[float]]] | None:
    """Bind every vertex of a rigid panel to the panel's dominant bone."""
    if not vertices:
        return None
    centroid: Point = tuple(
        sum(p[axis] for p in vertices) / len(vertices) for axis in range(3)  # type: ignore[assignment]
    )
    bone = body.dominant_bone(centroid)
    return [([bone], [1.0]) for _ in vertices] if bone is not None else None


def ring_perimeter(ring: Sequence[Point]) -> float:
    if len(ring) < 2:
        return 0.0
    return sum(_distance(ring[i], ring[(i + 1) % len(ring)]) for i in range(len(ring)))


def _check_gap(
    panel_id: str,
    vertices: Sequence[Point],
    body: BodySurface,
    clearance: Mapping[str, Any],
    *,
    rigid: bool,
) -> dict[str, Any]:
    min_gap = float(clearance["minGap"])
    max_gap = float(clearance["maxGap"])
    tolerance = float(clearance["tolerance"])
    distances = [body.signed_distance(p) for p in vertices]
    lower = -tolerance if rigid else min_gap - tolerance
    sunk = sum(1 for d in distances if d < lower)
    floating = 0 if rigid else sum(1 for d in distances if d > max_gap + tolerance)
    return {
        "panel": panel_id,
        "vertexCount": len(distances),
        "minGap": round(min(distances), 6) if distances else 0.0,
        "maxGap": round(max(distances), 6) if distances else 0.0,
        "meanGap": round(sum(distances) / len(distances), 6) if distances else 0.0,
        "sunkVertices": sunk,
        "floatingVertices": floating,
        "requiredMinGap": -tolerance if rigid else min_gap,
        "requiredMaxGap": max_gap,
    }


def outfit_check_chain(
    spec: Mapping[str, Any],
    profile: Mapping[str, Any] | None = None,
    *,
    body: BodySurface | None = None,
) -> dict[str, Any]:
    """Run the five outfit checks on the compiled components of `spec`.

    @param spec: sculpt spec carrying `outfitProfile` and compiled components.
    @param profile: optional profile override.
    @param body: optional pre-built body surface (used by the compiler before it writes the spec).
    @returns: a versioned gate report with `verdict`, `hardFailures`, `softWarnings` and per-check metrics.
    """
    outfit = profile if profile is not None else spec.get("outfitProfile")
    if not isinstance(outfit, dict):
        raise BodySurfaceError("spec has no outfitProfile to check")
    solver = outfit.get("solver", SOLVER_NONE)
    if solver != SOLVER_NONE:
        raise BodySurfaceError(
            f"outfitProfile.solver {solver!r} is not available in the pure-code phase; "
            "an optional cloth solver is a separate adapter decision and is not bundled here"
        )
    clearance = _gate_clearance(outfit)
    seam_defaults = dict(DEFAULT_SEAM_DEFAULTS)
    if isinstance(outfit.get("seamDefaults"), dict):
        seam_defaults.update(outfit["seamDefaults"])
    if body is None:
        body = body_surface_from_spec(spec, str(outfit.get("bodyComponentId") or ""))
    components = {
        str(c.get("id")): c
        for c in spec.get("componentTree", [])
        if isinstance(c, dict)
    }
    panels = [p for p in outfit.get("panels", []) if isinstance(p, dict)]
    compiler = outfit.get("compiler") if isinstance(outfit.get("compiler"), dict) else {}
    compiled_ids = [str(cid) for cid in compiler.get("componentIds", [])]
    panel_ids = {str(p.get("id")) for p in panels}
    meshes: dict[str, dict[str, Any]] = {}
    panel_by_id = {str(p.get("id")): p for p in panels}
    failures: list[str] = []
    warnings: list[str] = []
    pattern_failures: list[str] = []
    seam_failures: list[str] = []
    gap_failures: list[str] = []
    penetration_failures: list[str] = []
    pose_failures: list[str] = []
    pattern_panels: list[dict[str, Any]] = []
    seam_reports: list[dict[str, Any]] = []
    gap_reports: list[dict[str, Any]] = []
    pose_reports: list[dict[str, Any]] = []
    self_intersection_count = 0
    layer_violations = 0

    # ---- 1. pattern: compiled components, station validity, triangle budget ------------------
    for panel in panels:
        pid = str(panel.get("id"))
        cid = str(panel.get("outfitComponentId") or (f"outfit-{pid}" if pid not in components else pid))
        component = components.get(cid)
        if component is None:
            pattern_failures.append(f"pattern: panel {pid!r} has no compiled component {cid!r}")
            continue
        if component.get("primitive") != "tapered-sweep":
            pattern_failures.append(f"pattern: panel {pid!r} compiled as {component.get('primitive')!r}, expected tapered-sweep")
            continue
        mesh = tapered_sweep_mesh(component)
        if len(mesh["stations"]) < 2 or len(mesh["vertices"]) == 0 or len(mesh["indices"]) == 0:
            pattern_failures.append(f"pattern: panel {pid!r} emitted no triangles")
            continue
        if any(not all(math.isfinite(v) for v in point) for point in mesh["vertices"]):
            pattern_failures.append(f"pattern: panel {pid!r} emitted non-finite vertices")
            continue
        budget = int(_num(panel.get("meshBudget"), 2000))
        triangles = len(mesh["indices"])
        if triangles > budget:
            pattern_failures.append(f"pattern: panel {pid!r} emitted {triangles} triangles over budget {budget}")
        allowance = _num(panel.get("seamAllowance", seam_defaults["allowance"]))
        if allowance <= 0.0:
            pattern_failures.append(f"pattern: panel {pid!r} has non-positive seamAllowance")
        meshes[pid] = mesh
        pattern_panels.append({
            "panel": pid, "component": cid, "stations": len(mesh["stations"]),
            "vertices": len(mesh["vertices"]), "triangles": triangles,
            "meshBudget": budget,
        })
    for cid in compiled_ids:
        if cid not in {entry["component"] for entry in pattern_panels}:
            pattern_failures.append(f"pattern: compiled component {cid!r} has no owning panel")
    if compiler.get("compiled") is not True:
        pattern_failures.append("pattern: outfitProfile.compiler.compiled is not true")
    if not any(bool(p.get("baseCoverage", False)) for p in panels):
        warnings.append("no panel declares baseCoverage; body occlusion is unverified")

    # ---- 2. seam: paired edges, length ratio, physical seam gap, isolation --------------------
    seams = outfit.get("seams", []) if isinstance(outfit.get("seams"), list) else []
    referenced: set[str] = set()
    for seam in seams:
        if not isinstance(seam, dict):
            seam_failures.append("seam: seam entry must be an object")
            continue
        sid = str(seam.get("id"))
        a, b = str(seam.get("panelA")), str(seam.get("panelB"))
        if a not in panel_ids or b not in panel_ids or a == b:
            seam_failures.append(f"seam {sid!r}: invalid panel pair {a!r} / {b!r}")
            continue
        referenced.update((a, b))
        mesh_a, mesh_b = meshes.get(a), meshes.get(b)
        if mesh_a is None or mesh_b is None:
            seam_failures.append(f"seam {sid!r}: a paired panel has no compiled mesh")
            continue
        index_a = _edge_station(seam.get("edgeA"))
        index_b = _edge_station(seam.get("edgeB"))
        if not (0 <= index_a < len(mesh_a["ringStart"])) or not (0 <= index_b < len(mesh_b["ringStart"])):
            seam_failures.append(f"seam {sid!r}: edge station out of range ({index_a}, {index_b})")
            continue
        ring_a, ring_b = ring_vertices(mesh_a, index_a), ring_vertices(mesh_b, index_b)
        length_a, length_b = ring_perimeter(ring_a), ring_perimeter(ring_b)
        ratio = max(length_a, length_b) / max(min(length_a, length_b), 1e-9)
        gather = max(_num(seam.get("gather")), _num(panel_by_id[a].get("gather")), _num(panel_by_id[b].get("gather")))
        max_ratio = _num(seam.get("maxLengthRatio", seam_defaults["maxLengthRatio"]), 1.25) * (1.0 + gather)
        gap = min(_distance(p, q) for p in ring_a for q in ring_b)
        max_gap = _num(seam.get("maxGap", seam_defaults["maxGap"]), 0.035)
        allowance = _num(seam.get("allowance", seam_defaults["allowance"]))
        ok = ratio <= max_ratio + 1e-6 and gap <= max_gap + 1e-9 and allowance > 0.0
        if ratio > max_ratio + 1e-6:
            seam_failures.append(f"seam {sid!r}: sew length ratio {ratio:.3f} exceeds {max_ratio:.3f}")
        if gap > max_gap + 1e-9:
            seam_failures.append(f"seam {sid!r}: edge gap {gap:.4f} exceeds {max_gap:.4f} (broken seam)")
        if allowance <= 0.0:
            seam_failures.append(f"seam {sid!r}: seam allowance must be positive")
        seam_reports.append({
            "id": sid, "panelA": a, "panelB": b, "lengthA": round(length_a, 6),
            "lengthB": round(length_b, 6), "lengthRatio": round(ratio, 6),
            "maxLengthRatio": round(max_ratio, 6), "gap": round(gap, 6),
            "maxGap": max_gap, "allowance": allowance, "ok": ok,
        })
    for panel in panels:
        pid = str(panel.get("id"))
        if not panel.get("standalone", False) and pid not in referenced:
            seam_failures.append(f"seam: panel {pid!r} is isolated (no seam and not standalone)")

    # ---- 3. gap: per-vertex signed distance to the body surface ------------------------------
    for panel in panels:
        pid = str(panel.get("id"))
        mesh = meshes.get(pid)
        if mesh is None:
            continue
        rigid = str(panel.get("movement")) == MOVEMENT_RIGID
        report = _check_gap(pid, mesh["vertices"], body, clearance, rigid=rigid)
        gap_reports.append(report)
        if report["sunkVertices"]:
            gap_failures.append(
                f"gap: panel {pid!r} has {report['sunkVertices']} vertex/vertices inside the body "
                f"(min gap {report['minGap']:.4f}, required >= {report['requiredMinGap']:.4f})"
            )
        if report["floatingVertices"]:
            gap_failures.append(
                f"gap: panel {pid!r} has {report['floatingVertices']} floating vertex/vertices "
                f"(max gap {report['maxGap']:.4f}, required <= {report['requiredMaxGap']:.4f})"
            )

    # ---- 4. penetration: self-intersection and layer ordering --------------------------------
    panel_meshes = [meshes[pid] for pid in meshes]
    if panel_meshes:
        intersection = analyze_meshes(panel_meshes)
        self_intersection_count = sum(
            1 for m in intersection["meshes"] if m["selfIntersecting"] or m["error"]
        )
        for report in intersection["meshes"]:
            if report["error"]:
                penetration_failures.append(f"penetration: panel {report['name']!r}: {report['error']}")
            elif report["selfIntersecting"]:
                penetration_failures.append(
                    f"penetration: panel {report['name']!r} self-intersects "
                    f"({report['insideVertexCount']} vertices inside its own surface)"
                )
    tolerance = float(clearance["tolerance"])
    layer_min_gap = float(clearance["layerMinGap"])
    layer_surfaces: dict[str, BodySurface] = {}
    for pid in meshes:
        mesh = meshes[pid]
        try:
            # A garment hem/collar is open in the emitted geometry; close it only for the
            # inner-layer volume query so inside/outside parity is well-defined.
            closed_vertices = list(mesh["vertices"])
            closed_indices = [list(tri) for tri in mesh["indices"]]
            radial = mesh["radialSegments"]
            for end in (0, len(mesh["ringStart"]) - 1):
                start = mesh["ringStart"][end]
                if mesh["ringLength"][end] <= 1:
                    continue
                centre_index = len(closed_vertices)
                closed_vertices.append(tuple(
                    sum(mesh["vertices"][start + j][axis] for j in range(radial)) / radial
                    for axis in range(3)
                ))
                for j in range(radial):
                    if end == 0:
                        closed_indices.append([centre_index, start + j + 1, start + j])
                    else:
                        closed_indices.append([centre_index, start + j, start + j + 1])
            layer_surfaces[pid] = BodySurface(closed_vertices, closed_indices, name=pid)
        except BodySurfaceError as exc:
            penetration_failures.append(f"penetration: panel {pid!r} cannot describe a layer surface: {exc}")
    for panel in panels:
        pid = str(panel.get("id"))
        mesh = meshes.get(pid)
        if mesh is None:
            continue
        layer = int(_num(panel.get("layer"), 0))
        for other in panels:
            oid = str(other.get("id"))
            if oid == pid or oid not in meshes:
                continue
            if int(_num(other.get("layer"), 0)) >= layer:
                continue
            inner = layer_surfaces.get(oid)
            if inner is None:
                continue
            violations = sum(1 for p in mesh["vertices"] if inner.signed_distance(p) < layer_min_gap - tolerance)
            if violations:
                layer_violations += 1
                penetration_failures.append(
                    f"penetration: panel {pid!r} (layer {layer}) enters inner panel {oid!r} "
                    f"(layer {other.get('layer', 0)}) on {violations} vertex/vertices "
                    f"(required >= {layer_min_gap:.4f})"
                )

    # ---- 5. pose: kinematic bone rotations on both body and garment vertices ------------------
    poses = outfit.get("poseSamples", []) if isinstance(outfit.get("poseSamples"), list) else []
    if not poses:
        warnings.append("no poseSamples: pose-dependent penetration is unverified")
    for pose in poses:
        if not isinstance(pose, dict):
            pose_failures.append("pose: poseSample entry must be an object")
            continue
        pose_id = str(pose.get("id"))
        rotations = pose.get("rotations", [])
        try:
            posed_body = body.posed_copy(rotations)
        except BodySurfaceError as exc:
            pose_failures.append(f"pose {pose_id!r}: {exc}")
            continue
        panel_reports: list[dict[str, Any]] = []
        for panel in panels:
            pid = str(panel.get("id"))
            mesh = meshes.get(pid)
            if mesh is None:
                continue
            rigid = str(panel.get("movement")) == MOVEMENT_RIGID
            weights = _rigid_weights(body, mesh["vertices"]) if rigid else None
            if weights is None:
                weights = [body.weights_for_point(p) for p in mesh["vertices"]]
            posed_vertices = body.pose_vertices(mesh["vertices"], rotations, weights=weights)
            report = _check_gap(pid, posed_vertices, posed_body, clearance, rigid=rigid)
            panel_reports.append(report)
            if report["sunkVertices"]:
                pose_failures.append(
                    f"pose {pose_id!r}: panel {pid!r} penetrates the posed body on "
                    f"{report['sunkVertices']} vertex/vertices (min gap {report['minGap']:.4f})"
                )
            if report["floatingVertices"]:
                pose_failures.append(
                    f"pose {pose_id!r}: panel {pid!r} floats off the posed body on "
                    f"{report['floatingVertices']} vertex/vertices (max gap {report['maxGap']:.4f})"
                )
        pose_reports.append({"id": pose_id, "panels": panel_reports})

    failures.extend(pattern_failures)
    failures.extend(seam_failures)
    failures.extend(gap_failures)
    failures.extend(penetration_failures)
    failures.extend(pose_failures)
    return {
        "kind": "outfit-check-chain",
        "schemaVersion": GATE_SCHEMA_VERSION,
        "verdict": "pass" if not failures else "fail",
        "hardFailures": failures,
        "softWarnings": warnings,
        "checks": {
            "pattern": {"ok": not pattern_failures, "panels": pattern_panels, "failures": pattern_failures},
            "seam": {"ok": not seam_failures, "seams": seam_reports, "failures": seam_failures},
            "gap": {"ok": not gap_failures, "panels": gap_reports, "failures": gap_failures},
            "penetration": {
                "ok": not penetration_failures, "selfIntersections": self_intersection_count,
                "layerViolations": layer_violations, "failures": penetration_failures,
            },
            "pose": {"ok": not pose_failures, "samples": pose_reports, "failures": pose_failures},
        },
        "unmeasured": [
            "cloth dynamics, drape and gravity are not simulated (pure-code phase)",
            "pose checks are rigid-skin kinematic samples, not cloth solve results",
        ],
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("spec", type=Path, help="sculpt spec JSON to check")
    parser.add_argument("--profile", type=Path, help="outfitProfile JSON overriding the spec's block")
    parser.add_argument("--gate-report", type=Path, help="write the gate report here")
    args = parser.parse_args(argv)
    try:
        spec = json.loads(args.spec.read_text(encoding="utf-8"))
        profile = json.loads(args.profile.read_text(encoding="utf-8")) if args.profile else None
        report = outfit_check_chain(spec, profile)
    except (OSError, json.JSONDecodeError, BodySurfaceError) as exc:
        print(f"outfit check error: {exc}", file=sys.stderr)
        return 2
    if args.gate_report:
        args.gate_report.parent.mkdir(parents=True, exist_ok=True)
        args.gate_report.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return 0 if report["verdict"] == "pass" else 1


if __name__ == "__main__":
    raise SystemExit(main())
