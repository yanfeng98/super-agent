#!/usr/bin/env python3
"""Code-generated parametric humanoid/face template, spec integration and factory emission tests."""

from __future__ import annotations

import copy
import json
import math
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [
    str(ROOT / "forge"),
    str(ROOT / "forge" / "_shared"),
    str(ROOT / "forge" / "stage2_spec"),
    str(ROOT / "forge" / "stage3_build"),
    str(ROOT / "forge" / "stage4_review"),
]
from named_controls import default_controls_payload, normalize_control_payload  # noqa: E402
from parametric_humanoid import (  # noqa: E402
    CANONICAL_LANDMARK_NAMES,
    FACE_CONTROL_NAMES,
    KIND,
    LANDMARK_KINDS,
    MORPH_TARGET_NAMES,
    PROVENANCE,
    ParametricTemplateError,
    generate_template,
    landmark_positions,
    mesh_silhouette_profiles,
    normalize_face_controls,
    predict_profiles,
    template_from_spec,
    validate_template,
)
from validate_sculpt_spec import validate_spec  # noqa: E402
from character_control_fit import template_landmarks as fit_template_landmarks  # noqa: E402

PARAMETRIC = ROOT / "forge" / "stage2_spec" / "parametric_humanoid.py"
NEW_SPEC = ROOT / "forge" / "stage2_spec" / "new_sculpt_spec.py"
FACTORY = ROOT / "forge" / "stage3_build" / "generate_threejs_factory.py"


def run(script: Path, *args: object) -> subprocess.CompletedProcess[str]:
    return subprocess.run([sys.executable, str(script), *map(str, args)], capture_output=True, text=True)


class ParametricTemplateTest(unittest.TestCase):
    def setUp(self) -> None:
        self.template = generate_template()
        self.mesh = self.template["mesh"]

    def test_generation_is_deterministic_and_code_generated(self) -> None:
        self.assertEqual(generate_template(), self.template)
        self.assertEqual(self.template["kind"], KIND)
        self.assertEqual(self.template["provenance"], PROVENANCE)
        self.assertFalse(self.template["provenance"]["externalWeights"])
        self.assertEqual(set(self.template["faceControls"]), set(FACE_CONTROL_NAMES))
        self.assertEqual(self.mesh["boneNames"][0], "pelvis")
        self.assertGreaterEqual(len(self.mesh["boneNames"]), 4)

    def test_shared_buffers_are_consistent_and_normals_point_outward(self) -> None:
        vertices = self.mesh["vertices"]
        faces = self.mesh["faces"]
        count = len(vertices)
        self.assertGreater(count, 100)
        self.assertEqual(len(self.mesh["uvs"]), count)
        self.assertEqual(len(self.mesh["skinIndices"]), count)
        self.assertEqual(len(self.mesh["skinWeights"]), count)
        for uv in self.mesh["uvs"]:
            self.assertTrue(all(0.0 <= value <= 1.0 for value in uv))
        for indices, weights in zip(self.mesh["skinIndices"], self.mesh["skinWeights"]):
            self.assertEqual(len(indices), 4)
            self.assertEqual(len(weights), 4)
            self.assertTrue(all(0 <= index < len(self.mesh["boneNames"]) for index in indices))
            self.assertAlmostEqual(sum(weights), 1.0, places=4)
        volume = 0.0
        for a, b, c in faces:
            v0, v1, v2 = vertices[a], vertices[b], vertices[c]
            cross = [
                v1[1] * v2[2] - v1[2] * v2[1],
                v1[2] * v2[0] - v1[0] * v2[2],
                v1[0] * v2[1] - v1[1] * v2[0],
            ]
            volume += sum(v0[i] * cross[i] for i in range(3))
        self.assertGreater(volume, 0.0)
        self.assertLessEqual(self.template["stats"]["maxSkinWeightSumError"], 1e-4)
        self.assertEqual(self.template["stats"]["surfaceLandmarkCount"], 12)

    def test_landmarks_match_fitter_and_surface_vertices(self) -> None:
        values = default_controls_payload()
        positions = landmark_positions(values)
        fitted = fit_template_landmarks({record["name"]: record["value"] for record in values["controls"]})
        self.assertEqual(set(positions), set(CANONICAL_LANDMARK_NAMES))
        self.assertEqual(len(positions), 19)
        for name, point in positions.items():
            self.assertAlmostEqual(point[0], fitted[name][0], places=6)
            self.assertAlmostEqual(point[1], fitted[name][1], places=6)
            self.assertAlmostEqual(point[2], fitted[name][2], places=6)
        for name, record in self.template["landmarks"].items():
            self.assertEqual(record["kind"], LANDMARK_KINDS[name])
            if record["kind"] == "surface":
                self.assertEqual(self.mesh["vertices"][record["vertexIndex"]], record["position"])
            else:
                self.assertIsNone(record["vertexIndex"])

    def test_face_controls_deform_jaw_eyes_nose_and_mouth(self) -> None:
        narrow = generate_template(face_controls={"jawWidth": 58.0, "eyeSpacing": 36.0,
                                                  "noseProtrusion": 15.0, "mouthLine": 88.0})
        self.assertLess(
            narrow["landmarks"]["eye-left"]["position"][0] * 2,
            self.template["landmarks"]["eye-left"]["position"][0] * 2,
        )
        self.assertGreater(
            narrow["landmarks"]["nose-base"]["position"][2],
            self.template["landmarks"]["nose-base"]["position"][2],
        )
        self.assertLess(
            narrow["landmarks"]["mouth-line"]["position"][1],
            self.template["landmarks"]["mouth-line"]["position"][1],
        )
        chin_x = max(
            abs(self.mesh["vertices"][idx][0])
            for idx, (_, y, _) in enumerate(self.mesh["vertices"])
            if abs(y - self.template["landmarks"]["chin"]["position"][1]) < 1e-6
        )
        narrow_chin_x = max(
            abs(narrow["mesh"]["vertices"][idx][0])
            for idx, (_, y, _) in enumerate(narrow["mesh"]["vertices"])
            if abs(y - narrow["landmarks"]["chin"]["position"][1]) < 1e-6
        )
        self.assertLess(narrow_chin_x, chin_x)

    def test_canonical_extremes_and_cheekbone_keep_surface_landmarks_valid(self) -> None:
        for controls, face in (
            ({}, {"cheekboneWidth": 115.0}),
            ({"headHeight": 25.0, "noseLength": 10.0, "legLength": 30.0}, None),
            ({"headHeight": 8.0, "noseLength": 40.0, "legLength": 70.0}, {"eyeSpacing": 70.0}),
        ):
            with self.subTest(controls=controls, face=face):
                template = generate_template(controls, face)
                self.assertEqual(template["stats"]["surfaceLandmarkCount"], 12)

    def test_face_controls_reject_unknown_out_of_range_and_unordered(self) -> None:
        with self.assertRaises(ParametricTemplateError):
            normalize_face_controls({"unknownControl": 1.0})
        with self.assertRaises(ParametricTemplateError):
            normalize_face_controls({"jawWidth": 999.0})
        with self.assertRaises(ParametricTemplateError):
            normalize_face_controls({"eyeLine": 80.0, "noseBase": 70.0})

    def test_facial_morph_targets_are_relative_and_non_noop(self) -> None:
        morphs = self.mesh["morphTargets"]
        self.assertEqual([morph["name"] for morph in morphs], list(MORPH_TARGET_NAMES))
        for morph in morphs:
            self.assertTrue(morph["relative"])
            self.assertEqual(morph["movedVertexCount"], len(morph["deltas"]))
            self.assertGreater(morph["maxDisplacement"], 0.0)
            for entry in morph["deltas"]:
                self.assertGreaterEqual(entry[0], 0)
                self.assertLess(entry[0], len(self.mesh["vertices"]))
                self.assertGreater(math.sqrt(sum(v * v for v in entry[1:])), 1e-6)
        self.assertNotEqual(morphs[0]["deltas"], morphs[2]["deltas"])

    def test_mesh_silhouette_profiles_follow_controls(self) -> None:
        profiles = mesh_silhouette_profiles(self.template, 8)
        self.assertEqual(set(profiles), {"front", "side"})
        self.assertEqual(len(profiles["front"]), 8)
        self.assertTrue(all(value > 0.0 for value in profiles["front"]))
        self.assertTrue(all(value > 0.0 for value in profiles["side"]))
        wider = generate_template({"shoulderWidth": 38.0})
        self.assertGreater(max(mesh_silhouette_profiles(wider, 8)["front"]),
                           max(profiles["front"]))
        analytic = predict_profiles(default_controls_payload(), 8)
        # Head band (crown) matches the analytic face width from the same control dimensions.
        self.assertAlmostEqual(profiles["front"][-1], analytic["front"][-1], places=4)

    def test_validate_template_rejects_corruption(self) -> None:
        broken = copy.deepcopy(self.template)
        broken["provenance"]["externalWeights"] = True
        with self.assertRaises(ParametricTemplateError):
            validate_template(broken)
        broken = copy.deepcopy(self.template)
        broken["landmarks"]["nose-base"]["position"] = [0.0, 1.0, 0.0]
        with self.assertRaises(ParametricTemplateError):
            validate_template(broken)
        broken = copy.deepcopy(self.template)
        broken["mesh"]["skinWeights"][0] = [0.5, 0.0, 0.0, 0.0]
        with self.assertRaises(ParametricTemplateError):
            validate_template(broken)
        broken = copy.deepcopy(self.template)
        broken["mesh"]["morphTargets"] = []
        with self.assertRaises(ParametricTemplateError):
            validate_template(broken)

    def test_cli_generate_validate_and_landmarks(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            out = Path(directory) / "template.json"
            result = run(PARAMETRIC, "generate", "--out", out)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(out.read_text()), self.template)
            validated = run(PARAMETRIC, "validate", out, "--json")
            self.assertEqual(validated.returncode, 0, validated.stderr)
            self.assertTrue(json.loads(validated.stdout)["valid"])
            landmarks = run(PARAMETRIC, "landmarks", "--json")
            self.assertEqual(landmarks.returncode, 0, landmarks.stderr)
            self.assertEqual(
                json.loads(landmarks.stdout)["landmarks"]["head-top"], [0.0, 1.75, 0.0]
            )


    def test_every_shell_is_closed_and_outward_oriented(self) -> None:
        from collections import Counter  # noqa: PLC0415
        from parametric_humanoid import _signed_volume  # noqa: PLC0415

        vertices, faces = self.mesh["vertices"], self.mesh["faces"]
        directed = Counter()
        for a, b, c in faces:
            directed[(a, b)] += 1
            directed[(b, c)] += 1
            directed[(c, a)] += 1
        self.assertTrue(all(count == 1 and directed[(b, a)] == 1 for (a, b), count in directed.items()))
        for shell in self.mesh["shells"]:
            subset = faces[shell["faceStart"]:shell["faceEnd"]]
            self.assertGreater(_signed_volume(vertices, subset), 0.0, shell["name"])

    def test_validate_template_rejects_corrupt_topology_and_skeleton(self) -> None:
        broken = copy.deepcopy(self.template)
        broken["mesh"]["faces"] = broken["mesh"]["faces"][:-1]
        broken["mesh"]["shells"][-1]["faceEnd"] -= 1
        with self.assertRaises(ParametricTemplateError):
            validate_template(broken)
        broken = copy.deepcopy(self.template)
        broken["mesh"]["faces"] = [[a, c, b] for a, b, c in broken["mesh"]["faces"]]
        with self.assertRaises(ParametricTemplateError):
            validate_template(broken)
        broken = copy.deepcopy(self.template)
        broken["bones"][0]["jointPos"][0] = float("nan")
        with self.assertRaises(ParametricTemplateError):
            validate_template(broken)
        broken = copy.deepcopy(self.template)
        broken["mesh"]["morphTargets"][0]["maxDisplacement"] = float("nan")
        with self.assertRaises(ParametricTemplateError):
            validate_template(broken)

    def test_canonical_nose_length_is_monotonic_and_face_profile_is_smooth(self) -> None:
        nose_bases = [
            generate_template({"noseLength": value})["landmarks"]["nose-base"]["position"][1]
            for value in (10, 20, 30, 35, 40)
        ]
        self.assertEqual(nose_bases, sorted(nose_bases, reverse=True))
        self.assertEqual(len(set(nose_bases)), 5)
        mouth_y = self.template["landmarks"]["mouth-line"]["position"][1]
        nose_y = self.template["landmarks"]["nose-base"]["position"][1]
        front = sorted({
            round(v[1], 6): v[2]
            for v in self.mesh["vertices"]
            if abs(v[0]) < 1e-6 and v[2] > 0.0 and mouth_y - 0.01 < v[1] < nose_y + 0.01
        }.items())
        zs = [z for _, z in front]
        self.assertGreater(len(zs), 3)
        self.assertLess(max(zs) - min(zs), 0.03)

    def test_jaw_width_scales_linearly_and_continuously(self) -> None:
        chin_y = self.template["landmarks"]["chin"]["position"][1]
        base_x = max(abs(x) for x, y, _ in self.mesh["vertices"] if abs(y - chin_y) < 1e-6)
        narrow = generate_template(face_controls={"jawWidth": 55.0})
        narrow_x = max(abs(x) for x, y, _ in narrow["mesh"]["vertices"] if abs(y - chin_y) < 1e-6)
        self.assertAlmostEqual(narrow_x / base_x, 55.0 / 78.0, places=4)
        ring = sorted(
            (math.degrees(math.atan2(x, z)), x)
            for x, y, z in narrow["mesh"]["vertices"] if abs(y - chin_y) < 1e-6
        )
        jumps = [abs(ring[i + 1][1] - ring[i][1]) for i in range(len(ring) - 1)]
        self.assertLess(max(jumps), 0.015)
        self.assertLess(abs(ring[0][1] - ring[-1][1]), 0.015)

    def test_cli_reports_incompatible_in_range_controls(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            controls = Path(directory) / "controls.json"
            controls.write_text(json.dumps({"headHeight": 25.0, "legLength": 70.0}), encoding="utf-8")
            result = run(PARAMETRIC, "generate", "--controls", controls)
            self.assertEqual(result.returncode, 2, result.stderr)
            self.assertIn("error:", result.stderr)


class ParametricSpecAndFactoryTest(unittest.TestCase):
    def test_spec_embeds_single_continuous_component_and_derived_rig(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            spec_path = Path(directory) / "spec.json"
            result = run(NEW_SPEC, "Parametric Human", "--character", "--parametric-template",
                         "--out", spec_path)
            self.assertEqual(result.returncode, 0, result.stderr)
            spec = json.loads(spec_path.read_text(encoding="utf-8"))
            components = spec["componentTree"]
            self.assertEqual([c["id"] for c in components], ["root", "humanoid-body"])
            body = components[1]
            self.assertEqual(body["primitive"], "parametric-humanoid")
            self.assertEqual(body["topologyClass"], "continuous-sculpt")
            self.assertEqual(body["transform"]["scale"], [1.0, 1.0, 1.0])
            template = template_from_spec(spec)
            self.assertEqual(template["kind"], KIND)
            self.assertEqual(len(template["mesh"]["morphTargets"]), 4)
            self.assertEqual(spec["rig"]["bones"][0]["id"], "pelvis")
            self.assertEqual(len(spec["rig"]["bones"]), len(template["bones"]))
            self.assertEqual(spec["parametricTemplate"]["morphTargetNames"] if "morphTargetNames" in spec["parametricTemplate"] else [m["name"] for m in template["mesh"]["morphTargets"]],
                             list(MORPH_TARGET_NAMES))
            errors, _warnings = validate_spec(spec)
            self.assertEqual(errors, [])

    def test_factory_emits_morphs_authored_skin_and_binds_template(self) -> None:
        import generate_threejs_factory as factory  # noqa: PLC0415

        with tempfile.TemporaryDirectory() as directory:
            spec_path = Path(directory) / "spec.json"
            result = run(NEW_SPEC, "Parametric Human", "--character", "--parametric-template",
                         "--out", spec_path)
            self.assertEqual(result.returncode, 0, result.stderr)
            spec = json.loads(spec_path.read_text(encoding="utf-8"))
            source = factory.generate(spec, "blockout")
            self.assertIn("function buildParametricHumanoidGeometry(", source)
            self.assertIn("buildParametricHumanoidGeometry(", source)
            self.assertIn("geometry.morphTargetsRelative = true;", source)
            self.assertIn("geometry.morphAttributes.position.push(attribute);", source)
            self.assertIn("new THREE.SkinnedMesh(", source)
            self.assertIn('for (const componentId of ["humanoid-body"])', source)
            self.assertIn("skinned.bind(skeleton, new THREE.Matrix4());", source)
            self.assertIn('"morphTargetNames": ["jawOpen", "blink", "smile", "browRaise"]', source)
            self.assertNotIn("mesh_humanoid_body_1Geometry.scale(", source)

    def test_template_helper_omitted_without_parametric_component(self) -> None:
        import generate_threejs_factory as factory  # noqa: PLC0415

        with tempfile.TemporaryDirectory() as directory:
            spec_path = Path(directory) / "spec.json"
            result = run(NEW_SPEC, "Plain Box", "--out", spec_path)
            self.assertEqual(result.returncode, 0, result.stderr)
            source = factory.generate(json.loads(spec_path.read_text(encoding="utf-8")), "blockout")
            self.assertNotIn("buildParametricHumanoidGeometry", source)

    def test_validator_rejects_missing_template_descriptor(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            spec_path = Path(directory) / "spec.json"
            result = run(NEW_SPEC, "Broken Human", "--character", "--parametric-template",
                         "--out", spec_path)
            self.assertEqual(result.returncode, 0, result.stderr)
            spec = json.loads(spec_path.read_text(encoding="utf-8"))
            del spec["componentTree"][1]["geometryDescriptor"]["humanoidTemplate"]
            errors, _warnings = validate_spec(spec)
            self.assertTrue(any("humanoidTemplate" in error for error in errors))

    def test_fitter_report_declares_parametric_template_provenance(self) -> None:
        from character_control_fit import fit_character_controls  # noqa: PLC0415

        report = fit_character_controls(
            default_controls_payload(),
            silhouette_profiles=predict_profiles(default_controls_payload(), 8),
            bands=8,
        )
        self.assertEqual(report["template"]["kind"], KIND)
        self.assertFalse(report["template"]["provenance"]["externalWeights"])

    def test_factory_passes_mesh_buffer_to_geometry_helper(self) -> None:
        import generate_threejs_factory as factory  # noqa: PLC0415

        with tempfile.TemporaryDirectory() as directory:
            spec_path = Path(directory) / "spec.json"
            result = run(NEW_SPEC, "Parametric Human", "--character", "--parametric-template",
                         "--out", spec_path)
            self.assertEqual(result.returncode, 0, result.stderr)
            spec = json.loads(spec_path.read_text(encoding="utf-8"))
            source = factory.generate(spec, "blockout")
            call = next(line for line in source.splitlines()
                        if "buildParametricHumanoidGeometry({" in line)
            argument = json.loads(call.split("buildParametricHumanoidGeometry(", 1)[1].strip().removesuffix(");"))
            self.assertEqual(set(argument), set(template_from_spec(spec)["mesh"]))
            self.assertIn("movedVertexCount: number", source)

    def test_spec_has_no_spurious_attachment_contract(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            spec_path = Path(directory) / "spec.json"
            result = run(NEW_SPEC, "Parametric Human", "--character", "--parametric-template",
                         "--out", spec_path)
            self.assertEqual(result.returncode, 0, result.stderr)
            spec = json.loads(spec_path.read_text(encoding="utf-8"))
            errors, warnings = validate_spec(spec)
            self.assertEqual(errors, [])
            self.assertFalse([
                warning for warning in warnings
                if "component 'humanoid-body' requires attachment" in warning
            ])

    def test_face_controls_flag_requires_parametric_template(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            face_path = Path(directory) / "face.json"
            face_path.write_text(json.dumps({"jawWidth": 70.0}), encoding="utf-8")
            result = run(NEW_SPEC, "Plain Box", "--character", "--face-controls", face_path)
            self.assertEqual(result.returncode, 2, result.stdout)
            self.assertIn("--face-controls requires --parametric-template", result.stderr)

    def test_in_place_fit_synced_parametric_template_and_rig(self) -> None:
        from character_control_fit import fit_character_controls  # noqa: PLC0415

        with tempfile.TemporaryDirectory() as directory:
            spec_path = Path(directory) / "spec.json"
            result = run(NEW_SPEC, "Parametric Human", "--character", "--parametric-template",
                         "--out", spec_path)
            self.assertEqual(result.returncode, 0, result.stderr)
            spec = json.loads(spec_path.read_text(encoding="utf-8"))
            report = fit_character_controls(
                default_controls_payload(),
                silhouette_profiles=predict_profiles(default_controls_payload(), 8),
                bands=8,
            )
            from named_controls import apply_controls_to_spec  # noqa: PLC0415
            from new_sculpt_spec import refresh_parametric_template  # noqa: PLC0415

            updated = apply_controls_to_spec(spec, report["controls"]["fitted"])
            refresh_parametric_template(updated)
            template = template_from_spec(updated)
            fitted = {
                record["name"]: record["value"]
                for record in updated["preSpecAssessment"]["anatomy"]["controls"]["controls"]
            }
            for name, value in fitted.items():
                self.assertAlmostEqual(template["controls"][name], value, places=4)
            self.assertEqual(len(updated["rig"]["bones"]), len(template["bones"]))
            self.assertEqual(updated["rig"]["source"], "parametric-template")
            errors, _warnings = validate_spec(updated)
            self.assertEqual(errors, [])


if __name__ == "__main__":
    unittest.main()
