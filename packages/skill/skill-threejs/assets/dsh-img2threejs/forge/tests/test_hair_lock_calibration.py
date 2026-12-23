#!/usr/bin/env python3
"""Tests for multipart-GLB hair lock calibration.

The available reference is one merged scan with no lock geometry, so the honest default is a
derived, explicitly uncalibrated bound. These tests check that the calibration path refuses a
merged GLB and measures real thresholds once a separated hair mesh exists.

Run: python3 forge/tests/test_hair_lock_calibration.py
"""
from __future__ import annotations

import json
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

FORGE = Path(__file__).resolve().parents[1]
ROOT = FORGE.parent
sys.path[:0] = [str(FORGE / "_shared"), str(FORGE / "stage1_intake"), str(FORGE / "stage4_review")]

from calibrate_hair_locks import (  # noqa: E402
    HairCalibrationError,
    calibrate_from_glb,
    derived_calibration,
)


def make_glb(path: Path, *, head_name: str, hair_name: str, merged: bool = False,
            hair_height: float = 1.0) -> None:
    """Write a tiny valid GLB with float32 POSITION accessors for a head and a hair lock."""
    head = [
        (-0.1, -0.5, -0.1), (0.1, -0.5, -0.1), (0.1, 0.5, -0.1), (-0.1, 0.5, -0.1),
        (-0.1, -0.5, 0.1), (0.1, -0.5, 0.1), (0.1, 0.5, 0.1), (-0.1, 0.5, 0.1),
    ]
    # A tapered lock: wide root at y=0, narrow tip at y=1.
    hair = [
        (x, y * hair_height, z)
        for x, y, z in [
            (-0.04, 0.0, -0.02), (0.04, 0.0, -0.02), (0.04, 0.0, 0.02), (-0.04, 0.0, 0.02),
            (-0.004, 1.0, -0.002), (0.004, 1.0, -0.002), (0.004, 1.0, 0.002), (-0.004, 1.0, 0.002),
        ]
    ]
    points = head + hair
    bin_data = b"".join(struct.pack("<fff", *p) for p in points)
    head_bytes = len(head) * 12
    hair_bytes = len(hair) * 12
    document = {
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": [0, 1]}],
        "nodes": [
            {"name": head_name, "mesh": 0},
            {"name": hair_name, "mesh": 1 if not merged else 0},
        ],
        "meshes": [
            {"name": head_name, "primitives": [{"attributes": {"POSITION": 0}}]},
            {"name": hair_name, "primitives": [{"attributes": {"POSITION": 1}}]},
        ],
        "buffers": [{"byteLength": len(bin_data)}],
        "bufferViews": [
            {"buffer": 0, "byteOffset": 0, "byteLength": head_bytes},
            {"buffer": 0, "byteOffset": head_bytes, "byteLength": hair_bytes},
        ],
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": len(head), "type": "VEC3"},
            {"bufferView": 1, "componentType": 5126, "count": len(hair), "type": "VEC3"},
        ],
    }
    json_data = json.dumps(document, separators=(",", ":")).encode("utf-8")
    json_data += b" " * ((4 - len(json_data) % 4) % 4)
    bin_data += b"\x00" * ((4 - len(bin_data) % 4) % 4)
    total = 12 + 8 + len(json_data) + 8 + len(bin_data)
    path.write_bytes(
        struct.pack("<4sII", b"glTF", 2, total)
        + struct.pack("<II", len(json_data), 0x4E4F534A) + json_data
        + struct.pack("<II", len(bin_data), 0x004E4942) + bin_data
    )


class Calibration(unittest.TestCase):
    def test_derived_bounds_are_explicitly_uncalibrated(self) -> None:
        report = derived_calibration()
        self.assertFalse(report["calibrated"])
        self.assertEqual(report["measuredFields"], [])
        self.assertIn("multipart GLB", report["note"])
        self.assertIn("taperRatioMax", report["thresholds"])

    def test_a_merged_glb_is_refused_with_the_recorded_reason(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "merged.glb"
            make_glb(path, head_name="human_pbr", hair_name="human_pbr", merged=True)
            with self.assertRaises(HairCalibrationError) as ctx:
                calibrate_from_glb(path)
            self.assertIn("multipart-glb-required", str(ctx.exception))

    def test_a_merged_single_mesh_without_hair_name_is_refused(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "merged.glb"
            make_glb(path, head_name="human_pbr", hair_name="human_pbr", merged=False)
            with self.assertRaises(HairCalibrationError) as ctx:
                calibrate_from_glb(path, hair_hints=("hair",))
            self.assertIn("multipart-glb-required", str(ctx.exception))

    def test_a_separated_hair_mesh_measures_taper_and_aspect(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "multipart.glb"
            make_glb(path, head_name="Head", hair_name="Hair lock 01")
            report = calibrate_from_glb(path)
            self.assertTrue(report["calibrated"])
            self.assertEqual(report["basis"], "multipart-glb")
            self.assertEqual(len(report["sourceSha256"]), 64)
            thresholds = report["thresholds"]
            self.assertLess(thresholds["taperRatioMax"], 0.2)
            self.assertAlmostEqual(thresholds["crossSectionAspectMin"], 2.0, places=3)
            self.assertAlmostEqual(thresholds["crossSectionAspectMax"], 2.0, places=3)
            self.assertEqual(thresholds["strandCountRange"], [1, 1])
            self.assertEqual(thresholds["hairVertexCount"], 8)
            self.assertEqual(thresholds["headVertexCount"], 8)

    def test_tip_radius_is_normalised_by_head_height(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "multipart.glb"
            make_glb(path, head_name="Head", hair_name="Hair lock 01", hair_height=0.5)
            report = calibrate_from_glb(path)
            self.assertTrue(report["calibrated"])
            threshold = report["thresholds"]["tipRadiusMax"]
            self.assertAlmostEqual(threshold, 0.0045, places=4)
            self.assertLess(threshold, 0.009)

    def test_cli_derived_mode(self) -> None:
        proc = subprocess.run(
            [sys.executable, str(FORGE / "stage1_intake" / "calibrate_hair_locks.py"),
             "unused.glb", "--derived"],
            capture_output=True, text=True, cwd=ROOT,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertFalse(json.loads(proc.stdout)["calibrated"])

    def test_cli_derived_mode_needs_no_glb(self) -> None:
        proc = subprocess.run(
            [sys.executable, str(FORGE / "stage1_intake" / "calibrate_hair_locks.py"), "--derived"],
            capture_output=True, text=True, cwd=ROOT,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertFalse(json.loads(proc.stdout)["calibrated"])

    def test_cli_requires_a_glb_without_derived(self) -> None:
        proc = subprocess.run(
            [sys.executable, str(FORGE / "stage1_intake" / "calibrate_hair_locks.py")],
            capture_output=True, text=True, cwd=ROOT,
        )
        self.assertEqual(proc.returncode, 2)
        self.assertIn("multipart GLB is required", proc.stderr)

    def test_cli_reports_a_merged_glb_failure(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "merged.glb"
            make_glb(path, head_name="human_pbr", hair_name="human_pbr", merged=True)
            proc = subprocess.run(
                [sys.executable, str(FORGE / "stage1_intake" / "calibrate_hair_locks.py"), str(path)],
                capture_output=True, text=True, cwd=ROOT,
            )
            self.assertEqual(proc.returncode, 1)
            self.assertIn("multipart-glb-required", proc.stderr)


if __name__ == "__main__":
    unittest.main(verbosity=2)
