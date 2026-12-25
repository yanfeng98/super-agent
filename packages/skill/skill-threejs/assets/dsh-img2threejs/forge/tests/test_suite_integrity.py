"""The suite must not shrink silently.

A module that fails to import does not fail loudly under unittest discovery -- it is replaced by a
single synthetic `_FailedTest`, so N real tests become 1 error and the count drops without anything
naming what went missing. That is not hypothetical here: a module-scope
`from cs2_review import load_review_scene` in forge/stage4_review/append_review.py meant a missing
domain module turned test_structure_gates.py's thirteen base structural-gate tests into one loader
error. Measured: `Ran 13 tests ... OK` became `Ran 1 test ... FAILED (errors=1)`.

These two checks make that class of loss visible on its own terms, rather than as a number a human
has to notice moving.
"""

from __future__ import annotations

import json
import subprocess
import sys
import unittest
from functools import lru_cache
from pathlib import Path

TESTS_DIR = Path(__file__).resolve().parent

# Raise this deliberately when tests are added; never lower it to make a red suite green. A drop
# means tests stopped being collected, which is the failure this file exists to catch.
#
# Lowered deliberately, with accounting, when the CS2 domain moved to its own plugin: 1134 -> 1109.
# Everything in the gap now runs in the plugin's own suite (24 tests, standalone) except two that
# could live on neither side and were rewritten as base-side tests in test_domain_spec_contract.py.
# The import guard above is what caught test_cs2_foundation going dark mid-move -- reported as a
# synthetic loader error rather than a quietly smaller suite.
#
# 1119 -> 1165 for establish-the-emission-target-contract slice 3 (the socket): test_targets.py
# (21), test_emit_target.py (13), test_target_reference_conformance.py (7 -- the envelope-parity
# scenario originally failed on purpose per task 3.10, then went green once the lead's exit-code
# reconciliation was implemented; 2 more classifier tests were added alongside it),
# test_sculpt_echo_roundtrip.py (1, skips without node/sibling checkouts),
# test_sculpt_echo_failure_matrix.py (4, same skip guard).
# 1165 -> 1182 for the same change's slice 4 (gate execution): test_run_gates.py (17 -- argv
# drift guard, two-clause participation for both domain and target plugins, blocking/non-blocking
# stop, malformed-envelope classification, hang-names-the-gate for both blocking and non-blocking
# gates, and the full-chain IMG2_HOME-unset-in-the-parent-env scenario).
# 1182 -> 1184: the lead's fix to clause (i)'s owner lookup (domain_owner_plugin, derived from the
# registry layout instead of assumed from a name match) added 2 tests -- a plugin whose package
# name differs from its domain id, and an in-repo domain's profile correctly attributing no
# installed plugin as its owner.
# 1399 -> 1391 for the DSH packaged snapshot: removed with their upstream-only subjects are
# test_issue_triage (scripts/issue_triage.py), test_release_metadata (scripts/release_metadata.py),
# one .gitignore tracking check, two README/CHANGELOG release-metadata checks, and one
# integrations/vision pyproject check. The package README records each removal.
# 1391 -> 1395 for the runnable-from-the-skill-directory slice: test_packaged_paths (2: every
# citation of the router and the packaged scripts resolves, and the check reports one whose target
# is absent) and test_packaged_run (2: state init + next from a temporary workspace through
# absolute paths, and the run leaves the read-only skill directory byte-identical).
# 1395 -> 1400 for the bundled character-plugin slice: test_packaged_plugin (5: the profile
# registers from the packaged home with no installed plugin, the nine rig steps resolve to packaged
# absolute paths, an installed duplicate does not override it, the gate evaluates all twelve checks
# and the terminal sweep runs the packaged plugin, and a character run leaves the skill tree
# byte-identical).
# 1449 -> 1445 when the hosted image-to-GLB plugin was removed: test_packaged_img2glb (4: the
# manifest and registry record, probe and gate from the packaged home, no domain profile, and the
# vendored core/state modules) lost its subject. The package README records the removal reason and
# the upstream commit for restoration.
# 1445 -> 1447 for the packaged audit: test_domain_registry (1: a broken registry is named when a
# --profile value is refused, instead of argparse's bare "invalid choice") and test_packaged_paths
# (1: the install page documents the packaged build, not the upstream npx/host-link installer).
# 1447 -> 1454 for packaged-registration completeness: test_domain_registry (6: a missing registry,
# a missing domain declaration, a registry omitting the expected plugin, a declaration serving
# another domain, a missing expected-domains manifest, and generic still running while the refused
# profile names the missing file) and test_packaged_plugin (1: the manifest and the registry list
# the same packaged domains).
# 1454 -> 1458 for the packaged command-path fix: workflow_state (3: the first command names the
# skill tree absolutely, generic spec-authoring omits a domain augmentation, a domain run appends
# one only when the workspace holds it) plus test_textureless_material (1: material-pass honors
# the textureless exemption).
# 1458 -> 1474 for multi-view reference matching: test_reference_set.py (8: approved turnaround reaches
# measurement mode, approval requires explicit user confirmation, single view stays plausibility-check,
# generated/inferred views require confidence and stay labeled, missing required views must be declared,
# profile/subject mismatch refused, duplicate/undecodable image rejected, modified image invalidates
# the set) and test_matching_view_review.py (8: matched per-branch sheets + measurement mode, pose/
# camera/dimension mismatches fail, character head branch + unexposed view required, duplicate
# unexposed angle fails, wrong head view role refused, inferred coverage stays plausibility, pending
# view blocks, append_review requires a fresh matching-view review).
# 1474 -> 1477 for the matching-view integration audit: test_matching_view_review.py adds missing
# reference image still writing a failed review, pass completion gates in orchestrate_passes/
# validate_sculpt_spec/generate_threejs_factory requiring a passing matching-view review, and
# append_review rejecting changed reference or render files after the matching review.
# 1477 -> 1488 for generated-mesh provenance and generativeAssist: test_asset_provenance.py
# (8: probe provenance flags/fields, source requirements with optional license, hash mismatch, GLB probe to
# spec factory marker, delivered-asset role refusal on reference/procedural specs, hand-authored
# reference provenance) plus test_glb_reference.py (3: probe records the generative-assist marker,
# hash mismatch rejection, render manifest requires a measurement-reference provenance record).
# 1488 -> 1491 for the provenance audit fixes: test_asset_provenance.py (3: default
# measurement-reference role, record-file/flags conflict refusal, non-object asset record refusal).
# 1491 -> 1518 for named control fitting: test_named_controls.py (12: canonical schema with units,
# bounds, defaults and locks, malformed document rejection, derived anatomy/measurements/landmarks,
# round-trip from anatomy, locked controls, custom controls, validator consistency, CLI init/
# validate/apply/from-anatomy, spec-driven geometry) and test_named_control_fit.py (15: bounded
# +/- probes, locks, neighborhood rejection and tolerance, boundary/budget/plateau handling,
# character landmark reprojection and silhouette profiles, fitter improvement and before/after
# records, profile extraction and refusal, camera and landmark parsing, CLI spec update and
# extract_landmarks 2D point scaffolding).
# 1518 -> 1523 for the named control fit audit: test_named_controls.py (2: torso-inverting control
# combination refusal and ordered face landmarks) and test_named_control_fit.py (3: missing
# protected metric rejection, mouth/nose order under long nose, custom controls excluded from the
# fit budget); attachment-driven chest/waist geometry, measurements drift, profile objects,
# metadata keys and character workflow steps are covered in existing test cases.
# 1523 -> 1539 for part-and-revision-bound review verdicts: test_part_revision_review.py (16:
# three-role PASS order and critic-first-on-target, conservative rollup, REWORK/UNVERIFIED
# evidence requirements, render/reference/model freshness, user exception never becoming PASS,
# stale revision summaries, CLI record/validate/accept-exception/status, Game Studio summary
# export, append_review gate and exception carry-forward, and workflow checklist order).
# 1539 -> 1545 for the integration audit: hash-bound exception invalidation, reference-set
# staleness in summary/status, Game Studio hash/unfinished-check/stale-review export,
# accept-exception summary verification, partReviewSummary verdict consistency, and
# required-evidence guidance for part-and-revision reviews.
# 1545 -> 1560 for the code-generated parametric humanoid/face template: test_parametric_humanoid.py
# (15: deterministic buffers, skin weights, outward normals, landmark/fitter parity, face controls,
# canonical extremes, validation, morph targets, silhouette profiles, CLI, spec/rig derivation,
# factory emission, helper omission, validator rejection and fitter provenance).
# 1560 -> 1569 for the parametric template integration audit: per-shell closed outward topology,
# corrupt template rejection, canonical noseLength monotonicity and smooth facial profile,
# linear/continuous jawWidth, CLI error handling, emitted mesh-buffer payload, absence of the
# spurious attachment contract, --face-controls guard and in-place fit template/rig sync.
# 1569 -> 1614 for the hairProfile compiler and editable hair groups: test_hair_profile_compiler.py
# (29: editable group schema, root binding, compiled shell/masses/locks, gate parity, validator
# and CLI integration), test_hair_geometry_gate.py (10: exact vertex reconstruction, z-centre
# clearance march, hard/calibrated failures) and test_hair_lock_calibration.py (6: derived bounds,
# merged-GLB refusal and multipart-GLB measurement).
# 1614 -> 1625 for the hairProfile compiler integration audit: unique ids for explicit roots,
# strandCount fanning across tiers, group color/primitive rejection, undescribable scalp failure,
# gate id deduplication, head-height calibration normalisation and --derived CLI without a GLB.
# 1625 -> 1679 for the code-only outfit check chain: test_outfit_profile.py (15: editable panels,
# seams, clearance, pose samples and solver refusal), test_body_surface.py (10: exact signed
# distance, region axes, linear-blend pose sampling and ring-stack fallback),
# test_outfit_check_chain.py (15: pattern, seam, gap, penetration and pose failures plus CLI) and
# test_compile_outfit_profile.py (14: clearance march, idempotent compilation, validator,
# orchestrate passes and factory emission).
# 1679 -> 1688 for the outfit check chain integration audit: outward-wound ring-stack loft,
# structured zero-length bone and malformed seam edge failures, solver/clearance gate refusal,
# factory-matched cap winding, single-bone rigid pose, authored skin binding on every compiled
# panel, DoubleSide open boundaries and emitted SkinnedMesh binding.
# 1688 -> 1689 for the license-claim removal integration audit: test_asset_provenance.py (1:
# auxiliary license flags without a license name are refused instead of recording an empty name).
# 1689 -> 1725 for anime rendering, expression/teeth/eye face layers and terminal exports:
# test_anime_render.py (9), test_face_layers.py (11), test_face_layer_gate.py (7) and
# test_export_formats.py (9).
# 1725 -> 1737 for the anime/face-layer/export integration audit: export_formats.py (6:
# GLB inverse bind and scene joints, required min/max and targetNames, outward sphere
# winding, body transform and glossyLayers parity, empty formats and targetId safety,
# scalar material channels, hex validation and disabled/outline PNG parity),
# face_layer_gate.py (3: structured malformed-number failures, compiler-id enforcement
# and coupling/enabled/compiler-metadata checks), test_anime_render.py (2: strict hex,
# huge int and glossy layer validation; hidden pivot and profile knobs in emitted TS)
# and test_face_layers.py (1: schemaVersion/kind validation).
COLLECTED_FLOOR = 1737


REPO_ROOT = TESTS_DIR.parents[1]

# Discovery MUST run in a fresh interpreter. Discovering the suite from inside the suite is both
# order- and path-dependent: importing a test module runs its module-level sys.path.insert calls, so
# a second in-process discover resolves imports against a path the first one did not have. Measured:
# with a broken module shadowing a real one, the first in-process discover saw 1097 tests and 4
# unittest.loader._FailedTest entries, and a second discover in the same process saw a clean 1124
# and zero -- so whichever check happened to run second reported the suite healthy. A subprocess has
# one import world and cannot drift like that.
_PROBE = """
import json, unittest
def leaves(s):
    for x in s:
        if isinstance(x, unittest.TestSuite):
            yield from leaves(x)
        else:
            yield x
tests = list(leaves(unittest.TestLoader().discover("forge/tests", pattern="test_*.py")))
print(json.dumps({
    "collected": len(tests),
    "failed": [t.id() for t in tests if type(t).__name__ == "_FailedTest"],
}))
"""


@lru_cache(maxsize=1)
def _discover() -> dict:
    # Cached: the subprocess imports every test module, so calling it once per assertion cost ~22s
    # of the suite's wall clock for an identical answer.
    proc = subprocess.run(
        [sys.executable, "-c", _PROBE],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        raise AssertionError(f"test discovery itself failed:\n{proc.stderr}")
    return json.loads(proc.stdout.strip().splitlines()[-1])


class SuiteIntegrity(unittest.TestCase):
    def test_no_module_fails_to_import(self) -> None:
        broken = _discover()["failed"]
        self.assertEqual(
            broken,
            [],
            "a test module failed to import, so its tests were replaced by one synthetic error "
            "instead of running: " + "; ".join(broken),
        )

    def test_collected_count_has_not_dropped(self) -> None:
        collected = _discover()["collected"]
        self.assertGreaterEqual(
            collected,
            COLLECTED_FLOOR,
            f"the suite collects {collected} tests but the recorded floor is {COLLECTED_FLOOR}. "
            "Tests stopped being collected. Find out which module stopped importing before "
            "touching this number.",
        )


if __name__ == "__main__":
    unittest.main()
