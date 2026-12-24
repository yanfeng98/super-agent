"""Outfit profile compiler and pipeline integration tests.

The compiler and the gate must measure the same emitted vertices, and a failed build-time chain
must be refused by validate_sculpt_spec and the CLI instead of reaching the factory silently.
"""
from __future__ import annotations

import copy
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FORGE = ROOT
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "stage2_spec"))
sys.path.insert(0, str(ROOT / "stage3_build"))

from _shared.body_surface import body_surface_from_spec  # noqa: E402
from outfit_check_chain import tapered_sweep_mesh  # noqa: E402
from outfit_profile import default_outfit_profile  # noqa: E402
from stage2_spec import parametric_humanoid  # noqa: E402
from stage2_spec.compile_outfit_profile import (  # noqa: E402
    OutfitCompileError,
    compile_outfit_profile,
    main as compile_main,
)


def _base_spec() -> dict:
    from new_sculpt_spec import (
        CHARACTER_BASE_MATERIALS,
        make_parametric_character_component_tree,
        make_spec,
    )

    spec = make_spec("Outfit", None)
    spec["componentTree"] = make_parametric_character_component_tree(
        parametric_humanoid.generate_template(None)
    )
    spec["materials"] = copy.deepcopy(CHARACTER_BASE_MATERIALS)
    return spec


def _two_panel_profile() -> dict:
    return {
        "schemaVersion": 1,
        "bodyComponentId": "humanoid-body",
        "solver": "none",
        "panels": [
            {
                "id": "bodice", "kind": "bodice", "movement": "cross-joint-fitted",
                "layer": 0, "material": "shirt", "baseCoverage": True,
                "band": {"region": "torso", "start": 0.05, "end": 0.95, "rows": 6,
                         "ease": 0.024, "radialSegments": 12},
            },
            {
                "id": "sleeve-l", "kind": "sleeve", "movement": "cross-joint-fitted",
                "layer": 0, "material": "shirt",
                "band": {"region": "arm-l", "start": 0.18, "end": 0.48, "rows": 5,
                         "ease": 0.014, "radialSegments": 12},
            },
        ],
        "seams": [{
            "id": "shoulder-l", "panelA": "bodice", "panelB": "sleeve-l",
            "edgeA": {"station": 5}, "edgeB": {"station": 0},
            "maxGap": 0.20, "maxLengthRatio": 10.0,
        }],
        "poseSamples": [{
            "id": "arm-lower",
            "rotations": [{"bone": "upper-arm-l", "axis": "z", "degrees": -10.0}],
        }],
    }


class CompileOutfitProfileTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.spec = _base_spec()
        cls.default_compiled = compile_outfit_profile(
            cls.spec, profile=default_outfit_profile()
        )
        cls.two_compiled = compile_outfit_profile(cls.spec, profile=_two_panel_profile())

    def test_default_profile_compiles_with_passing_gate(self) -> None:
        gate = self.default_compiled["outfitBuildGate"]
        self.assertEqual(gate["verdict"], "pass")
        self.assertEqual(gate["hardFailures"], [])
        self.assertEqual(
            [c["id"] for c in self.default_compiled["componentTree"]],
            ["root", "humanoid-body", "outfit-bodice"],
        )
        self.assertTrue(self.default_compiled["doubleSided"])

    def test_emitted_panel_is_open_and_double_sided(self) -> None:
        panel = next(c for c in self.default_compiled["componentTree"] if c["id"] == "outfit-bodice")
        self.assertEqual(panel["primitive"], "tapered-sweep")
        self.assertFalse(panel["geometryDescriptor"]["taperedSweep"]["capEnds"])
        self.assertEqual(panel["side"], "DoubleSide")
        self.assertTrue(any(not b["closed"] for b in panel["garment"]["boundaries"]))
        self.assertEqual(panel["outfitPanel"], "bodice")
        self.assertTrue(panel["outfitBaseCoverage"])

    def test_compiled_vertices_clear_the_body(self) -> None:
        body = body_surface_from_spec(self.default_compiled, "humanoid-body")
        for report in self.default_compiled["outfitBuildGate"]["checks"]["gap"]["panels"]:
            self.assertEqual(report["sunkVertices"], 0)
            self.assertEqual(report["floatingVertices"], 0)
            self.assertGreaterEqual(report["minGap"], DEFAULT_MIN_GAP)
        self.assertGreater(len(body.vertices), 1000)

    def test_two_panel_seam_and_pose_checks_pass(self) -> None:
        gate = self.two_compiled["outfitBuildGate"]
        self.assertEqual(gate["verdict"], "pass", gate["hardFailures"])
        self.assertEqual(len(gate["checks"]["seam"]["seams"]), 1)
        self.assertTrue(gate["checks"]["seam"]["seams"][0]["ok"])
        self.assertEqual(len(gate["checks"]["pose"]["samples"]), 1)
        for report in gate["checks"]["gap"]["panels"]:
            self.assertEqual(report["sunkVertices"], 0)

    def test_recompilation_is_idempotent(self) -> None:
        once = compile_outfit_profile(self.spec, profile=default_outfit_profile())
        twice = compile_outfit_profile(once)
        ids = [c["id"] for c in twice["componentTree"]]
        self.assertEqual(ids, ["root", "humanoid-body", "outfit-bodice"])
        self.assertEqual(twice["outfitBuildGate"]["verdict"], "pass")

    def test_explicit_stations_compile(self) -> None:
        profile = default_outfit_profile()
        del profile["panels"][0]["band"]
        profile["panels"][0]["radialSegments"] = 12
        profile["panels"][0]["stations"] = [
            {"position": [0.0, 0.92, 0.0], "rx": 0.15, "rz": 0.20},
            {"position": [0.0, 1.18, 0.0], "rx": 0.14, "rz": 0.19},
            {"position": [0.0, 1.44, 0.0], "rx": 0.16, "rz": 0.23},
        ]
        profile["poseSamples"] = []
        profile["clearance"] = dict(profile["clearance"], maxGap=0.08, maxPush=0.1)
        compiled = compile_outfit_profile(self.spec, profile=profile)
        self.assertEqual(compiled["outfitBuildGate"]["verdict"], "pass",
                         compiled["outfitBuildGate"]["hardFailures"])
        panel = next(c for c in compiled["componentTree"] if c["id"] == "outfit-bodice")
        self.assertEqual(len(panel["geometryDescriptor"]["taperedSweep"]["stations"]), 3)

    def test_unmeasurable_body_is_refused(self) -> None:
        profile = default_outfit_profile()
        profile["bodyComponentId"] = "missing"
        with self.assertRaises(OutfitCompileError):
            compile_outfit_profile(self.spec, profile=profile)

    def test_invalid_profile_is_refused(self) -> None:
        profile = default_outfit_profile()
        profile["solver"] = "cloth"
        with self.assertRaises(OutfitCompileError):
            compile_outfit_profile(self.spec, profile=profile)

    def test_cli_compiles_and_writes_gate_report(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            spec_path = work / "spec.json"
            prof_path = work / "outfit.json"
            out_path = work / "compiled.json"
            report_path = work / "gate.json"
            spec_path.write_text(json.dumps(self.spec), encoding="utf-8")
            prof_path.write_text(json.dumps(default_outfit_profile()), encoding="utf-8")
            code = compile_main([
                str(spec_path), "--profile", str(prof_path),
                "--out", str(out_path), "--gate-report", str(report_path),
            ])
            self.assertEqual(code, 0)
            payload = json.loads(out_path.read_text(encoding="utf-8"))
            self.assertEqual(payload["outfitBuildGate"]["verdict"], "pass")
            self.assertEqual(json.loads(report_path.read_text(encoding="utf-8"))["verdict"], "pass")

    def test_cli_refuses_failed_gate_without_allow_flag(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            spec_path = work / "spec.json"
            prof_path = work / "outfit.json"
            profile = default_outfit_profile()
            profile["panels"][0]["meshBudget"] = 10
            compiled = compile_outfit_profile(self.spec, profile=profile)
            self.assertEqual(compiled["outfitBuildGate"]["verdict"], "fail")
            spec_path.write_text(json.dumps(self.spec), encoding="utf-8")
            prof_path.write_text(json.dumps(profile), encoding="utf-8")
            code = compile_main([str(spec_path), "--profile", str(prof_path), "--out", str(work / "x.json")])
            self.assertEqual(code, 1)
            self.assertFalse((work / "x.json").exists())
            code_allow = compile_main([
                str(spec_path), "--profile", str(prof_path), "--out", str(work / "x.json"),
                "--allow-failed-gate",
            ])
            self.assertEqual(code_allow, 0)
            self.assertTrue((work / "x.json").exists())

    def test_inline_new_sculpt_spec_and_validator(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            prof_path = work / "outfit.json"
            spec_path = work / "spec.json"
            prof_path.write_text(json.dumps(default_outfit_profile()), encoding="utf-8")
            args = [
                sys.executable, str(FORGE / "stage2_spec/new_sculpt_spec.py"), "Outfit",
                "--character", "--parametric-template", "--outfit-profile", str(prof_path),
                "--out", str(spec_path),
            ]
            created = subprocess.run(args, capture_output=True, text=True)
            self.assertEqual(created.returncode, 0, created.stderr)
            payload = json.loads(spec_path.read_text(encoding="utf-8"))
            self.assertEqual(payload["outfitBuildGate"]["verdict"], "pass")
            validated = subprocess.run(
                [sys.executable, str(FORGE / "stage2_spec/validate_sculpt_spec.py"),
                 str(spec_path), "--json"],
                capture_output=True, text=True,
            )
            self.assertEqual(validated.returncode, 0, validated.stdout)
            self.assertEqual(json.loads(validated.stdout)["errors"], [])

    def test_validator_refuses_missing_or_failed_outfit_gate(self) -> None:
        from stage2_spec.validate_sculpt_spec import validate_spec

        compiled = copy.deepcopy(self.default_compiled)
        errors, _ = validate_spec(compiled)
        self.assertEqual(errors, [])
        del compiled["outfitBuildGate"]
        errors, _ = validate_spec(compiled)
        self.assertTrue(any("outfitBuildGate is required" in e for e in errors))
        compiled["outfitBuildGate"] = copy.deepcopy(self.default_compiled["outfitBuildGate"])
        compiled["outfitBuildGate"]["checks"]["pose"]["ok"] = False
        errors, _ = validate_spec(compiled)
        self.assertTrue(any("checks.pose" in e for e in errors))

    def test_orchestrate_passes_require_compiled_outfit_gate(self) -> None:
        from stage3_build.orchestrate_passes import next_required_evidence, spec_has_outfit

        self.assertTrue(spec_has_outfit(self.default_compiled))
        self.assertFalse(spec_has_outfit(self.spec))
        evidence = next_required_evidence(self.default_compiled, "material-pass")
        self.assertTrue(any("outfit check chain" in e for e in evidence))
        self.assertFalse(any("outfit check chain" in e for e in next_required_evidence(self.spec, "material-pass")))

    def test_factory_emits_compiled_panel(self) -> None:
        from stage3_build import generate_threejs_factory as gen

        source = gen.generate(self.two_compiled, "material-pass")
        self.assertIn("buildTaperedSweepGeometry(", source)
        self.assertIn("DoubleSide", source)
        self.assertIn("outfitPanel", source)

    def test_compiled_panel_carries_authored_skin_binding_and_factory_emits_it(self) -> None:
        from stage3_build import generate_threejs_factory as gen

        panel = next(c for c in self.default_compiled["componentTree"] if c["id"] == "outfit-bodice")
        binding = panel["geometryDescriptor"]["skinBinding"]
        vertex_count = len(tapered_sweep_mesh(panel)["vertices"])
        self.assertEqual(len(binding["skinIndices"]), 4 * vertex_count)
        self.assertEqual(len(binding["skinWeights"]), 4 * vertex_count)
        self.assertTrue(all(abs(sum(binding["skinWeights"][i:i + 4]) - 1.0) < 1e-5
                            for i in range(0, len(binding["skinWeights"]), 4)))
        with tempfile.TemporaryDirectory() as tmp:
            prof_path = Path(tmp) / "outfit.json"
            spec_path = Path(tmp) / "spec.json"
            prof_path.write_text(json.dumps(default_outfit_profile()), encoding="utf-8")
            args = [sys.executable, str(FORGE / "stage2_spec/new_sculpt_spec.py"), "Outfit",
                    "--character", "--parametric-template", "--outfit-profile", str(prof_path),
                    "--out", str(spec_path)]
            self.assertEqual(subprocess.run(args, capture_output=True, text=True).returncode, 0)
            spec = json.loads(spec_path.read_text(encoding="utf-8"))
        source = gen.generate(spec, "material-pass")
        self.assertEqual(source.count("new THREE.SkinnedMesh("), 2)
        self.assertIn("Geometry.setAttribute('skinIndex'", source)
        self.assertIn("Geometry.setAttribute('skinWeight'", source)
        self.assertIn('for (const componentId of ["humanoid-body", "outfit-bodice"])', source)

    def test_rigid_only_profile_is_double_sided_with_open_boundaries(self) -> None:
        profile = default_outfit_profile()
        profile["panels"][0]["movement"] = "rigid-prop"
        profile["panels"][0]["kind"] = "rigid-prop"
        del profile["panels"][0]["baseCoverage"]
        profile["poseSamples"] = []
        compiled = compile_outfit_profile(self.spec, profile=profile)
        self.assertEqual(compiled["outfitBuildGate"]["verdict"], "pass")
        self.assertTrue(compiled["doubleSided"])
        panel = next(c for c in compiled["componentTree"] if c["id"] == "outfit-bodice")
        self.assertEqual(panel["side"], "DoubleSide")
        self.assertTrue(any(not b["closed"] for b in panel["garment"]["boundaries"]))
        binding = panel["geometryDescriptor"]["skinBinding"]
        self.assertEqual(len(set(tuple(binding["skinIndices"][i:i + 4]) for i in range(0, len(binding["skinIndices"]), 4))), 1)


DEFAULT_MIN_GAP = 0.004


if __name__ == "__main__":
    unittest.main()
