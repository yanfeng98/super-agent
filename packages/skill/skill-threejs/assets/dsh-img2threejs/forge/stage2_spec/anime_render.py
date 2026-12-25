#!/usr/bin/env python3
"""Anime-style cel rendering profile: validation and spec compilation.

The profile is opt-in and fully resolved in Python so the emitted Three.js
factory, the PNG preview exporter and the review docs read one set of values.
No external gradient texture, toon shader or post-processing asset is used:
the quantized diffuse ramp is a deterministic DataTexture built in code.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
from pathlib import Path
from typing import Any, Mapping

sys.dont_write_bytecode = True

SCHEMA_VERSION = 1
KIND = "anime-render-profile"
RENDER_MODES = ("cel",)
ALLOWED_KEYS = frozenset({
    "schemaVersion", "kind", "enabled", "renderMode", "bands", "shadowTint", "rimColor", "rimStrength",
    "outlineWidth", "outlineColor", "eyeHighlight", "keyLightDirection",
    "glossyLayers",
})
DEFAULT_PROFILE: dict[str, Any] = {
    "schemaVersion": SCHEMA_VERSION,
    "kind": KIND,
    "enabled": True,
    "renderMode": "cel",
    "bands": 3,
    "shadowTint": "#7a6a95",
    "rimColor": "#fff4e0",
    "rimStrength": 0.35,
    "outlineWidth": 0.004,
    "outlineColor": "#241c2e",
    "eyeHighlight": True,
    "keyLightDirection": [-0.425628, 0.681005, 0.59588],
    "glossyLayers": ["eyes"],
}
MIN_BANDS = 2
MAX_BANDS = 6
MAX_OUTLINE_WIDTH = 0.02
HEX_COLOR = re.compile(r"#[0-9a-fA-F]{6}\Z")
GLOSSY_LAYER_NAMES = frozenset({"eyes", "teeth"})


class AnimeRenderError(ValueError):
    """An anime render profile or compiled spec is invalid."""


def _finite_float(value: Any, label: str) -> float:
    """Convert a bounded numeric profile field to a finite float."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise AnimeRenderError(f"{label} must be a finite number")
    try:
        number = float(value)
    except (OverflowError, ValueError) as exc:
        raise AnimeRenderError(f"{label} must be a finite number") from exc
    if not math.isfinite(number):
        raise AnimeRenderError(f"{label} must be a finite number")
    return number


def _hex_color(value: Any, label: str) -> str:
    if not isinstance(value, str) or HEX_COLOR.fullmatch(value) is None:
        raise AnimeRenderError(f"{label} must be a '#rrggbb' hex color")
    return value.lower()


def _unit(value: Any, label: str, upper: float = 1.0) -> float:
    number = _finite_float(value, label)
    if not 0.0 <= number <= upper:
        raise AnimeRenderError(f"{label} must be between 0 and {upper}")
    return round(number, 6)


def default_anime_render_profile() -> dict[str, Any]:
    """Return a fresh copy of the canonical anime cel profile."""
    return json.loads(json.dumps(DEFAULT_PROFILE))


def validate_anime_render_profile(profile: Any) -> dict[str, Any]:
    """Validate and resolve an editable anime render profile into canonical form."""
    if not isinstance(profile, Mapping):
        raise AnimeRenderError("animeRender profile must be an object")
    unknown = set(profile) - ALLOWED_KEYS
    if unknown:
        raise AnimeRenderError("unknown animeRender fields: " + ", ".join(sorted(unknown)))
    resolved = default_anime_render_profile()
    resolved.update({key: value for key, value in profile.items() if key in ALLOWED_KEYS})

    if not isinstance(resolved["enabled"], bool):
        raise AnimeRenderError("animeRender.enabled must be a boolean")
    if resolved["renderMode"] not in RENDER_MODES:
        raise AnimeRenderError(f"animeRender.renderMode must be one of {RENDER_MODES}")
    bands = resolved["bands"]
    if isinstance(bands, bool) or not isinstance(bands, int) or not MIN_BANDS <= bands <= MAX_BANDS:
        raise AnimeRenderError(f"animeRender.bands must be an integer from {MIN_BANDS} to {MAX_BANDS}")
    for key in ("shadowTint", "rimColor", "outlineColor"):
        resolved[key] = _hex_color(resolved[key], f"animeRender.{key}")
    resolved["rimStrength"] = _unit(resolved["rimStrength"], "animeRender.rimStrength")
    resolved["outlineWidth"] = _unit(resolved["outlineWidth"], "animeRender.outlineWidth", MAX_OUTLINE_WIDTH)
    if not isinstance(resolved["eyeHighlight"], bool):
        raise AnimeRenderError("animeRender.eyeHighlight must be a boolean")
    direction = resolved["keyLightDirection"]
    if not isinstance(direction, list) or len(direction) != 3:
        raise AnimeRenderError("animeRender.keyLightDirection must be three finite numbers")
    vec = [_finite_float(v, "animeRender.keyLightDirection") for v in direction]
    length = math.sqrt(sum(v * v for v in vec))
    if length < 1e-6:
        raise AnimeRenderError("animeRender.keyLightDirection must be non-zero")
    resolved["keyLightDirection"] = [round(v / length, 6) for v in vec]
    layers = resolved["glossyLayers"]
    if (not isinstance(layers, list) or any(not isinstance(v, str) or v not in GLOSSY_LAYER_NAMES for v in layers)
            or len(set(layers)) != len(layers)):
        raise AnimeRenderError("animeRender.glossyLayers must be a list of unique known face-layer names")
    return resolved


def compile_anime_render(spec: Mapping[str, Any], profile: Mapping[str, Any] | None = None) -> dict[str, Any]:
    """Return a copy of `spec` with a validated, resolved `animeRender` block."""
    if not isinstance(spec, Mapping):
        raise AnimeRenderError("spec must be an object")
    resolved = validate_anime_render_profile(profile if profile is not None else spec.get("animeRender", {}))
    compiled = dict(spec)
    compiled["animeRender"] = resolved
    return compiled


def validate_spec_anime_render(spec: Mapping[str, Any], errors: list[str]) -> None:
    """Validate an optional compiled `animeRender` block on a sculpt spec."""
    if "animeRender" not in spec:
        return
    try:
        resolved = validate_anime_render_profile(spec["animeRender"])
    except AnimeRenderError as exc:
        errors.append(str(exc))
        return
    if resolved != spec["animeRender"]:
        errors.append("animeRender must be a fully resolved compiled profile")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, help="Write the resolved profile JSON")
    parser.add_argument("--json", action="store_true", help="Emit JSON instead of a summary")
    args = parser.parse_args(argv)
    try:
        profile = default_anime_render_profile()
    except AnimeRenderError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    payload = json.dumps(profile, indent=2, ensure_ascii=False) + "\n"
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(payload, encoding="utf-8")
    if args.json:
        print(payload, end="")
    else:
        print(f"animeRender: {profile['renderMode']}, {profile['bands']} bands, outline {profile['outlineWidth']}m")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
