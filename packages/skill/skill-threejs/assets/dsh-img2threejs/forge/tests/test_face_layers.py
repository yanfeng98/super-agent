#!/usr/bin/env python3
"""Tests for the editable expression / teeth / eye face-layer compiler."""

from __future__ import annotations

import copy
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

FORGE = Path(__file__).resolve().parents[1]
ROOT = FORGE.parent
sys.path[:0] = [
    str(FORGE / "_shared"),
    str(FORGE / "stage2_spec"),
    str(FORGE / "stage3_build"),
    str(FORGE / "stage4_review"),
]

from face_layers import (  # noqa: E402
    ALL_COMPONENT_IDS,
    EXTRA_MORPH_NAMES,
    FaceLayersError,
    build_extra_morph_targets,
    compile_face_layers,
    default_face_layers_profile,
    validate_face_layers_profile,
)
from generate_threejs_factory import generate  # noqa: E402
from new_sculpt_spec import make_spec, apply_character_template  # noqa: E402
from orchestrate_passes import next_required_evidence, pass_specific_gaps, spec_has_face_layers  # noqa: E402
from parametric_humanoid import generate_template  # noqa: E402
from validate_sculpt_spec import validate_spec  # noqa: E402


def run_new_spec(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(FORGE / "stage2_spec" / "new_sculpt_spec.py"), *args],
        capture_output=True, text=True,
    )


def base_spec() -> dict:
    spec = make_spec("Anime Face", None, None)
    apply_character_template(spec, None, parametric_template=True)
    return spec


class FaceLayersTest(unittest.TestCase):
    def test_default_profile_validates(self) -> None:
        profile = default_face_layers_profile()
        self.assertEqual(validate_face_layers_profile(profile), profile)
        self.assertIn("happy", profile["expression"]["presets"])
        self.assertIn("winkLeft", profile["expression"]["presets"])

    def test_rejects_unknown_channels_and_exclusive_preset_mixes(self) -> None:
        profile = default_face_layers_profile()
        profile["expression"]["presets"]["bad"] = {"smile": 0.5, "frown": 0.5}
        with self.assertRaises(FaceLayersError):
            validate_face_layers_profile(profile)
        profile = default_face_layers_profile()
        profile["expression"]["presets"]["bad"] = {"unknownMorph": 1.0}
        with self.assertRaises(FaceLayersError):
            validate_face_layers_profile(profile)
        profile = default_face_layers_profile()
        profile["expression"]["presets"]["happy"]["smile"] = 2.0
        with self.assertRaises(FaceLayersError):
            validate_face_layers_profile(profile)

    def test_extra_morphs_are_sparse_relative_and_non_noop(self) -> None:
        template = generate_template()
        morphs = build_extra_morph_targets(template)
        self.assertEqual([m["name"] for m in morphs], list(EXTRA_MORPH_NAMES))
        vertex_count = len(template["mesh"]["vertices"])
        for morph in morphs:
            self.assertTrue(morph["relative"])
            self.assertEqual(morph["movedVertexCount"], len(morph["deltas"]))
            self.assertGreater(morph["maxDisplacement"], 0.0)
            for entry in morph["deltas"]:
                self.assertEqual(len(entry), 4)
                self.assertTrue(0 <= entry[0] < vertex_count)
        # blinkLeft only moves vertices on the character's left (+X).
        blink_left = morphs[0]
        for entry in blink_left["deltas"]:
            self.assertGreater(template["mesh"]["vertices"][entry[0]][0], 0.0)

    def test_compile_adds_layers_passes_gate_and_validates(self) -> None:
        spec = base_spec()
        compiled = compile_face_layers(spec)
        self.assertEqual(compiled["faceBuildGate"]["verdict"], "pass")
        self.assertEqual(compiled["faceBuildGate"]["hardFailures"], [])
        self.assertEqual(validate_spec(compiled)[0], [])
        component_ids = {c["id"] for c in compiled["componentTree"]}
        self.assertTrue(set(ALL_COMPONENT_IDS).issubset(component_ids))
        self.assertEqual(len(compiled["faceLayers"]["compiler"]["morphTargetNames"]), 9)
        self.assertGreaterEqual(len(compiled["materials"]), 8)
        self.assertTrue(spec_has_face_layers(compiled))
        self.assertEqual(pass_specific_gaps(compiled, "blockout"), [])
        evidence = " ".join(next_required_evidence(compiled, "blockout"))
        self.assertIn("faceBuildGate", evidence)

    def test_compile_is_idempotent_and_honors_profile_edits(self) -> None:
        compiled = compile_face_layers(base_spec())
        second = compile_face_layers(compiled)
        self.assertEqual(second, compiled)
        profile = default_face_layers_profile()
        profile["expression"]["presets"]["custom"] = {"jawOpen": 0.4}
        edited = compile_face_layers(compiled, profile=profile)
        self.assertIn("custom", edited["faceLayers"]["expression"]["presets"])
        self.assertEqual(len(edited["componentTree"]), len(compiled["componentTree"]))
        self.assertEqual(edited["faceBuildGate"]["verdict"], "pass")

    def test_compile_can_disable_teeth_and_eyes_independently(self) -> None:
        profile = default_face_layers_profile()
        profile["teeth"]["enabled"] = False
        profile["eyes"]["enabled"] = False
        compiled = compile_face_layers(base_spec(), profile=profile)
        self.assertEqual(compiled["faceLayers"]["compiler"]["componentIds"], [])
        self.assertEqual(compiled["faceBuildGate"]["verdict"], "pass")
        self.assertEqual(validate_spec(compiled)[0], [])

    def test_compile_requires_parametric_template(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            spec_path = Path(directory) / "spec.json"
            result = run_new_spec("Plain", "--out", str(spec_path))
            self.assertEqual(result.returncode, 0, result.stderr)
            spec = json.loads(spec_path.read_text(encoding="utf-8"))
            with self.assertRaises(FaceLayersError):
                compile_face_layers(spec)

    def test_new_spec_cli_wires_flags_and_rejects_missing_template(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            spec_path = Path(directory) / "spec.json"
            result = run_new_spec("Anime Face", "--character", "--parametric-template",
                                  "--face-layers", "--out", str(spec_path))
            self.assertEqual(result.returncode, 0, result.stderr)
            compiled = json.loads(spec_path.read_text(encoding="utf-8"))
            self.assertEqual(compiled["faceBuildGate"]["verdict"], "pass")
            bad = run_new_spec("Anime Face", "--character", "--face-layers")
            self.assertNotEqual(bad.returncode, 0)
            self.assertIn("--parametric-template", bad.stderr)

    def test_factory_emits_face_layer_runtime_and_extra_morphs(self) -> None:
        compiled = compile_face_layers(base_spec())
        source = generate(compiled, "blockout")
        self.assertIn("root.userData.faceLayers = {", source)
        for name in EXTRA_MORPH_NAMES:
            self.assertIn(f'"{name}"', source)
        self.assertIn("face-catchlight-l", source)
        self.assertIn("face-teeth-lower", source)

    def test_face_layer_gate_cli_passes_and_fails_on_tamper(self) -> None:
        compiled = compile_face_layers(base_spec())
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "spec.json"
            path.write_text(json.dumps(compiled), encoding="utf-8")
            gate = subprocess.run(
                [sys.executable, str(FORGE / "stage4_review" / "face_layer_gate.py"), str(path), "--json"],
                capture_output=True, text=True,
            )
            self.assertEqual(gate.returncode, 0, gate.stderr)
            self.assertEqual(json.loads(gate.stdout)["verdict"], "pass")

            tampered = copy.deepcopy(compiled)
            tampered["faceBuildGate"]["verdict"] = "pass"
            for component in tampered["componentTree"]:
                if component["id"] == "face-eye-r":
                    component["transform"]["position"][0] += 0.01
            path.write_text(json.dumps(tampered), encoding="utf-8")
            errors, _ = validate_spec(tampered)
            self.assertTrue(any("faceBuildGate does not match" in error for error in errors))
            fail = subprocess.run(
                [sys.executable, str(FORGE / "stage4_review" / "face_layer_gate.py"), str(path), "--json"],
                capture_output=True, text=True,
            )
            self.assertEqual(fail.returncode, 1)
            self.assertEqual(json.loads(fail.stdout)["verdict"], "fail")
    def test_rejects_invalid_schema_version_and_kind(self) -> None:
        for bad in ({"schemaVersion": 2}, {"kind": "other"}):
            with self.subTest(bad=bad), self.assertRaises(FaceLayersError):
                validate_face_layers_profile(bad)


if __name__ == "__main__":
    unittest.main()
