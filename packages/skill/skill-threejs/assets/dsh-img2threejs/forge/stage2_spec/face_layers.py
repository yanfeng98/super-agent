#!/usr/bin/env python3
"""Editable expression / teeth / eye layers for the parametric humanoid face.

The parametric template supplies one shared face surface with four base morph
channels. This module adds three independently editable layers on top of that
template, all code-generated from its own landmarks and vertex buffer:

- expression: five extra sparse relative morph channels plus named expression
  presets with exclusive-channel checks;
- teeth: separate upper/lower teeth components anchored to the mouth line and
  coupled to `jawOpen`;
- eyes: mirrored sclera / iris / catchlight components anchored to the eye
  landmarks and coupled to `blink`.

Compilation is opt-in and idempotent: it removes only components and morph
targets it previously authored before writing the resolved layer, so rerunning
with an edited profile never duplicates layers. `face_layer_gate.py` measures
the compiled spec and produces `faceBuildGate`, a hard build-time gate.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Any, Mapping

sys.dont_write_bytecode = True

try:
    from . import parametric_humanoid
except ImportError:  # direct script execution
    import parametric_humanoid  # type: ignore[no-redef]
    _FORGE_ROOT = Path(__file__).resolve().parent.parent
    if str(_FORGE_ROOT / "stage4_review") not in sys.path:
        sys.path.insert(0, str(_FORGE_ROOT / "stage4_review"))

SCHEMA_VERSION = 1
KIND = "face-layers-profile"
COMPILER_ID = "face-layers-compiler"
BASE_MORPH_NAMES = tuple(parametric_humanoid.MORPH_TARGET_NAMES)
EXTRA_MORPH_NAMES = ("blinkLeft", "blinkRight", "eyeWide", "frown", "mouthPucker")
MORPH_NAMES = BASE_MORPH_NAMES + EXTRA_MORPH_NAMES
LAYER_NAMES = ("expression", "teeth", "eyes")
EPSILON = 1e-6
TEETH_COMPONENT_IDS = ("face-teeth-upper", "face-teeth-lower")
EYE_BASE_IDS = ("face-eye", "face-iris", "face-catchlight")
EYE_COMPONENT_IDS = tuple(f"{base}-{side}" for base in EYE_BASE_IDS for side in ("l", "r"))
ALL_COMPONENT_IDS = TEETH_COMPONENT_IDS + EYE_COMPONENT_IDS

DEFAULT_PROFILE: dict[str, Any] = {
    "schemaVersion": SCHEMA_VERSION,
    "kind": KIND,
    "expression": {
        "presets": {
            "neutral": {},
            "happy": {"smile": 0.85, "browRaise": 0.25},
            "sad": {"frown": 0.7, "browRaise": 0.4},
            "surprised": {"jawOpen": 0.5, "eyeWide": 0.8, "browRaise": 0.7},
            "blink": {"blink": 1.0},
            "winkLeft": {"blinkLeft": 1.0, "smile": 0.3},
            "winkRight": {"blinkRight": 1.0, "smile": 0.3},
            "pucker": {"mouthPucker": 0.8},
        },
        "exclusiveGroups": [
            ["blink", "blinkLeft", "blinkRight", "eyeWide"],
            ["smile", "frown", "mouthPucker"],
        ],
    },
    "teeth": {
        "enabled": True,
        "upperMaterial": "face-teeth",
        "lowerMaterial": "face-teeth",
        "jawCoupling": "jawOpen",
        "jawTravelScale": -0.045,
    },
    "eyes": {
        "enabled": True,
        "scleraMaterial": "face-sclera",
        "irisMaterial": "face-iris",
        "catchlightMaterial": "face-catchlight",
        "blinkCoupling": "blink",
        "blinkMinScale": 0.08,
    },
}

LAYER_MATERIALS = (
    {"id": "face-teeth", "baseColor": "#f5f0e1", "roughness": {"base": 0.28, "variation": 0.0},
     "textureless": {"declared": True, "evidence": ["code-generated uniform teeth layer; no texture maps"]}},
    {"id": "face-sclera", "baseColor": "#f7f4ed", "roughness": {"base": 0.12, "variation": 0.0},
     "clearcoat": {"base": 0.8},
     "textureless": {"declared": True, "evidence": ["code-generated uniform sclera layer; no texture maps"]}},
    {"id": "face-iris", "baseColor": "#3d5c8c", "roughness": {"base": 0.1, "variation": 0.0},
     "clearcoat": {"base": 1.0},
     "textureless": {"declared": True, "evidence": ["code-generated uniform iris layer; no texture maps"]}},
    {"id": "face-catchlight", "baseColor": "#ffffff", "roughness": {"base": 0.05, "variation": 0.0},
     "emissive": "#ffffff", "emissiveIntensity": {"base": 0.9},
     "textureless": {"declared": True, "evidence": ["code-generated catchlight dot; no texture maps"]}},
)


class FaceLayersError(ValueError):
    """A face-layers profile, template or compiled spec is invalid."""


def default_face_layers_profile() -> dict[str, Any]:
    """Return a fresh copy of the canonical editable face-layers profile."""
    return json.loads(json.dumps(DEFAULT_PROFILE))


def _finite(value: Any, label: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(float(value)):
        raise FaceLayersError(f"{label} must be a finite number")
    return float(value)


def _color(value: Any, label: str) -> str:
    if not isinstance(value, str) or len(value) != 7 or value[0] != "#":
        raise FaceLayersError(f"{label} must be a '#rrggbb' hex color")
    try:
        int(value[1:], 16)
    except ValueError as exc:
        raise FaceLayersError(f"{label} must be a '#rrggbb' hex color") from exc
    return value.lower()


COMPILED_KEYS = frozenset({"schemaVersion", "kind", "compiler", "couplings", "anchors"})


def validate_face_layers_profile(profile: Any, *, allow_compiled: bool = False) -> dict[str, Any]:
    """Validate and resolve an editable face-layers profile."""
    if not isinstance(profile, Mapping):
        raise FaceLayersError("faceLayers profile must be an object")
    known = {"expression", "teeth", "eyes", "schemaVersion", "kind"} | (
        COMPILED_KEYS if allow_compiled else set()
    )
    unknown = set(profile) - known
    if unknown:
        raise FaceLayersError("unknown faceLayers fields: " + ", ".join(sorted(unknown)))
    if "schemaVersion" in profile and profile["schemaVersion"] != SCHEMA_VERSION:
        raise FaceLayersError(f"faceLayers.schemaVersion must be {SCHEMA_VERSION}")
    if "kind" in profile and profile["kind"] != KIND:
        raise FaceLayersError(f"faceLayers.kind must be {KIND!r}")
    resolved = default_face_layers_profile()
    for key in LAYER_NAMES:
        if key in profile:
            if not isinstance(profile[key], Mapping):
                raise FaceLayersError(f"faceLayers.{key} must be an object")
            resolved[key].update(profile[key])

    expression = resolved["expression"]
    if not isinstance(expression["presets"], dict) or not expression["presets"]:
        raise FaceLayersError("faceLayers.expression.presets must be a non-empty object")
    if not isinstance(expression["exclusiveGroups"], list):
        raise FaceLayersError("faceLayers.expression.exclusiveGroups must be a list")
    for preset_name, weights in expression["presets"].items():
        if not isinstance(preset_name, str) or not preset_name:
            raise FaceLayersError("expression preset names must be non-empty strings")
        if not isinstance(weights, Mapping):
            raise FaceLayersError(f"expression preset {preset_name!r} must be an object")
        for channel, weight in weights.items():
            if channel not in MORPH_NAMES:
                raise FaceLayersError(f"expression preset {preset_name!r} names unknown channel {channel!r}")
            value = _finite(weight, f"expression preset {preset_name!r} channel {channel!r}")
            if not 0.0 <= value <= 1.0:
                raise FaceLayersError(f"expression preset {preset_name!r} channel {channel!r} must be 0..1")
    for group in expression["exclusiveGroups"]:
        if (not isinstance(group, list) or len(group) < 2
                or any(not isinstance(ch, str) or ch not in MORPH_NAMES for ch in group)
                or len(set(group)) != len(group)):
            raise FaceLayersError("each exclusive group must list at least two distinct known channels")
    for preset_name, weights in expression["presets"].items():
        for group in expression["exclusiveGroups"]:
            active = [ch for ch in group if _finite(weights.get(ch, 0.0), "weight") > 0.0]
            if len(active) > 1:
                raise FaceLayersError(
                    f"expression preset {preset_name!r} mixes exclusive channels: " + ", ".join(active)
                )

    teeth = resolved["teeth"]
    eyes = resolved["eyes"]
    for key, block in (("teeth", teeth), ("eyes", eyes)):
        if not isinstance(block.get("enabled"), bool):
            raise FaceLayersError(f"faceLayers.{key}.enabled must be a boolean")
    for key in ("upperMaterial", "lowerMaterial"):
        if not isinstance(teeth[key], str) or not teeth[key]:
            raise FaceLayersError(f"faceLayers.teeth.{key} must be a non-empty string")
    for key in ("scleraMaterial", "irisMaterial", "catchlightMaterial"):
        if not isinstance(eyes[key], str) or not eyes[key]:
            raise FaceLayersError(f"faceLayers.eyes.{key} must be a non-empty string")
    teeth["jawTravelScale"] = round(_finite(teeth["jawTravelScale"], "faceLayers.teeth.jawTravelScale"), 6)
    if teeth["jawCoupling"] not in MORPH_NAMES:
        raise FaceLayersError("faceLayers.teeth.jawCoupling must name a known morph channel")
    if eyes["blinkCoupling"] not in MORPH_NAMES:
        raise FaceLayersError("faceLayers.eyes.blinkCoupling must name a known morph channel")
    blink_min = _finite(eyes["blinkMinScale"], "faceLayers.eyes.blinkMinScale")
    if not 0.0 < blink_min < 1.0:
        raise FaceLayersError("faceLayers.eyes.blinkMinScale must be between 0 and 1")
    eyes["blinkMinScale"] = round(blink_min, 6)
    return resolved


def face_dimensions(template: Mapping[str, Any]) -> dict[str, float]:
    landmarks = template.get("landmarks")
    if not isinstance(landmarks, Mapping):
        raise FaceLayersError("template must carry landmarks")
    try:
        head_h = float(landmarks["head-top"]["position"][1]) - float(landmarks["chin"]["position"][1])
        eye_x = abs(float(landmarks["eye-left"]["position"][0]))
        eye_y = float(landmarks["eye-left"]["position"][1])
        mouth_y = float(landmarks["mouth-line"]["position"][1])
        chin_y = float(landmarks["chin"]["position"][1])
        mouth_z = float(landmarks["mouth-line"]["position"][2])
        eye_z = float(landmarks["eye-left"]["position"][2])
    except (KeyError, TypeError, IndexError, ValueError) as exc:
        raise FaceLayersError("template landmarks are missing face anchors") from exc
    if head_h <= 0.0 or eye_x <= 0.0 or mouth_z <= 0.0 or eye_z <= 0.0:
        raise FaceLayersError("template face landmarks are degenerate")
    return {
        "head_h": head_h,
        "eye_x": eye_x,
        "eye_y": eye_y,
        "mouth_y": mouth_y,
        "chin_y": chin_y,
        "mouth_z": mouth_z,
        "eye_z": eye_z,
        "face_w": 2.0 * eye_x,
    }


def _gaussian(x: float, y: float, cx: float, cy: float, sx: float, sy: float) -> float:
    return math.exp(-0.5 * (((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2))


def build_extra_morph_targets(template: Mapping[str, Any]) -> list[dict[str, Any]]:
    """Compute five analytic sparse relative morph targets on the template's vertex buffer."""
    mesh = template.get("mesh")
    if not isinstance(mesh, Mapping) or not isinstance(mesh.get("vertices"), list):
        raise FaceLayersError("template must carry a mesh vertex buffer")
    d = face_dimensions(template)
    vertices = mesh["vertices"]
    head_h, face_w, eye_x, eye_y = d["head_h"], d["face_w"], d["eye_x"], d["eye_y"]
    mouth_y = d["mouth_y"]
    deltas: dict[str, list[list[float]]] = {name: [] for name in EXTRA_MORPH_NAMES}

    for index, point in enumerate(vertices):
        if not isinstance(point, (list, tuple)) or len(point) != 3:
            raise FaceLayersError(f"template vertex {index} is invalid")
        x, y, z = (float(v) for v in point)
        if z <= 0.0 or y < d["chin_y"] - 0.04 * head_h or y > float(landmark_top(template)):
            continue
        side = "Left" if x >= 0.0 else "Right"
        lid = _gaussian(x, y, eye_x if x >= 0.0 else -eye_x, eye_y, 0.10 * face_w, 0.035 * head_h)
        if lid > EPSILON:
            direction = -1.0 if y >= eye_y else 1.0
            deltas[f"blink{side}"].append([index, 0.0, direction * 0.014 * head_h * lid, 0.0])
        wide = _gaussian(x, y, eye_x if x >= 0.0 else -eye_x, eye_y + 0.025 * head_h,
                         0.12 * face_w, 0.04 * head_h)
        if wide > EPSILON:
            deltas["eyeWide"].append([index, 0.0, 0.016 * head_h * wide, 0.0])
        corner = (
            _gaussian(x, y, 0.18 * face_w, mouth_y, 0.11 * face_w, 0.045 * head_h)
            + _gaussian(x, y, -0.18 * face_w, mouth_y, 0.11 * face_w, 0.045 * head_h)
        )
        if corner > EPSILON:
            deltas["frown"].append([
                index, -math.copysign(0.008 * face_w * corner, x) if x != 0.0 else 0.0,
                -0.018 * head_h * corner, 0.0,
            ])
        pucker = _gaussian(x, y, 0.0, mouth_y, 0.12 * face_w, 0.04 * head_h)
        if pucker > EPSILON:
            deltas["mouthPucker"].append([
                index, -0.010 * face_w * pucker * (1.0 if x > 0.0 else -1.0 if x < 0.0 else 0.0),
                0.0, 0.016 * head_h * pucker,
            ])

    result: list[dict[str, Any]] = []
    for name in EXTRA_MORPH_NAMES:
        moved = [
            [int(entry[0]), *[round(float(v), 6) for v in entry[1:4]]]
            for entry in deltas[name]
            if math.sqrt(sum(float(v) ** 2 for v in entry[1:4])) > EPSILON
        ]
        if not moved:
            raise FaceLayersError(f"extra morph target {name!r} is a no-op on this template")
        result.append({
            "name": name,
            "relative": True,
            "deltas": moved,
            "movedVertexCount": len(moved),
            "maxDisplacement": round(
                max(math.sqrt(sum(v ** 2 for v in entry[1:4])) for entry in moved), 6
            ),
        })
    return result


def landmark_top(template: Mapping[str, Any]) -> float:
    return float(template["landmarks"]["head-top"]["position"][1])


def _component(
    cid: str,
    name: str,
    position: list[float],
    scale: list[float],
    material: str,
    face_layer: str,
) -> dict[str, Any]:
    return {
        "id": cid,
        "name": name,
        "level": "micro",
        "role": "face",
        "importance": 0.7,
        "confidence": 0.9,
        "primitive": "ellipsoid",
        "topologyClass": "assembled-solid",
        "topologyRationale": (
            f"{name} is a discrete closed code-generated {face_layer} layer part anchored to "
            "parametric template landmarks, not a continuous body sculpt."
        ),
        "geometryDescriptor": {
            "topologyIntent": "code-generated face layer",
            "edgeTreatment": {"type": "none", "bevelRadius": 0.0, "segments": 1},
            "deformationStack": [],
            "uvStrategy": "generated procedural coordinates",
            "normalStrategy": "smooth vertex normals",
        },
        "parent": "root",
        "attachment": None,
        "dimensions": {"width": scale[0], "height": scale[1], "depth": scale[2],
                       "units": "m", "confidence": 0.9},
        "transform": {"position": position, "rotation": [0.0, 0.0, 0.0], "scale": scale},
        "actionProfile": {
            "animationRole": "static",
            "pivot": {"mode": "center", "localPosition": [0, 0, 0], "axis": [0, 1, 0], "confidence": 0.7},
            "transformChannels": {"translate": True, "rotate": False, "scale": True,
                                  "bend": False, "twist": False, "detach": False,
                                  "visibility": True, "materialState": False},
            "sockets": [],
            "collider": {"type": "box", "offset": [0, 0, 0], "scale": [1, 1, 1],
                         "isTrigger": False, "notes": "proxy"},
            "constraints": [],
            "destruction": {"breakable": False, "fractureGroup": cid, "seamRefs": [],
                            "detachableFragments": [], "breakImpulse": 0.0, "debrisMaterial": material},
        },
        "material": material,
        "materialLayers": [material],
        "deformations": [],
        "joints": [],
        "seams": [],
        "localFeatures": [],
        "surfaceDetail": {"macroRoughness": 0.0, "microRoughness": 0.0, "bumpAmplitude": 0.0,
                          "normalPattern": "", "displacementPattern": "", "occlusionPattern": "",
                          "edgeWearPattern": "", "notes": ""},
        "faceLayer": face_layer,
    }


def _r(value: float) -> float:
    return round(value, 6)


def build_face_layer_components(template: Mapping[str, Any], profile: Mapping[str, Any]) -> list[dict[str, Any]]:
    """Derive teeth and eye components from template landmarks; left/right pairs are mirrors."""
    d = face_dimensions(template)
    head_h, face_w, eye_x, eye_y, eye_z = (
        d["head_h"], d["face_w"], d["eye_x"], d["eye_y"], d["eye_z"]
    )
    mouth_y, mouth_z = d["mouth_y"], d["mouth_z"]
    components: list[dict[str, Any]] = []

    if profile["teeth"]["enabled"]:
        upper_y = mouth_y + 0.018 * head_h
        lower_y = mouth_y - 0.018 * head_h
        teeth_z = mouth_z + 0.004 * head_h
        width = 0.26 * face_w
        height = 0.026 * head_h
        depth = 0.030 * head_h
        components.append(_component(
            "face-teeth-upper", "Upper Teeth", [_r(0.0), _r(upper_y), _r(teeth_z)],
            [_r(width), _r(height), _r(depth)], profile["teeth"]["upperMaterial"], "teeth",
        ))
        components.append(_component(
            "face-teeth-lower", "Lower Teeth", [_r(0.0), _r(lower_y), _r(teeth_z)],
            [_r(width * 0.92), _r(height * 0.9), _r(depth)], profile["teeth"]["lowerMaterial"], "teeth",
        ))

    if profile["eyes"]["enabled"]:
        eye_diameter = 0.115 * face_w
        iris_diameter = 0.058 * face_w
        catchlight_diameter = 0.018 * face_w
        for side, sign in (("l", 1.0), ("r", -1.0)):
            x = _r(sign * eye_x)
            y = _r(eye_y)
            z = _r(eye_z + 0.004 * head_h)
            components.append(_component(
                f"face-eye-{side}", f"Eye Sclera {side.upper()}", [x, y, z],
                [_r(eye_diameter), _r(eye_diameter), _r(eye_diameter)],
                profile["eyes"]["scleraMaterial"], "eyes",
            ))
            components.append(_component(
                f"face-iris-{side}", f"Eye Iris {side.upper()}", [x, y, _r(z + 0.52 * eye_diameter)],
                [_r(iris_diameter), _r(iris_diameter), _r(iris_diameter * 0.45)],
                profile["eyes"]["irisMaterial"], "eyes",
            ))
            components.append(_component(
                f"face-catchlight-{side}", f"Eye Catchlight {side.upper()}",
                [_r(x + sign * 0.012 * face_w), _r(y + 0.012 * head_h),
                 _r(z + 0.68 * eye_diameter)],
                [_r(catchlight_diameter), _r(catchlight_diameter), _r(catchlight_diameter * 0.5)],
                profile["eyes"]["catchlightMaterial"], "eyes",
            ))
    return components


def _ensure_materials(spec: dict[str, Any], components: list[dict[str, Any]]) -> None:
    materials = spec.setdefault("materials", [])
    if not isinstance(materials, list):
        raise FaceLayersError("spec.materials must be a list")
    existing = {m.get("id") for m in materials if isinstance(m, dict)}
    needed = {c["material"] for c in components}
    by_id = {m["id"]: m for m in LAYER_MATERIALS}
    for material_id in sorted(needed - existing):
        if material_id not in by_id:
            raise FaceLayersError(f"face layer material {material_id!r} has no code-generated definition")
        materials.append(json.loads(json.dumps(by_id[material_id])))


def _template_from_spec(spec: Mapping[str, Any]) -> dict[str, Any]:
    components = spec.get("componentTree")
    if not isinstance(components, list):
        raise FaceLayersError("spec.componentTree must be a list")
    for component in components:
        if not isinstance(component, dict) or component.get("primitive") != "parametric-humanoid":
            continue
        descriptor = component.get("geometryDescriptor")
        template = descriptor.get("humanoidTemplate") if isinstance(descriptor, Mapping) else None
        if isinstance(template, Mapping) and isinstance(template.get("mesh"), Mapping):
            return json.loads(json.dumps(template))
    raise FaceLayersError("--face-layers requires a --parametric-template spec")


def compile_face_layers(spec: Mapping[str, Any], profile: Mapping[str, Any] | None = None) -> dict[str, Any]:
    """Compile editable face layers into a spec; returns a new spec with `faceBuildGate`."""
    try:
        from ..stage4_review.face_layer_gate import face_layer_gate  # noqa: PLC0415
    except ImportError:  # direct script execution
        try:
            from face_layer_gate import face_layer_gate  # type: ignore[no-redef]
        except ImportError:
            from stage4_review.face_layer_gate import face_layer_gate  # type: ignore[no-redef]

    if not isinstance(spec, Mapping):
        raise FaceLayersError("spec must be an object")
    resolved = validate_face_layers_profile(
        profile if profile is not None else spec.get("faceLayers", {}), allow_compiled=True
    )
    template = _template_from_spec(spec)
    compiled = json.loads(json.dumps(spec))

    # Remove only previously compiled face-layer components and extra morphs, so recompilation
    # with an edited profile is idempotent and cannot duplicate layers.
    compiled["componentTree"] = [
        component for component in compiled["componentTree"]
        if not (isinstance(component, dict) and component.get("id") in ALL_COMPONENT_IDS)
    ]
    mesh = template["mesh"]
    mesh["morphTargets"] = [
        target for target in mesh.get("morphTargets", [])
        if target.get("name") not in EXTRA_MORPH_NAMES
    ]
    mesh["morphTargets"].extend(build_extra_morph_targets(template))
    parametric_humanoid.validate_template(template)

    components = build_face_layer_components(template, resolved)
    compiled["componentTree"].extend(components)
    _ensure_materials(compiled, components)
    body = next(
        component for component in compiled["componentTree"]
        if isinstance(component, dict) and component.get("primitive") == "parametric-humanoid"
    )
    body.setdefault("geometryDescriptor", {})["humanoidTemplate"] = template
    body["morphTargets"] = [target["name"] for target in mesh["morphTargets"]]

    d = face_dimensions(template)
    couplings = {
        "teeth": {
            "componentId": "face-teeth-lower",
            "channel": resolved["teeth"]["jawCoupling"],
            "axis": "y",
            "travelPerWeight": _r(resolved["teeth"]["jawTravelScale"] * d["head_h"]),
        } if resolved["teeth"]["enabled"] else None,
        "eyes": {
            "componentIds": [f"face-catchlight-{side}" for side in ("l", "r")],
            "channel": resolved["eyes"]["blinkCoupling"],
            "property": "scale",
            "minScale": resolved["eyes"]["blinkMinScale"],
        } if resolved["eyes"]["enabled"] else None,
    }
    compiled["faceLayers"] = {
        **resolved,
        "compiler": {
            "id": COMPILER_ID,
            "compiled": True,
            "componentIds": [component["id"] for component in components],
            "morphTargetNames": [target["name"] for target in mesh["morphTargets"]],
        },
        "couplings": couplings,
        "anchors": {
            "eyeLeft": template["landmarks"]["eye-left"]["position"],
            "eyeRight": template["landmarks"]["eye-right"]["position"],
            "mouthLine": template["landmarks"]["mouth-line"]["position"],
        },
    }
    compiled["faceBuildGate"] = face_layer_gate(compiled)
    return compiled


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, help="Write the resolved editable profile JSON")
    parser.add_argument("--json", action="store_true", help="Emit JSON instead of a summary")
    args = parser.parse_args(argv)
    try:
        profile = default_face_layers_profile()
    except FaceLayersError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    payload = json.dumps(profile, indent=2, ensure_ascii=False) + "\n"
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(payload, encoding="utf-8")
    if args.json:
        print(payload, end="")
    else:
        print(f"faceLayers: {len(profile['expression']['presets'])} presets, "
              f"{len(EXTRA_MORPH_NAMES)} extra morph channels, teeth + eyes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
