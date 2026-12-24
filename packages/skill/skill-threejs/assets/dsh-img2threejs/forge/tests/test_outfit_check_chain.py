"""Five-stage outfit check chain tests: pattern, seam, gap, penetration, pose.

Each negative case changes a specific measured quantity on the compiled geometry and must be
caught by the corresponding check, not by an unrelated error.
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
sys.path.insert(0, str(ROOT / "stage4_review"))

from outfit_check_chain import main as gate_main, outfit_check_chain  # noqa: E402
from stage2_spec import parametric_humanoid  # noqa: E402
from stage2_spec.compile_outfit_profile import compile_outfit_profile  # noqa: E402


def _profile() -> dict:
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


def _spec() -> dict:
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


def _scale_panel(spec: dict, panel_id: str, factor: float) -> None:
    cid = f"outfit-{panel_id}"
    for component in spec["componentTree"]:
        if component["id"] == cid:
            for station in component["geometryDescriptor"]["taperedSweep"]["stations"]:
                station["rx"] = round(station["rx"] * factor, 6)
                station["rz"] = round(station["rz"] * factor, 6)
            return
    raise KeyError(cid)


class OutfitCheckChainTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.compiled = compile_outfit_profile(_spec(), profile=_profile())

    def _mutate(self, fn) -> dict:
        spec = copy.deepcopy(self.compiled)
        fn(spec)
        return spec

    def test_passing_spec_has_all_five_checks_ok(self) -> None:
        gate = self.compiled["outfitBuildGate"]
        self.assertEqual(gate["verdict"], "pass")
        for name in ("pattern", "seam", "gap", "penetration", "pose"):
            self.assertTrue(gate["checks"][name]["ok"], name)
        self.assertEqual(gate["checks"]["penetration"]["selfIntersections"], 0)
        self.assertEqual(gate["checks"]["penetration"]["layerViolations"], 0)
        self.assertTrue(any("cloth dynamics" in u for u in gate["unmeasured"]))

    def test_pattern_missing_compiled_component(self) -> None:
        spec = self._mutate(
            lambda s: s.__setitem__(
                "componentTree",
                [c for c in s["componentTree"] if c["id"] != "outfit-bodice"],
            )
        )
        gate = outfit_check_chain(spec)
        self.assertEqual(gate["verdict"], "fail")
        self.assertTrue(any("pattern:" in f for f in gate["hardFailures"]))

    def test_pattern_triangle_budget(self) -> None:
        def mutate(s):
            s["outfitProfile"]["panels"][0]["meshBudget"] = 10
        gate = outfit_check_chain(self._mutate(mutate))
        self.assertEqual(gate["verdict"], "fail")
        self.assertTrue(any("pattern: panel 'bodice'" in f and "budget" in f for f in gate["hardFailures"]))

    def test_pattern_compiler_flag_missing(self) -> None:
        gate = outfit_check_chain(self._mutate(lambda s: s["outfitProfile"]["compiler"].update(compiled=False)))
        self.assertTrue(any("compiler.compiled" in f for f in gate["hardFailures"]))

    def test_seam_length_ratio_too_tight(self) -> None:
        def mutate(s):
            s["outfitProfile"]["seams"][0]["maxLengthRatio"] = 1.01
        gate = outfit_check_chain(self._mutate(mutate))
        self.assertEqual(gate["verdict"], "fail")
        self.assertTrue(any("seam 'shoulder-l': sew length ratio" in f for f in gate["hardFailures"]))

    def test_seam_gap_too_small_is_broken_seam(self) -> None:
        def mutate(s):
            s["outfitProfile"]["seams"][0]["maxGap"] = 0.01
        gate = outfit_check_chain(self._mutate(mutate))
        self.assertTrue(any("broken seam" in f for f in gate["hardFailures"]))

    def test_seam_isolated_panel_is_detected(self) -> None:
        def mutate(s):
            s["outfitProfile"]["seams"] = []
        gate = outfit_check_chain(self._mutate(mutate))
        self.assertTrue(any("isolated" in f and "seam:" in f for f in gate["hardFailures"]))

    def test_gap_sunk_vertices_are_detected(self) -> None:
        def mutate(s):
            _scale_panel(s, "bodice", 0.65)
        gate = outfit_check_chain(self._mutate(mutate))
        self.assertEqual(gate["verdict"], "fail")
        self.assertTrue(any("gap: panel 'bodice'" in f and "inside the body" in f for f in gate["hardFailures"]))

    def test_gap_floating_vertices_are_detected(self) -> None:
        def mutate(s):
            _scale_panel(s, "bodice", 1.9)
        gate = outfit_check_chain(self._mutate(mutate))
        self.assertTrue(any("gap: panel 'bodice'" in f and "floating" in f for f in gate["hardFailures"]))

    def test_penetration_layer_violation(self) -> None:
        def mutate(s):
            overlay = copy.deepcopy(next(c for c in s["componentTree"] if c["id"] == "outfit-bodice"))
            overlay["id"] = "outfit-overlay"
            overlay["outfitPanel"] = "overlay"
            overlay["outfitLayer"] = 1
            for station in overlay["geometryDescriptor"]["taperedSweep"]["stations"]:
                station["rx"] = round(station["rx"] * 0.5, 6)
                station["rz"] = round(station["rz"] * 0.5, 6)
            s["componentTree"].append(overlay)
            s["outfitProfile"]["panels"].append({
                "id": "overlay", "kind": "bodice", "movement": "cross-joint-fitted",
                "layer": 1, "material": "shirt", "standalone": True,
                "outfitComponentId": "outfit-overlay",
            })
        gate = outfit_check_chain(self._mutate(mutate))
        self.assertGreater(gate["checks"]["penetration"]["layerViolations"], 0)
        self.assertTrue(any("layer 1" in f and "layer 0" in f for f in gate["hardFailures"]))

    def test_pose_penetration_is_detected(self) -> None:
        def mutate(s):
            s["outfitProfile"]["poseSamples"][0]["rotations"][0]["degrees"] = -75.0
        gate = outfit_check_chain(self._mutate(mutate))
        self.assertEqual(gate["verdict"], "fail")
        self.assertTrue(any("pose 'arm-lower'" in f and "penetrates" in f for f in gate["hardFailures"]))

    def test_rigid_prop_is_exempt_from_floating_but_not_penetration(self) -> None:
        def make_rigid(s):
            s["outfitProfile"]["panels"][1]["movement"] = "rigid-prop"
            s["outfitProfile"]["panels"][0]["standalone"] = True
            s["outfitProfile"]["panels"][1]["standalone"] = True
            s["outfitProfile"]["seams"] = []
            s["outfitProfile"]["poseSamples"] = []
            _scale_panel(s, "sleeve-l", 1.6)
        self.assertEqual(outfit_check_chain(self._mutate(make_rigid))["verdict"], "pass")

        def sink_rigid(s):
            make_rigid(s)
            _scale_panel(s, "sleeve-l", 0.25)
        gate = outfit_check_chain(self._mutate(sink_rigid))
        self.assertTrue(any("gap: panel 'sleeve-l'" in f and "inside the body" in f for f in gate["hardFailures"]))

    def test_pose_unknown_bone_is_reported(self) -> None:
        def mutate(s):
            s["outfitProfile"]["poseSamples"][0]["rotations"][0]["bone"] = "wing-l"
        gate = outfit_check_chain(self._mutate(mutate))
        self.assertTrue(any("unknown bone" in f for f in gate["hardFailures"]))

    def test_cli_pass_fail_and_error_exit_codes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            good = work / "good.json"
            bad = work / "bad.json"
            report = work / "gate.json"
            good.write_text(json.dumps(self.compiled), encoding="utf-8")
            failed = self._mutate(lambda s: s["outfitProfile"]["seams"][0].update(maxGap=0.001))
            bad.write_text(json.dumps(failed), encoding="utf-8")
            self.assertEqual(gate_main([str(good), "--gate-report", str(report)]), 0)
            self.assertEqual(json.loads(report.read_text(encoding="utf-8"))["verdict"], "pass")
            self.assertEqual(gate_main([str(bad)]), 1)
            self.assertEqual(gate_main([str(work / "absent.json")]), 2)

    def test_cli_via_subprocess_reports_json(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            spec_path = Path(tmp) / "spec.json"
            spec_path.write_text(json.dumps(self.compiled), encoding="utf-8")
            proc = subprocess.run(
                [sys.executable, str(FORGE / "stage4_review/outfit_check_chain.py"), str(spec_path)],
                capture_output=True, text=True,
            )
            self.assertEqual(proc.returncode, 0, proc.stderr)
            self.assertEqual(json.loads(proc.stdout)["verdict"], "pass")

    def test_malformed_seam_edge_is_a_structured_failure(self) -> None:
        def mutate(s):
            s["outfitProfile"]["seams"][0]["edgeA"] = None
        gate = outfit_check_chain(self._mutate(mutate))
        self.assertEqual(gate["verdict"], "fail")
        self.assertTrue(any("edge station out of range" in f for f in gate["hardFailures"]))

    def test_non_none_solver_and_bad_clearance_are_refused(self) -> None:
        from body_surface import BodySurfaceError
        from outfit_check_chain import DEFAULT_CLEARANCE

        spec = self._mutate(lambda s: s["outfitProfile"].update(solver="cloth"))
        with self.assertRaises(BodySurfaceError) as caught:
            outfit_check_chain(spec)
        self.assertIn("pure-code phase", str(caught.exception))
        bad = self._mutate(lambda s: s["outfitProfile"].update(clearance=dict(DEFAULT_CLEARANCE, minGap="wide")))
        with self.assertRaises(BodySurfaceError) as caught:
            outfit_check_chain(bad)
        self.assertIn("minGap", str(caught.exception))
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "solver.json"
            path.write_text(json.dumps(spec), encoding="utf-8")
            self.assertEqual(gate_main([str(path)]), 2)

    def test_capped_tapered_sweep_cap_triangles_are_outward_wound(self) -> None:
        from outfit_check_chain import tapered_sweep_mesh

        mesh = tapered_sweep_mesh({"geometryDescriptor": {"taperedSweep": {
            "stations": [{"position": [0, 0, 0], "rx": 0.2, "rz": 0.2},
                         {"position": [0, 1, 0], "rx": 0.2, "rz": 0.2}],
            "radialSegments": 8, "capEnds": True,
        }}})
        volume = sum(
            (mesh["vertices"][a][0] * (mesh["vertices"][b][1] * mesh["vertices"][c][2] - mesh["vertices"][b][2] * mesh["vertices"][c][1])
             + mesh["vertices"][a][1] * (mesh["vertices"][b][2] * mesh["vertices"][c][0] - mesh["vertices"][b][0] * mesh["vertices"][c][2])
             + mesh["vertices"][a][2] * (mesh["vertices"][b][0] * mesh["vertices"][c][1] - mesh["vertices"][b][1] * mesh["vertices"][c][0])) / 6.0
            for a, b, c in mesh["indices"]
        )
        self.assertGreater(volume, 0.0)

    def test_rigid_panel_poses_as_one_bone(self) -> None:
        from _shared.body_surface import body_surface_from_spec
        from outfit_check_chain import DEFAULT_CLEARANCE, _check_gap, _rigid_weights, tapered_sweep_mesh

        spec = self._mutate(lambda s: s["outfitProfile"]["panels"][1].update(movement="rigid-prop"))
        body = body_surface_from_spec(spec, "humanoid-body")
        panel = next(c for c in spec["componentTree"] if c["id"] == "outfit-sleeve-l")
        vertices = tapered_sweep_mesh(panel)["vertices"]
        rotations = [{"bone": "upper-arm-l", "axis": "z", "degrees": -15.0}]
        weights = _rigid_weights(body, vertices)
        self.assertIsNotNone(weights)
        self.assertTrue(all(indices == weights[0][0] for indices, _ in weights))
        posed = body.pose_vertices(vertices, rotations, weights=weights)
        rigid_copy = body.posed_copy(rotations)
        report = _check_gap("sleeve-l", posed, rigid_copy, DEFAULT_CLEARANCE, rigid=True)
        self.assertEqual(report["sunkVertices"], 0)


if __name__ == "__main__":
    unittest.main()
