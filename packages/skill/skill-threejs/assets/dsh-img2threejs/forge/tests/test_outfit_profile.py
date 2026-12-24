"""Editable outfitProfile schema tests.

Pure schema contracts: a profile must be authorable, must refuse a solver this phase does not
implement, and must catch isolated panels and malformed seam/pose/clearance fields before any
geometry is compiled.
"""
from __future__ import annotations

import copy
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "stage2_spec"))

from outfit_profile import (  # noqa: E402
    DEFAULT_CLEARANCE,
    DEFAULT_SEAM_DEFAULTS,
    MOVEMENT_RIGID,
    SCHEMA_VERSION,
    OutfitProfileError,
    default_outfit_profile,
    validate_outfit_profile,
)


class OutfitProfileSchemaTests(unittest.TestCase):
    def test_default_profile_is_valid_and_self_covered(self) -> None:
        profile = default_outfit_profile()
        errors, warnings = validate_outfit_profile(profile)
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])
        self.assertEqual(profile["solver"], "none")
        self.assertEqual(profile["schemaVersion"], SCHEMA_VERSION)
        self.assertTrue(profile["panels"][0]["baseCoverage"])

    def test_solver_other_than_none_is_refused(self) -> None:
        profile = default_outfit_profile()
        profile["solver"] = "nedo"
        errors, _ = validate_outfit_profile(profile)
        self.assertTrue(any("pure-code phase" in e or "not available" in e for e in errors))

    def test_clearance_bounds_are_ordered_and_capped(self) -> None:
        for field, value in (
            ("minGap", 0.0), ("maxGap", 0.001), ("tolerance", 0.01),
            ("maxPush", 0.005), ("layerMinGap", -1.0),
        ):
            with self.subTest(field=field):
                profile = default_outfit_profile()
                profile["clearance"] = dict(DEFAULT_CLEARANCE, **{field: value})
                errors, _ = validate_outfit_profile(profile)
                self.assertTrue(errors, field)

    def test_missing_body_component_id_is_refused(self) -> None:
        profile = default_outfit_profile()
        del profile["bodyComponentId"]
        errors, _ = validate_outfit_profile(profile)
        self.assertTrue(any("bodyComponentId" in e for e in errors))

    def test_band_and_stations_are_mutually_exclusive(self) -> None:
        profile = default_outfit_profile()
        profile["panels"][0]["stations"] = [
            {"position": [0, 1.0, 0], "rx": 0.1, "rz": 0.1},
            {"position": [0, 1.2, 0], "rx": 0.1, "rz": 0.1},
        ]
        errors, _ = validate_outfit_profile(profile)
        self.assertTrue(any("exactly one of" in e for e in errors))
        del profile["panels"][0]["band"]
        errors, _ = validate_outfit_profile(profile)
        self.assertEqual(errors, [])

    def test_explicit_stations_validate_positions_and_radii(self) -> None:
        profile = default_outfit_profile()
        del profile["panels"][0]["band"]
        profile["panels"][0]["stations"] = [
            {"position": [0, 1.0, 0], "rx": 0.1, "rz": 0.1},
            {"position": [0, 1.2, 0], "rx": -0.1, "rz": 0.1},
        ]
        errors, _ = validate_outfit_profile(profile)
        self.assertTrue(any("stations[1].rx" in e for e in errors))

    def test_band_region_extent_and_tessellation_bounds(self) -> None:
        for field, value in (
            ("region", "tail"), ("start", 0.99), ("end", 1.2),
            ("rows", 1), ("radialSegments", 3), ("gather", 0.9),
        ):
            with self.subTest(field=field):
                profile = default_outfit_profile()
                profile["panels"][0]["band"][field] = value
                errors, _ = validate_outfit_profile(profile)
                self.assertTrue(errors, field)

    def test_duplicate_panel_ids_are_refused(self) -> None:
        profile = default_outfit_profile()
        profile["panels"].append(copy.deepcopy(profile["panels"][0]))
        errors, _ = validate_outfit_profile(profile)
        self.assertTrue(any("duplicate outfitProfile.panels id" in e for e in errors))

    def test_isolated_panel_is_hard_error_unless_standalone(self) -> None:
        profile = default_outfit_profile()
        profile["panels"].append({
            "id": "cape", "kind": "skirt", "movement": "cross-joint-fitted",
            "layer": 1, "material": "shirt",
            "band": {"region": "torso", "start": 0.1, "end": 0.5, "rows": 3},
        })
        errors, _ = validate_outfit_profile(profile)
        self.assertTrue(any("isolated" in e for e in errors))
        profile["panels"][1]["standalone"] = True
        errors, _ = validate_outfit_profile(profile)
        self.assertEqual(errors, [])

    def test_seam_references_and_edges_validate(self) -> None:
        profile = default_outfit_profile()
        profile["panels"].append({
            "id": "sleeve", "kind": "sleeve", "movement": "cross-joint-fitted",
            "layer": 0, "material": "shirt",
            "band": {"region": "arm-l", "start": 0.18, "end": 0.48, "rows": 4},
        })
        profile["seams"] = [{
            "id": "shoulder", "panelA": "bodice", "panelB": "missing",
            "edgeA": {"station": 0}, "edgeB": {"station": 0},
        }]
        errors, _ = validate_outfit_profile(profile)
        self.assertTrue(any("missing panel" in e for e in errors))
        profile["seams"][0]["panelB"] = "bodice"
        errors, _ = validate_outfit_profile(profile)
        self.assertTrue(any("itself" in e for e in errors))
        profile["seams"][0]["panelB"] = "sleeve"
        profile["seams"][0]["maxLengthRatio"] = 0.5
        errors, _ = validate_outfit_profile(profile)
        self.assertTrue(any("maxLengthRatio" in e for e in errors))
        profile["seams"][0]["maxLengthRatio"] = DEFAULT_SEAM_DEFAULTS["maxLengthRatio"]
        errors, _ = validate_outfit_profile(profile)
        self.assertEqual(errors, [])

    def test_rigid_prop_cannot_claim_base_coverage_or_fitted_movement(self) -> None:
        profile = default_outfit_profile()
        profile["panels"][0]["movement"] = MOVEMENT_RIGID
        errors, _ = validate_outfit_profile(profile)
        self.assertTrue(any("base coverage" in e for e in errors))
        del profile["panels"][0]["baseCoverage"]
        profile["panels"].append({
            "id": "bad-prop", "kind": "rigid-prop", "movement": "cross-joint-fitted",
            "layer": 1, "material": "shirt",
            "band": {"region": "torso", "start": 0.1, "end": 0.5, "rows": 3},
        })
        errors, _ = validate_outfit_profile(profile)
        self.assertTrue(any("rigid-prop" in e for e in errors))

    def test_pose_samples_validate_bone_axis_and_degrees(self) -> None:
        profile = default_outfit_profile()
        profile["poseSamples"] = [{"id": "bad", "rotations": [{"bone": "upper-arm-l", "axis": "w", "degrees": 10}]}]
        errors, _ = validate_outfit_profile(profile)
        self.assertTrue(any("axis" in e for e in errors))
        profile["poseSamples"][0]["rotations"][0]["axis"] = "z"
        profile["poseSamples"][0]["rotations"][0]["degrees"] = 200
        errors, _ = validate_outfit_profile(profile)
        self.assertTrue(any("180" in e for e in errors))
        profile["poseSamples"][0]["rotations"][0]["degrees"] = 20
        self.assertEqual(validate_outfit_profile(profile)[0], [])

    def test_missing_base_coverage_and_poses_are_warnings_only(self) -> None:
        profile = default_outfit_profile()
        profile["panels"][0]["baseCoverage"] = False
        profile["poseSamples"] = []
        errors, warnings = validate_outfit_profile(profile)
        self.assertEqual(errors, [])
        self.assertTrue(any("baseCoverage" in w for w in warnings))
        self.assertTrue(any("poseSamples" in w for w in warnings))

    def test_non_object_and_bad_version_are_refused(self) -> None:
        self.assertTrue(validate_outfit_profile([])[0])
        profile = default_outfit_profile()
        profile["schemaVersion"] = 99
        self.assertTrue(validate_outfit_profile(profile)[0])

    def test_invalid_document_raises_in_helper_factory(self) -> None:
        with self.assertRaises(OutfitProfileError):
            from outfit_profile import _number
            _number("not-a-number", "field")


if __name__ == "__main__":
    unittest.main()
