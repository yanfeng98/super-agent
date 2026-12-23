#!/usr/bin/env python3
"""Calibrate hair lock thresholds from a multipart GLB with a separated hair mesh.

WHY THIS IS NEEDED. `docs/HAIR_PIPELINE.md` records that the calibration reference
`human_pbr.glb` is one merged 570,400-vertex scan with no lock geometry (hair surface roughness
0.00338 vs a torso control of 0.00312). Its probe reports
`reliableSemanticBoundary: multipart-glb-required`. Until a multipart GLB separates a named hair
mesh from the head, lock thresholds cannot be measured, so `derived_calibration()` returns the
derived head-height bounds explicitly marked `calibrated: false`, and `hair_geometry_gate` says so.

When a multipart GLB IS supplied, this module measures taper ratio, cross-section aspect, tip
radius and separated lock count directly from the hair primitives and returns a `hairCalibration`
report that the compiler and build gate consume as measured thresholds. Pure Python 3.10+ stdlib.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import struct
import sys
from pathlib import Path
from typing import Any, Sequence

sys.dont_write_bytecode = True

_FORGE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(_FORGE / "_shared"))
sys.path.insert(0, str(_FORGE / "stage4_review"))

from glb_container import parse_glb  # noqa: E402
from hair_geometry_gate import DERIVED_LOCK_LIMITS  # noqa: E402

CALIBRATION_SCHEMA_VERSION = 1
HAIR_NAME_HINTS = ("hair", "lock", "bang", "fringe", "crown", "ponytail")
HEAD_NAME_HINTS = ("head", "skull", "face")
MAX_POSITION_VERTICES = 2_000_000


class HairCalibrationError(ValueError):
    """The supplied GLB cannot calibrate hair locks."""


def derived_calibration() -> dict[str, Any]:
    """Honest derived bounds when no separated hair mesh exists to measure."""
    return {
        "schemaVersion": CALIBRATION_SCHEMA_VERSION,
        "kind": "hair-calibration",
        "calibrated": False,
        "basis": "derived-from-head-height-contract",
        "thresholds": dict(DERIVED_LOCK_LIMITS),
        "measuredFields": [],
        "note": (
            "The available reference GLB is one merged 570,400-vertex scan whose hair is a smooth "
            "textured shell with no lock geometry. These bounds are derived from the head-height "
            "parameter contract and TAPER_RATIO_MAX, not measured; supply a multipart GLB with a "
            "separated named hair mesh to calibrate them."
        ),
    }


def _buffer_view_bytes(document: dict[str, Any], bin_payload: bytes, view_index: int) -> bytes:
    views = document.get("bufferViews", [])
    if not isinstance(views, list) or not 0 <= view_index < len(views):
        raise HairCalibrationError(f"accessor references missing bufferView {view_index}")
    view = views[view_index]
    if not isinstance(view, dict) or view.get("buffer", 0) != 0:
        raise HairCalibrationError("external/multi-buffer GLB references are not supported")
    start = int(view.get("byteOffset", 0))
    length = int(view.get("byteLength", 0))
    if start < 0 or start + length > len(bin_payload):
        raise HairCalibrationError(f"bufferView {view_index} exceeds the GLB BIN chunk")
    return bin_payload[start:start + length]


def _decode_positions(document: dict[str, Any], bin_payload: bytes, accessor_index: int) -> list[tuple[float, float, float]]:
    accessors = document.get("accessors", [])
    if not isinstance(accessors, list) or not 0 <= accessor_index < len(accessors):
        raise HairCalibrationError(f"missing POSITION accessor {accessor_index}")
    accessor = accessors[accessor_index]
    if not isinstance(accessor, dict) or accessor.get("type") != "VEC3":
        raise HairCalibrationError(f"POSITION accessor {accessor_index} is missing or not VEC3")
    if int(accessor.get("componentType", 0)) != 5126:
        raise HairCalibrationError(
            f"POSITION accessor {accessor_index} uses componentType "
            f"{accessor.get('componentType')}; float32 (5126) is required"
        )
    count = int(accessor.get("count", 0))
    if count <= 0 or count > MAX_POSITION_VERTICES:
        raise HairCalibrationError(f"POSITION accessor {accessor_index} has invalid count {count}")
    view = _buffer_view_bytes(document, bin_payload, int(accessor.get("bufferView", -1)))
    stride = int(accessor.get("byteStride", 12))
    start = int(accessor.get("byteOffset", 0))
    if stride < 12 or start < 0 or start + (count - 1) * stride + 12 > len(view):
        raise HairCalibrationError(f"POSITION accessor {accessor_index} overruns its bufferView")
    return [
        struct.unpack_from("<fff", view, start + i * stride)
        for i in range(count)
    ]


def _named_primitives(document: dict[str, Any], hints: Sequence[str]) -> list[tuple[str, int]]:
    nodes = document.get("nodes", []) if isinstance(document.get("nodes"), list) else []
    meshes = document.get("meshes", []) if isinstance(document.get("meshes"), list) else []
    out: list[tuple[str, int]] = []
    seen: set[tuple[str, int]] = set()
    for node in nodes:
        if not isinstance(node, dict) or not isinstance(node.get("mesh"), int):
            continue
        name = str(node.get("name") or "")
        mesh = meshes[node["mesh"]] if 0 <= node["mesh"] < len(meshes) else {}
        mesh_name = str(mesh.get("name") or "") if isinstance(mesh, dict) else ""
        label = f"{name} / {mesh_name}".lower()
        if any(hint in label for hint in hints):
            primitives = mesh.get("primitives", []) if isinstance(mesh, dict) else []
            for index, primitive in enumerate(primitives if isinstance(primitives, list) else []):
                if isinstance(primitive, dict) and isinstance(primitive.get("attributes"), dict):
                    pos = primitive["attributes"].get("POSITION")
                    if isinstance(pos, int):
                        key = (name or mesh_name, pos)
                        if key not in seen:
                            seen.add(key)
                            out.append((f"{name or mesh_name}#{index}", pos))
    return out


def _slice_radius(points: Sequence[tuple[float, float, float]], lo: float, hi: float) -> tuple[float, float]:
    ys = [p[1] for p in points]
    y_min, y_max = min(ys), max(ys)
    span = max(y_max - y_min, 1e-9)
    band = [p for p in points if lo <= (p[1] - y_min) / span <= hi]
    if not band:
        band = list(points)
    cx = sum(p[0] for p in band) / len(band)
    cz = sum(p[2] for p in band) / len(band)
    return (
        max(abs(p[0] - cx) for p in band),
        max(abs(p[2] - cz) for p in band),
    )


def _primitive_metrics(
    points: Sequence[tuple[float, float, float]], head_height: float,
) -> dict[str, float]:
    ys = [p[1] for p in points]
    height = max(ys) - min(ys)
    root_x, root_z = _slice_radius(points, 0.0, 0.12)
    tip_x, tip_z = _slice_radius(points, 0.88, 1.0)
    mid_x, mid_z = _slice_radius(points, 0.42, 0.58)
    root = math.hypot(root_x, root_z)
    tip = math.hypot(tip_x, tip_z)
    return {
        "height": height,
        "taperRatio": tip / root if root > 1e-9 else 1.0,
        "aspect": max(mid_x, 1e-6) / max(mid_z, 1e-6),
        "tipRadiusFraction": tip / head_height if head_height > 1e-9 else 1.0,
    }


def calibrate_from_glb(
    path: Path,
    *,
    hair_hints: Sequence[str] = HAIR_NAME_HINTS,
    head_hints: Sequence[str] = HEAD_NAME_HINTS,
) -> dict[str, Any]:
    """Measure lock thresholds from a multipart GLB with separated hair and head meshes."""
    document, bin_payload, _meta = parse_glb(path)
    hair = _named_primitives(document, hair_hints)
    head = _named_primitives(document, head_hints)
    if not hair or not head:
        raise HairCalibrationError(
            "multipart-glb-required: the GLB has no separated named hair and head meshes; "
            "a merged scan cannot calibrate lock geometry"
        )
    hair_set = {pos for _, pos in hair}
    head_set = {pos for _, pos in head}
    if hair_set & head_set:
        raise HairCalibrationError(
            "multipart-glb-required: the same POSITION accessor is labelled both hair and head"
        )

    head_points = [p for _, pos in head for p in _decode_positions(document, bin_payload, pos)]
    head_height = max(p[1] for p in head_points) - min(p[1] for p in head_points)
    if head_height <= 0.0:
        raise HairCalibrationError("head mesh has no height; cannot normalise lock thresholds")

    metrics = []
    for label, pos in hair:
        points = _decode_positions(document, bin_payload, pos)
        metrics.append((label, len(points), _primitive_metrics(points, head_height)))

    aspects = [m["aspect"] for _, _, m in metrics]
    tip_fractions = [m["tipRadiusFraction"] for _, _, m in metrics]
    thresholds = {
        "taperRatioMax": round(max(m["taperRatio"] for _, _, m in metrics), 4),
        "crossSectionAspectMin": round(min(aspects), 4),
        "crossSectionAspectMax": round(max(aspects), 4),
        "tipRadiusMax": round(max(tip_fractions), 4),
        "strandCountRange": [len(metrics), len(metrics)],
        "hairVertexCount": sum(count for _, count, _ in metrics),
        "headVertexCount": len(head_points),
    }
    return {
        "schemaVersion": CALIBRATION_SCHEMA_VERSION,
        "kind": "hair-calibration",
        "calibrated": True,
        "basis": "multipart-glb",
        "sourceSha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        "thresholds": thresholds,
        "measuredFields": list(thresholds),
        "primitives": [
            {"name": label, "vertexCount": count, **{k: round(v, 5) for k, v in m.items()}}
            for label, count, m in metrics
        ],
        "note": (
            "Taper, cross-section aspect and tip radius are measured from the separated hair "
            "primitives and normalised by the head's own height."
        ),
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("glb", type=Path, nargs="?", help="multipart GLB with separated hair and head meshes")
    parser.add_argument("--out", type=Path, help="write the hairCalibration JSON here")
    parser.add_argument("--derived", action="store_true", help="emit the derived, uncalibrated bounds instead")
    args = parser.parse_args(argv)

    if args.glb is None and not args.derived:
        parser.error("a multipart GLB is required unless --derived is set")
    try:
        report = derived_calibration() if args.derived else calibrate_from_glb(args.glb)
    except (HairCalibrationError, ValueError) as exc:
        print(f"hair calibration: {exc}", file=sys.stderr)
        return 1
    text = json.dumps(report, indent=2, ensure_ascii=False)
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(text + "\n", encoding="utf-8")
    print(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
