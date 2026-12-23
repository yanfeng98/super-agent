#!/usr/bin/env python3
"""Tests for the build-time hair geometry gate and its vertex reconstruction.

The gate must measure the same geometry the factory emits: a gate that reads spec-derived points
while the runtime march displaces vertices was the recorded gap this subsystem closes.

Run: python3 forge/tests/test_hair_geometry_gate.py
"""
from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

FORGE = Path(__file__).resolve().parents[1]
sys.path[:0] = [
    str(FORGE / "_shared"),
    str(FORGE / "stage2_spec"),
    str(FORGE / "stage3_build"),
    str(FORGE / "stage4_review"),
    str(Path(__file__).resolve().parent),
]

from compile_hair_profile import compile_hair_profile  # noqa: E402
from hair_geometry_gate import (  # noqa: E402
    component_vertices,
    hair_geometry_gate,
    lathe_vertices,
    scaled_scalp_field,
    stand_proud_march,
    tapered_sweep_vertices,
)
from scalp_field import ScalpField  # noqa: E402
from test_hair_profile_compiler import editable_profile, head_spec  # noqa: E402


class VertexReconstruction(unittest.TestCase):
    def test_a_two_station_sweep_emits_the_expected_ring_count(self) -> None:
        stations = [
            {"position": [0.0, 0.0, 0.0], "rx": 0.1, "rz": 0.05},
            {"position": [0.0, 1.0, 0.0], "rx": 0.0, "rz": 0.0},
        ]
        vertices = tapered_sweep_vertices(stations, 8)
        self.assertEqual(len(vertices), 10)
        self.assertEqual(vertices[-1], (0.0, 1.0, 0.0))
        self.assertAlmostEqual(max(abs(p[0]) for p in vertices[:9]), 0.05, places=6)
        self.assertAlmostEqual(max(abs(p[2]) for p in vertices[:9]), 0.1, places=6)

    def test_lathe_vertices_apply_the_position_offset(self) -> None:
        vertices = lathe_vertices({"points": [[0.1, 0.0], [0.2, 1.0]], "segments": 4},
                                  4, (0.0, 0.0, 0.3))
        self.assertEqual(len(vertices), 10)
        self.assertAlmostEqual(vertices[0][2], 0.4, places=6)
        self.assertAlmostEqual(vertices[0][0], 0.0, places=6)

    def test_the_march_uses_the_sections_z_centre_for_the_axis(self) -> None:
        field = ScalpField([(0.0, 0.1, 0.1, 0.5), (1.0, 0.1, 0.1, 0.5)])
        point = (0.0, 1.01, 0.5)
        marched, resolved = stand_proud_march(point, field, 0.02, 0.04)
        self.assertTrue(resolved)
        self.assertAlmostEqual(marched[1], 1.02, places=5)
        self.assertAlmostEqual(marched[2], 0.5, places=5)

    def test_ellipsoid_head_gets_the_same_field_as_the_runtime_march(self) -> None:
        head = {"id": "head", "primitive": "ellipsoid",
                "dimensions": {"width": 0.4, "height": 0.5, "depth": 0.42}}
        field = scaled_scalp_field(head)
        self.assertAlmostEqual(field.y_min, -0.25, places=6)
        self.assertAlmostEqual(field.y_max, 0.25, places=6)
        self.assertAlmostEqual(field.section(0.0)[0], 0.2, places=6)
        self.assertAlmostEqual(field.section(0.0)[1], 0.21, places=6)


class BuildGate(unittest.TestCase):
    def test_a_compiled_spec_passes_and_reports_every_component(self) -> None:
        spec = compile_hair_profile(head_spec(), profile=editable_profile())
        report = hair_geometry_gate(spec)
        self.assertEqual(report["verdict"], "pass")
        self.assertEqual(report["unresolvedStandProud"], 0)
        self.assertEqual(report["exposedFraction"], 0.0)
        self.assertEqual(len(report["perComponent"]), len(report["hairComponentIds"]))
        self.assertEqual(report["kind"], "hair-geometry-build-gate")

    def test_a_sunk_vertex_fails_the_build(self) -> None:
        spec = compile_hair_profile(head_spec(), profile=editable_profile())
        crown = next(c for c in spec["componentTree"] if c["id"] == "hair-crown")
        crown["geometryDescriptor"]["taperedSweep"]["stations"][0]["position"] = [0.0, 0.0, 0.0]
        crown["geometryDescriptor"]["taperedSweep"]["stations"][0]["rx"] = 0.01
        crown["geometryDescriptor"]["taperedSweep"]["stations"][0]["rz"] = 0.01
        report = hair_geometry_gate(spec)
        self.assertEqual(report["verdict"], "fail")
        self.assertTrue(any("standProud clearance" in f for f in report["hardFailures"]),
                        report["hardFailures"])
        self.assertGreater(report["unresolvedStandProud"], 0)

    def test_an_empty_hair_layer_fails_scalp_exposure(self) -> None:
        spec = compile_hair_profile(head_spec(), profile=editable_profile())
        spec["componentTree"] = [c for c in spec["componentTree"] if c.get("role") != "hair"]
        report = hair_geometry_gate(spec)
        self.assertEqual(report["verdict"], "fail")
        self.assertTrue(any("scalp exposure" in f for f in report["hardFailures"]),
                        report["hardFailures"])
        self.assertGreaterEqual(report["largestExposedRun"], 32)

    def test_a_missing_scalp_component_fails_loudly(self) -> None:
        spec = compile_hair_profile(head_spec(), profile=editable_profile())
        spec["hairProfile"]["scalpComponentId"] = "missing-head"
        report = hair_geometry_gate(spec)
        self.assertEqual(report["verdict"], "fail")
        self.assertTrue(any("missing from componentTree" in f for f in report["hardFailures"]))

    def test_undescribable_scalp_returns_a_structured_failure(self) -> None:
        spec = compile_hair_profile(head_spec(), profile=editable_profile())
        scalp = spec["componentTree"][0]
        scalp["primitive"] = "parametric-humanoid"
        scalp["geometryDescriptor"] = {"humanoidTemplate": {}}
        report = hair_geometry_gate(spec)
        self.assertEqual(report["verdict"], "fail")
        self.assertTrue(any("cannot describe a hair surface" in f for f in report["hardFailures"]),
                        report["hardFailures"])

    def test_duplicate_compiler_ids_do_not_double_count_vertices(self) -> None:
        spec = compile_hair_profile(head_spec(), profile=editable_profile())
        spec["hairProfile"]["compiler"]["componentIds"].append("hair-crown")
        report = hair_geometry_gate(spec)
        self.assertEqual(report["hairComponentIds"].count("hair-crown"), 1)
        self.assertEqual(report["hairVertexCount"],
                         sum(item["vertexCount"] for item in report["perComponent"].values()))

    def test_calibrated_limits_grade_tip_radius_and_aspect(self) -> None:
        calibration = {
            "calibrated": True,
            "thresholds": {
                "taperRatioMax": 0.1,
                "crossSectionAspectMin": 0.9,
                "crossSectionAspectMax": 1.1,
                "tipRadiusMax": 0.0001,
            },
        }
        spec = compile_hair_profile(head_spec(), profile=editable_profile())
        crown = next(c for c in spec["componentTree"] if c["id"] == "hair-crown")
        crown["geometryDescriptor"]["taperedSweep"]["stations"][-1]["rx"] = 0.02
        crown["geometryDescriptor"]["taperedSweep"]["stations"][-1]["rz"] = 0.02
        report = hair_geometry_gate(spec, calibration=calibration)
        self.assertTrue(report["calibrated"])
        self.assertEqual(report["verdict"], "fail")
        self.assertTrue(any("tip radius" in f for f in report["hardFailures"]),
                        report["hardFailures"])
        self.assertTrue(any("cross-section aspect" in w for w in report["softWarnings"]),
                        report["softWarnings"])

    def test_gate_measures_the_same_vertices_the_compiler_wrote(self) -> None:
        spec = compile_hair_profile(head_spec(), profile=editable_profile())
        field = scaled_scalp_field(spec["componentTree"][0])
        points = [p for cid in spec["hairProfile"]["compiler"]["componentIds"]
                  for p in component_vertices(next(c for c in spec["componentTree"] if c["id"] == cid))]
        report = hair_geometry_gate(spec)
        self.assertEqual(len(points), report["hairVertexCount"])
        self.assertEqual(sum(1 for p in points if field.distance(*p) <= 0.0), 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
