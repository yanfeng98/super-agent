#!/usr/bin/env python3
"""Named character control schema, unit/bounds/lock validation and anatomy derivation tests."""

from __future__ import annotations

import copy
import json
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
]
from named_controls import (  # noqa: E402
    CANONICAL_CONTROL_NAMES,
    NamedControlError,
    apply_controls_to_anatomy,
    apply_controls_to_spec,
    controls_from_anatomy,
    default_controls_payload,
    normalize_control_payload,
)
from validate_sculpt_spec import validate_character_track  # noqa: E402

NEW_SPEC = ROOT / "forge" / "stage2_spec" / "new_sculpt_spec.py"
NAMED_CONTROLS = ROOT / "forge" / "stage2_spec" / "named_controls.py"


def run(script: Path, *args: object) -> subprocess.CompletedProcess[str]:
    return subprocess.run([sys.executable, str(script), *map(str, args)], capture_output=True, text=True)


class NamedControlSchemaTest(unittest.TestCase):
    def test_default_controls_declare_units_bounds_defaults_and_locks(self) -> None:
        payload = default_controls_payload()
        normalized = normalize_control_payload(payload)
        self.assertEqual(tuple(record["name"] for record in normalized["controls"]), CANONICAL_CONTROL_NAMES)
        self.assertEqual(len(normalized["controls"]), 9)
        for record in normalized["controls"]:
            self.assertIn(record["unit"], {"mm", "percent"})
            self.assertLess(record["min"], record["max"])
            self.assertGreaterEqual(record["default"], record["min"])
            self.assertLessEqual(record["default"], record["max"])
            self.assertEqual(record["value"], record["default"])
            self.assertIs(record["locked"], False)
        by_name = {record["name"]: record for record in normalized["controls"]}
        self.assertEqual(by_name["height"]["unit"], "mm")
        self.assertEqual(by_name["waistHipRatio"]["unit"], "percent")

    def test_normalization_rejects_malformed_documents(self) -> None:
        valid = default_controls_payload()

        def with_change(control_name: str, **changes: object) -> dict:
            payload = copy.deepcopy(valid)
            for record in payload["controls"]:
                if record["name"] == control_name:
                    record.update(changes)
            return payload

        cases = [
            ("empty", {"controls": []}, "non-empty"),
            ("not-object", "controls", "object or an array"),
            ("unknown-top", {**valid, "extra": True}, "unknown key"),
            ("kind", {**valid, "kind": "other"}, "kind"),
            ("schema", {**valid, "schemaVersion": 2}, "schemaVersion"),
            ("missing-canonical", {"controls": valid["controls"][:-1]}, "missing canonical"),
            ("duplicate", {"controls": valid["controls"] + [valid["controls"][0]]}, "duplicate"),
            ("unknown-key", {"controls": [{**valid["controls"][0], "color": "red"}] + valid["controls"][1:]}, "unknown key"),
            ("unit", with_change("height", unit="cm"), "unit must be one of"),
            ("canonical-unit", with_change("height", unit="percent"), "must be 'mm'"),
            ("min-negative", with_change("height", min=-1.0), "non-negative"),
            ("min-max", with_change("height", min=1900.0, max=1800.0, value=1850.0), "smaller than max"),
            ("default-bounds", with_change("height", default=1300.0, value=1750.0, min=1400.0), "default"),
            ("value-bounds", with_change("height", value=1200.0, min=1300.0), "value"),
            ("canonical-bounds", with_change("height", min=1100.0, max=2300.0), "exceed the canonical range"),
            ("locked", with_change("height", locked="yes"), "locked"),
            ("name", with_change("height", name="height field"), "whitespace"),
            ("non-finite", with_change("height", value=float("nan")), "finite"),
        ]
        for label, payload, expected in cases:
            with self.subTest(label=label):
                with self.assertRaises(NamedControlError) as raised:
                    normalize_control_payload(payload)
                self.assertIn(expected, str(raised.exception))

    def test_apply_derives_proportions_measurements_and_face_landmarks(self) -> None:
        payload = default_controls_payload()
        anatomy = apply_controls_to_anatomy({"pose": {"type": "bind"}, "faceLandmarks": {"eyeLine": 0.48}}, payload)

        self.assertIs(anatomy["applies"], True)
        self.assertIs(anatomy["controlsApplied"], True)
        self.assertEqual(anatomy["styleHeads"], 8.0)
        proportions = anatomy["proportions"]
        self.assertEqual(proportions["headUnit"], 0.125)
        self.assertEqual(proportions["torso"], 3.0)
        self.assertEqual(proportions["legs"], 4.0)
        self.assertEqual(proportions["shoulderWidth"], 2.0)
        self.assertEqual(proportions["hipWidth"], 1.5)
        self.assertEqual(proportions["chestDepth"], 1.28)
        self.assertEqual(proportions["waistWidth"], 1.2)
        self.assertEqual(proportions["faceWidth"], 0.75)
        self.assertEqual(proportions["noseLength"], 0.25)
        measurements = anatomy["measurements"]
        self.assertEqual(measurements["heightMm"], 1750.0)
        self.assertEqual(measurements["headHeightMm"], 218.75)
        self.assertEqual(measurements["shoulderWidthMm"], 437.5)
        self.assertEqual(measurements["chestDepthMm"], 280.0)
        self.assertEqual(measurements["hipWidthMm"], 328.125)
        self.assertEqual(measurements["waistWidthMm"], 262.5)
        self.assertEqual(measurements["legLengthMm"], 875.0)
        self.assertEqual(measurements["faceWidthMm"], 164.0625)
        self.assertEqual(measurements["noseLengthMm"], 54.6875)
        self.assertEqual(anatomy["faceLandmarks"]["eyeLine"], 0.48)
        self.assertEqual(anatomy["faceLandmarks"]["noseBase"], 0.73)
        self.assertEqual(anatomy["pose"], {"type": "bind"})
        self.assertEqual(len(anatomy["controls"]["controls"]), 9)

    def test_changing_a_control_changes_derived_proportions_and_measurements(self) -> None:
        payload = default_controls_payload()
        for record in payload["controls"]:
            if record["name"] == "shoulderWidth":
                record["value"] = 27.0
            if record["name"] == "height":
                record["value"] = 1800.0
        anatomy = apply_controls_to_anatomy(None, payload)
        self.assertEqual(anatomy["styleHeads"], 8.0)
        self.assertAlmostEqual(anatomy["proportions"]["shoulderWidth"], 2.16)
        self.assertEqual(anatomy["measurements"]["heightMm"], 1800.0)
        self.assertEqual(anatomy["measurements"]["shoulderWidthMm"], 486.0)

    def test_derivation_rejects_torso_inverting_control_combinations(self) -> None:
        payload = default_controls_payload()
        for record in payload["controls"]:
            if record["name"] == "headHeight":
                record["value"] = 25.0
            if record["name"] == "legLength":
                record["value"] = 70.0
        with self.assertRaises(NamedControlError) as raised:
            apply_controls_to_anatomy(None, payload)
        self.assertIn("neck and torso", str(raised.exception))

    def test_apply_controls_keeps_face_landmarks_ordered(self) -> None:
        anatomy = apply_controls_to_anatomy(
            {"faceLandmarks": {"eyeLine": 0.97, "mouthLine": 0.98}}, default_controls_payload()
        )
        landmarks = anatomy["faceLandmarks"]
        self.assertLess(landmarks["eyeLine"], landmarks["noseBase"])
        self.assertLess(landmarks["noseBase"], landmarks["mouthLine"])
        self.assertLessEqual(landmarks["mouthLine"], 1.0)

    def test_controls_from_anatomy_derives_values_and_roundtrips(self) -> None:
        anatomy = {
            "applies": True,
            "styleHeads": 8.0,
            "proportions": {"torso": 3.0, "legs": 4.0, "shoulderWidth": 2.0, "hipWidth": 1.5},
            "faceLandmarks": {"eyeLine": 0.5, "noseBase": 0.78},
        }
        controls = controls_from_anatomy(anatomy, height_mm=1800.0)
        by_name = {record["name"]: record for record in controls["controls"]}
        self.assertEqual(by_name["height"]["value"], 1800.0)
        self.assertEqual(by_name["headHeight"]["value"], 12.5)
        self.assertEqual(by_name["shoulderWidth"]["value"], 25.0)
        self.assertEqual(by_name["hipWidth"]["value"], 18.75)
        self.assertEqual(by_name["legLength"]["value"], 50.0)
        self.assertEqual(by_name["noseLength"]["value"], 28.0)
        self.assertEqual(by_name["headHeight"]["source"], "derived-from-anatomy")
        applied = apply_controls_to_anatomy(anatomy, controls)
        self.assertEqual(applied["measurements"]["heightMm"], 1800.0)
        self.assertAlmostEqual(applied["faceLandmarks"]["noseBase"], 0.78, places=3)

    def test_locked_control_survives_and_bounds_are_enforced(self) -> None:
        payload = default_controls_payload()
        for record in payload["controls"]:
            if record["name"] == "height":
                record["locked"] = True
        applied = apply_controls_to_anatomy(None, payload)
        height_record = next(record for record in applied["controls"]["controls"] if record["name"] == "height")
        self.assertIs(height_record["locked"], True)

        bad = copy.deepcopy(payload)
        for record in bad["controls"]:
            if record["name"] == "height":
                record["value"] = 3000.0
        with self.assertRaises(NamedControlError):
            apply_controls_to_anatomy(None, bad)

    def test_custom_control_is_allowed_in_addition_to_canonical_controls(self) -> None:
        payload = default_controls_payload()
        payload["controls"].append(
            {
                "name": "earLength",
                "unit": "percent",
                "value": 20.0,
                "min": 10.0,
                "max": 30.0,
                "default": 20.0,
                "locked": False,
            }
        )
        normalized = normalize_control_payload(payload)
        self.assertEqual(normalized["controls"][-1]["name"], "earLength")
        self.assertEqual(len(normalized["controls"]), 10)

    def test_validator_reports_control_errors_and_stale_proportions(self) -> None:
        payload = default_controls_payload()
        anatomy = apply_controls_to_anatomy(None, payload)
        spec = {
            "preSpecAssessment": {
                "objectClass": {"primaryDomain": "character"},
                "anatomy": anatomy,
            },
            "featureReviewTargets": [
                {"id": "anatomy-proportion"},
                {"id": "face-landmark-placement"},
                {"id": "pose-silhouette"},
                {"id": "outfit-and-palette"},
            ],
        }
        errors: list[str] = []
        warnings: list[str] = []
        validate_character_track(spec, errors, warnings)
        self.assertEqual(errors, [])

        stale = copy.deepcopy(spec)
        stale["preSpecAssessment"]["anatomy"]["proportions"]["shoulderWidth"] = 4.0
        errors = []
        validate_character_track(stale, errors, warnings)
        self.assertTrue(any("anatomy.proportions.shoulderWidth" in error for error in errors), errors)

        stale_measurements = copy.deepcopy(spec)
        stale_measurements["preSpecAssessment"]["anatomy"]["measurements"]["chestDepthMm"] = 999.0
        errors = []
        validate_character_track(stale_measurements, errors, warnings)
        self.assertTrue(any("anatomy.measurements.chestDepthMm" in error for error in errors), errors)

        malformed = copy.deepcopy(spec)
        malformed["preSpecAssessment"]["anatomy"]["controls"]["controls"][0]["unit"] = "cm"
        errors = []
        validate_character_track(malformed, errors, warnings)
        self.assertTrue(any("anatomy.controls" in error for error in errors), errors)

    def test_apply_controls_to_spec_preserves_spec_fields(self) -> None:
        spec = {"targetName": "Person", "preSpecAssessment": {"anatomy": {"applies": False}}}
        updated = apply_controls_to_spec(spec, default_controls_payload())
        self.assertEqual(updated["targetName"], "Person")
        self.assertIs(updated["preSpecAssessment"]["anatomy"]["applies"], True)
        self.assertIs(spec["preSpecAssessment"]["anatomy"]["applies"], False)  # input not mutated


class NamedControlsCliTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_cli_init_validate_and_apply_to_spec(self) -> None:
        controls = self.dir / "controls.json"
        init = run(NAMED_CONTROLS, "init", "--set", "shoulderWidth=27", "--lock", "height", "--out", controls)
        self.assertEqual(init.returncode, 0, init.stderr + init.stdout)
        payload = json.loads(controls.read_text(encoding="utf-8"))
        by_name = {record["name"]: record for record in payload["controls"]}
        self.assertEqual(by_name["shoulderWidth"]["value"], 27.0)
        self.assertIs(by_name["height"]["locked"], True)

        validated = run(NAMED_CONTROLS, "validate", controls, "--json")
        self.assertEqual(validated.returncode, 0, validated.stderr)
        self.assertEqual(json.loads(validated.stdout)["locked"], ["height"])

        spec = self.dir / "spec.json"
        spec.write_text(json.dumps({"targetName": "Person", "preSpecAssessment": {}}), encoding="utf-8")
        applied = run(NAMED_CONTROLS, "apply", spec, "--controls", controls, "--in-place")
        self.assertEqual(applied.returncode, 0, applied.stderr + applied.stdout)
        updated = json.loads(spec.read_text(encoding="utf-8"))
        anatomy = updated["preSpecAssessment"]["anatomy"]
        self.assertIs(anatomy["controlsApplied"], True)
        self.assertAlmostEqual(anatomy["proportions"]["shoulderWidth"], 2.16)

        seeded = self.dir / "seeded.json"
        from_anatomy = run(NAMED_CONTROLS, "from-anatomy", spec, "--height-mm", "1800", "--out", seeded)
        self.assertEqual(from_anatomy.returncode, 0, from_anatomy.stderr + from_anatomy.stdout)
        seeded_payload = json.loads(seeded.read_text(encoding="utf-8"))
        seeded_by_name = {record["name"]: record for record in seeded_payload["controls"]}
        self.assertEqual(seeded_by_name["height"]["value"], 1800.0)
        self.assertAlmostEqual(seeded_by_name["shoulderWidth"]["value"], 27.0, places=3)

    def test_cli_rejects_invalid_controls_without_traceback(self) -> None:
        bad = self.dir / "bad.json"
        bad.write_text(json.dumps({"controls": [{"name": "height"}]}), encoding="utf-8")
        result = run(NAMED_CONTROLS, "validate", bad)
        self.assertEqual(result.returncode, 2)
        self.assertIn("error:", result.stderr)
        self.assertNotIn("Traceback", result.stderr)

    def test_new_sculpt_spec_controls_drive_anatomy_and_geometry(self) -> None:
        controls = self.dir / "controls.json"
        init = run(NAMED_CONTROLS, "init", "--set", "shoulderWidth=27", "--set", "faceWidth=70", "--out", controls)
        self.assertEqual(init.returncode, 0, init.stderr + init.stdout)
        spec_path = self.dir / "spec.json"
        made = run(NEW_SPEC, "Person", "--character", "--controls", controls, "--out", spec_path)
        self.assertEqual(made.returncode, 0, made.stderr + made.stdout)
        spec = json.loads(spec_path.read_text(encoding="utf-8"))
        anatomy = spec["preSpecAssessment"]["anatomy"]
        self.assertIs(anatomy["controlsApplied"], True)
        self.assertAlmostEqual(anatomy["proportions"]["shoulderWidth"], 2.16)
        self.assertEqual(anatomy["measurements"]["faceWidthMm"], 153.125)

        by_id = {component["id"]: component for component in spec["componentTree"]}
        chest_depth = by_id["chest"]["transform"]["scale"][2]
        head_width = by_id["head"]["transform"]["scale"][0]
        head_depth = by_id["head"]["transform"]["scale"][2]
        self.assertAlmostEqual(chest_depth, anatomy["measurements"]["chestDepthMm"] / 1000.0, places=5)
        self.assertAlmostEqual(head_width, anatomy["measurements"]["faceWidthMm"] / 1000.0, places=5)
        self.assertAlmostEqual(head_depth, 0.85 * anatomy["measurements"]["headHeightMm"] / 1000.0, places=5)
        # Attachment cylinders drive the emitted geometry; scale is schema-metadata fallback only.
        self.assertAlmostEqual(
            by_id["chest"]["attachment"]["baseRadius"],
            anatomy["measurements"]["chestDepthMm"] / 2000.0,
            places=5,
        )
        self.assertLess(
            by_id["chest"]["attachment"]["endRadius"],
            by_id["chest"]["attachment"]["baseRadius"],
        )
        self.assertAlmostEqual(
            by_id["abdomen"]["attachment"]["baseRadius"],
            anatomy["measurements"]["waistWidthMm"] / 2000.0,
            places=5,
        )

        from validate_sculpt_spec import validate_spec  # noqa: PLC0415

        errors, _warnings = validate_spec(spec)
        control_errors = [error for error in errors if "controls" in error]
        self.assertEqual(control_errors, [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
