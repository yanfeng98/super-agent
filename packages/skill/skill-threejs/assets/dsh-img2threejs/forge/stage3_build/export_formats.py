#!/usr/bin/env python3
"""Terminal GLB / OBJ / CSV / PNG export of a compiled character spec.

This is a *terminal transform* of the already-built model: it consumes the
authoritative spec (including the embedded parametric humanoid template,
compiled face layers and anime render profile) and writes deterministic files
with a hash-bound manifest. It never builds a second model or replaces the
procedural TypeScript factory.

Limits, stated in the manifest:
- GLB is glTF 2.0 with uncompressed geometry, morph targets, skin joints and
  expression animations; it embeds no external texture images.
- OBJ carries positions, UVs, normals, object/group and material names; no MTL
  file is emitted.
- CSV is the editable control / expression / coupling table, not mesh data.
- PNG is a code-generated orthographic front-view cel preview, not a browser
  WebGL render; it is for inspection, never a visual fidelity gate.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import math
import re
import struct
import sys
from pathlib import Path
from typing import Any, Mapping, Sequence

sys.dont_write_bytecode = True

_FORGE_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(_FORGE_ROOT / "_shared"))
sys.path.insert(0, str(_FORGE_ROOT / "stage4_review"))

from glb_container import BIN_CHUNK, GLB_MAGIC, JSON_CHUNK, parse_glb  # noqa: E402
from make_comparison_sheet import write_png_rgb  # noqa: E402

try:
    from ..stage2_spec import face_layers, named_controls
except ImportError:  # direct script execution
    sys.path.insert(0, str(_FORGE_ROOT / "stage2_spec"))
    import face_layers  # type: ignore[no-redef]
    import named_controls  # type: ignore[no-redef]

SUPPORTED_FORMATS = ("glb", "obj", "csv", "png")
DEFAULT_FORMATS = SUPPORTED_FORMATS
FORMAT_LIMITS = {
    "glb": "glTF 2.0 uncompressed geometry, morph targets, skin joints and expression animation; no external textures",
    "obj": "Wavefront OBJ positions/UVs/normals/groups/material names; no MTL file",
    "csv": "named controls, morph channels, expression presets and layer couplings; not mesh data",
    "png": "256x256 orthographic front-view cel preview from code; not a browser WebGL render",
}
MANIFEST_NAME = "export-manifest.json"
PREVIEW_SIZE = 256
BACKGROUND = (244, 240, 232)
HEX_COLOR = re.compile(r"#[0-9a-fA-F]{6}\Z")


class ExportError(ValueError):
    """The spec cannot be exported to the requested formats."""


def _finite(value: Any, label: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(float(value)):
        raise ExportError(f"{label} must be a finite number")
    return float(value)


def _hex_rgb(value: Any, label: str) -> tuple[float, float, float]:
    if not isinstance(value, str) or HEX_COLOR.fullmatch(value) is None:
        raise ExportError(f"{label} must be a '#rrggbb' hex color")
    raw = int(value[1:], 16)
    return (((raw >> 16) & 255) / 255.0, ((raw >> 8) & 255) / 255.0, (raw & 255) / 255.0)


def _layer_base(value: Any, label: str, default: float) -> float:
    """Read a material channel given as a scalar or a `{base: ...}` mapping."""
    raw = value.get("base", default) if isinstance(value, Mapping) else value
    return _finite(default if raw is None else raw, label)


def _unit_box() -> tuple[list[list[float]], list[list[int]], list[list[float]]]:
    corners = [
        [-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5],
        [-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5],
    ]
    faces = [
        [4, 5, 6], [4, 6, 7], [1, 0, 3], [1, 3, 2],
        [0, 4, 7], [0, 7, 3], [5, 1, 2], [5, 2, 6],
        [3, 7, 6], [3, 6, 2], [0, 1, 5], [0, 5, 4],
    ]
    uvs = [[0.0, 0.0]] * 8
    return corners, faces, uvs


def _unit_sphere(w: int = 16, h: int = 10) -> tuple[list[list[float]], list[list[int]], list[list[float]]]:
    vertices: list[list[float]] = []
    uvs: list[list[float]] = []
    for row in range(h + 1):
        v = row / h
        theta = v * math.pi
        for col in range(w + 1):
            u = col / w
            phi = u * 2.0 * math.pi
            vertices.append([
                round(0.5 * math.sin(theta) * math.cos(phi), 6),
                round(0.5 * math.cos(theta), 6),
                round(0.5 * math.sin(theta) * math.sin(phi), 6),
            ])
            uvs.append([round(u, 6), round(v, 6)])
    faces: list[list[int]] = []
    for row in range(h):
        for col in range(w):
            a = row * (w + 1) + col
            b = a + w + 1
            faces.append([a, a + 1, b])
            faces.append([a + 1, b + 1, b])
    return vertices, faces, uvs


def _face_normals(vertices: list[list[float]], faces: list[list[int]]) -> list[list[float]]:
    accum = [[0.0, 0.0, 0.0] for _ in vertices]
    for a, b, c in faces:
        va, vb, vc = vertices[a], vertices[b], vertices[c]
        e1 = [vb[i] - va[i] for i in range(3)]
        e2 = [vc[i] - va[i] for i in range(3)]
        normal = [
            e1[1] * e2[2] - e1[2] * e2[1],
            e1[2] * e2[0] - e1[0] * e2[2],
            e1[0] * e2[1] - e1[1] * e2[0],
        ]
        for index in (a, b, c):
            for axis in range(3):
                accum[index][axis] += normal[axis]
    result: list[list[float]] = []
    for vector in accum:
        length = math.sqrt(sum(v * v for v in vector))
        result.append([round(v / length, 6) for v in vector] if length > 1e-12 else [0.0, 0.0, 1.0])
    return result


def _dense_morph(deltas: list[list[float]], vertex_count: int, name: str) -> list[list[float]]:
    dense = [[0.0, 0.0, 0.0] for _ in range(vertex_count)]
    for entry in deltas:
        if not isinstance(entry, list) or len(entry) != 4:
            raise ExportError(f"morph {name!r} has an invalid sparse delta")
        index = int(entry[0])
        if not 0 <= index < vertex_count:
            raise ExportError(f"morph {name!r} delta index {index} is out of range")
        dense[index] = [float(v) for v in entry[1:4]]
    return dense


def _export_meshes(spec: Mapping[str, Any]) -> list[dict[str, Any]]:
    components = spec.get("componentTree")
    if not isinstance(components, list):
        raise ExportError("spec.componentTree must be a list")
    materials_by_id = {
        m.get("id"): m for m in spec.get("materials", [])
        if isinstance(m, dict) and isinstance(m.get("id"), str)
    }
    basis: dict[str, tuple[list[list[float]], list[list[int]], list[list[float]]]] = {}
    meshes: list[dict[str, Any]] = []
    for component in components:
        if not isinstance(component, dict):
            continue
        material_id = str(component.get("material") or "")
        material = materials_by_id.get(material_id, {})
        if material_id == "hidden" or _layer_base(material.get("opacity"), "opacity", 1.0) == 0.0:
            continue
        cid = str(component.get("id") or "")
        primitive = component.get("primitive")
        transform = component.get("transform") or {}
        if not isinstance(transform, Mapping):
            raise ExportError(f"component {cid!r} transform must be an object")
        rotation = transform.get("rotation") or [0, 0, 0]
        if any(_finite(v, f"component {cid!r} rotation") != 0.0 for v in rotation):
            raise ExportError(f"export does not support rotated component {cid!r}")
        position = [_finite(v, f"component {cid!r} position") for v in (transform.get("position") or [0, 0, 0])]
        scale = [_finite(v, f"component {cid!r} scale") for v in (transform.get("scale") or [1, 1, 1])]

        if primitive == "parametric-humanoid":
            descriptor = component.get("geometryDescriptor") or {}
            template = descriptor.get("humanoidTemplate") if isinstance(descriptor, Mapping) else None
            mesh = template.get("mesh") if isinstance(template, Mapping) else None
            if not isinstance(mesh, Mapping):
                raise ExportError(f"component {cid!r} is missing humanoidTemplate.mesh")
            vertices = [
                [_finite(v, "vertex") * scale[axis] + position[axis] for axis, v in enumerate(point)]
                for point in mesh["vertices"]
            ]
            faces = [[int(i) for i in face] for face in mesh["faces"]]
            uvs = [[_finite(v, "uv") for v in uv] for uv in mesh["uvs"]]
            skin_indices = mesh.get("skinIndices") or []
            skin_weights = mesh.get("skinWeights") or []
            bone_names = list(mesh.get("boneNames") or [])
            morphs = []
            for target in mesh.get("morphTargets") or []:
                name = str(target["name"])
                dense = _dense_morph(target["deltas"], len(vertices), name)
                morphs.append({
                    "name": name,
                    "dense": [[dense[i][axis] * scale[axis] for axis in range(3)]
                                for i in range(len(vertices))],
                })
        elif primitive in {"box", "ellipsoid", "sphere"}:
            if primitive not in basis:
                basis[primitive] = _unit_box() if primitive == "box" else _unit_sphere()
            raw_vertices, raw_faces, raw_uvs = basis[primitive]
            vertices = [[raw_vertices[i][axis] * scale[axis] + position[axis]
                         for axis in range(3)] for i in range(len(raw_vertices))]
            faces = [list(face) for face in raw_faces]
            uvs = [list(uv) for uv in raw_uvs]
            skin_indices, skin_weights, bone_names, morphs = [], [], [], []
        else:
            raise ExportError(f"export does not implement primitive {primitive!r} on {cid!r}")
        for face in faces:
            if len(face) != 3 or any(not 0 <= index < len(vertices) for index in face):
                raise ExportError(f"component {cid!r} has an invalid triangle index")
        meshes.append({
            "id": cid,
            "name": str(component.get("name") or cid),
            "faceLayer": component.get("faceLayer") or component.get("role") or "body",
            "material": str(component.get("material") or "base"),
            "vertices": [[round(v, 6) for v in point] for point in vertices],
            "faces": faces,
            "uvs": uvs,
            "normals": _face_normals(vertices, faces),
            "skinIndices": skin_indices,
            "skinWeights": skin_weights,
            "boneNames": bone_names,
            "morphTargets": morphs,
        })
    if not meshes:
        raise ExportError("spec has no exportable meshes")
    return meshes


# --------------------------------------------------------------------------- GLB

class _GlbBuilder:
    """Minimal deterministic glTF 2.0 binary writer (stdlib only)."""

    def __init__(self) -> None:
        self.binary = bytearray()
        self.buffer_views: list[dict[str, Any]] = []
        self.accessors: list[dict[str, Any]] = []

    def _align(self) -> None:
        while len(self.binary) % 4:
            self.binary.append(0)

    def add_accessor(self, values: list[list[float]] | list[list[int]] | list[float] | list[int],
                     component_type: int, type_name: str, *, target: int | None = None,
                     with_minmax: bool = False) -> int:
        if not values:
            raise ExportError("GLB accessor has no values")
        fmt = {5126: "f", 5123: "H", 5125: "I"}[component_type]
        flat: list[float] | list[int] = []
        if isinstance(values[0], (list, tuple)):
            for entry in values:
                flat.extend(entry)
        else:
            flat = values
        self._align()
        offset = len(self.binary)
        self.binary.extend(struct.pack("<" + fmt * len(flat), *flat))
        view: dict[str, Any] = {"buffer": 0, "byteOffset": offset, "byteLength": len(self.binary) - offset}
        if target is not None:
            view["target"] = target
        view_index = len(self.buffer_views)
        self.buffer_views.append(view)
        components = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[type_name]
        accessor: dict[str, Any] = {
            "bufferView": view_index,
            "componentType": component_type,
            "count": len(flat) // components,
            "type": type_name,
        }
        if with_minmax and isinstance(flat, list):
            numbers = [float(v) for v in flat]
            accessor["min"] = [min(numbers[i::components]) for i in range(components)]
            accessor["max"] = [max(numbers[i::components]) for i in range(components)]
        self.accessors.append(accessor)
        return len(self.accessors) - 1

    def pack(self, document: dict[str, Any]) -> bytes:
        self._align()
        document["buffers"] = [{"byteLength": len(self.binary)}]
        json_bytes = json.dumps(document, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        json_padding = (-len(json_bytes)) % 4
        json_bytes += b" " * json_padding
        bin_padding = (-len(self.binary)) % 4
        bin_bytes = bytes(self.binary) + b"\x00" * bin_padding
        total = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
        return (
            struct.pack("<4sII", GLB_MAGIC, 2, total)
            + struct.pack("<II", len(json_bytes), JSON_CHUNK) + json_bytes
            + struct.pack("<II", len(bin_bytes), BIN_CHUNK) + bin_bytes
        )


def _material_factors(spec: Mapping[str, Any], used_ids: set[str]) -> list[dict[str, Any]]:
    materials = {m["id"]: m for m in spec.get("materials", []) if isinstance(m, dict) and isinstance(m.get("id"), str)}
    result: list[dict[str, Any]] = []
    for mid in sorted(used_ids):
        source = materials.get(mid, {})
        r, g, b = _hex_rgb(source.get("baseColor", "#cccccc"), f"material {mid!r} baseColor")
        roughness = _layer_base(source.get("roughness"), "roughness", 0.7)
        opacity = _layer_base(source.get("opacity"), "opacity", 1.0)
        record: dict[str, Any] = {
            "name": mid,
            "pbrMetallicRoughness": {
                "baseColorFactor": [round(r, 6), round(g, 6), round(b, 6), round(opacity, 6)],
                "metallicFactor": 0.0,
                "roughnessFactor": round(max(0.0, min(1.0, roughness)), 6),
            },
            "doubleSided": source.get("doubleSided") is True,
            "extras": {"sculptMaterialId": mid},
        }
        if isinstance(spec.get("animeRender"), dict):
            record["extras"]["animeRender"] = {
                "enabled": spec["animeRender"].get("enabled") is True,
                "bands": spec["animeRender"].get("bands"),
                "outlineColor": spec["animeRender"].get("outlineColor"),
            }
        result.append(record)
    return result


def build_glb(spec: Mapping[str, Any], meshes: list[dict[str, Any]], spec_sha: str) -> bytes:
    """Write a glTF 2.0 binary with geometry, morphs, skin joints and expression clips."""
    builder = _GlbBuilder()
    used_materials = {mesh["material"] for mesh in meshes}
    material_ids = {mid: index for index, mid in enumerate(sorted(used_materials))}
    gltf_materials = _material_factors(spec, used_materials)
    nodes: list[dict[str, Any]] = [{"name": "root", "children": []}]
    gltf_meshes: list[dict[str, Any]] = []
    skins: list[dict[str, Any]] = []
    animations: list[dict[str, Any]] = []
    node_for_mesh: dict[str, int] = {}

    # Bone nodes first so skin joints can reference them by glTF node index.
    bone_nodes: list[int] = []
    for mesh in meshes:
        if not mesh["boneNames"]:
            continue
        template = next(
            (c.get("geometryDescriptor", {}).get("humanoidTemplate")
             for c in spec.get("componentTree", [])
             if isinstance(c, dict) and c.get("primitive") == "parametric-humanoid"),
            None,
        )
        bones = {bone["id"]: bone for bone in (template or {}).get("bones", [])}
        bone_names = [bone["id"] for bone in (template or {}).get("bones", [])] or mesh["boneNames"]
        bone_node_by_name: dict[str, int] = {}
        bone_positions: dict[str, list[float]] = {}
        bone_parents: dict[str, str | None] = {}
        for name in bone_names:
            joint = bones.get(name, {})
            position = [round(float(v), 6) for v in joint.get("jointPos", [0.0, 0.0, 0.0])]
            index = len(nodes)
            nodes.append({"name": name, "translation": position})
            bone_nodes.append(index)
            bone_node_by_name[name] = index
            bone_positions[name] = position
            bone_parents[name] = joint.get("parent")
        for name, index in bone_node_by_name.items():
            parent = bone_parents.get(name)
            if parent in bone_node_by_name:
                parent_index = bone_node_by_name[parent]
                nodes[parent_index].setdefault("children", []).append(index)
                nodes[index]["translation"] = [
                    round(a - b, 6) for a, b in zip(bone_positions[name], bone_positions[parent])
                ]
            else:
                nodes[0]["children"].append(index)
        inverse_bind = []
        for name in bone_names:
            x, y, z = bone_positions[name]
            inverse_bind.append([1.0, 0.0, 0.0, 0.0,
                                 0.0, 1.0, 0.0, 0.0,
                                 0.0, 0.0, 1.0, 0.0,
                                 -x, -y, -z, 1.0])
        inverse_bind_accessor = builder.add_accessor(inverse_bind, 5126, "MAT4")
        skins.append({"joints": bone_nodes, "inverseBindMatrices": inverse_bind_accessor})
        break

    for mesh in meshes:
        attributes: dict[str, int] = {
            "POSITION": builder.add_accessor(mesh["vertices"], 5126, "VEC3", target=34962, with_minmax=True),
            "NORMAL": builder.add_accessor(mesh["normals"], 5126, "VEC3", target=34962),
            "TEXCOORD_0": builder.add_accessor(mesh["uvs"], 5126, "VEC2", target=34962),
        }
        if mesh["skinIndices"] and len(mesh["skinIndices"]) == len(mesh["vertices"]):
            attributes["JOINTS_0"] = builder.add_accessor(mesh["skinIndices"], 5123, "VEC4", target=34962)
            attributes["WEIGHTS_0"] = builder.add_accessor(mesh["skinWeights"], 5126, "VEC4", target=34962)
        index_type, index_format = (5123, "H") if len(mesh["vertices"]) < 65536 else (5125, "I")
        flat_indices = [int(v) for face in mesh["faces"] for v in face]
        indices = builder.add_accessor(flat_indices, index_type, "SCALAR", target=34963)
        primitive: dict[str, Any] = {
            "attributes": attributes,
            "indices": indices,
            "material": material_ids[mesh["material"]],
            "mode": 4,
        }
        morph_names = [target["name"] for target in mesh["morphTargets"]]
        if morph_names:
            primitive["targets"] = [
                {"POSITION": builder.add_accessor(target["dense"], 5126, "VEC3", target=34962,
                                                  with_minmax=True)}
                for target in mesh["morphTargets"]
            ]
            primitive["extras"] = {"morphTargetNames": morph_names, "targetNames": morph_names}
        mesh_index = len(gltf_meshes)
        gltf_meshes.append({
            "name": mesh["name"],
            "primitives": [primitive],
            "extras": {"faceLayer": mesh["faceLayer"], "componentId": mesh["id"]},
        })
        node_index = len(nodes)
        nodes.append({
            "name": mesh["name"],
            "mesh": mesh_index,
            "extras": {"faceLayer": mesh["faceLayer"], "componentId": mesh["id"]},
        })
        if skins and mesh["boneNames"]:
            nodes[-1]["skin"] = 0
        nodes[0]["children"].append(node_index)
        node_for_mesh[mesh["id"]] = node_index

    # Expression animation: one keyframe per authored preset, weights in morph order.
    face = spec.get("faceLayers")
    presets = face.get("expression", {}).get("presets", {}) if isinstance(face, Mapping) else {}
    if presets and any(mesh["morphTargets"] for mesh in meshes):
        times = [float(i) for i in range(len(presets))]
        time_accessor = builder.add_accessor(times, 5126, "SCALAR", with_minmax=True)
        samplers: list[dict[str, Any]] = []
        channels: list[dict[str, Any]] = []
        for mesh in meshes:
            mesh_morphs = [target["name"] for target in mesh["morphTargets"]]
            if not mesh_morphs:
                continue
            weights: list[float] = []
            for weights_map in presets.values():
                for name in mesh_morphs:
                    weights.append(float(weights_map.get(name, 0.0)))
            output_accessor = builder.add_accessor(weights, 5126, "SCALAR")
            samplers.append({"input": time_accessor, "output": output_accessor, "interpolation": "LINEAR"})
            channels.append({
                "sampler": len(samplers) - 1,
                "target": {"node": node_for_mesh[mesh["id"]], "path": "weights"},
            })
        animations.append({"name": "expressions", "samplers": samplers, "channels": channels})

    document: dict[str, Any] = {
        "asset": {"version": "2.0", "generator": "dsh-img2threejs/export_formats"},
        "scene": 0,
        "scenes": [{"name": "Character", "nodes": [0]}],
        "nodes": nodes,
        "meshes": gltf_meshes,
        "materials": gltf_materials,
        "accessors": builder.accessors,
        "bufferViews": builder.buffer_views,
        "extras": {
            "specSha256": spec_sha,
            "limits": [FORMAT_LIMITS["glb"]],
            "animeRender": spec.get("animeRender"),
            "faceLayers": {
                "presets": presets,
                "couplings": face.get("couplings") if isinstance(face, Mapping) else None,
            },
        },
    }
    if skins:
        document["skins"] = skins
    if animations:
        document["animations"] = animations
    return builder.pack(document)


def verify_glb_bytes(payload: bytes) -> dict[str, Any]:
    """Round-trip through the shared GLB parser and check accessor bounds."""
    import tempfile  # noqa: PLC0415
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "verify.glb"
        path.write_bytes(payload)
        document, binary, meta = parse_glb(path)
    for accessor in document.get("accessors", []):
        view = document["bufferViews"][accessor["bufferView"]]
        components = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[accessor["type"]]
        stride = {5126: 4, 5123: 2, 5125: 4}[accessor["componentType"]]
        length = accessor["count"] * components * stride
        if view.get("byteOffset", 0) + view["byteLength"] > len(binary):
            raise ExportError("GLB bufferView overruns the BIN chunk")
        if length > view["byteLength"]:
            raise ExportError("GLB accessor overruns its bufferView")
    return meta


# --------------------------------------------------------------------------- OBJ

def build_obj(meshes: list[dict[str, Any]], spec_sha: str) -> bytes:
    lines = [
        "# dsh-img2threejs terminal export",
        f"# specSha256 {spec_sha}",
        f"# limit {FORMAT_LIMITS['obj']}",
    ]
    v_offset = 0
    vt_offset = 0
    vn_offset = 0
    for mesh in meshes:
        lines.extend([f"o {mesh['id']}", f"g {mesh['faceLayer']}", f"usemtl {mesh['material']}"])
        for x, y, z in mesh["vertices"]:
            lines.append(f"v {x:.6f} {y:.6f} {z:.6f}")
        for u, v in mesh["uvs"]:
            lines.append(f"vt {u:.6f} {v:.6f}")
        for x, y, z in mesh["normals"]:
            lines.append(f"vn {x:.6f} {y:.6f} {z:.6f}")
        for a, b, c in mesh["faces"]:
            def fmt(index: int) -> str:
                return f"{v_offset + index + 1}/{vt_offset + index + 1}/{vn_offset + index + 1}"
            lines.append(f"f {fmt(a)} {fmt(b)} {fmt(c)}")
        v_offset += len(mesh["vertices"])
        vt_offset += len(mesh["uvs"])
        vn_offset += len(mesh["normals"])
    return ("\n".join(lines) + "\n").encode("utf-8")


# --------------------------------------------------------------------------- CSV

def build_csv(spec: Mapping[str, Any], spec_sha: str) -> bytes:
    stream = io.StringIO()
    writer = csv.writer(stream, lineterminator="\n")
    writer.writerow(["layer", "channel", "kind", "value", "min", "max", "default", "unit", "target"])
    writer.writerow(["meta", "specSha256", "limit", spec_sha, "", "", "", "", FORMAT_LIMITS["csv"]])

    template = spec.get("parametricTemplate")
    if isinstance(template, Mapping):
        for name, value in template.get("controls", {}).items():
            definition = named_controls.CANONICAL_CONTROLS.get(name)
            writer.writerow([
                "body", name, "control", value,
                definition.minimum if definition else "", definition.maximum if definition else "",
                definition.default if definition else "", definition.unit if definition else "",
                "humanoid-body",
            ])
        face_definitions = face_layers.parametric_humanoid.FACE_CONTROL_DEFINITIONS
        for name, value in template.get("faceControls", {}).items():
            definition = face_definitions.get(name)
            writer.writerow([
                "expression", name, "face-control", value,
                definition.minimum if definition else "", definition.maximum if definition else "",
                definition.default if definition else "", definition.unit if definition else "percent",
                "humanoid-body",
            ])
    layers = spec.get("faceLayers")
    if isinstance(layers, Mapping):
        compiler = layers.get("compiler") or {}
        for name in compiler.get("morphTargetNames", []):
            writer.writerow(["expression", name, "morph", 0.0, 0.0, 1.0, 0.0, "weight", "humanoid-body"])
        presets = layers.get("expression", {}).get("presets", {})
        for preset_name, weights in presets.items():
            for name, value in weights.items():
                writer.writerow(["expression", f"{preset_name}:{name}", "preset", value,
                                 0.0, 1.0, 0.0, "weight", name])
        couplings = layers.get("couplings") or {}
        teeth = couplings.get("teeth")
        if isinstance(teeth, Mapping):
            writer.writerow(["teeth", teeth["channel"], "coupling", teeth["travelPerWeight"],
                             "", "", 0.0, "m/weight", teeth["componentId"]])
        eyes = couplings.get("eyes")
        if isinstance(eyes, Mapping):
            writer.writerow(["eyes", eyes["channel"], "coupling", eyes["minScale"],
                             0.0, 1.0, 1.0, "scale", ",".join(eyes["componentIds"])])
    return stream.getvalue().encode("utf-8")


# --------------------------------------------------------------------------- PNG

def _quantize_channels(value: float, bands: int) -> float:
    if bands <= 1:
        return value
    return round(round(value * (bands - 1)) / (bands - 1), 6)


def build_png(spec: Mapping[str, Any], meshes: list[dict[str, Any]], spec_sha: str) -> bytes:
    """Rasterize a deterministic orthographic front-view cel preview."""
    anime = spec.get("animeRender") if isinstance(spec.get("animeRender"), dict) else {}
    cel_enabled = anime.get("enabled", True) is True
    bands = int(anime.get("bands", 3)) if cel_enabled else 1
    direction = anime.get("keyLightDirection", [-0.5, 0.8, 0.7])
    light = [float(v) for v in direction]
    light_len = math.sqrt(sum(v * v for v in light)) or 1.0
    light = [v / light_len for v in light]
    shadow = (_hex_rgb(anime.get("shadowTint", "#7a6a95"), "animeRender.shadowTint")
              if cel_enabled else (1.0, 1.0, 1.0))
    outline = tuple(round(c * 255) for c in _hex_rgb(anime.get("outlineColor", "#241c2e"),
                                                      "animeRender.outlineColor"))
    materials = {m["id"]: m for m in spec.get("materials", []) if isinstance(m, dict) and isinstance(m.get("id"), str)}
    width = height = PREVIEW_SIZE
    margin = 12
    all_vertices = [v for mesh in meshes for v in mesh["vertices"]]
    min_x = min(v[0] for v in all_vertices)
    max_x = max(v[0] for v in all_vertices)
    min_y = min(v[1] for v in all_vertices)
    max_y = max(v[1] for v in all_vertices)
    span = max(max_x - min_x, max_y - min_y, 1e-6)
    scale = (min(width, height) - 2 * margin) / span
    center_x = 0.5 * (min_x + max_x)
    center_y = 0.5 * (min_y + max_y)

    def project(point: list[float]) -> tuple[float, float]:
        return (width * 0.5 + (point[0] - center_x) * scale,
                height * 0.5 - (point[1] - center_y) * scale)

    pixels: list[tuple[int, int, int]] = [BACKGROUND] * (width * height)
    depth = [-1e30] * (width * height)
    outline_mask = [False] * (width * height)

    for mesh in meshes:
        base = _hex_rgb(materials.get(mesh["material"], {}).get("baseColor", "#cccccc"), "material baseColor")
        glossy = cel_enabled and anime.get("eyeHighlight", True) and mesh["faceLayer"] in anime.get("glossyLayers", ["eyes"])
        for face in mesh["faces"]:
            p = [project(mesh["vertices"][i]) for i in face]
            z = [mesh["vertices"][i][2] for i in face]
            n = mesh["normals"][face[0]]
            area = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0])
            if abs(area) < 1e-9:
                continue
            ndotl = _quantize_channels(max(0.0, abs(n[0] * light[0] + n[1] * light[1] + n[2] * light[2])), bands)
            if glossy:
                color = base
            else:
                color = tuple(shadow[i] * (1.0 - ndotl) + base[i] * ndotl for i in range(3))
            rgb = tuple(max(0, min(255, round(c * 255))) for c in color)
            x0 = max(0, int(math.floor(min(point[0] for point in p))))
            x1 = min(width - 1, int(math.ceil(max(point[0] for point in p))))
            y0 = max(0, int(math.floor(min(point[1] for point in p))))
            y1 = min(height - 1, int(math.ceil(max(point[1] for point in p))))
            for py in range(y0, y1 + 1):
                for px in range(x0, x1 + 1):
                    w0 = ((p[1][0] - px) * (p[2][1] - py) - (p[1][1] - py) * (p[2][0] - px)) / area
                    w1 = ((p[2][0] - px) * (p[0][1] - py) - (p[2][1] - py) * (p[0][0] - px)) / area
                    w2 = 1.0 - w0 - w1
                    if w0 < -1e-6 or w1 < -1e-6 or w2 < -1e-6:
                        continue
                    sample_z = w0 * z[0] + w1 * z[1] + w2 * z[2]
                    offset = py * width + px
                    if sample_z > depth[offset]:
                        depth[offset] = sample_z
                        pixels[offset] = rgb  # type: ignore[assignment]

    outline_width = float(anime.get("outlineWidth", 0))
    if anime.get("enabled") is True and outline_width > 0:
        depth_threshold = max(0.0002, outline_width * 0.375)
        for py in range(1, height - 1):
            for px in range(1, width - 1):
                offset = py * width + px
                if depth[offset] <= -1e29:
                    continue
                neighbors = (offset - 1, offset + 1, offset - width, offset + width)
                if any(depth[offset] - depth[n] > depth_threshold or depth[n] <= -1e29 for n in neighbors):
                    outline_mask[offset] = True
        for offset, marked in enumerate(outline_mask):
            if marked:
                pixels[offset] = outline

    import tempfile  # noqa: PLC0415
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "preview.png"
        write_png_rgb(path, width, height, pixels)
        return path.read_bytes()


# --------------------------------------------------------------------------- API

def build_export_bundle(spec: Mapping[str, Any], formats: Sequence[str] = DEFAULT_FORMATS) -> dict[str, bytes]:
    """Build all requested files keyed by filename (including `export-manifest.json`)."""
    if not isinstance(spec, Mapping):
        raise ExportError("spec must be an object")
    chosen: list[str] = []
    for fmt in formats:
        if fmt not in SUPPORTED_FORMATS:
            raise ExportError(f"unsupported export format {fmt!r}; supported: {', '.join(SUPPORTED_FORMATS)}")
        if fmt not in chosen:
            chosen.append(fmt)
    if not chosen:
        raise ExportError("no export formats selected; choose from " + ", ".join(SUPPORTED_FORMATS))
    spec_sha = hashlib.sha256(
        json.dumps(spec, sort_keys=True, ensure_ascii=False).encode("utf-8")
    ).hexdigest()
    meshes = _export_meshes(spec)
    stem = str(spec.get("targetId") or "character")
    if (not stem or stem in {".", ".."} or Path(stem).name != stem
            or "/" in stem or "\\" in stem):
        raise ExportError(f"targetId {stem!r} is not a safe export filename stem")
    bundle: dict[str, bytes] = {}
    for fmt in chosen:
        if fmt == "glb":
            payload = build_glb(spec, meshes, spec_sha)
            verify_glb_bytes(payload)
        elif fmt == "obj":
            payload = build_obj(meshes, spec_sha)
        elif fmt == "csv":
            payload = build_csv(spec, spec_sha)
        else:
            payload = build_png(spec, meshes, spec_sha)
        bundle[f"{stem}.{fmt}"] = payload
    manifest = {
        "kind": "character-export-manifest",
        "schemaVersion": 1,
        "targetId": stem,
        "specSha256": spec_sha,
        "meshCount": len(meshes),
        "vertexCount": sum(len(m["vertices"]) for m in meshes),
        "triangleCount": sum(len(m["faces"]) for m in meshes),
        "formats": [
            {"format": fmt, "file": f"{stem}.{fmt}", "bytes": len(bundle[f"{stem}.{fmt}"]),
             "sha256": hashlib.sha256(bundle[f"{stem}.{fmt}"]).hexdigest(), "limit": FORMAT_LIMITS[fmt]}
            for fmt in chosen
        ],
    }
    bundle[MANIFEST_NAME] = (json.dumps(manifest, indent=2, ensure_ascii=False) + "\n").encode("utf-8")
    return bundle


def write_bundle(bundle: Mapping[str, bytes], out_dir: Path, *, force: bool = False) -> list[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    written: list[Path] = []
    for name, payload in bundle.items():
        if Path(name).name != name or "/" in name or "\\" in name:
            raise ExportError(f"unsafe export filename {name!r}")
        path = out_dir / name
        if path.exists() and not force:
            raise ExportError(f"{path} already exists; use --force to overwrite")
        written.append(path)
    for path, (_, payload) in zip(written, bundle.items()):
        path.write_bytes(payload)
    return written


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("spec", type=Path, help="Compiled object sculpt spec JSON")
    parser.add_argument("--out-dir", type=Path, required=True, help="Directory to write exported files")
    parser.add_argument("--formats", default=",".join(DEFAULT_FORMATS),
                        help="Comma-separated subset of glb,obj,csv,png")
    parser.add_argument("--force", action="store_true", help="Overwrite existing files")
    parser.add_argument("--json", action="store_true", help="Print the manifest JSON")
    args = parser.parse_args(argv)
    try:
        spec = json.loads(args.spec.read_text(encoding="utf-8"))
        formats = [part.strip() for part in args.formats.split(",") if part.strip()]
        bundle = build_export_bundle(spec, formats)
        written = write_bundle(bundle, args.out_dir, force=args.force)
    except (OSError, json.JSONDecodeError, ExportError) as exc:
        print(str(exc), file=sys.stderr)
        return 2
    if args.json:
        print(bundle[MANIFEST_NAME].decode("utf-8"), end="")
    else:
        for path in written:
            print(path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
