#!/usr/bin/env python3
"""Hard build-time gate for compiled expression / teeth / eye face layers.

Checks the exact components and morph targets written into the spec: expression
channel coverage and preset exclusivity, landmark anchoring, left/right mirror
symmetry, front-to-back eye ordering, teeth/eye separation and coupling bounds.
`unevaluated` is never a pass: a missing layer or anchor is a hard failure.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Any, Mapping, Sequence

sys.dont_write_bytecode = True

try:
    from ..stage2_spec import face_layers
except ImportError:  # direct script execution
    try:
        from stage2_spec import face_layers  # type: ignore[no-redef]
    except ImportError:
        sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "stage2_spec"))
        import face_layers  # type: ignore[no-redef]

ANCHOR_TOLERANCE = 0.02
MIRROR_TOLERANCE = 1e-6
CHECK_NAMES = ("expression", "teeth", "eyes", "separation", "couplings")


class FaceLayerGateError(ValueError):
    """The gate input is structurally invalid."""


def _finite(value: Any, label: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(float(value)):
        raise FaceLayerGateError(f"{label} must be a finite number")
    return float(value)


def _components(spec: Mapping[str, Any]) -> dict[str, dict[str, Any]]:
    tree = spec.get("componentTree")
    if not isinstance(tree, list):
        raise FaceLayerGateError("spec.componentTree must be a list")
    return {
        str(c["id"]): c for c in tree
        if isinstance(c, dict) and isinstance(c.get("id"), str)
    }


def _template(spec: Mapping[str, Any]) -> dict[str, Any]:
    for component in _components(spec).values():
        if component.get("primitive") != "parametric-humanoid":
            continue
        descriptor = component.get("geometryDescriptor")
        template = descriptor.get("humanoidTemplate") if isinstance(descriptor, Mapping) else None
        if isinstance(template, Mapping) and isinstance(template.get("mesh"), Mapping):
            return template  # type: ignore[return-value]
    raise FaceLayerGateError("face layer gate requires a parametric-humanoid template")


def _position(component: Mapping[str, Any]) -> list[float]:
    transform = component.get("transform")
    if not isinstance(transform, Mapping) or not isinstance(transform.get("position"), list):
        raise FaceLayerGateError(f"component {component.get('id')!r} has no transform.position")
    raw = transform["position"]
    if len(raw) != 3:
        raise FaceLayerGateError(f"component {component.get('id')!r} position must have three values")
    return [_finite(v, f"component {component.get('id')!r} position") for v in raw]


def _scale(component: Mapping[str, Any]) -> list[float]:
    transform = component.get("transform")
    raw = transform.get("scale") if isinstance(transform, Mapping) else None
    if not isinstance(raw, list) or len(raw) != 3:
        raise FaceLayerGateError(f"component {component.get('id')!r} has no transform.scale")
    return [_finite(v, f"component {component.get('id')!r} scale") for v in raw]


def _distance(a: Sequence[float], b: Sequence[float]) -> float:
    return math.sqrt(sum((float(x) - float(y)) ** 2 for x, y in zip(a, b)))


def face_layer_gate(spec: Mapping[str, Any]) -> dict[str, Any]:
    """Measure the compiled face layers and return a structured hard-gate verdict."""
    failures: dict[str, list[str]] = {name: [] for name in CHECK_NAMES}
    try:
        layers = spec.get("faceLayers")
        if not isinstance(layers, Mapping):
            raise FaceLayerGateError("spec.faceLayers is missing")
        profile = face_layers.validate_face_layers_profile(layers, allow_compiled=True)
        components = _components(spec)
        template = _template(spec)
        landmarks = template["landmarks"]
        mesh = template["mesh"]
        morphs = {
            str(m.get("name")): m for m in mesh.get("morphTargets", [])
            if isinstance(m, Mapping) and isinstance(m.get("name"), str)
        }
        head_h = face_layers.face_dimensions(template)["head_h"]
    except (FaceLayerGateError, face_layers.FaceLayersError, KeyError, TypeError, ValueError) as exc:
        return {
            "verdict": "fail",
            "hardFailures": [str(exc)],
            "checks": {name: {"ok": False, "failures": [str(exc)]} for name in CHECK_NAMES},
            "counts": {"morphTargets": 0, "components": 0},
        }

    # Expression: every declared channel must exist on the exact emitted buffer.
    for name in face_layers.MORPH_NAMES:
        morph = morphs.get(name)
        if morph is None:
            failures["expression"].append(f"missing morph channel {name!r}")
            continue
        if morph.get("relative") is not True:
            failures["expression"].append(f"morph channel {name!r} is not relative")
        if _finite(morph.get("maxDisplacement"), f"morph {name!r} maxDisplacement") <= 0.0:
            failures["expression"].append(f"morph channel {name!r} has zero displacement")
        if morph.get("movedVertexCount") != len(morph.get("deltas", [])):
            failures["expression"].append(f"morph channel {name!r} movedVertexCount disagrees with deltas")

    # Teeth: landmark-anchored, symmetric, vertically separated.
    teeth_enabled = profile["teeth"]["enabled"]
    for cid in face_layers.TEETH_COMPONENT_IDS:
        component = components.get(cid)
        if component is None:
            if teeth_enabled:
                failures["teeth"].append(f"missing teeth component {cid!r}")
            continue
        if component.get("faceLayer") != "teeth":
            failures["teeth"].append(f"component {cid!r} is not tagged faceLayer='teeth'")
        pos = _position(component)
        mouth = landmarks["mouth-line"]["position"]
        if abs(pos[0]) > MIRROR_TOLERANCE:
            failures["teeth"].append(f"component {cid!r} is off the sagittal plane")
        if pos[2] <= mouth[2]:
            failures["teeth"].append(f"component {cid!r} is behind the mouth line")
        if abs(pos[1] - mouth[1]) > ANCHOR_TOLERANCE:
            failures["teeth"].append(f"component {cid!r} is not anchored to the mouth line")
    if teeth_enabled and not failures["teeth"]:
        upper = _position(components["face-teeth-upper"])
        lower = _position(components["face-teeth-lower"])
        if upper[1] <= lower[1]:
            failures["teeth"].append("upper teeth must sit above lower teeth")

    # Eyes: mirrored pairs, landmark-anchored, iris/catchlight in front of sclera.
    eyes_enabled = profile["eyes"]["enabled"]
    for base in face_layers.EYE_BASE_IDS:
        left = components.get(f"{base}-l")
        right = components.get(f"{base}-r")
        if left is None or right is None:
            if eyes_enabled:
                failures["eyes"].append(f"missing eye pair {base}-l / {base}-r")
            continue
        for component in (left, right):
            if component.get("faceLayer") != "eyes":
                failures["eyes"].append(f"component {component['id']!r} is not tagged faceLayer='eyes'")
        lp, rp = _position(left), _position(right)
        if abs(lp[0] + rp[0]) > MIRROR_TOLERANCE or _distance(lp[1:], rp[1:]) > MIRROR_TOLERANCE:
            failures["eyes"].append(f"eye pair {base} is not a sagittal mirror")
        anchor = landmarks["eye-left"]["position"]
        if abs(abs(lp[0]) - abs(anchor[0])) > ANCHOR_TOLERANCE or abs(lp[1] - anchor[1]) > ANCHOR_TOLERANCE:
            failures["eyes"].append(f"eye pair {base} is not anchored to the eye landmarks")
        if _distance(_scale(left), _scale(right)) > MIRROR_TOLERANCE:
            failures["eyes"].append(f"eye pair {base} scales are not mirrored")
    if eyes_enabled and not failures["eyes"]:
        for side in ("l", "r"):
            sclera = components[f"face-eye-{side}"]
            iris = components[f"face-iris-{side}"]
            catchlight = components[f"face-catchlight-{side}"]
            z_sclera = _position(sclera)[2] + 0.5 * _scale(sclera)[2]
            if _position(iris)[2] <= z_sclera:
                failures["eyes"].append(f"iris-{side} is not in front of the sclera surface")
            if _position(catchlight)[2] <= _position(iris)[2]:
                failures["eyes"].append(f"catchlight-{side} is not in front of the iris")
        left_x = _position(components["face-eye-l"])[0]
        eye_diameter = _scale(components["face-eye-l"])[0]
        if eye_diameter <= 0.0 or 2.0 * left_x <= eye_diameter * 1.5:
            failures["eyes"].append("eye spheres overlap across the nose bridge")

    # Layer separation: teeth and eye envelopes must not intersect.
    eye_parts = [c for c in components.values() if c.get("faceLayer") == "eyes"]
    teeth_parts = [c for c in components.values() if c.get("faceLayer") == "teeth"]
    for eye in eye_parts:
        ep, es = _position(eye), _scale(eye)
        for tooth in teeth_parts:
            tp, ts = _position(tooth), _scale(tooth)
            if any(abs(ep[i] - tp[i]) >= 0.5 * (es[i] + ts[i]) for i in range(3)):
                continue
            # Overlap on all three axes means the bounding ellipsoids intersect.
            failures["separation"].append(
                f"{eye['id']} intersects {tooth['id']}"
            )

    # Couplings must reference real channels with finite, bounded amounts.
    couplings = layers.get("couplings")
    if not isinstance(couplings, Mapping):
        failures["couplings"].append("missing compiled couplings")
    else:
        if teeth_enabled:
            teeth_coupling = couplings.get("teeth")
            if not isinstance(teeth_coupling, Mapping):
                failures["couplings"].append("missing teeth jaw coupling")
            else:
                channel = teeth_coupling.get("channel")
                if channel not in morphs:
                    failures["couplings"].append(f"teeth coupling channel {channel!r} is absent")
                travel = _finite(teeth_coupling.get("travelPerWeight"), "teeth travelPerWeight")
                if not -0.2 * head_h <= travel < 0.0:
                    failures["couplings"].append("teeth jaw travel must be downward and bounded")
        if eyes_enabled:
            eye_coupling = couplings.get("eyes")
            if not isinstance(eye_coupling, Mapping):
                failures["couplings"].append("missing eyes blink coupling")
            else:
                if eye_coupling.get("channel") not in morphs:
                    failures["couplings"].append("eyes blink coupling channel is absent")
                minimum = _finite(eye_coupling.get("minScale"), "eyes blink minScale")
                if not 0.0 < minimum < 1.0:
                    failures["couplings"].append("eyes blink minScale must be between 0 and 1")

    hard_failures = [f"{name}: {message}" for name, messages in failures.items() for message in messages]
    return {
        "verdict": "fail" if hard_failures else "pass",
        "hardFailures": hard_failures,
        "checks": {name: {"ok": not messages, "failures": messages} for name, messages in failures.items()},
        "counts": {
            "morphTargets": len(morphs),
            "components": sum(1 for c in components.values() if c.get("faceLayer") in face_layers.LAYER_NAMES),
        },
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("spec", type=Path, help="Compiled object sculpt spec")
    parser.add_argument("--out", type=Path, help="Write the gate report JSON")
    parser.add_argument("--json", action="store_true", help="Emit JSON")
    args = parser.parse_args(argv)
    try:
        spec = json.loads(args.spec.read_text(encoding="utf-8"))
        report = face_layer_gate(spec)
    except (OSError, json.JSONDecodeError, FaceLayerGateError) as exc:
        print(str(exc), file=sys.stderr)
        return 2
    payload = json.dumps(report, indent=2, ensure_ascii=False) + "\n"
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(payload, encoding="utf-8")
    if args.json:
        print(payload, end="")
    elif report["verdict"] == "pass":
        print(f"faceBuildGate: pass ({report['counts']['components']} layer components, "
              f"{report['counts']['morphTargets']} morph channels)")
    else:
        print("faceBuildGate: fail\n" + "\n".join(report["hardFailures"]), file=sys.stderr)
    return 0 if report["verdict"] == "pass" else 1


if __name__ == "__main__":
    raise SystemExit(main())
