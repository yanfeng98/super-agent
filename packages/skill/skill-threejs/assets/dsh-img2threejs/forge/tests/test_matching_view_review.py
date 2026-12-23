#!/usr/bin/env python3
"""Per-branch matching-view comparison review tests."""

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
REFERENCE_SET = ROOT / "forge" / "stage1_intake" / "reference_set.py"
MATCHING_REVIEW = ROOT / "forge" / "stage4_review" / "matching_view_review.py"
APPEND_REVIEW = ROOT / "forge" / "stage4_review" / "append_review.py"
sys.path.insert(0, str(Path(__file__).resolve().parent))
from part_review_fixture import part_review, write_part_review

VIEW_SPECS = {
    "front": ((20, 44, 8, 56), (130, 40, 30)),
    "profile": ((8, 24, 16, 48), (30, 80, 130)),
    "rear": ((36, 56, 12, 52), (40, 130, 60)),
    "head-front": ((24, 40, 8, 30), (90, 40, 120)),
    "head-side": ((6, 24, 12, 36), (120, 90, 30)),
}


def run(script: Path, *args: object) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(script), *map(str, args)],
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


class MatchingViewReviewTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.reference_set = self.dir / "reference-set.json"
        self.refs: dict[str, Path] = {}
        self.renders: dict[str, Path] = {}
        self.unexposed = self.dir / "renders" / "unexposed-270.png"
        self.unexposed.parent.mkdir(parents=True, exist_ok=True)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def write_view(self, role: str, *, width: int = 64, height: int = 64, color_override=None) -> tuple[Path, Path]:
        rect, color = VIEW_SPECS[role]
        reference_path = self.dir / "refs" / f"{role}.png"
        render_path = self.dir / "renders" / f"{role}.png"
        reference_path.parent.mkdir(parents=True, exist_ok=True)
        render_path.parent.mkdir(parents=True, exist_ok=True)
        write_subject_png(reference_path, rect, color, width, height)
        render_color = color_override or color
        write_subject_png(render_path, rect, render_color, width, height)
        self.refs[role] = reference_path
        self.renders[role] = render_path
        return reference_path, render_path

    def build_reference_set(
        self,
        roles: tuple[str, ...] = ("front", "profile", "rear", "head-front", "head-side"),
        *,
        subject: str = "character",
        approve: bool = True,
        generated_roles: tuple[str, ...] = (),
    ) -> None:
        init = run(REFERENCE_SET, "init", self.reference_set, "--subject", subject)
        self.assertEqual(init.returncode, 0, init.stderr)
        for role in roles:
            reference_path, _render_path = self.write_view(role)
            extra: list[object] = []
            if role in generated_roles:
                extra.extend(["--source", "generated", "--confidence", "0.55"])
            added = run(REFERENCE_SET, "add", self.reference_set, "--role", role, "--path", reference_path, *extra)
            self.assertEqual(added.returncode, 0, added.stderr + added.stdout)
        if approve:
            approved = run(
                REFERENCE_SET,
                "approve",
                self.reference_set,
                "--all",
                "--approved-by",
                "test user",
                "--user-confirmed",
            )
            self.assertEqual(approved.returncode, 0, approved.stderr + approved.stdout)
        write_subject_png(self.unexposed, (10, 44, 20, 60), (40, 40, 40))

    def pair(self, role: str, **overrides: object) -> dict[str, object]:
        record: dict[str, object] = {
            "referenceView": role,
            "render": str(self.renders[role]),
            "cameraRole": "head" if role.startswith("head-") else "full-body",
            "azimuthDegrees": {
                "front": 0.0,
                "three-quarter-right": 35.0,
                "three-quarter-left": -35.0,
                "profile": 90.0,
                "rear-three-quarter": 135.0,
                "rear": 180.0,
                "head-front": 0.0,
                "head-side": 90.0,
            }[role],
            "pose": "neutral",
            "scale": "head" if role.startswith("head-") else "full-body",
        }
        record.update(overrides)
        return record

    def standard_branches(self) -> list[dict[str, object]]:
        return [
            {"branch": "body", "pairs": [self.pair("front"), self.pair("profile")]},
            {"branch": "head", "pairs": [self.pair("head-front"), self.pair("head-side")]},
            {"branch": "outfit", "pairs": [self.pair("rear")]},
        ]

    def write_manifest(self, branches: list[dict[str, object]], *, unexposed: dict[str, object] | None = None) -> Path:
        manifest = {"branches": branches}
        if unexposed is not None:
            manifest["unexposedView"] = unexposed
        path = self.dir / "matching-views.json"
        path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
        return path

    def unexposed_view(self, **overrides: object) -> dict[str, object]:
        record: dict[str, object] = {
            "render": str(self.unexposed),
            "cameraRole": "full-body",
            "azimuthDegrees": 270.0,
            "pose": "neutral",
            "scale": "full-body",
        }
        record.update(overrides)
        return record

    def review(self, manifest: Path, *extra: object) -> tuple[subprocess.CompletedProcess[str], dict]:
        out = self.dir / "matching-view-review.json"
        result = run(
            MATCHING_REVIEW,
            "--reference-set",
            self.reference_set,
            "--manifest",
            manifest,
            "--out",
            out,
            "--json",
            *extra,
        )
        payload = json.loads(out.read_text(encoding="utf-8")) if out.exists() else {}
        return result, payload

    def test_matching_views_create_branch_sheets_and_report_measurement_evidence(self) -> None:
        self.build_reference_set()
        manifest = self.write_manifest(self.standard_branches(), unexposed=self.unexposed_view())
        sheets = self.dir / "sheets"
        result, payload = self.review(manifest, "--out-dir", sheets, "--panel-width", "128", "--panel-height", "128")
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        self.assertTrue(payload["passed"])
        self.assertEqual(payload["evidenceMode"], "multi-view-measurement")
        self.assertTrue(payload["measurementEvidence"])
        self.assertEqual([branch["branch"] for branch in payload["branches"]], ["body", "head", "outfit"])
        for branch in payload["branches"]:
            self.assertTrue(branch["covered"])
            for pair in branch["pairs"]:
                self.assertEqual(pair["status"], "ok")
                self.assertTrue(Path(pair["comparisonImage"]).is_file())
        self.assertTrue(payload["unexposedViewCheck"]["required"])
        self.assertTrue(payload["unexposedViewCheck"]["passed"])
        self.assertEqual(len(list(sheets.glob("comparison-*.png"))), 5)

    def test_pose_camera_or_dimension_mismatch_fails_the_review(self) -> None:
        self.build_reference_set()
        write_subject_png(self.renders["head-side"], (6, 24, 12, 36), (120, 90, 30), 32, 32)
        branches = [
            {"branch": "body", "pairs": [self.pair("front", pose="t-pose")]},
            {"branch": "head", "pairs": [self.pair("head-front", azimuthDegrees=120.0), self.pair("head-side")]},
        ]
        manifest = self.write_manifest(branches, unexposed=self.unexposed_view())
        result, payload = self.review(manifest)
        self.assertEqual(result.returncode, 1)
        self.assertFalse(payload["passed"])
        failures = "\n".join(payload["failures"])
        self.assertIn("pose mismatch", failures)
        self.assertIn("azimuth mismatch", failures)
        self.assertIn("dimension mismatch", failures)

    def test_character_requires_head_branch_and_unexposed_view_check(self) -> None:
        self.build_reference_set()
        manifest = self.write_manifest([{"branch": "body", "pairs": [self.pair("front")]}])
        result, payload = self.review(manifest)
        self.assertEqual(result.returncode, 1)
        failures = "\n".join(payload["failures"])
        self.assertIn("requires a matched 'head' branch review", failures)
        self.assertIn("requires at least one unexposed view check render", failures)

    def test_unexposed_view_that_duplicates_an_approved_view_fails(self) -> None:
        self.build_reference_set()
        manifest = self.write_manifest(
            [self.standard_branches()[0], self.standard_branches()[1]],
            unexposed=self.unexposed_view(azimuthDegrees=0.0),
        )
        result, payload = self.review(manifest)
        self.assertEqual(result.returncode, 1)
        self.assertFalse(payload["unexposedViewCheck"]["passed"])
        self.assertIn("duplicates approved reference view", "\n".join(payload["failures"]))

    def test_head_branch_rejects_an_unrelated_view_role(self) -> None:
        self.build_reference_set()
        branches = [
            {"branch": "body", "pairs": [self.pair("front")]},
            {"branch": "head", "pairs": [self.pair("rear")]},
        ]
        manifest = self.write_manifest(branches, unexposed=self.unexposed_view())
        result, payload = self.review(manifest)
        self.assertEqual(result.returncode, 1)
        self.assertIn("cannot be compared against view role", "\n".join(payload["failures"]))

    def test_inferred_views_stay_labeled_and_plausibility_mode_is_preserved(self) -> None:
        self.build_reference_set(
            roles=("front", "profile", "rear", "head-front", "head-side"),
            generated_roles=("profile", "rear", "head-front", "head-side"),
        )
        manifest = self.write_manifest(
            [{"branch": "body", "pairs": [self.pair("front"), self.pair("profile")]}, {"branch": "head", "pairs": [self.pair("head-front")]}],
            unexposed=self.unexposed_view(),
        )
        result, payload = self.review(manifest)
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        self.assertTrue(payload["passed"])
        self.assertEqual(payload["evidenceMode"], "plausibility-check")
        self.assertFalse(payload["measurementEvidence"])
        self.assertEqual(payload["referenceSet"]["validation"]["inferredViews"][0]["confidence"], 0.55)
        self.assertTrue(any(branch["inferred"] for branch in payload["branches"]))
        self.assertTrue(any("inferred reference view" in warning for warning in payload["warnings"]))

    def test_pending_reference_view_blocks_the_review(self) -> None:
        self.build_reference_set(approve=False)
        manifest = self.write_manifest(self.standard_branches(), unexposed=self.unexposed_view())
        result, payload = self.review(manifest)
        self.assertEqual(result.returncode, 1)
        self.assertFalse(payload["passed"])
        self.assertIn("not approved", "\n".join(payload["failures"]))

    def test_append_review_requires_fresh_matching_view_review(self) -> None:
        self.build_reference_set(subject="prop", roles=("front",))
        manifest = self.write_manifest([{"branch": "body", "pairs": [self.pair("front")]}])
        result, payload = self.review(manifest)
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        self.assertEqual(payload["evidenceMode"], "plausibility-check")
        review_path = self.dir / "matching-view-review.json"

        spec_path = self.dir / "spec.json"
        spec_path.write_text(
            json.dumps(
                {
                    "schemaVersion": "2.1",
                    "targetName": "Fixture",
                    "buildPasses": [{"id": "blockout"}],
                    "reviewHistory": [],
                    "selfCorrectLoop": {},
                    "sourceImage": str(self.refs["front"]),
                    "featureReviewTargets": [],
                }
            ),
            encoding="utf-8",
        )
        comparison = self.dir / "comparison.png"
        write_subject_png(comparison, (16, 48, 8, 56), (130, 40, 30))
        common = [
            spec_path,
            "--pass-id",
            "blockout",
            "--fidelity",
            "0.8",
            "--action",
            "continue",
            "--summary",
            "Fixture review",
            "--reference-screenshot",
            self.refs["front"],
            "--render-screenshot",
            self.renders["front"],
            "--comparison-image",
            comparison,
            "--map-stripped-render",
            self.renders["front"],
            "--ai-vision-score",
            "0.8",
            "--part-review-json",
            write_part_review(self.renders["front"], self.dir / "part-review.json"),
        ]
        missing = run(APPEND_REVIEW, *common, "--in-place")
        self.assertNotEqual(missing.returncode, 0)
        self.assertIn("--matching-view-review-json", missing.stderr + missing.stdout)

        document = json.loads(self.reference_set.read_text(encoding="utf-8"))
        document["updatedAt"] = "later"
        self.reference_set.write_text(json.dumps(document, indent=2), encoding="utf-8")
        stale = run(APPEND_REVIEW, *common, "--matching-view-review-json", review_path, "--in-place")
        self.assertNotEqual(stale.returncode, 0)
        self.assertIn("stale", stale.stderr + stale.stdout)


    def test_missing_reference_image_still_writes_a_failed_review(self) -> None:
        self.build_reference_set(subject="prop", roles=("front",))
        manifest = self.write_manifest([{"branch": "body", "pairs": [self.pair("front")]}])
        self.refs["front"].unlink()
        result, payload = self.review(manifest, "--out-dir", self.dir / "sheets")
        self.assertEqual(result.returncode, 1, result.stderr + result.stdout)
        self.assertFalse(payload["passed"])
        self.assertIn("image does not exist", "\n".join(payload["failures"]))

    def test_pass_completion_gates_require_a_passing_matching_view_review(self) -> None:
        sys.path.insert(0, str(ROOT / "forge" / "_shared"))
        sys.path.insert(0, str(ROOT / "forge" / "stage2_spec"))
        sys.path.insert(0, str(ROOT / "forge" / "stage3_build"))
        import generate_threejs_factory
        import orchestrate_passes
        import validate_sculpt_spec

        spec = {"buildPasses": [{"id": "blockout"}], "reviewHistory": []}
        entry = {
            "passId": "blockout",
            "action": "continue",
            "mapStrippedRender": "render.png",
            "visualEvidence": {"renderScreenshot": "render.png", "comparisonImage": "comparison.png"},
            "aiVisionScore": 0.9,
            "visualAcceptanceThreshold": 0.7,
        }
        self.assertFalse(orchestrate_passes.review_completes_pass(spec, entry, "blockout"))
        self.assertFalse(validate_sculpt_spec.review_completes_pass(spec, entry, "blockout"))
        self.assertFalse(generate_threejs_factory.review_completes_pass(entry, "blockout"))

        entry["matchingViewReview"] = {
            "kind": "matching-view-review",
            "passed": True,
            "evidenceMode": "plausibility-check",
        }
        entry["partReview"] = part_review(b"render.png")
        entry["qualityVerdict"] = "PASS"
        self.assertTrue(orchestrate_passes.review_completes_pass(spec, entry, "blockout"))
        self.assertTrue(validate_sculpt_spec.review_completes_pass(spec, entry, "blockout"))
        self.assertTrue(generate_threejs_factory.review_completes_pass(entry, "blockout"))
        history_spec = {**spec, "reviewHistory": [entry]}
        self.assertEqual(
            generate_threejs_factory.completed_passes(history_spec, ["blockout"]),
            ["blockout"],
        )
        self.assertEqual(
            orchestrate_passes.completed_passes(history_spec, ["blockout"]),
            ["blockout"],
        )
        self.assertEqual(
            validate_sculpt_spec.completed_passes_from_history(history_spec, ["blockout"]),
            ["blockout"],
        )
        entry["matchingViewReview"]["passed"] = False
        self.assertFalse(orchestrate_passes.review_completes_pass(spec, entry, "blockout"))

    def test_append_review_rejects_changed_reference_or_render_after_matching_review(self) -> None:
        self.build_reference_set(subject="prop", roles=("front",))
        manifest = self.write_manifest([{"branch": "body", "pairs": [self.pair("front")]}])
        result, _payload = self.review(manifest, "--out-dir", self.dir / "sheets")
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        review_path = self.dir / "matching-view-review.json"

        spec_path = self.dir / "spec.json"
        spec_path.write_text(
            json.dumps(
                {
                    "schemaVersion": "2.1",
                    "targetName": "Fixture",
                    "buildPasses": [{"id": "blockout"}],
                    "reviewHistory": [],
                    "selfCorrectLoop": {},
                    "sourceImage": str(self.refs["front"]),
                    "featureReviewTargets": [],
                }
            ),
            encoding="utf-8",
        )
        comparison = self.dir / "comparison.png"
        write_subject_png(comparison, (16, 48, 8, 56), (130, 40, 30))
        common = [
            spec_path,
            "--pass-id",
            "blockout",
            "--fidelity",
            "0.8",
            "--action",
            "continue",
            "--summary",
            "Fixture review",
            "--reference-screenshot",
            self.refs["front"],
            "--render-screenshot",
            self.renders["front"],
            "--comparison-image",
            comparison,
            "--map-stripped-render",
            self.renders["front"],
            "--matching-view-review-json",
            review_path,
            "--part-review-json",
            write_part_review(self.renders["front"], self.dir / "part-review.json"),
            "--ai-vision-score",
            "0.8",
            "--in-place",
        ]
        original_reference = self.refs["front"].read_bytes()
        original_render = self.renders["front"].read_bytes()
        try:
            write_subject_png(self.refs["front"], (10, 30, 10, 50), (10, 10, 200))
            changed_reference = run(APPEND_REVIEW, *common)
            self.assertNotEqual(changed_reference.returncode, 0)
            self.assertIn("stale", changed_reference.stderr + changed_reference.stdout)
            self.assertEqual(json.loads(spec_path.read_text())["reviewHistory"], [])
            self.refs["front"].write_bytes(original_reference)

            write_subject_png(self.renders["front"], (10, 30, 10, 50), (10, 10, 200))
            changed_render = run(APPEND_REVIEW, *common)
            self.assertNotEqual(changed_render.returncode, 0)
            self.assertIn("stale", changed_render.stderr + changed_render.stdout)
            self.assertEqual(json.loads(spec_path.read_text())["reviewHistory"], [])
            self.renders["front"].write_bytes(original_render)

            accepted = run(APPEND_REVIEW, *common)
            self.assertEqual(accepted.returncode, 0, accepted.stderr + accepted.stdout)
            entry = json.loads(spec_path.read_text())["reviewHistory"][-1]
            self.assertEqual(entry["verificationLevel"], "plausibility-check")
        finally:
            self.refs["front"].write_bytes(original_reference)
            self.renders["front"].write_bytes(original_render)


if __name__ == "__main__":
    unittest.main()
