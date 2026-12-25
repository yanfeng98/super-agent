#!/usr/bin/env python3
"""Tests for terminal GLB / OBJ / CSV / PNG export of a compiled character spec."""

from __future__ import annotations

import copy
import csv
import hashlib
import io
import json
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

FORGE = Path(__file__).resolve().parents[1]
sys.path[:0] = [
    str(FORGE / "_shared"),
    str(FORGE / "stage2_spec"),
    str(FORGE / "stage3_build"),
    str(FORGE / "stage4_review"),
]

from anime_render import compile_anime_render  # noqa: E402
from export_formats import (  # noqa: E402
    ExportError,
    FORMAT_LIMITS,
    MANIFEST_NAME,
    _face_normals,
    _unit_sphere,
    build_export_bundle,
    parse_glb,
    verify_glb_bytes,
    write_bundle,
)
from face_layers import compile_face_layers  # noqa: E402
from make_comparison_sheet import read_png  # noqa: E402
from new_sculpt_spec import apply_character_template, make_spec  # noqa: E402


def anime_spec() -> dict:
    spec = make_spec("Anime Export", None, None)
    apply_character_template(spec, None, parametric_template=True)
    return compile_anime_render(compile_face_layers(spec))


class ExportFormatsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.spec = anime_spec()
        self.bundle = build_export_bundle(self.spec)

    def test_bundle_contains_all_formats_and_manifest(self) -> None:
        self.assertEqual(set(self.bundle), {"anime-export.glb", "anime-export.obj",
                                            "anime-export.csv", "anime-export.png", MANIFEST_NAME})
        manifest = json.loads(self.bundle[MANIFEST_NAME])
        self.assertEqual(manifest["kind"], "character-export-manifest")
        self.assertEqual(len(manifest["formats"]), 4)
        self.assertEqual(manifest["meshCount"], 9)
        for entry in manifest["formats"]:
            payload = self.bundle[entry["file"]]
            self.assertEqual(len(payload), entry["bytes"])
            self.assertEqual(entry["limit"], FORMAT_LIMITS[entry["format"]])
            self.assertEqual(hashlib.sha256(payload).hexdigest(), entry["sha256"])

    def test_glb_is_valid_gltf_with_morphs_skin_and_expression_animation(self) -> None:
        payload = self.bundle["anime-export.glb"]
        meta = verify_glb_bytes(payload)
        self.assertEqual(meta["version"], 2)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "out.glb"
            path.write_bytes(payload)
            document, binary, _ = parse_glb(path)
        self.assertEqual(document["asset"]["version"], "2.0")
        self.assertEqual(document["scene"], 0)
        self.assertEqual(len(document["scenes"]), 1)
        self.assertEqual(len(document["meshes"]), 9)
        self.assertEqual(len(document["skins"]), 1)
        self.assertEqual(len(document["skins"][0]["joints"]), 17)
        body = next(m for m in document["meshes"] if m["extras"]["componentId"] == "humanoid-body")
        primitive = body["primitives"][0]
        self.assertEqual(len(primitive["targets"]), 9)
        self.assertEqual(primitive["extras"]["morphTargetNames"],
                         self.spec["faceLayers"]["compiler"]["morphTargetNames"])
        self.assertIn("JOINTS_0", primitive["attributes"])
        self.assertIn("WEIGHTS_0", primitive["attributes"])
        self.assertEqual(len(document["animations"]), 1)
        self.assertEqual(document["animations"][0]["name"], "expressions")
        self.assertEqual(len(document["animations"][0]["channels"]), 1)
        self.assertEqual(document["animations"][0]["channels"][0]["target"]["path"], "weights")
        self.assertEqual(document["extras"]["specSha256"],
                         json.loads(self.bundle[MANIFEST_NAME])["specSha256"])
        self.assertIn("animeRender", document["extras"])
        self.assertGreater(len(binary), 0)

    def test_obj_has_groups_uvs_normals_and_faces(self) -> None:
        text = self.bundle["anime-export.obj"].decode("utf-8")
        lines = text.splitlines()
        self.assertTrue(lines[0].startswith("# dsh-img2threejs"))
        self.assertIn("o humanoid-body", lines)
        self.assertIn("o face-eye-l", lines)
        self.assertIn("g eyes", lines)
        self.assertIn("usemtl face-sclera", lines)
        self.assertGreater(sum(line.startswith("v ") for line in lines), 1000)
        self.assertGreater(sum(line.startswith("vt ") for line in lines), 1000)
        self.assertGreater(sum(line.startswith("vn ") for line in lines), 1000)
        faces = [line for line in lines if line.startswith("f ")]
        self.assertGreater(len(faces), 2000)
        self.assertIn("/", faces[0])
        self.assertNotIn("o root", text)

    def test_csv_has_controls_morphs_presets_and_couplings(self) -> None:
        text = self.bundle["anime-export.csv"].decode("utf-8")
        rows = list(csv.DictReader(io.StringIO(text)))
        self.assertEqual(list(rows[0]), ["layer", "channel", "kind", "value", "min", "max",
                                         "default", "unit", "target"])
        controls = [r for r in rows if r["kind"] == "control"]
        self.assertEqual(len(controls), 9)
        self.assertEqual(controls[0]["unit"], "mm")
        face_controls = [r for r in rows if r["kind"] == "face-control"]
        self.assertEqual(len(face_controls), 9)
        morphs = [r for r in rows if r["kind"] == "morph"]
        self.assertEqual(len(morphs), 9)
        presets = [r for r in rows if r["kind"] == "preset"]
        self.assertGreater(len(presets), 10)
        couplings = [r for r in rows if r["kind"] == "coupling"]
        self.assertEqual(len(couplings), 2)

    def test_png_is_readable_deterministic_256_square(self) -> None:
        payload = self.bundle["anime-export.png"]
        self.assertEqual(payload[:8], b"\x89PNG\r\n\x1a\n")
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "preview.png"
            path.write_bytes(payload)
            width, height, pixels = read_png(path)
        self.assertEqual((width, height), (256, 256))
        self.assertEqual(len(pixels), 256 * 256)
        self.assertGreater(len(set(pixels)), 3)
        again = build_export_bundle(self.spec, ["png"])
        self.assertEqual(again["anime-export.png"], payload)

    def test_formats_subset_and_no_overwrite(self) -> None:
        bundle = build_export_bundle(self.spec, ["csv", "csv", "glb"])
        self.assertEqual(set(bundle), {"anime-export.csv", "anime-export.glb", MANIFEST_NAME})
        with tempfile.TemporaryDirectory() as directory:
            out = Path(directory)
            write_bundle(bundle, out)
            self.assertTrue((out / "anime-export.csv").is_file())
            with self.assertRaises(ExportError):
                write_bundle(bundle, out)
            write_bundle(bundle, out, force=True)

    def test_rejects_unsupported_format_and_primitive(self) -> None:
        with self.assertRaises(ExportError):
            build_export_bundle(self.spec, ["fbx"])
        broken = json.loads(json.dumps(self.spec))
        broken["componentTree"].append({
            "id": "mystery", "primitive": "ground-blade", "material": "base",
            "transform": {"position": [0, 0, 0], "scale": [1, 1, 1], "rotation": [0, 0, 0]},
        })
        with self.assertRaises(ExportError):
            build_export_bundle(broken, ["obj"])
        rotated = json.loads(json.dumps(self.spec))
        rotated["componentTree"][-1]["transform"]["rotation"] = [0.2, 0, 0]
        with self.assertRaises(ExportError):
            build_export_bundle(rotated, ["glb"])

    def test_verify_glb_bytes_rejects_truncated_container(self) -> None:
        with self.assertRaises(ValueError):
            verify_glb_bytes(self.bundle["anime-export.glb"][:-4])

    def test_cli_writes_files_and_manifest(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            spec_path = Path(directory) / "spec.json"
            spec_path.write_text(json.dumps(self.spec), encoding="utf-8")
            out = Path(directory) / "exports"
            result = subprocess.run(
                [sys.executable, str(FORGE / "stage3_build" / "export_formats.py"),
                 str(spec_path), "--out-dir", str(out), "--formats", "glb,obj,csv,png", "--json"],
                capture_output=True, text=True,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            manifest = json.loads(result.stdout)
            self.assertEqual(manifest["meshCount"], 9)
            for entry in manifest["formats"]:
                self.assertTrue((out / entry["file"]).is_file())
            self.assertTrue((out / MANIFEST_NAME).is_file())

    def test_glb_skin_uses_inverse_bind_and_scene_joints(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "out.glb"
            path.write_bytes(self.bundle["anime-export.glb"])
            document, binary, _ = parse_glb(path)
        skin = document["skins"][0]
        joints = skin["joints"]
        accessor = document["accessors"][skin["inverseBindMatrices"]]
        view = document["bufferViews"][accessor["bufferView"]]
        matrices = struct.unpack_from(
            "<" + "16f" * len(joints), binary, view.get("byteOffset", 0)
        )
        reachable: set[int] = set()
        stack = list(document["scenes"][document["scene"]]["nodes"])
        while stack:
            node_index = stack.pop()
            if node_index in reachable:
                continue
            reachable.add(node_index)
            stack.extend(document["nodes"][node_index].get("children", []))
        self.assertTrue(set(joints).issubset(reachable))
        template = next(
            c["geometryDescriptor"]["humanoidTemplate"]
            for c in self.spec["componentTree"]
            if c.get("primitive") == "parametric-humanoid"
        )
        bone_by_name = {bone["id"]: bone for bone in template["bones"]}
        for slot, node_index in enumerate(joints):
            position = [round(float(v), 6) for v in bone_by_name[document["nodes"][node_index]["name"]]["jointPos"]]
            translation = [round(v, 6) for v in matrices[slot * 16 + 12:slot * 16 + 15]]
            self.assertEqual(translation, [-v for v in position])

    def test_unit_sphere_winds_faces_outward(self) -> None:
        vertices, faces, _ = _unit_sphere()
        normals = _face_normals(vertices, faces)
        for face in faces:
            centroid = [sum(vertices[i][axis] for i in face) / 3.0 for axis in range(3)]
            dot = sum(normals[face[0]][axis] * centroid[axis] for axis in range(3))
            self.assertGreaterEqual(dot, -1e-6)

    def test_export_applies_body_transform_and_glossy_layers(self) -> None:
        base_lines = self.bundle["anime-export.obj"].decode("utf-8").splitlines()[3:]
        moved = copy.deepcopy(self.spec)
        for component in moved["componentTree"]:
            if component["id"] == "humanoid-body":
                component["transform"]["position"] = [5.0, 0.0, 0.0]
        moved_lines = build_export_bundle(moved, ["obj"])["anime-export.obj"].decode("utf-8").splitlines()[3:]
        base_v = next(line for line in base_lines if line.startswith("v "))
        moved_v = next(line for line in moved_lines if line.startswith("v "))
        self.assertAlmostEqual(float(moved_v.split()[1]) - float(base_v.split()[1]), 5.0, places=4)
        custom = copy.deepcopy(self.spec)
        custom["animeRender"]["glossyLayers"] = ["teeth"]
        self.assertNotEqual(build_export_bundle(custom, ["png"])["anime-export.png"],
                            self.bundle["anime-export.png"])

    def test_glb_required_min_max_and_target_names(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "out.glb"
            path.write_bytes(self.bundle["anime-export.glb"])
            document, _, _ = parse_glb(path)
        body = next(m for m in document["meshes"] if m["extras"]["componentId"] == "humanoid-body")
        primitive = body["primitives"][0]
        for target in primitive["targets"]:
            accessor = document["accessors"][target["POSITION"]]
            self.assertIn("min", accessor)
            self.assertIn("max", accessor)
        self.assertEqual(primitive["extras"]["targetNames"],
                         self.spec["faceLayers"]["compiler"]["morphTargetNames"])
        sampler = document["animations"][0]["samplers"][0]
        time_accessor = document["accessors"][sampler["input"]]
        self.assertEqual(time_accessor["min"], [0.0])
        self.assertEqual(time_accessor["max"], [float(len(self.spec["faceLayers"]["expression"]["presets"]) - 1)])

    def test_rejects_empty_formats_and_unsafe_target_id(self) -> None:
        with self.assertRaises(ExportError):
            build_export_bundle(self.spec, [])
        with self.assertRaises(ExportError):
            build_export_bundle(self.spec, [",,", ""])
        unsafe = copy.deepcopy(self.spec)
        unsafe["targetId"] = "../escape"
        with self.assertRaises(ExportError):
            build_export_bundle(unsafe, ["csv"])
        with tempfile.TemporaryDirectory() as directory:
            spec_path = Path(directory) / "spec.json"
            spec_path.write_text(json.dumps(self.spec), encoding="utf-8")
            result = subprocess.run(
                [sys.executable, str(FORGE / "stage3_build" / "export_formats.py"),
                 str(spec_path), "--out-dir", str(Path(directory) / "out"), "--formats", ""],
                capture_output=True, text=True,
            )
            self.assertEqual(result.returncode, 2)
            self.assertIn("no export formats", result.stderr)

    def test_material_scalars_disabled_profile_and_outline_width(self) -> None:
        scalar = copy.deepcopy(self.spec)
        for material in scalar["materials"]:
            if material["id"] == "skin":
                material["roughness"] = 0.55
        self.assertEqual(build_export_bundle(scalar, ["glb"])["anime-export.glb"][:4], b"glTF")
        malformed = copy.deepcopy(self.spec)
        malformed["animeRender"]["shadowTint"] = "#+12345"
        with self.assertRaises(ExportError):
            build_export_bundle(malformed, ["png"])
        disabled = copy.deepcopy(self.spec)
        disabled["animeRender"]["enabled"] = False
        no_outline = copy.deepcopy(self.spec)
        no_outline["animeRender"]["outlineWidth"] = 0.0
        wide_outline = copy.deepcopy(self.spec)
        wide_outline["animeRender"]["outlineWidth"] = 0.02
        disabled_png = build_export_bundle(disabled, ["png"])["anime-export.png"]
        self.assertNotEqual(disabled_png,
                            build_export_bundle(no_outline, ["png"])["anime-export.png"])
        self.assertNotEqual(build_export_bundle(no_outline, ["png"])["anime-export.png"],
                            build_export_bundle(wide_outline, ["png"])["anime-export.png"])


if __name__ == "__main__":
    unittest.main()
