#!/usr/bin/env python3
"""Negative coverage for the hard expression / teeth / eye face-layer gate."""

from __future__ import annotations

import copy
import sys
import unittest
from pathlib import Path

FORGE = Path(__file__).resolve().parents[1]
sys.path[:0] = [
    str(FORGE / "_shared"),
    str(FORGE / "stage2_spec"),
    str(FORGE / "stage3_build"),
    str(FORGE / "stage4_review"),
]

from face_layer_gate import FaceLayerGateError, face_layer_gate  # noqa: E402
from face_layers import compile_face_layers  # noqa: E402
from new_sculpt_spec import apply_character_template, make_spec  # noqa: E402
from orchestrate_passes import face_layer_gaps  # noqa: E402
from validate_sculpt_spec import validate_spec  # noqa: E402


def compiled_spec() -> dict:
    spec = make_spec("Anime Face", None, None)
    apply_character_template(spec, None, parametric_template=True)
    return compile_face_layers(spec)


def component(spec: dict, cid: str) -> dict:
    return next(c for c in spec["componentTree"] if c.get("id") == cid)


class FaceLayerGateFailureTest(unittest.TestCase):
    def test_missing_layers_block_the_gate(self) -> None:
        report = face_layer_gate(make_spec("No Layers", None, None))
        self.assertEqual(report["verdict"], "fail")
        self.assertTrue(any("faceLayers" in failure for failure in report["hardFailures"]))
        report = face_layer_gate({"componentTree": [], "faceLayers": None})
        self.assertEqual(report["verdict"], "fail")

    def test_missing_morph_channel_fails_expression(self) -> None:
        spec = compiled_spec()
        body = component(spec, "humanoid-body")
        body["geometryDescriptor"]["humanoidTemplate"]["mesh"]["morphTargets"] = [
            m for m in body["geometryDescriptor"]["humanoidTemplate"]["mesh"]["morphTargets"]
            if m["name"] != "frown"
        ]
        report = face_layer_gate(spec)
        self.assertEqual(report["verdict"], "fail")
        self.assertFalse(report["checks"]["expression"]["ok"])
        self.assertTrue(any("frown" in failure for failure in report["hardFailures"]))

    def test_missing_exclusive_preset_fails_profile(self) -> None:
        spec = compiled_spec()
        spec["faceLayers"]["expression"]["presets"]["conflict"] = {"smile": 0.5, "frown": 0.5}
        report = face_layer_gate(spec)
        self.assertEqual(report["verdict"], "fail")
        self.assertFalse(report["checks"]["expression"]["ok"])

    def test_missing_teeth_component_fails_teeth(self) -> None:
        spec = compiled_spec()
        spec["componentTree"] = [
            c for c in spec["componentTree"] if c.get("id") != "face-teeth-lower"
        ]
        report = face_layer_gate(spec)
        self.assertEqual(report["verdict"], "fail")
        self.assertFalse(report["checks"]["teeth"]["ok"])
        self.assertIn("faceBuildGate", " ".join(face_layer_gaps(spec)))

    def test_asymmetric_eye_pair_fails_mirror_check(self) -> None:
        spec = compiled_spec()
        component(spec, "face-eye-r")["transform"]["position"][1] += 0.01
        report = face_layer_gate(spec)
        self.assertEqual(report["verdict"], "fail")
        self.assertFalse(report["checks"]["eyes"]["ok"])
        self.assertTrue(any("sagittal mirror" in failure for failure in report["hardFailures"]))

    def test_iris_behind_sclera_fails_eye_ordering(self) -> None:
        spec = compiled_spec()
        sclera = component(spec, "face-eye-l")
        iris = component(spec, "face-iris-l")
        iris["transform"]["position"][2] = sclera["transform"]["position"][2]
        report = face_layer_gate(spec)
        self.assertEqual(report["verdict"], "fail")
        self.assertFalse(report["checks"]["eyes"]["ok"])

    def test_layer_intersection_fails_separation(self) -> None:
        spec = compiled_spec()
        tooth = component(spec, "face-teeth-upper")
        eye = component(spec, "face-eye-l")
        eye["transform"]["position"] = copy.deepcopy(tooth["transform"]["position"])
        eye["transform"]["scale"] = copy.deepcopy(tooth["transform"]["scale"])
        report = face_layer_gate(spec)
        self.assertEqual(report["verdict"], "fail")
        self.assertFalse(report["checks"]["separation"]["ok"])

    def test_bad_coupling_fails_couplings(self) -> None:
        spec = compiled_spec()
        spec["faceLayers"]["couplings"]["teeth"]["travelPerWeight"] = 5.0
        report = face_layer_gate(spec)
        self.assertEqual(report["verdict"], "fail")
        self.assertFalse(report["checks"]["couplings"]["ok"])

    def test_malformed_numeric_returns_structured_failure(self) -> None:
        spec = compiled_spec()
        spec["faceBuildGate"]["verdict"] = "pass"
        component(spec, "face-eye-l")["transform"]["position"][0] = "oops"
        report = face_layer_gate(spec)
        self.assertEqual(report["verdict"], "fail")
        self.assertTrue(any("finite number" in failure for failure in report["hardFailures"]))
        self.assertTrue(any("faceBuildGate does not match" in error for error in validate_spec(spec)[0]))

    def test_tampered_compiler_id_cannot_bypass_gate(self) -> None:
        spec = compiled_spec()
        spec["faceLayers"]["compiler"]["id"] = "tampered"
        spec["faceBuildGate"] = {"verdict": "fail", "hardFailures": ["everything broken"]}
        errors, _ = validate_spec(spec)
        self.assertTrue(any("face-layers-compiler" in error for error in errors))

    def test_coupling_targets_enabled_flags_and_compiler_metadata_are_gated(self) -> None:
        spec = compiled_spec()
        spec["faceLayers"]["couplings"]["teeth"]["componentId"] = "nonexistent-tooth"
        spec["faceLayers"]["couplings"]["eyes"]["componentIds"] = ["ghost-l", "ghost-r"]
        spec["faceLayers"]["couplings"]["eyes"]["property"] = "position"
        spec["faceLayers"]["couplings"]["teeth"]["axis"] = "z"
        spec["faceLayers"]["compiler"]["morphTargetNames"] = ["bogusChannel"]
        report = face_layer_gate(spec)
        self.assertEqual(report["verdict"], "fail")
        self.assertFalse(report["checks"]["couplings"]["ok"])
        self.assertFalse(report["checks"]["expression"]["ok"])
        stale = compiled_spec()
        stale["faceLayers"]["teeth"]["enabled"] = False
        stale["faceLayers"]["eyes"]["enabled"] = False
        stale_report = face_layer_gate(stale)
        self.assertEqual(stale_report["verdict"], "fail")
        self.assertFalse(stale_report["checks"]["teeth"]["ok"])
        self.assertFalse(stale_report["checks"]["eyes"]["ok"])
        self.assertFalse(stale_report["checks"]["couplings"]["ok"])

if __name__ == "__main__":
    unittest.main()
