#!/usr/bin/env python3
"""Part-and-revision-bound REWORK / UNVERIFIED / PASS review protocol tests."""

from __future__ import annotations

import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.dont_write_bytecode = True

SKILL = Path(__file__).resolve().parents[2]
FORGE = SKILL / "forge"
sys.path.insert(0, str(FORGE / "_shared"))

import part_revision_policy as policy  # noqa: E402

PART_REVIEW = "stage4_review/part_revision_review.py"
APPEND_REVIEW = "stage4_review/append_review.py"


def run(script: str, *args) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, str(FORGE / script), *map(str, args)],
        capture_output=True,
        text=True,
    )


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def write_png(
    path: Path,
    rect: tuple[int, int, int, int] | None = None,
    color: tuple[int, int, int] = (120, 40, 30),
) -> None:
    import struct
    import zlib

    size = 64
    x0, x1, y0, y1 = rect or (0, size, 0, size)
    rows = bytearray()
    for y in range(size):
        rows.append(0)
        for x in range(size):
            rows.extend(bytes(color) if (x0 <= x < x1 and y0 <= y < y1) else b"\xff\xff\xff")

    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(bytes(rows), 9))
        + chunk(b"IEND", b"")
    )
    path.write_bytes(png)


def review_record(role: str, reviewer: str, verdict: str = "PASS", **extra) -> dict:
    record = {
        "role": role,
        "reviewer": reviewer,
        "verdict": verdict,
        "timestamp": "2026-12-23T12:00:00Z",
        "notes": "checked against the approved target",
    }
    record.update(extra)
    return record


def make_report(
    render_bytes: bytes,
    *,
    revision_id: str = "rev-001",
    part_id: str = "body",
    verdict: str = "PASS",
    roles: list[dict] | None = None,
    reference_sha256: str | None = None,
    model_sha256: str | None = None,
    visible_differences: list[str] | None = None,
    missing_evidence: list[str] | None = None,
    evidence: list[str] | None = None,
) -> dict:
    revision = {
        "revisionId": revision_id,
        "renderSha256": sha256_bytes(render_bytes),
    }
    if reference_sha256:
        revision["referenceSetSha256"] = reference_sha256
    if model_sha256:
        revision["modelSha256"] = model_sha256
    if roles is None:
        if verdict == "PASS":
            roles = [
                review_record("maker", "maker-agent"),
                review_record("critic", "critic-agent", targetReviewedBeforeMakerNotes=True),
                review_record("lead", "lead-agent"),
            ]
        elif verdict == "REWORK":
            roles = [review_record("maker", "maker-agent", "REWORK")]
        else:
            roles = [review_record("maker", "maker-agent", "UNVERIFIED")]
    return {
        "schemaVersion": policy.SCHEMA_VERSION,
        "kind": policy.KIND,
        "revision": revision,
        "parts": [
            {
                "partId": part_id,
                "verdict": verdict,
                "visibleDifferences": visible_differences if visible_differences is not None else (["visible gap"] if verdict == "REWORK" else []),
                "missingEvidence": missing_evidence if missing_evidence is not None else (["missing side view"] if verdict == "UNVERIFIED" else []),
                "evidence": evidence if evidence is not None else (["comparison-sheet.png"] if verdict == "PASS" else []),
                "reviews": roles,
            }
        ],
    }


class PartRevisionPolicyTest(unittest.TestCase):
    def test_pass_needs_three_distinct_roles_in_order_with_critic_first_on_target(self) -> None:
        report = make_report(b"render-v1")
        self.assertEqual(policy.validate_part_review_report(report), [])

        roles = report["parts"][0]["reviews"]
        roles[1]["targetReviewedBeforeMakerNotes"] = False
        self.assertTrue(any("targetReviewedBeforeMakerNotes" in item for item in policy.validate_part_review_report(report)))

        roles[1]["targetReviewedBeforeMakerNotes"] = True
        roles[1]["reviewer"] = "maker-agent"
        self.assertTrue(any("reuses reviewer" in item for item in policy.validate_part_review_report(report)))

        roles[1]["reviewer"] = "critic-agent"
        roles[0], roles[1] = roles[1], roles[0]
        self.assertTrue(any("maker -> critic -> lead" in item for item in policy.validate_part_review_report(report)))

    def test_conservative_rollup_rejects_optimistic_declared_verdict(self) -> None:
        report = make_report(b"render-v1")
        report["parts"][0]["reviews"][1]["verdict"] = "REWORK"
        failures = policy.validate_part_review_report(report)
        self.assertTrue(any("conservative role verdict" in item for item in failures))
        self.assertEqual(policy.combine_verdicts(["PASS", "REWORK", "UNVERIFIED"]), "REWORK")

    def test_rework_and_unverified_require_concrete_reasons(self) -> None:
        rework = make_report(b"render-v1", verdict="REWORK", visible_differences=[])
        self.assertTrue(any("REWORK needs visibleDifferences" in item for item in policy.validate_part_review_report(rework)))
        unverified = make_report(b"render-v1", verdict="UNVERIFIED", missing_evidence=[])
        self.assertTrue(any("UNVERIFIED needs missingEvidence" in item for item in policy.validate_part_review_report(unverified)))

    def test_pass_requires_bound_render_hash(self) -> None:
        report = make_report(b"render-v1")
        del report["revision"]["renderSha256"]
        self.assertTrue(any("renderSha256" in item for item in policy.validate_part_review_report(report)))

    def test_freshness_rejects_changed_render_reference_and_model(self) -> None:
        report = make_report(b"render-v1", reference_sha256=sha256_bytes(b"refs-v1"), model_sha256=sha256_bytes(b"glb-v1"))
        self.assertEqual(policy.check_report_freshness(report, render_sha256=sha256_bytes(b"render-v1"), reference_set_sha256=sha256_bytes(b"refs-v1"), model_sha256=sha256_bytes(b"glb-v1")), [])
        self.assertIn("render changed", "; ".join(policy.check_report_freshness(report, render_sha256=sha256_bytes(b"render-v2"), reference_set_sha256=sha256_bytes(b"refs-v1"), model_sha256=sha256_bytes(b"glb-v1"))))
        self.assertIn("reference-set.json changed", "; ".join(policy.check_report_freshness(report, render_sha256=sha256_bytes(b"render-v1"), reference_set_sha256=sha256_bytes(b"refs-v2"), model_sha256=sha256_bytes(b"glb-v1"))))
        self.assertIn("model changed", "; ".join(policy.check_report_freshness(report, render_sha256=sha256_bytes(b"render-v1"), reference_set_sha256=sha256_bytes(b"refs-v1"), model_sha256=sha256_bytes(b"glb-v2"))))

    def test_exception_never_becomes_quality_pass(self) -> None:
        report = make_report(b"render-v1", verdict="REWORK")
        self.assertEqual(policy.quality_verdict(report), "REWORK")
        exception = {
            "kind": policy.EXCEPTION_KIND,
            "partId": "body",
            "revisionId": "rev-001",
            "renderSha256": report["revision"]["renderSha256"],
            "acceptedVerdict": "REWORK",
            "qualityVerdict": "PASS",
            "acceptedAs": "user",
            "userConfirmed": True,
            "carriedToFinal": True,
            "acceptedBy": "Owner",
            "acceptedAt": "2026-12-23T12:00:00Z",
            "reason": "accept current style",
        }
        self.assertTrue(any("qualityVerdict" in item for item in policy.validate_user_exception(exception)))
        exception["qualityVerdict"] = "REWORK"
        self.assertEqual(policy.validate_user_exception(exception), [])
        self.assertEqual(policy.quality_verdict(report, [exception]), "EXCEPTION-ACCEPTED")
        self.assertEqual(policy.part_review_gate_failures(report, [exception]), [])

    def test_stale_summary_flags_new_revision_or_changed_hash(self) -> None:
        summary = {"revisionId": "rev-001", "renderSha256": sha256_bytes(b"v1"), "modelSha256": sha256_bytes(b"m1"), "referenceSetSha256": sha256_bytes(b"r1")}
        self.assertEqual(policy.stale_summary_failures(
            summary, revision_id="rev-001", render_sha256=sha256_bytes(b"v1"), reference_set_sha256=sha256_bytes(b"r1")
        ), [])
        self.assertIn("not the current revision", "; ".join(policy.stale_summary_failures(summary, revision_id="rev-002")))
        self.assertIn("render changed", "; ".join(policy.stale_summary_failures(summary, render_sha256=sha256_bytes(b"v2"))))
        self.assertIn("model changed", "; ".join(policy.stale_summary_failures(summary, model_sha256=sha256_bytes(b"m2"))))
        self.assertIn("reference-set.json changed", "; ".join(policy.stale_summary_failures(summary, reference_set_sha256=sha256_bytes(b"r2"))))

    def test_exception_is_invalidated_by_changed_artifact_hash(self) -> None:
        report = make_report(b"render-v1", verdict="REWORK", reference_sha256=sha256_bytes(b"refs-v1"))
        exception = {
            "kind": policy.EXCEPTION_KIND,
            "partId": "body",
            "revisionId": "rev-001",
            "renderSha256": report["revision"]["renderSha256"],
            "referenceSetSha256": sha256_bytes(b"refs-v1"),
            "acceptedVerdict": "REWORK",
            "qualityVerdict": "REWORK",
            "acceptedAs": "user",
            "userConfirmed": True,
            "carriedToFinal": True,
            "acceptedBy": "Owner",
            "acceptedAt": "2026-12-23T12:00:00Z",
            "reason": "accept current style",
        }
        self.assertEqual(policy.validate_user_exception(exception), [])
        self.assertEqual(policy.part_review_gate_failures(report, [exception]), [])
        self.assertEqual(policy.quality_verdict(report, [exception]), "EXCEPTION-ACCEPTED")
        changed = make_report(b"render-v2", verdict="REWORK", reference_sha256=sha256_bytes(b"refs-v1"))
        self.assertTrue(policy.part_review_gate_failures(changed, [exception]))
        self.assertEqual(policy.quality_verdict(changed, [exception]), "REWORK")
        changed_refs = make_report(b"render-v1", verdict="REWORK", reference_sha256=sha256_bytes(b"refs-v2"))
        self.assertTrue(policy.part_review_gate_failures(changed_refs, [exception]))
        self.assertEqual(policy.quality_verdict(changed_refs, [exception]), "REWORK")

    def test_summary_records_render_model_and_reference_hashes(self) -> None:
        report = make_report(
            b"render-v1", model_sha256=sha256_bytes(b"glb-v1"),
            reference_sha256=sha256_bytes(b"refs-v1"),
        )
        summary = policy.refresh_part_review_summary({}, report)
        self.assertEqual(summary["renderSha256"], sha256_bytes(b"render-v1"))
        self.assertEqual(summary["modelSha256"], sha256_bytes(b"glb-v1"))
        self.assertEqual(summary["referenceSetSha256"], sha256_bytes(b"refs-v1"))


class PartRevisionCliTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = Path(tempfile.mkdtemp())
        self.render = self.dir / "render.png"
        self.reference_set = self.dir / "reference-set.json"
        self.spec = self.dir / "spec.json"
        self.report = self.dir / "part-review.json"
        self.manifest = self.dir / "manifest.json"
        write_png(self.render)
        self.reference_set.write_text(json.dumps({"v": 1}), encoding="utf-8")
        self.spec.write_text(json.dumps({"reviewHistory": [], "userReviewExceptions": []}), encoding="utf-8")

    def write_manifest(self, report: dict) -> None:
        self.manifest.write_text(json.dumps({"revision": report["revision"], "parts": report["parts"]}), encoding="utf-8")

    def test_record_builds_report_and_lists_gate_failures_for_rework(self) -> None:
        report = make_report(self.render.read_bytes(), verdict="REWORK")
        self.write_manifest(report)
        result = run(PART_REVIEW, "record", self.manifest, "--render", self.render, "--out", self.report)
        self.assertEqual(result.returncode, 0, result.stderr)
        summary = json.loads(result.stdout)
        self.assertEqual(summary["qualityVerdict"], "REWORK")
        self.assertTrue(any("REWORK" in item for item in summary["gateFailures"]))
        self.assertEqual(json.loads(self.report.read_text())["kind"], policy.KIND)
        self.assertEqual(run(PART_REVIEW, "validate", self.report, "--render", self.render).returncode, 1)

        passed = make_report(self.render.read_bytes())
        self.write_manifest(passed)
        result = run(PART_REVIEW, "record", self.manifest, "--render", self.render, "--out", self.report)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)["qualityVerdict"], "PASS")
        self.assertEqual(run(PART_REVIEW, "validate", self.report, "--render", self.render).returncode, 0)

    def test_record_rejects_malformed_roles(self) -> None:
        report = make_report(self.render.read_bytes())
        self.write_manifest(report)
        self.manifest.write_text(
            json.dumps({"revision": report["revision"], "parts": [{**report["parts"][0], "reviews": []}]}),
            encoding="utf-8",
        )
        result = run(PART_REVIEW, "record", self.manifest, "--render", self.render)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("reviews", result.stdout + result.stderr)

    def test_validate_freshness_and_exceptions(self) -> None:
        report = make_report(self.render.read_bytes(), verdict="REWORK", reference_sha256=sha256_bytes(b"refs-v1"))
        self.report.write_text(json.dumps(report), encoding="utf-8")
        blocked = run(PART_REVIEW, "validate", self.report, "--render", self.render)
        self.assertNotEqual(blocked.returncode, 0)
        self.assertIn("REWORK", blocked.stdout + blocked.stderr)

        result = run(
            PART_REVIEW, "accept-exception", self.spec, "--report", self.report,
            "--part-id", "body", "--revision-id", "rev-001", "--verdict", "REWORK",
            "--reason", "user accepts draft style", "--accepted-by", "Owner",
            "--in-place",
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("--user-confirmed", result.stderr)

        result = run(
            PART_REVIEW, "accept-exception", self.spec, "--report", self.report,
            "--part-id", "body", "--revision-id", "rev-001", "--verdict", "REWORK",
            "--reason", "user accepts draft style", "--accepted-by", "Owner",
            "--user-confirmed", "--in-place",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        spec = json.loads(self.spec.read_text())
        exception = spec["userReviewExceptions"][0]
        self.assertEqual(exception["qualityVerdict"], "REWORK")
        self.assertTrue(exception["carriedToFinal"])
        self.assertTrue(exception["unfinishedChecks"])
        self.assertEqual(spec["partReviewSummary"]["qualityVerdict"], "EXCEPTION-ACCEPTED")

        refs = self.dir / "reference-set.json"
        refs.write_bytes(b"refs-v1")
        accepted = run(PART_REVIEW, "validate", self.report, "--render", self.render, "--reference-set", refs, "--spec", self.spec)
        self.assertEqual(accepted.returncode, 0, accepted.stdout + accepted.stderr)
        self.assertEqual(json.loads(accepted.stdout)["qualityVerdict"], "EXCEPTION-ACCEPTED")

        write_png(self.render, color=(10, 10, 200))
        stale = run(PART_REVIEW, "validate", self.report, "--render", self.render, "--spec", self.spec)
        self.assertNotEqual(stale.returncode, 0)
        self.assertIn("stale", stale.stdout + stale.stderr)

    def test_status_exports_game_studio_summary_and_marks_old_revisions_stale(self) -> None:
        report = make_report(self.render.read_bytes(), verdict="REWORK")
        self.report.write_text(json.dumps(report), encoding="utf-8")
        accept = run(PART_REVIEW, "accept-exception", self.spec, "--report", self.report,
            "--part-id", "body", "--revision-id", "rev-001", "--verdict", "REWORK",
            "--reason", "accept draft", "--accepted-by", "Owner", "--user-confirmed", "--in-place")
        self.assertEqual(accept.returncode, 0, accept.stderr)
        self.spec.write_text(
            json.dumps({
                "reviewHistory": [{"passId": "blockout", "partReview": make_report(b"older", revision_id="rev-000"), "qualityVerdict": "REWORK"}],
                "userReviewExceptions": json.loads(self.spec.read_text())["userReviewExceptions"],
                "partReviewSummary": {
                    "revisionId": "rev-002", "qualityVerdict": "EXCEPTION-ACCEPTED",
                    "renderSha256": sha256_bytes(b"render-002"),
                    "referenceSetSha256": sha256_bytes(b"refs-002"),
                    "parts": [{"partId": "body", "verdict": "REWORK", "acceptedByUser": True}],
                },
            }),
            encoding="utf-8",
        )
        out = self.dir / "production" / "qa" / "part-review-summary.md"
        status = run(PART_REVIEW, "status", self.spec, "--game-studio-out", out)
        self.assertEqual(status.returncode, 0, status.stderr)
        payload = json.loads(status.stdout)
        self.assertEqual(payload["qualityVerdict"], "EXCEPTION-ACCEPTED")
        self.assertTrue(payload["staleExceptions"])
        self.assertTrue(payload["staleReviews"])
        text = out.read_text(encoding="utf-8")
        self.assertIn("Quality verdict: EXCEPTION-ACCEPTED", text)
        self.assertIn("user exception carried to final", text)
        self.assertNotIn("Verdict: PASS", text)

    def test_status_exports_hashes_unfinished_checks_and_stale_reference(self) -> None:
        report = make_report(self.render.read_bytes(), verdict="REWORK", reference_sha256=sha256_bytes(b"refs-v1"))
        self.report.write_text(json.dumps(report), encoding="utf-8")
        accept = run(PART_REVIEW, "accept-exception", self.spec, "--report", self.report,
            "--part-id", "body", "--revision-id", "rev-001", "--verdict", "REWORK",
            "--reason", "accept draft", "--accepted-by", "Owner", "--user-confirmed", "--in-place")
        self.assertEqual(accept.returncode, 0, accept.stderr)
        out = self.dir / "production" / "qa" / "part-review-summary.md"
        status = run(PART_REVIEW, "status", self.spec, "--game-studio-out", out,
            "--reference-set-sha256", sha256_bytes(b"refs-v2"))
        self.assertEqual(status.returncode, 1, status.stdout)
        self.assertIn("reference-set.json changed", status.stdout)
        text = out.read_text(encoding="utf-8")
        self.assertIn(f"Render SHA-256: {report['revision']['renderSha256']}", text)
        self.assertIn(f"Reference-set SHA-256: {sha256_bytes(b'refs-v1')}", text)
        self.assertIn("Unfinished checks: visible gap", text)
        current = run(PART_REVIEW, "status", self.spec, "--reference-set-sha256", sha256_bytes(b"refs-v1"))
        self.assertEqual(current.returncode, 0, current.stdout)

    def test_accept_exception_without_report_requires_matching_summary_part(self) -> None:
        render_sha = sha256_bytes(b"render-v1")
        spec = {
            "reviewHistory": [],
            "partReviewSummary": {
                "revisionId": "rev-001", "renderSha256": render_sha, "qualityVerdict": "PASS",
                "parts": [{"partId": "body", "verdict": "PASS"}],
            },
        }
        self.spec.write_text(json.dumps(spec), encoding="utf-8")
        args = [PART_REVIEW, "accept-exception", self.spec, "--part-id", "body", "--revision-id", "rev-001",
            "--verdict", "REWORK", "--render-sha256", render_sha, "--reason", "accept draft",
            "--accepted-by", "Owner", "--user-confirmed", "--in-place"]
        rejected = run(*args)
        self.assertNotEqual(rejected.returncode, 0)
        self.assertEqual(json.loads(self.spec.read_text())["partReviewSummary"]["qualityVerdict"], "PASS")
        spec["partReviewSummary"]["parts"][0]["verdict"] = "REWORK"
        self.spec.write_text(json.dumps(spec), encoding="utf-8")
        accepted = run(*args)
        self.assertEqual(accepted.returncode, 0, accepted.stderr)
        updated = json.loads(self.spec.read_text())
        self.assertEqual(updated["partReviewSummary"]["qualityVerdict"], "EXCEPTION-ACCEPTED")
        self.assertTrue(updated["partReviewSummary"]["parts"][0]["acceptedByUser"])


class AppendReviewIntegrationTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = Path(tempfile.mkdtemp())
        self.spec = self.dir / "spec.json"
        self.render = self.dir / "render.png"
        self.comparison = self.dir / "cmp.png"
        self.report = self.dir / "part-review.json"
        write_png(self.render)
        write_png(self.comparison, color=(20, 20, 20))
        self.spec.write_text(
            json.dumps({
                "schemaVersion": "2.1",
                "targetName": "Fixture",
                "buildPasses": [{"id": "blockout"}],
                "reviewHistory": [],
                "selfCorrectLoop": {},
                "featureReviewTargets": [],
            }),
            encoding="utf-8",
        )

    def common(self) -> list[str]:
        return [
            self.spec, "--pass-id", "blockout", "--fidelity", "0.8", "--action", "continue",
            "--summary", "Reviewed.", "--render-screenshot", self.render,
            "--comparison-image", self.comparison, "--map-stripped-render", self.render,
            "--ai-vision-score", "0.8", "--in-place",
        ]

    def with_matching_view(self, args: list[str]) -> list[str]:
        subject_ref = self.dir / "subject-reference.png"
        subject_render = self.dir / "subject-render.png"
        write_png(subject_ref, (16, 48, 8, 56), (130, 40, 30))
        write_png(subject_render, (16, 48, 8, 56), (130, 40, 30))
        reference_set = self.dir / "reference-set.json"
        self.assertEqual(run("stage1_intake/reference_set.py", "init", reference_set, "--subject", "prop").returncode, 0)
        self.assertEqual(run("stage1_intake/reference_set.py", "add", reference_set, "--role", "front", "--path", subject_ref).returncode, 0)
        self.assertEqual(run("stage1_intake/reference_set.py", "approve", reference_set, "--role", "front", "--approved-by", "tester", "--user-confirmed").returncode, 0)
        manifest = self.dir / "matching-views.json"
        manifest.write_text(json.dumps({"branches": [{"branch": "body", "pairs": [{
            "referenceView": "front", "render": str(subject_render), "cameraRole": "full-body",
            "azimuthDegrees": 0.0, "pose": "neutral", "scale": "full-body",
        }]}]}), encoding="utf-8")
        matching = self.dir / "matching-view-review.json"
        self.assertEqual(run("stage4_review/matching_view_review.py", "--reference-set", reference_set, "--manifest", manifest, "--out", matching).returncode, 0)
        return [*args, "--matching-view-review-json", matching]

    def test_visual_continue_requires_part_review_report(self) -> None:
        result = run(APPEND_REVIEW, *self.with_matching_view(self.common()))
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("--part-review-json", result.stdout + result.stderr)

    def test_pass_report_records_verdict_and_completes_pass(self) -> None:
        report = make_report(self.render.read_bytes())
        self.report.write_text(json.dumps(report), encoding="utf-8")
        args = self.with_matching_view([*self.common(), "--part-review-json", self.report])
        result = run(APPEND_REVIEW, *args)
        self.assertEqual(result.returncode, 0, result.stderr)
        spec = json.loads(self.spec.read_text())
        entry = spec["reviewHistory"][-1]
        self.assertEqual(entry["qualityVerdict"], "PASS")
        self.assertEqual(entry["partReview"]["kind"], policy.KIND)
        self.assertEqual(spec["partReviewSummary"]["qualityVerdict"], "PASS")
        self.assertEqual(spec["sculptPipeline"]["currentPass"], "complete")

        sys.path.insert(0, str(FORGE / "stage3_build"))
        sys.path.insert(0, str(FORGE / "stage2_spec"))
        import generate_threejs_factory
        import orchestrate_passes
        import validate_sculpt_spec

        self.assertTrue(orchestrate_passes.review_completes_pass(spec, entry, "blockout"))
        self.assertTrue(validate_sculpt_spec.review_completes_pass(spec, entry, "blockout"))
        self.assertTrue(generate_threejs_factory.review_completes_pass(entry, "blockout"))

    def test_rework_blocks_unless_user_exception_carried(self) -> None:
        report = make_report(self.render.read_bytes(), verdict="REWORK")
        self.report.write_text(json.dumps(report), encoding="utf-8")
        args = self.with_matching_view([*self.common(), "--part-review-json", self.report])
        blocked = run(APPEND_REVIEW, *args)
        self.assertNotEqual(blocked.returncode, 0)
        self.assertIn("REWORK", blocked.stdout + blocked.stderr)
        self.assertEqual(json.loads(self.spec.read_text())["reviewHistory"], [])

        accept = run(
            PART_REVIEW, "accept-exception", self.spec, "--report", self.report,
            "--part-id", "body", "--revision-id", "rev-001", "--verdict", "REWORK",
            "--reason", "user accepts current style", "--accepted-by", "Owner",
            "--user-confirmed", "--in-place",
        )
        self.assertEqual(accept.returncode, 0, accept.stderr)
        result = run(APPEND_REVIEW, *args)
        self.assertEqual(result.returncode, 0, result.stderr)
        spec = json.loads(self.spec.read_text())
        entry = spec["reviewHistory"][-1]
        self.assertEqual(entry["qualityVerdict"], "EXCEPTION-ACCEPTED")
        self.assertNotEqual(entry["qualityVerdict"], "PASS")
        self.assertEqual(entry["partReviewExceptions"][0]["acceptedVerdict"], "REWORK")
        self.assertTrue(entry["partReviewExceptions"][0]["carriedToFinal"])

        sys.path.insert(0, str(FORGE / "stage3_build"))
        import orchestrate_passes
        self.assertTrue(orchestrate_passes.review_completes_pass(spec, entry, "blockout"))

    def test_changed_render_invalidates_part_review(self) -> None:
        report = make_report(self.render.read_bytes())
        self.report.write_text(json.dumps(report), encoding="utf-8")
        write_png(self.render, color=(200, 10, 10))
        result = run(APPEND_REVIEW, *self.with_matching_view([*self.common(), "--part-review-json", self.report]))
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("stale", result.stdout + result.stderr)
        self.assertEqual(json.loads(self.spec.read_text())["reviewHistory"], [])

    def test_workflow_checklist_orders_part_review_before_ai_review(self) -> None:
        sys.path.insert(0, str(FORGE / "_shared"))
        import workflow_state
        ids = [item["id"] for item in workflow_state.new_state("reference.png")["checklist"]]
        self.assertIn("part-revision-review", ids)
        self.assertLess(ids.index("part-revision-review"), ids.index("ai-review-recorded"))
        self.assertLess(ids.index("matching-view-review"), ids.index("part-revision-review"))

    def test_part_review_ok_rejects_inconsistent_quality_verdict(self) -> None:
        report = make_report(self.render.read_bytes())
        self.assertTrue(policy.part_review_ok({"partReview": report, "qualityVerdict": "PASS"}))
        self.assertFalse(policy.part_review_ok({"partReview": report, "qualityVerdict": "EXCEPTION-ACCEPTED"}))

    def test_required_evidence_names_part_review(self) -> None:
        sys.path.insert(0, str(FORGE / "stage3_build"))
        sys.path.insert(0, str(FORGE / "stage4_review"))
        import append_review
        import orchestrate_passes
        self.assertIn("part-and-revision review", " ".join(orchestrate_passes.next_required_evidence({}, "blockout")))
        spec = json.loads(self.spec.read_text(encoding="utf-8"))
        spec["sculptPipeline"] = {}
        append_review.sync_pipeline(spec)
        self.assertIn("part-and-revision review", " ".join(spec["sculptPipeline"]["nextRequiredEvidence"]))


if __name__ == "__main__":
    unittest.main()
