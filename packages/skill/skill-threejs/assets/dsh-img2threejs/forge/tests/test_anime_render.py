#!/usr/bin/env python3
"""Tests for the opt-in anime cel rendering profile and factory emission."""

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

from anime_render import (  # noqa: E402
    AnimeRenderError,
    compile_anime_render,
    default_anime_render_profile,
    validate_anime_render_profile,
)
from generate_threejs_factory import generate  # noqa: E402
from validate_sculpt_spec import validate_spec  # noqa: E402


def run_new_spec(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(FORGE / "stage2_spec" / "new_sculpt_spec.py"), *args],
        capture_output=True, text=True,
    )


class AnimeRenderTest(unittest.TestCase):
    def test_default_profile_is_valid_and_resolved(self) -> None:
        profile = default_anime_render_profile()
        resolved = validate_anime_render_profile(profile)
        self.assertEqual(resolved, profile)
        self.assertEqual(resolved["renderMode"], "cel")
        self.assertEqual(resolved["bands"], 3)
        self.assertTrue(resolved["eyeHighlight"])

    def test_profile_normalizes_key_light_direction(self) -> None:
        resolved = validate_anime_render_profile({"keyLightDirection": [0, 3, 4]})
        self.assertEqual(resolved["keyLightDirection"], [0.0, 0.6, 0.8])

    def test_rejects_unknown_fields_and_out_of_range_values(self) -> None:
        for bad in (
            {"toonBands": 3},
            {"bands": 1},
            {"bands": 7},
            {"bands": True},
            {"outlineWidth": -0.1},
            {"outlineWidth": 0.05},
            {"shadowTint": "7a6a95"},
            {"rimStrength": 2.0},
            {"renderMode": "pbr"},
            {"keyLightDirection": [0, 0, 0]},
            {"glossyLayers": ["eyes", "eyes"]},
            {"enabled": "yes"},
        ):
            with self.subTest(bad=bad), self.assertRaises(AnimeRenderError):
                validate_anime_render_profile(bad)

    def test_cli_defaults_and_json(self) -> None:
        result = subprocess.run(
            [sys.executable, str(FORGE / "stage2_spec" / "anime_render.py"), "--json"],
            capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), default_anime_render_profile())

    def test_compile_is_idempotent_and_validates_spec(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            spec_path = Path(directory) / "spec.json"
            result = run_new_spec("Cel Girl", "--character", "--parametric-template",
                                  "--anime-render", "--out", str(spec_path))
            self.assertEqual(result.returncode, 0, result.stderr)
            spec = json.loads(spec_path.read_text(encoding="utf-8"))
            self.assertEqual(spec["animeRender"], default_anime_render_profile())
            self.assertEqual(validate_spec(spec)[0], [])
            again = compile_anime_render(spec)
            self.assertEqual(again, spec)

    def test_compile_accepts_custom_profile(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            profile_path = Path(directory) / "anime.json"
            profile_path.write_text(json.dumps({"bands": 5, "outlineWidth": 0.008,
                                                "shadowTint": "#445566"}), encoding="utf-8")
            spec_path = Path(directory) / "spec.json"
            result = run_new_spec("Cel Girl", "--character", "--parametric-template",
                                  "--anime-render", str(profile_path), "--out", str(spec_path))
            self.assertEqual(result.returncode, 0, result.stderr)
            anime = json.loads(spec_path.read_text(encoding="utf-8"))["animeRender"]
            self.assertEqual(anime["bands"], 5)
            self.assertEqual(anime["outlineWidth"], 0.008)
            self.assertEqual(anime["shadowTint"], "#445566")

    def test_validator_rejects_unresolved_or_corrupt_anime_render(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            spec_path = Path(directory) / "spec.json"
            result = run_new_spec("Cel Girl", "--character", "--parametric-template", "--out", str(spec_path))
            self.assertEqual(result.returncode, 0, result.stderr)
            spec = json.loads(spec_path.read_text(encoding="utf-8"))
            spec["animeRender"] = {"bands": 3}
            errors, _ = validate_spec(spec)
            self.assertTrue(any("animeRender" in error for error in errors))
            spec["animeRender"] = default_anime_render_profile()
            spec["animeRender"]["bands"] = 99
            errors, _ = validate_spec(spec)
            self.assertTrue(any("animeRender.bands" in error for error in errors))

    def test_factory_emits_toon_gradient_and_outline_only_when_enabled(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            spec_path = Path(directory) / "spec.json"
            result = run_new_spec("Cel Girl", "--character", "--parametric-template", "--out", str(spec_path))
            self.assertEqual(result.returncode, 0, result.stderr)
            spec = json.loads(spec_path.read_text(encoding="utf-8"))
            plain = generate(spec, "blockout")
            self.assertNotIn("applyAnimeRender(", plain)
            self.assertNotIn("function createAnimeGradientTexture(", plain)
            anime = compile_anime_render(spec)
            emitted = generate(anime, "blockout")
            self.assertIn("function createAnimeGradientTexture(", emitted)
            self.assertIn("function applyAnimeRender(", emitted)
            self.assertIn("applyAnimeRender(root, meshes,", emitted)
            self.assertIn("new THREE.MeshToonMaterial(", emitted)
            self.assertIn("new THREE.DataTexture(data, bands, 1, THREE.RGBAFormat)", emitted)
            self.assertIn("THREE.BackSide", emitted)
            self.assertIn("root.userData.animeRender = {", emitted)
            self.assertIn("glossyLayers", emitted)

    def test_new_spec_cli_rejects_bad_profile(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            profile_path = Path(directory) / "bad.json"
            profile_path.write_text(json.dumps({"bands": 12}), encoding="utf-8")
            result = run_new_spec("Cel Girl", "--character", "--parametric-template",
                                  "--anime-render", str(profile_path))
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("animeRender.bands", result.stderr)

    def test_rejects_malformed_hex_big_int_and_unknown_glossy_layer(self) -> None:
        for bad in ({"shadowTint": "#+12345"}, {"outlineColor": "#1_2345"},
                    {"keyLightDirection": [10 ** 400, 1, 1]}, {"glossyLayers": ["eye"]}):
            with self.subTest(bad=bad), self.assertRaises(AnimeRenderError):
                validate_anime_render_profile(bad)
        with tempfile.TemporaryDirectory() as directory:
            profile_path = Path(directory) / "huge.json"
            profile_path.write_text(json.dumps({"keyLightDirection": [10 ** 400, 1, 1]}), encoding="utf-8")
            result = run_new_spec("Cel Girl", "--character", "--parametric-template",
                                  "--anime-render", str(profile_path))
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("animeRender.keyLightDirection", result.stderr)
            self.assertNotIn("Traceback", result.stderr)

    def test_factory_skips_hidden_pivot_and_honors_profile_knobs(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            spec_path = Path(directory) / "spec.json"
            result = run_new_spec("Cel Girl", "--character", "--parametric-template",
                                  "--anime-render", "--out", str(spec_path))
            self.assertEqual(result.returncode, 0, result.stderr)
            spec = json.loads(spec_path.read_text(encoding="utf-8"))
        emitted = generate(spec, "material-pass")
        self.assertIn("if (baseOpacity === 0)", emitted)
        self.assertIn("transparent: isTransparent", emitted)
        self.assertIn("createAnimeGradientTexture(profile.bands, profile.shadowTint)", emitted)
        self.assertIn("    side: THREE.BackSide,\n    wireframe,", emitted)
        custom = compile_anime_render(spec, {"shadowTint": "#ff0000", "keyLightDirection": [1, 0, 0]})
        custom_emitted = generate(custom, "material-pass")
        self.assertIn("key.position.set(8.0, 0.0, 0.0)", custom_emitted)


if __name__ == "__main__":
    unittest.main()
