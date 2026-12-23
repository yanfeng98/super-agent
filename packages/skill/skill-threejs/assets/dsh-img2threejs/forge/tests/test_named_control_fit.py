#!/usr/bin/env python3
"""Named-control fitting, +/- probe, protected-neighborhood and character fitter tests."""

from __future__ import annotations

import json
import math
import struct
import subprocess
import sys
import tempfile
import unittest
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [
    str(ROOT / "forge"),
    str(ROOT / "forge" / "_shared"),
    str(ROOT / "forge" / "stage1_intake"),
    str(ROOT / "forge" / "stage2_spec"),
    str(ROOT / "forge" / "stage4_review"),
]
from forge.stage1_intake.camera_fitting_math import project_landmark  # noqa: E402
from forge.stage1_intake.camera_fitting_types import CameraParameters  # noqa: E402
from forge.stage2_spec.named_controls import (  # noqa: E402
    apply_controls_to_anatomy,
    default_controls_payload,
)
from forge.stage4_review.character_control_fit import (  # noqa: E402
    CONTROL_PROTECTED_NEIGHBORHOOD,
    evaluate_controls,
    fit_character_controls,
    main as fit_main,
    normalize_profile,
    parse_camera_descriptor,
    parse_observed_landmarks,
    predict_profiles,
    silhouette_profile_from_image,
    template_landmarks,
)
from forge.stage4_review.fit_params import (  # noqa: E402
    FitInputError,
    NonFiniteScoreError,
    NamedControl,
    NamedFitConfig,
    ProbeEvaluation,
    fit_named_controls,
)

NEW_SPEC = ROOT / "forge" / "stage2_spec" / "new_sculpt_spec.py"
NAMED_CONTROLS = ROOT / "forge" / "stage2_spec" / "named_controls.py"
FIT_CLI = ROOT / "forge" / "stage4_review" / "character_control_fit.py"
EXTRACT_LANDMARKS = ROOT / "forge" / "stage1_intake" / "extract_landmarks.py"


def run(script: Path, *args: object) -> subprocess.CompletedProcess[str]:
    return subprocess.run([sys.executable, str(script), *map(str, args)], capture_output=True, text=True)


def write_png(path: Path, rect: tuple[int, int, int, int], *, width: int = 64, height: int = 64, color: tuple[int, int, int] = (20, 20, 20)) -> None:
    raw = bytearray()
    x0, x1, y0, y1 = rect
    for y in range(height):
        raw.append(0)
        for x in range(width):
            pixel = color if (x0 <= x < x1 and y0 <= y < y1) else (255, 255, 255)
            raw += bytes(pixel)

    def chunk(tag: bytes, data: bytes) -> bytes:
        checksum = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", checksum)

    Path(path).write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + chunk(b"IEND", b"")
    )


def default_values() -> dict[str, float]:
    return {record["name"]: float(record["value"]) for record in default_controls_payload()["controls"]}


def test_camera() -> CameraParameters:
    return CameraParameters(640, 480, 40.0, 0.0, 0.0, 0.0, (0.0, 0.9, 4.0))


class NamedFitParamsTest(unittest.TestCase):
    def test_named_fit_recovers_unlocked_controls_and_records_changes(self) -> None:
        controls = [
            NamedControl("width", 0.0, -2.0, 2.0, False, "percent"),
            NamedControl("depth", 0.0, -2.0, 2.0, False, "mm"),
            NamedControl("locked", 0.5, 0.0, 1.0, True, "percent"),
        ]

        def objective(values: dict[str, float]) -> ProbeEvaluation:
            width_error = values["width"] - 1.0
            depth_error = values["depth"] + 0.5
            locked_error = values["locked"] - 0.5
            return ProbeEvaluation(
                10.0 - width_error**2 - depth_error**2 - locked_error**2,
                {"protected": 1.0},
            )

        result = fit_named_controls(
            controls,
            objective,
            NamedFitConfig(max_iterations=40, max_evaluations=1000, probe_fraction=0.1, plateau_iterations=3),
        )
        self.assertIsInstance(result, object)
        self.assertIn(result.status, {"plateau", "max-evaluations", "max-iterations"})
        values = result.values()
        self.assertAlmostEqual(values["width"], 1.0, delta=0.06)
        self.assertAlmostEqual(values["depth"], -0.5, delta=0.06)
        self.assertEqual(values["locked"], 0.5)
        self.assertEqual(result.locked(), ["locked"])
        self.assertTrue(result.changes)
        self.assertTrue(all(change.unit in {"percent", "mm"} for change in result.changes))
        self.assertTrue(all(change.before != change.after for change in result.changes))
        self.assertFalse(any(probe.control == "locked" for probe in result.probes))
        width_probes = [probe for probe in result.probes if probe.control == "width" and probe.iteration == 1]
        self.assertEqual({probe.direction for probe in width_probes}, {-1, 1})
        payload = result.to_json()
        self.assertEqual(set(payload["namedValues"]), {"width", "depth", "locked"})
        self.assertTrue(payload["locked"] == ["locked"])
        self.assertTrue(payload["changes"])
        self.assertTrue(payload["probes"])

    def test_probe_is_rejected_when_protected_neighborhood_degrades(self) -> None:
        control = [NamedControl("x", 0.0, -1.0, 1.0, False, "percent")]

        def objective(values: dict[str, float]) -> ProbeEvaluation:
            if values["x"] > 0.0:
                return ProbeEvaluation(0.9, {"head": 0.2})
            if values["x"] < 0.0:
                return ProbeEvaluation(0.1, {"head": 1.0})
            return ProbeEvaluation(0.5, {"head": 1.0})

        result = fit_named_controls(
            control,
            objective,
            NamedFitConfig(max_iterations=2, max_evaluations=20, probe_fraction=0.5, plateau_iterations=1),
            protected_by_control={"x": ["head"]},
        )
        self.assertEqual(result.values()["x"], 0.0)
        self.assertEqual(result.changes, ())
        rejected = [probe for probe in result.probes if probe.direction == 1]
        self.assertTrue(rejected)
        self.assertEqual(rejected[0].reason, "neighborhood-degraded")
        self.assertFalse(rejected[0].accepted)
        self.assertEqual(rejected[0].neighborhood_before, {"head": 1.0})
        self.assertEqual(rejected[0].neighborhood_after, {"head": 0.2})

    def test_neighborhood_tolerance_allows_a_small_decrease(self) -> None:
        control = [NamedControl("x", 0.0, 0.0, 2.0, False)]
        calls: list[float] = []

        def objective(values: dict[str, float]) -> ProbeEvaluation:
            calls.append(values["x"])
            if values["x"] >= 1.0:
                return ProbeEvaluation(0.9, {"head": 0.9999999995})
            return ProbeEvaluation(0.5, {"head": 1.0})

        result = fit_named_controls(
            control,
            objective,
            NamedFitConfig(max_iterations=1, max_evaluations=10, probe_fraction=0.5, neighborhood_tolerance=1e-9, plateau_iterations=1),
            protected_by_control={"x": ["head"]},
        )
        self.assertEqual(result.values()["x"], 1.0)
        self.assertEqual(result.changes[0].before, 0.0)
        self.assertEqual(result.changes[0].after, 1.0)
        self.assertTrue(calls[:2] == [0.0, 1.0])

    def test_at_bound_and_budget_and_plateau_behavior(self) -> None:
        bound = [NamedControl("x", 1.0, 0.0, 1.0, False)]
        result = fit_named_controls(
            bound,
            lambda values: ProbeEvaluation(values["x"]),
            NamedFitConfig(max_iterations=1, max_evaluations=10, probe_fraction=0.25, plateau_iterations=1),
        )
        self.assertEqual(result.values()["x"], 1.0)
        self.assertIn("at-bound", [probe.reason for probe in result.probes])

        budget = fit_named_controls(
            [NamedControl("x", 0.0, -1.0, 1.0)],
            lambda values: ProbeEvaluation(1.0 - abs(values["x"])),
            NamedFitConfig(max_iterations=2, max_evaluations=1),
        )
        self.assertEqual(budget.status, "max-evaluations")
        self.assertEqual(budget.evaluations, 1)
        self.assertEqual(budget.changes, ())
        self.assertEqual(budget.probes[0].reason, "budget-exhausted")

        plateau = fit_named_controls(
            [NamedControl("x", 0.0, -1.0, 1.0)],
            lambda _values: ProbeEvaluation(0.5),
            NamedFitConfig(max_iterations=5, max_evaluations=20, plateau_iterations=2),
        )
        self.assertEqual(plateau.status, "plateau")
        self.assertEqual(plateau.changes, ())

    def test_rejects_malformed_named_fit_inputs(self) -> None:
        objective = lambda _values: ProbeEvaluation(1.0)
        bad_controls = (
            ([], "controls"),
            ([NamedControl("", 0.0, -1.0, 1.0)], "controls[0].name"),
            ([NamedControl("x", 0.0, -1.0, 1.0), NamedControl("x", 0.0, -1.0, 1.0)], "controls[1].name"),
            ([NamedControl("x", 0.0, 1.0, -1.0)], "controls[0]"),
            ([NamedControl("x", 2.0, -1.0, 1.0)], "controls[0].value"),
            ([{"name": "x", "value": 0, "lower": -1, "upper": 1, "locked": "no"}], "controls[0].locked"),
            ([{"name": "x", "value": 0, "lower": -1, "upper": 1, "extra": 1}], "controls[0]"),
        )
        for controls, field in bad_controls:
            with self.subTest(field=field, controls=controls):
                with self.assertRaises(FitInputError) as raised:
                    fit_named_controls(controls, objective)
                self.assertEqual(raised.exception.field, field)

        control = [NamedControl("x", 0.0, -1.0, 1.0)]
        with self.assertRaises(FitInputError) as raised:
            fit_named_controls(control, objective, NamedFitConfig(probe_fraction=0.0))
        self.assertEqual(raised.exception.field, "config.probe_fraction")
        with self.assertRaises(FitInputError) as raised:
            fit_named_controls(control, lambda _values: {"score": 1.0})  # type: ignore[arg-type]
        self.assertEqual(raised.exception.field, "objective")
        with self.assertRaises(NonFiniteScoreError):
            fit_named_controls(control, lambda _values: ProbeEvaluation(math.nan))
        with self.assertRaises(FitInputError) as raised:
            fit_named_controls(
                control,
                objective,
                protected_by_control={"missing": ["head"]},
            )
        self.assertEqual(raised.exception.field, "protected_by_control")
        with self.assertRaises(FitInputError) as raised:
            fit_named_controls(
                control,
                objective,
                protected_by_control={"x": "head"},  # type: ignore[dict-item]
            )
        self.assertEqual(raised.exception.field, "protected_by_control['x']")

    def test_missing_protected_metric_fails_loud(self) -> None:
        control = [NamedControl("x", 0.0, -1.0, 1.0)]
        with self.assertRaises(FitInputError) as raised:
            fit_named_controls(
                control,
                lambda values: ProbeEvaluation(1.0 - abs(values["x"]), {}),
                protected_by_control={"x": ["head"]},
            )
        self.assertEqual(raised.exception.field, "protected_by_control")
        self.assertIn("head", str(raised.exception))


class CharacterControlFitTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.camera = test_camera()
        self.true_values = default_values()
        self.observed = {
            name: project_landmark(point, self.camera)
            for name, point in template_landmarks(self.true_values).items()
        }
        self.observed = {name: point for name, point in self.observed.items() if point is not None}

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_template_landmarks_and_profiles_follow_controls(self) -> None:
        landmarks = template_landmarks(self.true_values)
        self.assertEqual(len(landmarks), 19)
        self.assertEqual(landmarks["head-top"], (0.0, 1.75, 0.0))
        self.assertAlmostEqual(landmarks["shoulder-left"][0], 0.4375 / 2.0)
        self.assertAlmostEqual(landmarks["shoulder-left"][1], 1.75 - 0.21875 - 0.3 * 0.21875)
        self.assertAlmostEqual(landmarks["hip-left"][1], 0.875)
        self.assertAlmostEqual(landmarks["nose-base"][1], 1.75 - 0.5 * 0.21875 - 0.25 * 0.21875)

        changed = dict(self.true_values)
        changed["shoulderWidth"] = 35.0
        changed["legLength"] = 45.0
        changed["faceWidth"] = 90.0
        other = template_landmarks(changed)
        self.assertGreater(other["shoulder-left"][0], landmarks["shoulder-left"][0])
        self.assertLess(other["hip-left"][1], landmarks["hip-left"][1])
        self.assertGreater(abs(other["eye-left"][0]), abs(landmarks["eye-left"][0]))

        front_before = predict_profiles(self.true_values, 8)
        front_after = predict_profiles(changed, 8)
        self.assertEqual(set(front_before), {"front", "side"})
        self.assertEqual(len(front_before["front"]), 8)
        self.assertNotEqual(front_before["front"], front_after["front"])

    def test_template_landmarks_keep_mouth_below_nose_for_long_nose(self) -> None:
        values = self.true_values
        derived = apply_controls_to_anatomy(None, default_controls_payload())["faceLandmarks"]
        default_landmarks = template_landmarks(values)
        self.assertAlmostEqual(
            default_landmarks["mouth-line"][1],
            values["height"] / 1000.0 - derived["mouthLine"] * values["height"] / 1000.0 * values["headHeight"] / 100.0,
        )

        long_nose = dict(values, noseLength=40.0)
        landmarks = template_landmarks(long_nose)
        self.assertLess(landmarks["mouth-line"][1], landmarks["nose-base"][1])
        self.assertLess(landmarks["nose-base"][1], landmarks["eye-left"][1])

    def test_evaluation_scores_reprojection_and_silhouette_gaps(self) -> None:
        exact = evaluate_controls(self.true_values, observed_landmarks=self.observed, camera=self.camera)
        self.assertAlmostEqual(exact.score, 1.0)
        self.assertAlmostEqual(exact.reprojection_rms_pixels or 0.0, 0.0)
        self.assertEqual(set(exact.region_scores), {"head", "torso", "legs"})
        self.assertEqual(exact.silhouette_gaps, {})

        perturbed = dict(self.true_values)
        perturbed["height"] = 1850.0
        moved = evaluate_controls(perturbed, observed_landmarks=self.observed, camera=self.camera)
        self.assertLess(moved.score, exact.score)
        self.assertGreater(moved.reprojection_rms_pixels or 0.0, 0.0)

        profiles = predict_profiles(self.true_values, 10)
        with_profiles = evaluate_controls(
            self.true_values,
            observed_landmarks=self.observed,
            camera=self.camera,
            silhouette_profiles=profiles,
            bands=10,
        )
        self.assertAlmostEqual(with_profiles.score, 1.0)
        self.assertEqual(with_profiles.silhouette_gaps, {"front": 0.0, "side": 0.0})
        profile_objects = {
            "front": {"widths": profiles["front"], "bands": 10},
            "side": {"widths": profiles["side"], "bands": 10},
        }
        from_objects = evaluate_controls(
            self.true_values, silhouette_profiles=profile_objects, bands=10
        )
        self.assertAlmostEqual(from_objects.score, 1.0)

        wrong_profiles = {
            "front": [width + 0.05 for width in profiles["front"]],
            "side": [width - 0.05 for width in profiles["side"]],
        }
        gap = evaluate_controls(
            self.true_values,
            observed_landmarks=self.observed,
            camera=self.camera,
            silhouette_profiles=wrong_profiles,
            bands=10,
        )
        self.assertAlmostEqual(gap.silhouette_gaps["front"], 0.05)
        self.assertAlmostEqual(gap.silhouette_gaps["side"], 0.05)

    def test_fit_character_controls_improves_reprojection_and_records_before_after(self) -> None:
        payload = default_controls_payload()
        for record in payload["controls"]:
            if record["name"] == "height":
                record["value"] = 1850.0
            elif record["name"] == "shoulderWidth":
                record["value"] = 29.0
            elif record["name"] == "legLength":
                record["value"] = 45.0
            elif record["name"] == "faceWidth":
                record["value"] = 68.0
            elif record["name"] == "headHeight":
                record["locked"] = True
                record["value"] = 12.0
        report = fit_character_controls(
            payload,
            observed_landmarks=self.observed,
            camera=self.camera,
            config=NamedFitConfig(max_iterations=30, max_evaluations=500, probe_fraction=0.1, plateau_iterations=3),
        )
        self.assertGreater(report["final"]["score"], report["initial"]["score"])
        self.assertLess(report["final"]["reprojectionRmsPixels"], report["initial"]["reprojectionRmsPixels"])
        self.assertIn("headHeight", report["locked"])
        fitted_by_name = {record["name"]: record for record in report["controls"]["fitted"]["controls"]}
        self.assertEqual(fitted_by_name["headHeight"]["value"], 12.0)
        self.assertIs(fitted_by_name["headHeight"]["locked"], True)
        self.assertLess(abs(fitted_by_name["shoulderWidth"]["value"] - 25.0), 3.0)
        self.assertLess(abs(fitted_by_name["legLength"]["value"] - 50.0), 3.0)
        self.assertTrue(report["changes"])
        for change in report["changes"]:
            self.assertIn("before", change)
            self.assertIn("after", change)
            self.assertNotEqual(change["before"], change["after"])
            self.assertIn(change["unit"], {"mm", "percent"})
            self.assertGreater(change["scoreAfter"], change["scoreBefore"])
        self.assertGreater(report["landmarks"]["count"], 10)
        self.assertEqual(report["silhouette"]["views"], [])

    def test_fit_character_controls_with_profiles_and_silhouette_only(self) -> None:
        profiles = predict_profiles(self.true_values, 8)
        perturbed = default_controls_payload()
        for record in perturbed["controls"]:
            if record["name"] == "shoulderWidth":
                record["value"] = 30.0
            if record["name"] == "chestDepth":
                record["value"] = 20.0
        report = fit_character_controls(
            perturbed,
            observed_landmarks=None,
            camera=None,
            silhouette_profiles=profiles,
            bands=8,
            config=NamedFitConfig(max_iterations=25, max_evaluations=400, probe_fraction=0.1),
        )
        self.assertGreaterEqual(report["final"]["score"], report["initial"]["score"])
        self.assertEqual(report["initial"]["reprojectionRmsPixels"], None)
        fitted_by_name = {record["name"]: record for record in report["controls"]["fitted"]["controls"]}
        self.assertAlmostEqual(fitted_by_name["shoulderWidth"]["value"], 25.0, delta=1.0)
        self.assertEqual(report["silhouette"]["views"], ["front", "side"])
        self.assertTrue(all(value >= 0.0 for value in report["final"]["silhouetteGaps"].values()))

    def test_custom_controls_do_not_consume_fit_budget(self) -> None:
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
        report = fit_character_controls(
            payload,
            silhouette_profiles=predict_profiles(self.true_values, 8),
            bands=8,
            config=NamedFitConfig(max_iterations=1, max_evaluations=3, probe_fraction=0.1),
        )
        self.assertEqual(report["fit"]["evaluations"], 3)
        self.assertTrue(all(probe["control"] != "earLength" for probe in report["fit"]["probes"]))
        fitted = {record["name"]: record for record in report["controls"]["fitted"]["controls"]}
        self.assertEqual(fitted["earLength"]["value"], 20.0)

    def test_silhouette_profile_from_image_and_normalize_profile(self) -> None:
        image = self.dir / "front.png"
        write_png(image, (20, 44, 8, 56))
        profile = silhouette_profile_from_image(image, 4)
        self.assertEqual(profile["bands"], 4)
        self.assertEqual(len(profile["widths"]), 4)
        for width in profile["widths"]:
            self.assertAlmostEqual(width, 24 / 48, delta=0.06)

        blank = self.dir / "blank.png"
        write_png(blank, (0, 0, 0, 0))
        with self.assertRaises(ValueError):
            silhouette_profile_from_image(blank, 4)

        self.assertEqual(normalize_profile({"widths": [0.1, 0.2], "bands": 2}, 2), [0.1, 0.2])
        with self.assertRaises(ValueError):
            normalize_profile({"widths": [0.1, 0.2], "bands": 3}, label="front silhouette")
        with self.assertRaises(ValueError):
            normalize_profile([0.1, -0.2], label="front silhouette")
        with self.assertRaises(ValueError):
            normalize_profile({"widths": [0.1, 0.2]}, 3, label="front silhouette")

    def test_parse_camera_descriptor_supports_fitted_and_heuristic_shapes(self) -> None:
        fitted = {
            "imageWidth": 640,
            "imageHeight": 480,
            "fit": {
                "cameraParameters": {
                    "fovDegrees": 42.0,
                    "yawDegrees": 1.0,
                    "pitchDegrees": 2.0,
                    "rollDegrees": 3.0,
                    "position": [0.1, 0.2, 4.0],
                }
            },
        }
        camera = parse_camera_descriptor(fitted)
        self.assertEqual(camera.fov_degrees, 42.0)
        self.assertEqual(camera.yaw_degrees, 1.0)
        self.assertEqual(camera.position, (0.1, 0.2, 4.0))

        heuristic = {
            "referenceCamera": {
                "imageWidth": 320,
                "imageHeight": 240,
                "fovDegrees": {"value": 35.0, "source": "default-guess", "agentFill": True},
                "orientation": {
                    "yawDegrees": {"value": 4.0, "source": "placeholder"},
                    "pitchDegrees": {"value": -1.0, "source": "placeholder"},
                    "rollDegrees": {"value": 0.5, "source": "placeholder"},
                },
                "position": {"hint": [0.0, 0.0, 2.5]},
            }
        }
        legacy = parse_camera_descriptor(heuristic)
        self.assertEqual(legacy.position, (0.0, 0.0, 2.5))
        self.assertEqual(legacy.yaw_degrees, 4.0)
        with self.assertRaises(ValueError):
            parse_camera_descriptor({"imageWidth": 0, "imageHeight": 10, "fovDegrees": 40, "yawDegrees": 0, "pitchDegrees": 0, "rollDegrees": 0, "position": [0, 0, 1]})

    def test_parse_observed_landmarks_normalizes_and_rejects_invalid_points(self) -> None:
        document = {
            "landmarks2d": {
                "coordinateSpace": "normalized-image",
                "imageWidth": 640,
                "imageHeight": 480,
                "points": {"head-top": [0.5, 0.1], "eye-left": None, "note": "front view"},
            }
        }
        points = parse_observed_landmarks(document)
        self.assertEqual(points, {"head-top": (320.0, 48.0)})

        pixel_document = {
            "landmarks2d": {
                "coordinateSpace": "image-pixels",
                "points": {"head-top": {"x": 12, "y": 34}},
            }
        }
        self.assertEqual(parse_observed_landmarks(pixel_document), {"head-top": (12.0, 34.0)})

        with self.assertRaises(ValueError):
            parse_observed_landmarks(
                {"landmarks2d": {"coordinateSpace": "normalized-image", "points": {"head-top": [1.5, 0.2]}}},
                image_width=640,
                image_height=480,
            )
        with self.assertRaises(ValueError):
            parse_observed_landmarks({"landmarks2d": {"coordinateSpace": "pixels", "points": {"head-top": [1]}}})
        with self.assertRaises(ValueError):
            parse_observed_landmarks({"landmarks2d": {"coordinateSpace": "meters", "points": {"head-top": [1, 2]}}})

    def test_cli_fits_spec_controls_updates_spec_and_writes_report(self) -> None:
        controls = self.dir / "controls.json"
        init = run(NAMED_CONTROLS, "init", "--set", "shoulderWidth=29", "--set", "height=1850", "--lock", "headHeight", "--out", controls)
        self.assertEqual(init.returncode, 0, init.stderr + init.stdout)
        spec_path = self.dir / "spec.json"
        made = run(NEW_SPEC, "Person", "--character", "--controls", controls, "--out", spec_path)
        self.assertEqual(made.returncode, 0, made.stderr + made.stdout)

        landmarks = self.dir / "landmarks.json"
        landmarks.write_text(
            json.dumps(
                {
                    "landmarks2d": {
                        "coordinateSpace": "image-pixels",
                        "imageWidth": self.camera.image_width,
                        "imageHeight": self.camera.image_height,
                        "points": {name: [point[0], point[1]] for name, point in self.observed.items()},
                    }
                }
            ),
            encoding="utf-8",
        )
        camera = self.dir / "camera.json"
        camera.write_text(
            json.dumps(
                {
                    "referenceCamera": {
                        "imageWidth": self.camera.image_width,
                        "imageHeight": self.camera.image_height,
                        "fovDegrees": {"value": self.camera.fov_degrees},
                        "orientation": {
                            "yawDegrees": {"value": self.camera.yaw_degrees},
                            "pitchDegrees": {"value": self.camera.pitch_degrees},
                            "rollDegrees": {"value": self.camera.roll_degrees},
                        },
                        "position": {"hint": list(self.camera.position)},
                    }
                }
            ),
            encoding="utf-8",
        )
        image = self.dir / "front.png"
        write_png(image, (20, 44, 8, 56))
        report_path = self.dir / "report.json"
        controls_out = self.dir / "fitted.json"
        fitted = fit_main(
            [
                "--spec", str(spec_path),
                "--landmarks", str(landmarks),
                "--camera", str(camera),
                "--front-image", str(image),
                "--bands", "4",
                "--max-iterations", "20",
                "--max-evaluations", "300",
                "--probe-fraction", "0.1",
                "--out", str(report_path),
                "--controls-out", str(controls_out),
                "--in-place",
                "--json",
            ]
        )
        self.assertEqual(fitted, 0)
        report = json.loads(report_path.read_text(encoding="utf-8"))
        self.assertEqual(report["kind"], "character-control-fit")
        self.assertEqual(report["evidence"]["landmarks"], "landmarks.json")
        self.assertEqual(report["evidence"]["silhouette"]["front"]["kind"], "image")
        self.assertIn("appliedSpec", report)
        fitted_controls = {record["name"]: record for record in json.loads(controls_out.read_text(encoding="utf-8"))["controls"]}
        self.assertEqual(fitted_controls["headHeight"]["locked"], True)
        self.assertEqual(fitted_controls["headHeight"]["value"], 12.5)

        updated = json.loads(spec_path.read_text(encoding="utf-8"))
        anatomy = updated["preSpecAssessment"]["anatomy"]
        self.assertEqual(anatomy["controls"]["controls"][1]["name"], "headHeight")
        self.assertEqual(anatomy["styleHeads"], 8.0)
        self.assertIn("measurements", anatomy)
        self.assertAlmostEqual(anatomy["proportions"]["shoulderWidth"], 2.0, delta=0.2)

    def test_cli_requires_usable_error_protection_and_input(self) -> None:
        self.assertEqual(fit_main(["--spec", str(self.dir / "absent.json")]), 2)
        controls = self.dir / "controls.json"
        controls.write_text(json.dumps(default_controls_payload()), encoding="utf-8")
        self.assertEqual(fit_main(["--controls", str(controls), "--controls-out", str(self.dir / "out.json")]), 2)
        self.assertEqual(
            fit_main(["--controls", str(controls), "--in-place", "--landmarks", str(self.dir / "x.json")]),
            2,
        )
        self.assertEqual(len(CONTROL_PROTECTED_NEIGHBORHOOD), 9)

    def test_extract_landmarks_writes_2d_point_placeholders(self) -> None:
        image = self.dir / "ref.png"
        write_png(image, (20, 44, 8, 56))
        out = self.dir / "anatomy.json"
        overlay = self.dir / "overlay.png"
        result = run(EXTRACT_LANDMARKS, image, "--out", out, "--overlay", overlay, "--force")
        self.assertEqual(result.returncode, 0, result.stderr)
        payload = json.loads(out.read_text(encoding="utf-8"))
        points = payload["landmarks2d"]["points"]
        self.assertIn("head-top", points)
        self.assertIn("foot-left", points)
        self.assertEqual(payload["landmarks2d"]["imageWidth"], 64)
        self.assertEqual(payload["landmarks2d"]["imageHeight"], 64)
        self.assertTrue(all(value is None for value in points.values()))
        self.assertTrue(out.is_file() and overlay.is_file())
        validated = apply_controls_to_anatomy(payload["anatomy"], default_controls_payload())
        self.assertEqual(validated["styleHeads"], 8.0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
