#!/usr/bin/env python3
"""Probe a binary glTF (GLB) as an explicit reference-mesh artifact.

This is metadata/provenance inspection only. It does not import, render, or copy
the source mesh into a procedural factory. The browser Three.js route remains the
authority for reference and output pixels.

Pure Python 3.10+ standard library; no PIL, numpy, Blender, or glTF dependency.
"""

from __future__ import annotations

import argparse
import json
import math
import struct
import sys
from pathlib import Path
from typing import Any

sys.dont_write_bytecode = True

try:
    from .semantic_decomposition import assess_semantic_decomposition
except ImportError:  # pragma: no cover - direct script execution
    from semantic_decomposition import assess_semantic_decomposition

try:
    from .._shared.asset_provenance import (
        KIND as PROVENANCE_KIND,
        MESH_SOURCES,
        ROLES,
        SCHEMA_VERSION as PROVENANCE_SCHEMA_VERSION,
        sha256_file,
        validate_asset_provenance,
    )
except ImportError:  # pragma: no cover - direct script execution
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "_shared"))
    from asset_provenance import (  # noqa: E402
        KIND as PROVENANCE_KIND,
        MESH_SOURCES,
        ROLES,
        SCHEMA_VERSION as PROVENANCE_SCHEMA_VERSION,
        sha256_file,
        validate_asset_provenance,
    )
# The container parse (magic/version/chunk table) is shared with the emission-target socket's tier-1
# GLB verification (task 3.6, establish-the-emission-target-contract) -- it lives in
# forge/_shared/glb_container.py rather than here, because this module also imports the
# intake-domain semantic_decomposition machinery the export side has no use for and should not have
# to pull in as a "drop-in". Same package-relative/direct-script dual import as above.
try:
    from .._shared.glb_container import GLB_MAGIC, parse_glb
except ImportError:  # pragma: no cover - direct script execution
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "_shared"))
    from glb_container import GLB_MAGIC, parse_glb  # noqa: E402

MAX_FALLBACK_BOUND_SAMPLES = 1_000_000


def _buffer_view_bytes(document: dict[str, Any], bin_payload: bytes, view_index: int) -> bytes:
    views = document.get("bufferViews", [])
    if not isinstance(views, list) or not 0 <= view_index < len(views):
        raise ValueError(f"accessor references missing bufferView {view_index}")
    view = views[view_index]
    if not isinstance(view, dict):
        raise ValueError(f"bufferView {view_index} is not an object")
    if view.get("buffer", 0) != 0:
        raise ValueError("external/multi-buffer GLB references are not supported by the stdlib probe")
    start = int(view.get("byteOffset", 0))
    length = int(view.get("byteLength", 0))
    end = start + length
    if start < 0 or end > len(bin_payload):
        raise ValueError(f"bufferView {view_index} exceeds the GLB BIN chunk")
    return bin_payload[start:end]


_COMPONENT_FORMATS: dict[int, tuple[str, int]] = {
    5120: ("b", 1),
    5121: ("B", 1),
    5122: ("h", 2),
    5123: ("H", 2),
    5124: ("i", 4),
    5125: ("I", 4),
    5126: ("f", 4),
}
_TYPE_COMPONENTS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT2": 4, "MAT3": 9, "MAT4": 16}


def _accessor_bounds(
    document: dict[str, Any], bin_payload: bytes, accessor_index: int
) -> tuple[list[float], list[float], list[str]]:
    accessors = document.get("accessors", [])
    warnings: list[str] = []
    if not isinstance(accessors, list) or not 0 <= accessor_index < len(accessors):
        raise ValueError(f"missing accessor {accessor_index}")
    accessor = accessors[accessor_index]
    if not isinstance(accessor, dict):
        raise ValueError(f"accessor {accessor_index} is not an object")
    if accessor.get("type") != "VEC3":
        raise ValueError(f"POSITION accessor {accessor_index} is not VEC3")
    minimum = accessor.get("min")
    maximum = accessor.get("max")
    if isinstance(minimum, list) and isinstance(maximum, list) and len(minimum) == 3 and len(maximum) == 3:
        return [float(v) for v in minimum], [float(v) for v in maximum], warnings

    count = int(accessor.get("count", 0))
    if count <= 0:
        raise ValueError(f"POSITION accessor {accessor_index} has no elements")
    if count > MAX_FALLBACK_BOUND_SAMPLES:
        warnings.append(
            f"POSITION accessor {accessor_index} has {count} vertices and no min/max; bounds were not decoded"
        )
        return [math.nan] * 3, [math.nan] * 3, warnings
    component_type = int(accessor.get("componentType", 5126))
    fmt_info = _COMPONENT_FORMATS.get(component_type)
    if fmt_info is None:
        raise ValueError(f"unsupported POSITION componentType {component_type}")
    fmt, component_bytes = fmt_info
    view_index = accessor.get("bufferView")
    if view_index is None:
        raise ValueError(f"POSITION accessor {accessor_index} has no bufferView")
    raw = _buffer_view_bytes(document, bin_payload, int(view_index))
    view = document["bufferViews"][int(view_index)]
    stride = int(view.get("byteStride", component_bytes * 3))
    base = int(accessor.get("byteOffset", 0))
    if stride < component_bytes * 3:
        raise ValueError(f"bufferView stride is too small for POSITION accessor {accessor_index}")
    mins = [float("inf")] * 3
    maxs = [float("-inf")] * 3
    for index in range(count):
        offset = base + index * stride
        if offset + component_bytes * 3 > len(raw):
            raise ValueError(f"POSITION accessor {accessor_index} exceeds its bufferView")
        values = struct.unpack_from(f"<3{fmt}", raw, offset)
        for axis, value in enumerate(values):
            mins[axis] = min(mins[axis], float(value))
            maxs[axis] = max(maxs[axis], float(value))
    return mins, maxs, warnings


def _merge_bounds(bounds: list[tuple[list[float], list[float]]]) -> dict[str, Any] | None:
    valid = [item for item in bounds if all(math.isfinite(v) for v in item[0] + item[1])]
    if not valid:
        return None
    minimum = [min(item[0][axis] for item in valid) for axis in range(3)]
    maximum = [max(item[1][axis] for item in valid) for axis in range(3)]
    size = [maximum[axis] - minimum[axis] for axis in range(3)]
    return {
        "space": "mesh-local-untransformed",
        "min": minimum,
        "max": maximum,
        "size": size,
        "center": [(minimum[axis] + maximum[axis]) / 2.0 for axis in range(3)],
    }


def _normalize_provenance(
    record: dict[str, Any], path: Path, digest: str
) -> dict[str, Any]:
    """Bind a provenance record to the probed file without assuming its source."""
    normalized = json.loads(json.dumps(record))
    asset = normalized.get("asset")
    if asset is None:
        asset = {}
        normalized["asset"] = asset
    elif not isinstance(asset, dict):
        raise ValueError("invalid asset provenance: asset provenance asset must be an object")
    existing_sha = asset.get("sha256")
    if existing_sha is not None and existing_sha != digest:
        raise ValueError(
            "invalid asset provenance: asset provenance sha256 does not match the probed file "
            f"({existing_sha!r} != {digest!r})"
        )
    asset["path"] = str(path)
    asset["sha256"] = digest
    asset["bytes"] = path.stat().st_size
    asset.setdefault("kind", "mesh")
    failures = validate_asset_provenance(normalized, expected_sha256=digest)
    if failures:
        raise ValueError("invalid asset provenance: " + "; ".join(failures))
    return normalized


def _provenance_from_flags(args: argparse.Namespace, path: Path, digest: str) -> dict[str, Any] | None:
    flag_values = (
        args.mesh_source, args.role, args.method, args.provider, args.model, args.task_id,
        args.license, args.license_url, args.license_notes, args.license_verified, args.source_image,
    )
    if not args.generative_assist and not any(value not in (None, [], "") for value in flag_values):
        return None
    mesh_source = args.mesh_source or ("generative" if args.generative_assist else None)
    if mesh_source not in MESH_SOURCES:
        raise ValueError("--mesh-source or --generative-assist is required to record provenance")
    if args.generative_assist and mesh_source != "generative":
        raise ValueError("--generative-assist contradicts --mesh-source procedural")
    assisted = mesh_source == "generative"
    method = args.method or (None if assisted else "procedural")
    record: dict[str, Any] = {
        "schemaVersion": PROVENANCE_SCHEMA_VERSION,
        "kind": PROVENANCE_KIND,
        "meshSource": mesh_source,
        "generativeAssist": assisted,
        "role": args.role or "measurement-reference",
        "method": method,
        "asset": {"path": str(path), "sha256": digest, "bytes": path.stat().st_size, "kind": "mesh"},
    }
    for key, value in (("provider", args.provider), ("model", args.model), ("taskId", args.task_id)):
        if value:
            record[key] = value
    if (args.license_url or args.license_notes or args.license_verified) and not args.license:
        raise ValueError("--license is required when license metadata is supplied")
    if args.license or args.license_url or args.license_notes or args.license_verified:
        license_record: dict[str, Any] = {
            "name": args.license,
            "verified": bool(args.license_verified),
        }
        if args.license_url:
            license_record["url"] = args.license_url
        if args.license_notes:
            license_record["notes"] = args.license_notes
        record["license"] = license_record
    if args.source_image:
        source_images = []
        for raw in args.source_image:
            image_path = Path(raw).expanduser()
            item: dict[str, Any] = {"path": str(image_path.resolve()) if image_path.exists() else raw}
            if image_path.is_file():
                item["sha256"] = sha256_file(image_path)
            source_images.append(item)
        record["sourceImages"] = source_images
    return _normalize_provenance(record, path, digest)


def probe_glb(path: Path, *, provenance: dict[str, Any] | None = None) -> dict[str, Any]:
    path = path.expanduser().resolve()
    if not path.is_file():
        raise ValueError(f"GLB does not exist: {path}")
    document, bin_payload, binary = parse_glb(path)
    warnings: list[str] = []
    meshes = document.get("meshes", []) if isinstance(document.get("meshes", []), list) else []
    nodes = document.get("nodes", []) if isinstance(document.get("nodes", []), list) else []
    materials = document.get("materials", []) if isinstance(document.get("materials", []), list) else []
    skins = document.get("skins", []) if isinstance(document.get("skins", []), list) else []
    animations = document.get("animations", []) if isinstance(document.get("animations", []), list) else []
    scenes = document.get("scenes", []) if isinstance(document.get("scenes", []), list) else []
    textures = document.get("textures", []) if isinstance(document.get("textures", []), list) else []

    mesh_records: list[dict[str, Any]] = []
    all_bounds: list[tuple[list[float], list[float]]] = []
    primitive_count = 0
    for mesh_index, mesh in enumerate(meshes):
        if not isinstance(mesh, dict):
            warnings.append(f"mesh {mesh_index} is not an object")
            continue
        primitives = mesh.get("primitives", []) if isinstance(mesh.get("primitives", []), list) else []
        primitive_records: list[dict[str, Any]] = []
        mesh_bounds: list[tuple[list[float], list[float]]] = []
        for primitive_index, primitive in enumerate(primitives):
            primitive_count += 1
            if not isinstance(primitive, dict):
                warnings.append(f"mesh {mesh_index} primitive {primitive_index} is not an object")
                continue
            attributes = primitive.get("attributes", {}) if isinstance(primitive.get("attributes", {}), dict) else {}
            record: dict[str, Any] = {
                "index": primitive_index,
                "mode": primitive.get("mode", 4),
                "attributes": sorted(str(key) for key in attributes),
                "material": primitive.get("material"),
            }
            position_accessor = attributes.get("POSITION")
            if position_accessor is not None:
                try:
                    minimum, maximum, accessor_warnings = _accessor_bounds(document, bin_payload, int(position_accessor))
                    record["positionBounds"] = {"min": minimum, "max": maximum}
                    mesh_bounds.append((minimum, maximum))
                    all_bounds.append((minimum, maximum))
                    warnings.extend(accessor_warnings)
                except ValueError as exc:
                    warnings.append(f"mesh {mesh_index} primitive {primitive_index}: {exc}")
            else:
                warnings.append(f"mesh {mesh_index} primitive {primitive_index} has no POSITION attribute")
            primitive_records.append(record)
        mesh_record: dict[str, Any] = {
            "index": mesh_index,
            "name": mesh.get("name") or f"mesh-{mesh_index}",
            "primitiveCount": len(primitives),
            "primitives": primitive_records,
        }
        bounds = _merge_bounds(mesh_bounds)
        if bounds:
            mesh_record["bounds"] = bounds
        mesh_records.append(mesh_record)

    node_records = []
    for index, node in enumerate(nodes):
        if not isinstance(node, dict):
            continue
        node_records.append(
            {
                "index": index,
                "name": node.get("name") or f"node-{index}",
                "mesh": node.get("mesh"),
                "skin": node.get("skin"),
                "children": node.get("children", []),
            }
        )
    material_records = [
        {"index": index, "name": material.get("name") or f"material-{index}", "alphaMode": material.get("alphaMode", "OPAQUE")}
        for index, material in enumerate(materials)
        if isinstance(material, dict)
    ]
    skeleton_records = [
        {"index": index, "name": skin.get("name") or f"skin-{index}", "jointCount": len(skin.get("joints", []))}
        for index, skin in enumerate(skins)
        if isinstance(skin, dict)
    ]
    bounds = _merge_bounds(all_bounds)
    if not meshes:
        warnings.append("GLB contains no meshes")
    if not bin_payload:
        warnings.append("GLB contains no BIN payload; external buffers are not accepted by this probe")
    if not materials:
        warnings.append("GLB contains no materials; visual appearance must be inferred or supplied separately")
    if not skins:
        warnings.append("GLB contains no skin; this is acceptable for static reference geometry but not animation evidence")
    semantic_decomposition = assess_semantic_decomposition(
        node_count=len(nodes),
        mesh_count=len(meshes),
        primitive_count=primitive_count,
        material_count=len(materials),
        nodes=node_records,
        meshes=mesh_records,
        materials=material_records,
        texture_count=len(textures),
    )
    if semantic_decomposition["status"] == "insufficient":
        warnings.append("GLB metadata has no reliable semantic part boundaries; request multipart GLB or capture ID masks")
    asset_sha = sha256_file(path)
    provenance_record: dict[str, Any] | None = None
    if provenance is not None:
        if not isinstance(provenance, dict):
            raise ValueError("asset provenance must be a JSON object")
        provenance_record = _normalize_provenance(provenance, path, asset_sha)
    mesh_source = provenance_record.get("meshSource") if provenance_record else "unrecorded"
    assisted = provenance_record.get("generativeAssist") if provenance_record else None
    role = provenance_record.get("role") if provenance_record else None
    if provenance_record is None:
        warnings.append(
            "no asset provenance record supplied; record source, method and provider/model "
            "with --provenance or the provenance flags before using a generated mesh as a "
            "measurement reference or delivering it"
        )
    elif assisted is True and role == "measurement-reference":
        warnings.append(
            "generative-assist measurement reference: keep the delivered output procedural and "
            "do not ship the source mesh as the procedural deliverable"
        )
    elif assisted is True and role == "delivered-asset":
        warnings.append(
            "generated mesh marked delivered-asset: label it generative (meshSource: generative) "
            "and never present it as a procedural THREE.Group"
        )
    return {
        "schemaVersion": 1,
        "kind": "glb-reference",
        "path": str(path),
        "sha256": asset_sha,
        "bytes": path.stat().st_size,
        "binary": binary,
        "asset": {
            "version": document.get("asset", {}).get("version") if isinstance(document.get("asset"), dict) else None,
            "generator": document.get("asset", {}).get("generator") if isinstance(document.get("asset"), dict) else None,
        },
        "scene": {
            "defaultScene": document.get("scene"),
            "sceneCount": len(scenes),
            "nodeCount": len(nodes),
            "meshCount": len(meshes),
            "primitiveCount": primitive_count,
            "materialCount": len(materials),
            "skinCount": len(skins),
            "animationCount": len(animations),
        },
        "nodes": node_records,
        "meshes": mesh_records,
        "materials": material_records,
        "skins": skeleton_records,
        "bounds": bounds,
        "semanticDecomposition": semantic_decomposition,
        "referenceReadiness": "pass" if meshes and bin_payload else "reject",
        "provenanceStatus": "recorded" if provenance_record else "missing",
        "meshSource": mesh_source,
        "generativeAssist": assisted,
        "provenanceRole": role,
        "provenance": provenance_record,
        "warnings": sorted(set(warnings)),
        "note": "Metadata only. Render the GLB through the target Three.js route before using it as a visual baseline; do not copy its topology into a procedural factory.",
    }


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("glb", type=Path)
    parser.add_argument("--out", type=Path, help="also write the machine-readable probe artifact")
    parser.add_argument("--provenance", type=Path, help="asset provenance JSON record to validate and include")
    parser.add_argument("--provenance-out", type=Path, help="write the normalized provenance record here")
    parser.add_argument("--generative-assist", action="store_true",
                        help="mark the mesh as a generated/imported asset (meshSource=generative, generativeAssist=true)")
    parser.add_argument("--mesh-source", choices=sorted(MESH_SOURCES),
                        help="explicit mesh source when building a provenance record")
    parser.add_argument("--role", choices=sorted(ROLES), default=None,
                        help="provenance role: measurement-reference or delivered-asset (default measurement-reference)")
    parser.add_argument("--method", help="generation method, e.g. image-to-3d, text-to-3d, procedural")
    parser.add_argument("--provider", help="generator provider, e.g. Tripo or local")
    parser.add_argument("--model", help="generator/tool model and version")
    parser.add_argument("--task-id", help="provider task or job id")
    parser.add_argument("--license", help="license name or SPDX id for the generated asset")
    parser.add_argument("--license-url", help="license terms URL")
    parser.add_argument("--license-notes", help="license notes or restrictions")
    parser.add_argument("--license-verified", action="store_true",
                        help="mark the license terms as manually verified")
    parser.add_argument("--source-image", action="append", default=[],
                        help="source image path used by image-to-3d (repeatable)")
    args = parser.parse_args(argv)
    try:
        asset_path = args.glb.expanduser().resolve()
        if not asset_path.is_file():
            raise ValueError(f"GLB does not exist: {asset_path}")
        digest = sha256_file(asset_path)
        if args.provenance is not None:
            if (
                args.generative_assist or args.mesh_source is not None or args.role is not None
                or args.method is not None or args.provider is not None or args.model is not None
                or args.task_id is not None or args.license is not None or args.license_url is not None
                or args.license_notes is not None or args.license_verified or bool(args.source_image)
            ):
                raise ValueError(
                    "--provenance cannot be combined with provenance flags; edit or re-record the record file instead"
                )
            provenance = json.loads(args.provenance.expanduser().read_text(encoding="utf-8"))
        else:
            provenance = _provenance_from_flags(args, asset_path, digest)
        result = probe_glb(args.glb, provenance=provenance)
        if args.provenance_out and result.get("provenance") is None:
            raise ValueError("--provenance-out requires --provenance or provenance flags")
        rendered = json.dumps(result, indent=2, ensure_ascii=False) + "\n"
        if args.out:
            output = args.out.expanduser().resolve()
            output.parent.mkdir(parents=True, exist_ok=True)
            temporary = output.with_suffix(output.suffix + ".tmp")
            temporary.write_text(rendered, encoding="utf-8")
            temporary.replace(output)
        if args.provenance_out and result.get("provenance") is not None:
            output = args.provenance_out.expanduser().resolve()
            output.parent.mkdir(parents=True, exist_ok=True)
            rendered_provenance = json.dumps(result["provenance"], indent=2, ensure_ascii=False) + "\n"
            temporary = output.with_suffix(output.suffix + ".tmp")
            temporary.write_text(rendered_provenance, encoding="utf-8")
            temporary.replace(output)
        print(rendered, end="")
        return 0
    except Exception as exc:  # noqa: BLE001
        print(f"error: {exc}")
        return 2


if __name__ == "__main__":
    raise SystemExit(main(__import__("sys").argv[1:]))
