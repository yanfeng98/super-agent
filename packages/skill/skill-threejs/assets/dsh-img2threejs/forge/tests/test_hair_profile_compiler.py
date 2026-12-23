#!/usr/bin/env python3
"""Tests for the hairProfile compiler and its editable group layer.

The compiler exists to close a measured gap: a schema that validated but had no compiler, and a
`standProud` march that ran in the browser while the gate measured spec-derived points. These tests
hold the root rule, the build-time clearance march and the gate/geometry parity together.

Run: python3 forge/tests/test_hair_profile_compiler.py
"""
from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

FORGE = Path(__file__).resolve().parents[1]
ROOT = FORGE.parent
sys.path[:0] = [
    str(FORGE / "_shared"),
    str(FORGE / "stage2_spec"),
    str(FORGE / "stage3_build"),
    str(FORGE / "stage4_review"),
]

from compile_hair_profile import (  # noqa: E402
    HairCompileError,
    compile_hair_profile,
    march_stations_proud,
)
from hair_geometry_gate import (  # noqa: E402
    component_vertices,
    hair_geometry_gate,
    scaled_scalp_field,
)
from hair_profile import hair_profile_report, validate_hair_profile  # noqa: E402
from orchestrate_passes import next_required_evidence  # noqa: E402
from validate_sculpt_spec import validate_compiled_hair_gate, validate_spec  # noqa: E402

FIXTURE = Path(__file__).resolve().parent / "fixtures" / "stand_proud_hair_on_head.json"


def head_spec() -> dict:
    fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
    spec = dict(fixture)
    spec["componentTree"] = [fixture["componentTree"][0]]
    spec["materials"] = [{"id": "skin", "baseColor": "#c9a08a"}, {"id": "hair", "baseColor": "#2b2118"}]
    return spec


def editable_profile() -> dict:
    return {
        "scalpComponentId": "head",
        "representationTier": "masses",
        "hairline": {"controlPoints": [
            {"u": 0.15, "v": 0.55}, {"u": 0.50, "v": 0.62}, {"u": 0.85, "v": 0.55},
        ]},
        "flowField": {"gravity": 0.6, "partLine": {"u": 0.62},
                      "whorls": [{"u": 0.5, "v": 0.95, "strength": 0.4}]},
        "groups": [
            {"id": "crown", "region": "crown", "root": {"u": 0.5, "v": 0.85},
             "length": 0.45, "width": 0.35, "thickness": 0.25, "uncalibrated": True},
            {"id": "fringe", "region": "fringe", "root": {"u": 0.25, "v": 0.62},
             "length": 0.35, "width": 0.2, "thickness": 0.12,
             "curl": {"amplitude": 0.04, "frequency": 1.2, "twistDegrees": 8},
             "uncalibrated": True},
            {"id": "side-left", "region": "side-left", "root": {"u": 0.75, "v": 0.7},
             "length": 0.5, "width": 0.2, "thickness": 0.14, "uncalibrated": True},
            {"id": "side-right", "region": "side-right", "root": {"u": 0.25, "v": 0.7},
             "length": 0.5, "width": 0.2, "thickness": 0.14, "uncalibrated": True},
            {"id": "rear", "region": "rear", "root": {"u": 0.5, "v": 0.7},
             "length": 0.55, "width": 0.3, "thickness": 0.2, "uncalibrated": True},
        ],
    }


def compiled() -> dict:
    return compile_hair_profile(head_spec(), profile=editable_profile())


class EditableGroupSchema(unittest.TestCase):
    def test_a_well_formed_group_profile_is_clean(self) -> None:
        errors, warnings = [], []
        validate_hair_profile(editable_profile(), errors, warnings)
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])

    def test_groups_and_masses_are_mutually_exclusive(self) -> None:
        profile = editable_profile()
        profile["masses"] = [{"id": "legacy", "root": {"u": 0.5, "v": 0.8}}]
        errors, _ = [], []
        validate_hair_profile(profile, errors, _)
        self.assertTrue(any("mutually exclusive" in e for e in errors), errors)

    def test_an_absolute_group_root_is_rejected(self) -> None:
        profile = editable_profile()
        profile["groups"][0]["root"] = {"position": [0.1, 0.2, 0.3]}
        errors, _ = [], []
        validate_hair_profile(profile, errors, _)
        self.assertTrue(any("must be scalp (u, v)" in e for e in errors), errors)
        self.assertTrue(any("bald patch" in e for e in errors), errors)

    def test_roots_array_is_bound_to_the_scalp_too(self) -> None:
        profile = editable_profile()
        profile["groups"][0]["roots"] = [{"u": 0.5, "v": 0.8}, {"position": [0, 0, 0]}]
        errors, _ = [], []
        validate_hair_profile(profile, errors, _)
        self.assertTrue(any("must be scalp (u, v)" in e for e in errors), errors)

    def test_duplicate_group_ids_are_rejected(self) -> None:
        profile = editable_profile()
        profile["groups"][1]["id"] = "crown"
        errors, _ = [], []
        validate_hair_profile(profile, errors, _)
        self.assertTrue(any("duplicate id" in e for e in errors), errors)

    def test_curl_without_uncalibrated_warns(self) -> None:
        profile = editable_profile()
        del profile["groups"][1]["uncalibrated"]
        errors, warnings = [], []
        validate_hair_profile(profile, errors, warnings)
        self.assertEqual(errors, [])
        self.assertTrue(any("not marked uncalibrated" in w for w in warnings), warnings)

    def test_invalid_group_color_is_rejected(self) -> None:
        profile = editable_profile()
        profile["groups"][0]["color"] = "#GGGGGG"
        errors, _ = [], []
        validate_hair_profile(profile, errors, _)
        self.assertTrue(any("color" in e for e in errors), errors)
        profile["groups"][0]["color"] = "brown"
        errors, _ = [], []
        validate_hair_profile(profile, errors, _)
        self.assertTrue(any("color" in e for e in errors), errors)

    def test_invalid_curl_and_stand_proud_are_rejected(self) -> None:
        profile = editable_profile()
        profile["groups"][0]["curl"] = {"amplitude": -1, "frequency": 1, "twistDegrees": 120}
        profile["standProud"] = {"clearance": 0.02, "maxPush": 0.01}
        errors, _ = [], []
        validate_hair_profile(profile, errors, _)
        self.assertTrue(any("curl.amplitude" in e for e in errors), errors)
        self.assertTrue(any("twistDegrees" in e for e in errors), errors)
        self.assertTrue(any("maxPush must be at least clearance" in e for e in errors), errors)

    def test_report_counts_groups_and_compilation(self) -> None:
        report = hair_profile_report(compiled()["hairProfile"])
        self.assertEqual(report["groupCount"], 5)
        self.assertEqual(report["massCount"], 0)
        self.assertTrue(report["compiled"])


class Compiler(unittest.TestCase):
    def test_compiles_a_shell_plus_one_named_mass_per_group(self) -> None:
        spec = compiled()
        ids = spec["hairProfile"]["compiler"]["componentIds"]
        self.assertEqual(len(ids), 6)
        self.assertEqual(ids[0], "hair-shell")
        self.assertEqual(ids[1:], [f"hair-{g['id']}" for g in editable_profile()["groups"]])
        for cid in ids:
            component = next(c for c in spec["componentTree"] if c["id"] == cid)
            self.assertEqual(component["role"], "hair")
            self.assertEqual(component["parent"], "head")

    def test_every_compiled_root_is_bound_to_scalp_uv(self) -> None:
        spec = compiled()
        field = scaled_scalp_field(spec["componentTree"][0])
        for group in editable_profile()["groups"]:
            component = next(c for c in spec["componentTree"] if c["id"] == f"hair-{group['id']}")
            self.assertEqual(component["hairRoot"], group["root"])
            self.assertLess(field.distance(*field.sample(group["root"]["u"], group["root"]["v"])), 1e-6)

    def test_build_time_gate_passes_on_the_final_vertices(self) -> None:
        spec = compiled()
        gate = spec["hairBuildGate"]
        self.assertEqual(gate["verdict"], "pass", gate["hardFailures"])
        self.assertEqual(gate["unresolvedStandProud"], 0)
        self.assertEqual(gate["exposedFraction"], 0.0)
        self.assertEqual(spec["hairProfile"]["compiler"]["gateVerdict"], "pass")
        self.assertFalse(gate["calibrated"])
        self.assertTrue(gate["softWarnings"])

    def test_compiled_vertices_stand_proud_of_the_skull(self) -> None:
        spec = compiled()
        field = scaled_scalp_field(spec["componentTree"][0])
        for cid in spec["hairProfile"]["compiler"]["componentIds"]:
            component = next(c for c in spec["componentTree"] if c["id"] == cid)
            clearance = component["standProud"]["clearance"]
            for point in component_vertices(component):
                self.assertGreaterEqual(field.distance(*point), clearance - 0.0015, cid)

    def test_recompilation_replaces_hair_components_idempotently(self) -> None:
        once = compiled()
        twice = compile_hair_profile(once, profile=once["hairProfile"])
        self.assertEqual(once["componentTree"], twice["componentTree"])
        self.assertEqual(once["hairBuildGate"]["verdict"], twice["hairBuildGate"]["verdict"])

    def test_legacy_masses_compile_to_groups(self) -> None:
        profile = {
            "scalpComponentId": "head",
            "representationTier": "masses",
            "masses": [{"id": "crown", "region": "crown", "root": {"u": 0.5, "v": 0.85},
                        "length": 0.4, "width": 0.25, "thickness": 0.2}],
        }
        spec = compile_hair_profile(head_spec(), profile=profile)
        self.assertEqual(spec["hairBuildGate"]["verdict"], "pass", spec["hairBuildGate"]["hardFailures"])
        self.assertIn("hair-crown", spec["hairProfile"]["compiler"]["componentIds"])

    def test_shell_tier_emits_only_the_scalp_shell(self) -> None:
        profile = editable_profile()
        profile["representationTier"] = "shell"
        del profile["groups"]
        spec = compile_hair_profile(head_spec(), profile=profile)
        self.assertEqual(spec["hairProfile"]["compiler"]["componentIds"], ["hair-shell"])
        self.assertEqual(spec["hairBuildGate"]["verdict"], "pass")

    def test_locks_tier_fans_distinct_deterministic_strands(self) -> None:
        profile = editable_profile()
        profile["representationTier"] = "locks"
        profile["groups"] = [dict(profile["groups"][0], strandCount=3)]
        spec = compile_hair_profile(head_spec(), profile=profile)
        ids = spec["hairProfile"]["compiler"]["componentIds"]
        self.assertEqual(ids, ["hair-shell", "hair-crown-1", "hair-crown-2", "hair-crown-3"])
        stations = [c["geometryDescriptor"]["taperedSweep"]["stations"][-1]["position"]
                    for c in spec["componentTree"] if c["id"] in ids[1:]]
        self.assertEqual(len({tuple(s) for s in stations}), 3)
        self.assertEqual(spec, compile_hair_profile(head_spec(), profile=profile))

    def test_editing_one_group_changes_only_that_group(self) -> None:
        profile = editable_profile()
        baseline = compile_hair_profile(head_spec(), profile=profile)
        edited = editable_profile()
        edited["groups"][1]["length"] = 0.6
        changed = compile_hair_profile(head_spec(), profile=edited)
        before = {c["id"]: c for c in baseline["componentTree"]}
        after = {c["id"]: c for c in changed["componentTree"]}
        self.assertEqual(before["hair-crown"], after["hair-crown"])
        self.assertNotEqual(before["hair-fringe"], after["hair-fringe"])

    def test_group_curl_and_flow_change_the_emitted_stations(self) -> None:
        profile = editable_profile()
        baseline = compile_hair_profile(head_spec(), profile=profile)
        edited = editable_profile()
        edited["groups"][0]["curl"] = {"amplitude": 0.08, "frequency": 2.0, "twistDegrees": 20}
        edited["groups"][0]["uncalibrated"] = True
        edited["groups"][0]["flow"] = {"gravity": 0.95, "sweep": -0.4}
        changed = compile_hair_profile(head_spec(), profile=edited)
        a = next(c for c in baseline["componentTree"] if c["id"] == "hair-crown")
        b = next(c for c in changed["componentTree"] if c["id"] == "hair-crown")
        self.assertNotEqual(a["geometryDescriptor"]["taperedSweep"]["stations"],
                            b["geometryDescriptor"]["taperedSweep"]["stations"])

    def test_group_color_adds_a_material(self) -> None:
        profile = editable_profile()
        profile["groups"][0]["color"] = "#8c552b"
        spec = compile_hair_profile(head_spec(), profile=profile)
        self.assertTrue(any(m["id"] == "hair-crown" and m["baseColor"] == "#8c552b"
                            for m in spec["materials"]))
        crown = next(c for c in spec["componentTree"] if c["id"] == "hair-crown")
        self.assertEqual(crown["material"], "hair-crown")

    def test_invalid_profile_raises_with_the_reason(self) -> None:
        profile = editable_profile()
        profile["groups"][0]["root"] = {"position": [0, 0, 0]}
        with self.assertRaises(HairCompileError) as ctx:
            compile_hair_profile(head_spec(), profile=profile)
        self.assertIn("must be scalp (u, v)", str(ctx.exception))

    def test_missing_scalp_component_is_a_hard_error(self) -> None:
        profile = editable_profile()
        profile["scalpComponentId"] = "ghost"
        with self.assertRaises(HairCompileError) as ctx:
            compile_hair_profile(head_spec(), profile=profile)
        self.assertIn("missing from componentTree", str(ctx.exception))

    def test_gate_fails_on_an_absolute_root_injected_after_compilation(self) -> None:
        spec = compiled()
        crown = next(c for c in spec["componentTree"] if c["id"] == "hair-crown")
        crown["hairRoot"] = {"position": [0.1, 0.2, 0.3]}
        gate = hair_geometry_gate(spec)
        self.assertEqual(gate["verdict"], "fail")
        self.assertTrue(any("absolute root" in f for f in gate["hardFailures"]), gate["hardFailures"])

    def test_validator_requires_a_passing_gate_for_compiled_profiles(self) -> None:
        spec = compiled()
        errors, _ = validate_spec(spec)
        self.assertEqual(errors, [])
        broken = json.loads(json.dumps(spec))
        broken["hairBuildGate"]["verdict"] = "fail"
        errors, _ = [], []
        validate_compiled_hair_gate(broken, errors, [])
        self.assertTrue(any("hairBuildGate verdict must be pass" in e for e in errors), errors)
        broken["componentTree"] = [c for c in broken["componentTree"] if c["id"] != "hair-crown"]
        errors, _ = [], []
        validate_compiled_hair_gate(broken, errors, [])
        self.assertTrue(any("missing component" in e for e in errors), errors)

    def test_orchestrate_passes_demands_the_build_time_gate(self) -> None:
        spec = compiled()
        evidence = next_required_evidence(spec, "blockout")
        self.assertTrue(any("hair_geometry_gate.py" in item for item in evidence), evidence)

    def test_factory_emission_stays_aligned_with_the_python_march(self) -> None:
        from generate_threejs_factory import generate  # noqa: PLC0415

        source = generate(compiled(), "blockout")
        self.assertIn("function ringStackZCentre(", source)
        self.assertIn("const dz = p.z - ringStackZCentre(stack, p.y);", source)
        self.assertIn("applyStandProud(", source)
        self.assertIn("buildTaperedSweepGeometry(", source)

    def test_march_stations_proud_preserves_a_clear_station(self) -> None:
        spec = compiled()
        shell = next(c for c in spec["componentTree"] if c["id"] == "hair-shell")
        stations = shell["geometryDescriptor"]["taperedSweep"]["stations"]
        field = scaled_scalp_field(spec["componentTree"][0])
        marched = march_stations_proud(stations, field, 0.012, 0.04, 24)
        self.assertEqual(marched, stations)

    def test_shell_tier_compiles_groups_without_a_stale_warning(self) -> None:
        profile = editable_profile()
        del profile["representationTier"]
        errors, warnings = [], []
        validate_hair_profile(profile, errors, warnings)
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])
        spec = compile_hair_profile(head_spec(), profile=profile)
        self.assertEqual(spec["hairProfile"]["compiler"]["componentIds"][1:],
                         [f"hair-{g['id']}" for g in profile["groups"]])

    def test_explicit_roots_array_emits_unique_masses_per_root(self) -> None:
        profile = editable_profile()
        profile["representationTier"] = "locks"
        profile["groups"] = [{"id": "crown", "region": "crown",
                              "roots": [{"u": 0.45, "v": 0.85},
                                        {"u": 0.50, "v": 0.85},
                                        {"u": 0.55, "v": 0.85}],
                              "length": 0.4, "width": 0.25, "thickness": 0.2}]
        spec = compile_hair_profile(head_spec(), profile=profile)
        ids = spec["hairProfile"]["compiler"]["componentIds"]
        self.assertEqual(ids, ["hair-shell", "hair-crown-1", "hair-crown-2", "hair-crown-3"])
        self.assertEqual(spec["hairBuildGate"]["verdict"], "pass",
                         spec["hairBuildGate"]["hardFailures"])
        self.assertEqual(len(spec["hairBuildGate"]["perComponent"]), 4)
        errors, _ = validate_spec(spec)
        self.assertEqual(errors, [])

    def test_strand_count_fans_a_single_root_in_masses_tier(self) -> None:
        profile = editable_profile()
        profile["representationTier"] = "masses"
        profile["groups"] = [{"id": "crown", "region": "crown",
                              "root": {"u": 0.5, "v": 0.85}, "strandCount": 3,
                              "length": 0.4, "width": 0.25, "thickness": 0.2}]
        spec = compile_hair_profile(head_spec(), profile=profile)
        self.assertEqual(spec["hairProfile"]["compiler"]["componentIds"],
                         ["hair-shell", "hair-crown-1", "hair-crown-2", "hair-crown-3"])
        self.assertEqual(spec["hairBuildGate"]["verdict"], "pass",
                         spec["hairBuildGate"]["hardFailures"])
        errors, _ = validate_spec(spec)
        self.assertEqual(errors, [])

    def test_unsupported_group_primitive_is_rejected(self) -> None:
        profile = editable_profile()
        profile["groups"][0]["primitive"] = "lathe"
        with self.assertRaises(HairCompileError) as ctx:
            compile_hair_profile(head_spec(), profile=profile)
        self.assertIn("'tapered-sweep'", str(ctx.exception))

    def test_scalp_without_a_describable_surface_fails_loudly(self) -> None:
        spec = head_spec()
        spec["componentTree"][0]["primitive"] = "parametric-humanoid"
        spec["componentTree"][0]["geometryDescriptor"] = {"humanoidTemplate": {}}
        with self.assertRaises(HairCompileError) as ctx:
            compile_hair_profile(spec, profile=editable_profile())
        self.assertIn("cannot describe a hair surface", str(ctx.exception))


class Cli(unittest.TestCase):
    def test_cli_compiles_and_writes_gate_report(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            spec_path = directory / "spec.json"
            profile_path = directory / "profile.json"
            out_path = directory / "compiled.json"
            gate_path = directory / "gate.json"
            spec_path.write_text(json.dumps(head_spec()), encoding="utf-8")
            profile_path.write_text(json.dumps(editable_profile()), encoding="utf-8")
            proc = subprocess.run(
                [sys.executable, str(FORGE / "stage2_spec" / "compile_hair_profile.py"),
                 str(spec_path), "--profile", str(profile_path), "--out", str(out_path),
                 "--gate-report", str(gate_path)],
                capture_output=True, text=True, cwd=ROOT,
            )
            self.assertEqual(proc.returncode, 0, proc.stderr)
            report = json.loads(gate_path.read_text(encoding="utf-8"))
            self.assertEqual(report["verdict"], "pass")
            payload = json.loads(out_path.read_text(encoding="utf-8"))
            self.assertTrue(payload["hairProfile"]["compiler"]["compiled"])

    def test_cli_refuses_a_failed_geometry_gate(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            profile = editable_profile()
            profile["groups"] = [{"id": "crown", "region": "crown", "root": {"u": 0.5, "v": 0.85},
                                  "length": 0.45, "width": 2.0, "thickness": 2.0,
                                  "standProud": {"clearance": 0.012, "maxPush": 0.012}}]
            spec_path = directory / "spec.json"
            profile_path = directory / "profile.json"
            out_path = directory / "compiled.json"
            spec_path.write_text(json.dumps(head_spec()), encoding="utf-8")
            profile_path.write_text(json.dumps(profile), encoding="utf-8")
            proc = subprocess.run(
                [sys.executable, str(FORGE / "stage2_spec" / "compile_hair_profile.py"),
                 str(spec_path), "--profile", str(profile_path), "--out", str(out_path)],
                capture_output=True, text=True, cwd=ROOT,
            )
            self.assertEqual(proc.returncode, 1)
            self.assertIn("hair geometry gate FAILED", proc.stderr)
            self.assertFalse(out_path.exists())

    def test_new_sculpt_spec_compiles_an_inline_hair_profile(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            profile_path = directory / "profile.json"
            out_path = directory / "out.json"
            profile_path.write_text(json.dumps(editable_profile()), encoding="utf-8")
            proc = subprocess.run(
                [sys.executable, str(FORGE / "stage2_spec" / "new_sculpt_spec.py"),
                 "HairHead", "--character", "--hair-profile", str(profile_path),
                 "--out", str(out_path)],
                capture_output=True, text=True, cwd=ROOT,
            )
            self.assertEqual(proc.returncode, 0, proc.stderr)
            payload = json.loads(out_path.read_text(encoding="utf-8"))
            self.assertTrue(payload["hairProfile"]["compiler"]["compiled"])
            self.assertEqual(payload["hairBuildGate"]["verdict"], "pass")


if __name__ == "__main__":
    unittest.main(verbosity=2)
