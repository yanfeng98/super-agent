#!/usr/bin/env python3
"""Multi-view reference-set approval, inference labeling and evidence-mode tests."""

from __future__ import annotations

import json
import struct
import subprocess
import sys
import tempfile
import unittest
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "forge" / "stage1_intake" / "reference_set.py"


def run(*args: object) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(SCRIPT), *map(str, args)],
        capture_output=True,
        text=True,
    )


def write_subject_png(path: Path, rect: tuple[int, int, int, int], color: tuple[int, int, int], w: int = 64, h: int = 64) -> None:
    raw = bytearray()
    x0, x1, y0, y1 = rect
    for y in range(h):
        raw.append(0)
        for x in range(w):
            pixel = color if (x0 <= x < x1 and y0 <= y < y1) else (255, 255, 255)
            raw += bytes(pixel)

    def chunk(tag: bytes, data: bytes) -> bytes:
        checksum = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", checksum)

    Path(path).write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + chunk(b"IEND", b"")
    )


FRONT = ((20, 44, 8, 56), (130, 40, 30))
PROFILE = ((8, 24, 16, 48), (30, 80, 130))
REAR = ((36, 56, 12, 52), (40, 130, 60))
HEAD_FRONT = ((24, 40, 8, 30), (90, 40, 120))


class ReferenceSetTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.reference_set = self.dir / "reference-set.json"
        self.front = self.make("front", FRONT)
        self.profile = self.make("profile", PROFILE)
        self.rear = self.make("rear", REAR)
        self.head_front = self.make("head-front", HEAD_FRONT)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def make(self, name: str, spec: tuple[tuple[int, int, int, int], tuple[int, int, int]], **kwargs: int) -> Path:
        path = self.dir / f"{name}.png"
        write_subject_png(path, spec[0], spec[1], **kwargs)
        return path

    def init(self, subject: str = "character") -> None:
        result = run("init", self.reference_set, "--subject", subject)
        self.assertEqual(result.returncode, 0, result.stderr)

    def add(self, role: str, path: Path, *extra: object) -> subprocess.CompletedProcess[str]:
        return run("add", self.reference_set, "--role", role, "--path", path, *extra)

    def approve(self, role: str, *extra: object) -> subprocess.CompletedProcess[str]:
        return run(
            "approve",
            self.reference_set,
            "--role",
            role,
            "--approved-by",
            "test user",
            "--user-confirmed",
            *extra,
        )

    def validate(self, *extra: object) -> tuple[int, dict]:
        result = run("validate", self.reference_set, "--json", *extra)
        return result.returncode, json.loads(result.stdout)

    def test_approved_turnaround_reaches_multi_view_measurement(self) -> None:
        self.init("character")
        for role, path in (("front", self.front), ("profile", self.profile), ("rear", self.rear)):
            added = self.add(role, path)
            self.assertEqual(added.returncode, 0, added.stderr + added.stdout)
        code, before = self.validate()
        self.assertEqual(code, 1)
        self.assertFalse(before["valid"])
        self.assertTrue(any("not approved" in failure for failure in before["failures"]))
        self.assertEqual(before["evidenceMode"], "plausibility-check")
        self.assertFalse(before["measurementEvidence"])

        approved = run("approve", self.reference_set, "--all", "--approved-by", "test user", "--user-confirmed")
        self.assertEqual(approved.returncode, 0, approved.stderr + approved.stdout)
        code, after = self.validate()
        self.assertEqual(code, 0, after)
        self.assertTrue(after["valid"])
        self.assertEqual(after["evidenceMode"], "multi-view-measurement")
        self.assertTrue(after["measurementEvidence"])
        self.assertEqual(after["missingRequiredViews"], [])
        self.assertEqual({view["role"] for view in after["approvedViews"]}, {"front", "profile", "rear"})

    def test_approval_without_explicit_user_confirmation_is_refused(self) -> None:
        self.init("prop")
        self.assertEqual(self.add("front", self.front).returncode, 0)
        refused = run(
            "approve",
            self.reference_set,
            "--role",
            "front",
            "--approved-by",
            "agent",
        )
        self.assertEqual(refused.returncode, 2)
        self.assertIn("--user-confirmed", refused.stderr)
        code, result = self.validate()
        self.assertEqual(code, 1)
        self.assertFalse(result["valid"])
        self.assertTrue(any("not approved" in failure for failure in result["failures"]))

    def test_single_view_is_a_plausibility_check_never_measurement_evidence(self) -> None:
        self.init("prop")
        self.assertEqual(self.add("front", self.front).returncode, 0)
        self.assertEqual(self.approve("front").returncode, 0)
        code, result = self.validate()
        self.assertEqual(code, 0, result)
        self.assertTrue(result["valid"])
        self.assertEqual(result["evidenceMode"], "plausibility-check")
        self.assertFalse(result["measurementEvidence"])
        self.assertTrue(any("plausibility-check" in warning for warning in result["warnings"]))

    def test_generated_and_inferred_views_require_confidence_and_stay_labeled(self) -> None:
        self.init("character")
        self.assertEqual(self.add("front", self.front).returncode, 0)
        self.assertEqual(self.approve("front").returncode, 0)

        without_confidence = self.add("profile", self.profile, "--source", "generated")
        self.assertEqual(without_confidence.returncode, 2)
        self.assertIn("requires --confidence", without_confidence.stderr)

        generated = self.add(
            "profile",
            self.profile,
            "--source",
            "generated",
            "--confidence",
            "0.62",
            "--hidden-region",
            "back-of-head=0.35",
        )
        self.assertEqual(generated.returncode, 0, generated.stderr + generated.stdout)
        inferred = self.add("rear", self.rear, "--inferred", "--confidence", "0.4")
        self.assertEqual(inferred.returncode, 0, inferred.stderr + inferred.stdout)
        self.assertEqual(run("approve", self.reference_set, "--role", "profile", "--approved-by", "u", "--user-confirmed").returncode, 0)
        self.assertEqual(run("approve", self.reference_set, "--role", "rear", "--approved-by", "u", "--user-confirmed").returncode, 0)
        code, result = self.validate()
        self.assertEqual(code, 0, result)
        self.assertTrue(result["valid"])
        self.assertEqual(result["evidenceMode"], "plausibility-check")
        self.assertFalse(result["measurementEvidence"])
        inferred_roles = {item["role"]: item["confidence"] for item in result["inferredViews"]}
        self.assertEqual(inferred_roles, {"profile": 0.62, "rear": 0.4})
        self.assertEqual(
            result["hiddenRegions"],
            [{"role": "profile", "region": "back-of-head", "confidence": 0.35}],
        )
        document = json.loads(self.reference_set.read_text(encoding="utf-8"))
        profile_record = next(view for view in document["views"] if view["role"] == "profile")
        self.assertTrue(profile_record["inferred"])
        self.assertEqual(profile_record["source"], "generated")
        self.assertEqual(profile_record["hiddenRegions"][0]["inferred"], True)

    def test_missing_required_views_must_be_declared_with_confidence(self) -> None:
        self.init("character")
        self.assertEqual(self.add("front", self.front).returncode, 0)
        self.assertEqual(self.approve("front").returncode, 0)
        code, result = self.validate()
        self.assertEqual(code, 1)
        self.assertTrue(any("neither approved nor declared missing" in failure for failure in result["failures"]))

        for role in ("profile", "rear"):
            declared = run("missing", self.reference_set, "--role", role, "--confidence", "0.0", "--note", "not photographed")
            self.assertEqual(declared.returncode, 0, declared.stderr)
        code, result = self.validate()
        self.assertEqual(code, 0, result)
        self.assertTrue(result["valid"])
        self.assertEqual(result["evidenceMode"], "plausibility-check")
        self.assertFalse(result["measurementEvidence"])
        self.assertEqual(result["missingRequiredViews"], ["profile", "rear"])

    def test_character_profile_refuses_a_prop_subject_reference_set(self) -> None:
        self.init("prop")
        self.assertEqual(self.add("front", self.front).returncode, 0)
        self.assertEqual(self.approve("front").returncode, 0)
        code, result = self.validate("--subject", "character")
        self.assertEqual(code, 1)
        self.assertFalse(result["valid"])
        self.assertTrue(any("run requires 'character'" in failure for failure in result["failures"]))

    def test_duplicate_or_undecodable_images_are_rejected(self) -> None:
        self.init("prop")
        self.assertEqual(self.add("front", self.front).returncode, 0)
        duplicate = self.add("profile", self.front)
        self.assertEqual(duplicate.returncode, 1)
        self.assertIn("duplicate", duplicate.stdout.lower())

        broken = self.dir / "broken.png"
        broken.write_text("not an image", encoding="utf-8")
        undecodable = self.add("profile", broken)
        self.assertEqual(undecodable.returncode, 1)
        self.assertIn("cannot decode", undecodable.stdout.lower())

    def test_modified_image_after_approval_invalidates_the_set(self) -> None:
        self.init("prop")
        self.assertEqual(self.add("front", self.front).returncode, 0)
        self.assertEqual(self.approve("front").returncode, 0)
        self.assertEqual(self.validate()[0], 0)
        write_subject_png(self.front, (10, 30, 10, 50), (10, 10, 200))
        code, result = self.validate()
        self.assertEqual(code, 1)
        self.assertTrue(any("changed after it was added" in failure for failure in result["failures"]))


if __name__ == "__main__":
    unittest.main()
