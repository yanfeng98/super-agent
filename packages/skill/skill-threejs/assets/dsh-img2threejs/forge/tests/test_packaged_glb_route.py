"""The GLB-reference route and its opt-in integration run from the packaged skill.

Two things are proved here. First, the packaged GLB route is end to end: `probe_glb` admits the
reference, a shared `render-profile.v2` drives a six-pass capture, and `compare_region_passes`
scores the same six passes. Second, the integration's user-side numpy/Pillow dependency is a named
refusal, not a skipped stage: the dependency check, the orchestrator and the importing scripts all
exit 2 with the workspace-local setup command.

The integration itself writes into a companion `img2threejs-showcase` checkout and needs a real
multipart GLB; those runs belong to the skill's own prompts, not to this standard-library suite.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
INTEGRATION = ROOT / "integrations" / "glb_character_pipeline"
PROFILE = ROOT / "docs" / "specs" / "render-profile.v2.example.json"

sys.path.insert(0, str(ROOT / "forge"))
sys.path.insert(0, str(ROOT / "forge" / "stage4_review"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from forge.stage1_intake.probe_glb import probe_glb  # noqa: E402
from forge.stage4_review.compare_region_passes import PASS_IDS, compare_capture  # noqa: E402
from forge.stage4_review.render_bridge import (  # noqa: E402
    init_manifest,
    record_capture_pass,
    validate_manifest,
    write_manifest,
)
from test_glb_reference import generated_provenance, write_png, write_triangle_glb  # noqa: E402


class PackagedGlbRoute(unittest.TestCase):
    def test_probe_profile_and_six_channel_comparison_run_end_to_end(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            glb = root / "reference.glb"
            write_triangle_glb(glb)

            provenance = generated_provenance(glb)
            probe = probe_glb(glb, provenance=provenance)
            self.assertEqual(probe["referenceReadiness"], "pass")
            self.assertEqual(probe["provenanceRole"], "measurement-reference")
            self.assertEqual(probe["meshSource"], "generative")

            manifest_path = root / "manifest.json"
            manifest = init_manifest(
                None,
                "http://127.0.0.1:5173/#/character",
                manifest_path,
                (8, 8),
                1.0,
                "captures",
                reference_glb=glb,
                reference_provenance=provenance,
                render_profile=PROFILE,
            )
            write_manifest(manifest_path, manifest)
            self.assertEqual(
                list(manifest["captures"][0]["passes"]),
                ["beauty", "alpha-silhouette", "semantic-id", "depth", "normal", "roughness-material-id"],
            )

            for pass_id in PASS_IDS:
                for reference in (True, False):
                    image = root / ("reference" if reference else "procedural") / f"{pass_id}.png"
                    write_png(image)
                    record_capture_pass(manifest_path, manifest, "hero", pass_id, image, reference=reference)
            write_manifest(manifest_path, manifest)

            validation = validate_manifest(manifest_path)
            self.assertTrue(validation["passed"], validation)
            comparison = compare_capture(manifest_path, "hero")
            self.assertEqual(comparison["passesCompared"], sorted(PASS_IDS))
            self.assertEqual(comparison["comparisonBasis"], "browser-rendered-glb-vs-browser-rendered-procedural")

    def test_the_measure_script_runs_without_writing_into_the_skill_tree(self) -> None:
        before = {
            path.relative_to(ROOT).as_posix(): path.read_bytes()
            for path in sorted(ROOT.rglob("*"))
            if path.is_file()
        }
        with tempfile.TemporaryDirectory() as directory:
            glb = Path(directory) / "reference.glb"
            write_triangle_glb(glb)
            env = {name: value for name, value in os.environ.items() if name != "PYTHONDONTWRITEBYTECODE"}
            proc = subprocess.run(
                [sys.executable, str(INTEGRATION / "python" / "measure_density_convergence.py"), str(glb), "0"],
                capture_output=True, text=True, env=env,
            )
            self.assertEqual(proc.returncode, 0, proc.stderr)
            self.assertIn("density ceiling", proc.stdout)
        after = {
            path.relative_to(ROOT).as_posix(): path.read_bytes()
            for path in sorted(ROOT.rglob("*"))
            if path.is_file()
        }
        self.assertEqual(after, before, "the integration script wrote bytecode into the read-only skill tree")

    def test_the_three_prompt_route_is_packaged_and_names_the_workspace_setup(self) -> None:
        prompts = {
            "build": ROOT / "docs" / "GLB_CHARACTER_PROMPT.md",
            "polish": ROOT / "docs" / "GLB_CHARACTER_POLISH_PROMPT.md",
            "animation": ROOT / "docs" / "GLB_CHARACTER_ANIMATION_PROMPT.md",
        }
        for name, path in prompts.items():
            self.assertTrue(path.is_file(), name)
            body = path.read_text(encoding="utf-8")
            self.assertIn("<BASE>", body, name)
        self.assertIn("setup_env.sh", prompts["build"].read_text(encoding="utf-8"))
        self.assertIn("IMG2THREEJS_GLB_NODE_DIR", prompts["polish"].read_text(encoding="utf-8"))

    def test_the_dependency_check_refuses_a_missing_package(self) -> None:
        # `-S` hides site-packages, so this interpreter cannot import numpy/Pillow.
        proc = subprocess.run(
            [sys.executable, "-S", str(INTEGRATION / "python" / "check_dependencies.py")],
            capture_output=True, text=True,
        )
        self.assertEqual(proc.returncode, 2, proc.stdout + proc.stderr)
        self.assertIn("required Python package(s) missing", proc.stderr)
        self.assertIn("setup_env.sh", proc.stderr)
        self.assertIn("not bundled with dsh-img2threejs", proc.stderr)

    def test_each_script_that_imports_numpy_or_pillow_refuses_before_work(self) -> None:
        for name in ("export_sdf_surfaces.py", "bake_atlas_uvs.py", "build_head_surface.py"):
            proc = subprocess.run(
                [sys.executable, "-S", str(INTEGRATION / "python" / name)],
                capture_output=True, text=True,
            )
            self.assertEqual(proc.returncode, 2, f"{name}: {proc.stdout}{proc.stderr}")
            self.assertIn("setup_env.sh", proc.stderr, name)

    def test_the_orchestrator_refuses_to_skip_stage_two_without_dependencies(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            showcase = root / "showcase"
            showcase.mkdir()
            glb = showcase / "reference.glb"
            write_triangle_glb(glb)
            config = root / "character.env"
            config.write_text(
                "\n".join([
                    'CHARACTER_GLB="reference.glb"',
                    'CHARACTER_DEMO_ID="subject"',
                    'CHARACTER_NODES="0"',
                    'CHARACTER_LEVELS="default"',
                ]) + "\n",
                encoding="utf-8",
            )
            wrapper = root / "python-without-site"
            wrapper.write_text(f'#!/bin/sh\nexec "{sys.executable}" -S "$@"\n', encoding="utf-8")
            wrapper.chmod(0o755)
            env = {
                **os.environ,
                "IMG2THREEJS_SHOWCASE_ROOT": str(showcase),
                "IMG2THREEJS_GLB_PIPELINE_PYTHON": str(wrapper),
                "PYTHONDONTWRITEBYTECODE": "1",
            }
            proc = subprocess.run(
                ["bash", str(INTEGRATION / "build-character.sh"), "--config", str(config)],
                capture_output=True, text=True, env=env,
            )
            self.assertEqual(proc.returncode, 2, proc.stdout + proc.stderr)
            self.assertIn("required Python package(s) missing", proc.stderr)
            self.assertIn("setup_env.sh", proc.stderr)
            self.assertFalse((showcase / "public").exists(), "the run continued after the refusal")

    def test_setup_env_refuses_to_write_inside_the_skill_tree(self) -> None:
        proc = subprocess.run(
            ["bash", str(INTEGRATION / "setup_env.sh"), str(INTEGRATION / ".venv")],
            capture_output=True, text=True,
        )
        self.assertEqual(proc.returncode, 2, proc.stdout + proc.stderr)
        self.assertIn("read-only skill directory", proc.stderr)

    def test_the_integration_snapshot_is_complete(self) -> None:
        for relative in (
            "README.md",
            "PIPELINE.md",
            "build-character.sh",
            "setup_env.sh",
            "requirements.txt",
            "pyproject.toml",
            "python/check_dependencies.py",
            "python/dependency_support.py",
            "python/export_sdf_surfaces.py",
            "python/bake_atlas_uvs.py",
            "python/build_head_surface.py",
            "python/measure_density_convergence.py",
            "node/capture-character.mjs",
            "node/verify_roundtrip.mjs",
            "configs/example.env",
        ):
            self.assertTrue((INTEGRATION / relative).is_file(), relative)
        requirements = (INTEGRATION / "requirements.txt").read_text(encoding="utf-8")
        self.assertIn("numpy", requirements)
        self.assertIn("pillow", requirements)
        self.assertIn("NOT bundled", requirements)


if __name__ == "__main__":
    unittest.main()
