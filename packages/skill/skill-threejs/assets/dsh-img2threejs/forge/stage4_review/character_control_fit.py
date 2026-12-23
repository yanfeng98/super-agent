#!/usr/bin/env python3
"""Fit named character controls against observed 2D landmarks and silhouette profiles.

The fitter optimizes the named character controls (stature, head height, shoulder width, chest
depth, waist-to-hip ratio, hip width, leg length, face width, nose length) with small bounded
plus/minus probes. Each candidate is scored by:

- reprojection error between projected template landmarks and the observed 2D landmarks from
  `stage1_intake/extract_landmarks.py`, using the reference camera from
  `stage1_intake/solve_camera_pose.py`;
- front and/or side silhouette profile gaps, normalized by subject height, against profiles
  supplied as JSON or extracted from the approved reference images.

A locked control is never probed. A probe is kept only when it improves the primary score and
does not degrade the protected body regions that the control is not allowed to disturb. Every
probe and every committed before/after value is recorded in the report. A single view remains a
plausibility check, never full multi-view measurement evidence.
"""

from __future__ import annotations

import argparse
import copy
import json
import math
import sys
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Final

sys.dont_write_bytecode = True

_SKILL_ROOT = Path(__file__).resolve().parents[2]
if str(_SKILL_ROOT) not in sys.path:
    sys.path.insert(0, str(_SKILL_ROOT))

from forge.stage1_intake.camera_fitting_math import project_landmark  # noqa: E402
from forge.stage1_intake.camera_fitting_types import CameraParameters, Point2, Point3  # noqa: E402
from forge.stage2_spec.named_controls import (  # noqa: E402
    CANONICAL_CONTROLS,
    NamedControlError,
    apply_controls_to_spec,
    derive_anatomy_fields,
    normalize_control_payload,
)
from forge.stage4_review.fit_params import (  # noqa: E402
    FitInputError,
    NamedControl,
    NamedFitConfig,
    ProbeEvaluation,
    fit_named_controls,
)

SCHEMA_VERSION: Final = 1
KIND: Final = "character-control-fit"
DEFAULT_BANDS: Final = 20
DEFAULT_REPROJECTION_SCALE_PIXELS: Final = 10.0
INVALID_SCORE: Final = -1_000_000.0

# Template landmarks grouped into the body regions used for protected-neighborhood checks.
LANDMARK_REGIONS: Final[dict[str, str]] = {
    "head-top": "head",
    "eye-left": "head",
    "eye-right": "head",
    "nose-base": "head",
    "mouth-line": "head",
    "chin": "head",
    "neck": "torso",
    "shoulder-left": "torso",
    "shoulder-right": "torso",
    "waist-left": "torso",
    "waist-right": "torso",
    "hip-left": "legs",
    "hip-right": "legs",
    "knee-left": "legs",
    "knee-right": "legs",
    "ankle-left": "legs",
    "ankle-right": "legs",
    "foot-left": "legs",
    "foot-right": "legs",
}

REGION_NAMES: Final = ("head", "torso", "legs")

# Neighborhood metrics protected from degradation for each control. Every other reported region
# may change: a probe that improves the primary score while degrading a protected metric is
# rejected by `fit_named_controls`.
CONTROL_PROTECTED_NEIGHBORHOOD: Final[dict[str, tuple[str, ...]]] = {
    "height": (),
    "headHeight": ("legs",),
    "shoulderWidth": ("head", "legs", "sideSilhouette"),
    "chestDepth": ("head", "torso", "legs", "frontSilhouette"),
    "waistHipRatio": ("head", "legs"),
    "hipWidth": ("head", "torso"),
    "legLength": ("head",),
    "faceWidth": ("torso", "legs", "sideSilhouette"),
    "noseLength": ("torso", "legs", "frontSilhouette", "sideSilhouette"),
}


@dataclass(frozen=True, slots=True)
class CharacterEvaluation:
    """Metrics and protected-neighborhood scores for one control candidate."""

    score: float
    neighborhood: dict[str, float]
    reprojection_rms_pixels: float | None
    region_scores: dict[str, float]
    landmark_errors_pixels: dict[str, float]
    silhouette_gaps: dict[str, float]
    silhouette_scores: dict[str, float]

    def to_json(self) -> dict[str, object]:
        return {
            "score": self.score,
            "reprojectionRmsPixels": self.reprojection_rms_pixels,
            "regionScores": dict(self.region_scores),
            "landmarkErrorsPixels": dict(self.landmark_errors_pixels),
            "silhouetteGaps": dict(self.silhouette_gaps),
            "silhouetteScores": dict(self.silhouette_scores),
            "neighborhood": dict(self.neighborhood),
        }


def _finite(value: object, label: str) -> float:
    if isinstance(value, bool) or not isinstance(value, int | float) or not math.isfinite(float(value)):
        raise ValueError(f"{label} must be a finite non-boolean number, got {value!r}")
    return float(value)


def _resolve_values(values: Mapping[str, float]) -> dict[str, float]:
    resolved: dict[str, float] = {}
    for name in CANONICAL_CONTROLS:
        if name not in values:
            raise ValueError(f"missing canonical control {name!r}")
        resolved[name] = _finite(values[name], f"control {name!r}")
    return resolved


def template_landmarks(values: Mapping[str, float]) -> dict[str, Point3]:
    """World-space landmarks of the parametric humanoid template, in metres.

    World axes follow the camera fitting convention: +X is the character's left, +Y is up and +Z
    is forward toward the reference camera. The origin is on the floor between the feet.
    """
    resolved = _resolve_values(values)
    height_m = resolved["height"] / 1000.0
    head_h = height_m * resolved["headHeight"] / 100.0
    shoulder_w = height_m * resolved["shoulderWidth"] / 100.0
    chest_d = height_m * resolved["chestDepth"] / 100.0
    hip_w = height_m * resolved["hipWidth"] / 100.0
    waist_w = hip_w * resolved["waistHipRatio"] / 100.0
    leg_len = height_m * resolved["legLength"] / 100.0
    face_w = head_h * resolved["faceWidth"] / 100.0
    neck_len = 0.3 * head_h
    face_landmarks = derive_anatomy_fields(resolved)["faceLandmarks"]

    head_top_y = height_m
    chin_y = head_top_y - head_h
    eye_y = head_top_y - float(face_landmarks["eyeLine"]) * head_h
    nose_base_y = head_top_y - float(face_landmarks["noseBase"]) * head_h
    mouth_y = head_top_y - float(face_landmarks["mouthLine"]) * head_h
    neck_y = chin_y - 0.5 * neck_len
    shoulder_y = chin_y - neck_len
    torso_span = shoulder_y - leg_len
    waist_y = leg_len + 0.42 * torso_span
    knee_y = leg_len * 0.52
    ankle_y = max(0.0, leg_len * 0.06)
    foot_y = max(0.0, leg_len * 0.03)

    face_z = 0.42 * head_h
    eye_z = 0.37 * head_h
    mouth_z = 0.39 * head_h
    nose_z = 0.46 * head_h
    knee_x = 0.32 * hip_w
    ankle_x = 0.30 * hip_w
    eye_x = 0.24 * face_w

    return {
        "head-top": (0.0, head_top_y, 0.0),
        "eye-left": (eye_x, eye_y, eye_z),
        "eye-right": (-eye_x, eye_y, eye_z),
        "nose-base": (0.0, nose_base_y, nose_z),
        "mouth-line": (0.0, mouth_y, mouth_z),
        "chin": (0.0, chin_y, face_z * 0.85),
        "neck": (0.0, neck_y, 0.05 * chest_d),
        "shoulder-left": (shoulder_w * 0.5, shoulder_y, 0.0),
        "shoulder-right": (-shoulder_w * 0.5, shoulder_y, 0.0),
        "waist-left": (waist_w * 0.5, waist_y, 0.0),
        "waist-right": (-waist_w * 0.5, waist_y, 0.0),
        "hip-left": (hip_w * 0.5, leg_len, 0.0),
        "hip-right": (-hip_w * 0.5, leg_len, 0.0),
        "knee-left": (knee_x, knee_y, 0.0),
        "knee-right": (-knee_x, knee_y, 0.0),
        "ankle-left": (ankle_x, ankle_y, 0.0),
        "ankle-right": (-ankle_x, ankle_y, 0.0),
        "foot-left": (ankle_x, foot_y, 0.05 * height_m),
        "foot-right": (-ankle_x, foot_y, 0.05 * height_m),
    }


def _lerp(start: float, end: float, fraction: float) -> float:
    clamped = min(1.0, max(0.0, fraction))
    return start + (end - start) * clamped


def front_width_fraction(t: float, values: Mapping[str, float]) -> float:
    """Approximate frontal silhouette width at normalized height `t` (0 sole, 1 crown), / stature."""
    resolved = _resolve_values(values)
    head_fraction = resolved["headHeight"] / 100.0
    leg_fraction = resolved["legLength"] / 100.0
    shoulder = resolved["shoulderWidth"] / 100.0
    hip = resolved["hipWidth"] / 100.0
    waist = hip * resolved["waistHipRatio"] / 100.0
    face = head_fraction * resolved["faceWidth"] / 100.0
    neck_len = 0.3 * head_fraction
    chin_t = 1.0 - head_fraction
    shoulder_t = chin_t - neck_len
    leg_t = leg_fraction
    torso_span = max(1e-6, shoulder_t - leg_t)
    waist_t = leg_t + 0.42 * torso_span
    if t <= leg_t:
        bottom = max(0.02, 0.45 * hip)
        return _lerp(bottom, 0.9 * hip, t / max(1e-6, leg_t))
    if t <= waist_t:
        return _lerp(hip, waist, (t - leg_t) / max(1e-6, waist_t - leg_t))
    if t <= shoulder_t:
        return _lerp(waist, shoulder, (t - waist_t) / max(1e-6, shoulder_t - waist_t))
    if t <= chin_t:
        return _lerp(shoulder, max(0.02, 0.32 * face), (t - shoulder_t) / max(1e-6, chin_t - shoulder_t))
    return face


def side_width_fraction(t: float, values: Mapping[str, float]) -> float:
    """Approximate side silhouette depth at normalized height `t`, divided by stature."""
    resolved = _resolve_values(values)
    head_fraction = resolved["headHeight"] / 100.0
    leg_fraction = resolved["legLength"] / 100.0
    hip = resolved["hipWidth"] / 100.0
    chest = resolved["chestDepth"] / 100.0
    waist = hip * resolved["waistHipRatio"] / 100.0
    face = head_fraction * resolved["faceWidth"] / 100.0
    neck_len = 0.3 * head_fraction
    chin_t = 1.0 - head_fraction
    shoulder_t = chin_t - neck_len
    leg_t = leg_fraction
    torso_span = max(1e-6, shoulder_t - leg_t)
    waist_t = leg_t + 0.42 * torso_span
    hip_depth = max(0.02, 0.75 * hip)
    waist_depth = max(0.02, 0.75 * waist)
    neck_depth = max(0.015, 0.35 * face)
    head_depth = max(0.03, 0.85 * head_fraction)
    if t <= leg_t:
        return _lerp(max(0.01, 0.35 * hip), hip_depth, t / max(1e-6, leg_t))
    if t <= waist_t:
        return _lerp(hip_depth, waist_depth, (t - leg_t) / max(1e-6, waist_t - leg_t))
    if t <= shoulder_t:
        return _lerp(waist_depth, max(waist_depth, chest), (t - waist_t) / max(1e-6, shoulder_t - waist_t))
    if t <= chin_t:
        return _lerp(max(waist_depth, chest), neck_depth, (t - shoulder_t) / max(1e-6, chin_t - shoulder_t))
    return head_depth


def predict_profiles(values: Mapping[str, float], bands: int = DEFAULT_BANDS) -> dict[str, list[float]]:
    """Sample the front (lateral width) and side (depth) silhouette profiles at band centres."""
    if not isinstance(bands, int) or isinstance(bands, bool) or bands <= 0:
        raise ValueError(f"bands must be a positive integer, got {bands!r}")
    resolved = _resolve_values(values)
    front: list[float] = []
    side: list[float] = []
    for index in range(bands):
        t = (index + 0.5) / bands
        front.append(front_width_fraction(t, resolved))
        side.append(side_width_fraction(t, resolved))
    return {"front": front, "side": side}


def normalize_profile(raw: Any, expected_bands: int | None = None, *, label: str = "profile") -> list[float]:
    """Validate a supplied silhouette profile (a list or `{ "widths": [...] }`)."""
    payload = raw
    if isinstance(raw, Mapping):
        payload = raw.get("widths")
        if raw.get("bands") is not None and isinstance(raw.get("bands"), int) and not isinstance(raw.get("bands"), bool):
            if isinstance(payload, list) and len(payload) != int(raw["bands"]):
                raise ValueError(f"{label}: bands declares {raw['bands']} but widths has {len(payload)} entries")
    if not isinstance(payload, list) or not payload:
        raise ValueError(f"{label} must be a non-empty list or an object with a non-empty widths list")
    widths: list[float] = []
    for index, value in enumerate(payload):
        width = _finite(value, f"{label}.widths[{index}]")
        if width < 0.0:
            raise ValueError(f"{label}.widths[{index}] must be non-negative, got {width}")
        widths.append(width)
    if expected_bands is not None and len(widths) != expected_bands:
        raise ValueError(f"{label} has {len(widths)} bands; expected {expected_bands}")
    return widths


def silhouette_profile_from_image(
    path: Path,
    bands: int = DEFAULT_BANDS,
) -> dict[str, Any]:
    """Extract a height-normalized silhouette width profile from a reference image."""
    from forge.stage1_intake.extract_pbr_evidence import build_foreground_mask, load_image  # noqa: PLC0415

    if not isinstance(bands, int) or isinstance(bands, bool) or bands <= 0:
        raise ValueError(f"bands must be a positive integer, got {bands!r}")
    image_path = Path(path).expanduser().resolve()
    width, height, pixels, load_warnings = load_image(image_path)
    mask, diagnostics, mask_warnings = build_foreground_mask(width, height, pixels)
    if any("not clearly isolated" in warning or "tiny" in warning for warning in mask_warnings):
        raise ValueError(
            f"cannot extract a silhouette profile from {image_path.name}: "
            + "; ".join(mask_warnings)
        )
    min_x = min_y = 1 << 30
    max_x = max_y = -1
    for y in range(height):
        row = y * width
        for x in range(width):
            if mask[row + x]:
                if x < min_x:
                    min_x = x
                if x > max_x:
                    max_x = x
                if y < min_y:
                    min_y = y
                if y > max_y:
                    max_y = y
    if max_y < 0:
        raise ValueError(f"no foreground silhouette found in {image_path}")
    subject_height = max_y - min_y + 1
    widths: list[float] = []
    for index in range(bands):
        # Band 0 is the bottom (feet); the last band is the top of the head.
        y_bottom = max_y + 1 - round(index * subject_height / bands)
        y_top = max_y + 1 - round((index + 1) * subject_height / bands)
        y_start = max(min_y, y_top)
        y_end = min(max_y + 1, max(y_start + 1, y_bottom))
        band_min = width
        band_max = -1
        for y in range(y_start, y_end):
            row = y * width
            for x in range(width):
                if mask[row + x]:
                    if x < band_min:
                        band_min = x
                    if x > band_max:
                        band_max = x
        widths.append(0.0 if band_max < 0 else (band_max - band_min + 1) / subject_height)
    return {
        "widths": widths,
        "bands": bands,
        "sourceImage": str(image_path),
        "imageWidth": width,
        "imageHeight": height,
        "warnings": list(load_warnings) + list(mask_warnings),
        "diagnostics": diagnostics,
    }


def parse_camera_descriptor(document: Any) -> CameraParameters:
    """Parse either a flat camera payload or a solve_camera_pose referenceCamera descriptor."""
    if not isinstance(document, Mapping):
        raise ValueError("camera descriptor must be a JSON object")
    root: Mapping[str, Any] = document.get("referenceCamera", document) if isinstance(document.get("referenceCamera"), Mapping) else document

    def scalar(container: Mapping[str, Any], key: str, label: str) -> float:
        value = container.get(key)
        if isinstance(value, Mapping):
            value = value.get("value")
        return _finite(value, label)

    width = root.get("imageWidth")
    height = root.get("imageHeight")
    fit = root.get("fit")
    camera_params = fit.get("cameraParameters") if isinstance(fit, Mapping) else None
    if isinstance(camera_params, Mapping):
        source = camera_params
        fov = scalar(source, "fovDegrees", "camera.fovDegrees")
        yaw = scalar(source, "yawDegrees", "camera.yawDegrees")
        pitch = scalar(source, "pitchDegrees", "camera.pitchDegrees")
        roll = scalar(source, "rollDegrees", "camera.rollDegrees")
        position_raw = source.get("position")
        if isinstance(position_raw, Mapping):
            position_raw = position_raw.get("hint")
    else:
        fov = scalar(root, "fovDegrees", "camera.fovDegrees")
        orientation = root.get("orientation") if isinstance(root.get("orientation"), Mapping) else root
        yaw = scalar(orientation, "yawDegrees", "camera.orientation.yawDegrees") if isinstance(orientation, Mapping) else math.nan
        pitch = scalar(orientation, "pitchDegrees", "camera.orientation.pitchDegrees") if isinstance(orientation, Mapping) else math.nan
        roll = scalar(orientation, "rollDegrees", "camera.orientation.rollDegrees") if isinstance(orientation, Mapping) else math.nan
        position = root.get("position")
        if isinstance(position, Mapping):
            position_raw = position.get("hint")
        else:
            position_raw = position if position is not None else root.get("positionHint")
    if not isinstance(position_raw, Sequence) or isinstance(position_raw, str | bytes) or len(position_raw) != 3:
        raise ValueError("camera position must be a three-number vector or position hint")
    position: Point3 = (
        _finite(position_raw[0], "camera.position[0]"),
        _finite(position_raw[1], "camera.position[1]"),
        _finite(position_raw[2], "camera.position[2]"),
    )
    if isinstance(width, bool) or not isinstance(width, int) or width <= 0:
        raise ValueError(f"camera imageWidth must be a positive integer, got {width!r}")
    if isinstance(height, bool) or not isinstance(height, int) or height <= 0:
        raise ValueError(f"camera imageHeight must be a positive integer, got {height!r}")
    return CameraParameters(width, height, fov, yaw, pitch, roll, position)


def parse_observed_landmarks(
    document: Any,
    *,
    image_width: int | None = None,
    image_height: int | None = None,
) -> dict[str, Point2]:
    """Read named 2D landmarks from an extract_landmarks document, normalized or in pixels."""
    if not isinstance(document, Mapping):
        raise ValueError("landmarks document must be a JSON object")
    block = document.get("landmarks2d") if isinstance(document.get("landmarks2d"), Mapping) else document
    if not isinstance(block, Mapping):
        raise ValueError("landmarks2d must be a JSON object")
    space = block.get("coordinateSpace", "normalized-image")
    if space not in {"normalized-image", "image-pixels", "pixels"}:
        raise ValueError(
            "landmarks2d.coordinateSpace must be normalized-image, image-pixels or pixels; "
            f"got {space!r}"
        )
    width = block.get("imageWidth", image_width)
    height = block.get("imageHeight", image_height)
    points_payload = block.get("points")
    flat_block = points_payload is None
    if flat_block:
        points_payload = block
    metadata_keys = {"coordinateSpace", "imageWidth", "imageHeight", "note", "width", "height"}
    points: dict[str, Point2] = {}
    if isinstance(points_payload, Mapping):
        entries: list[tuple[str, Any]] = [
            (str(name), value)
            for name, value in points_payload.items()
            if name not in metadata_keys
        ]
    elif isinstance(points_payload, list):
        entries = []
        for index, entry in enumerate(points_payload):
            if not isinstance(entry, Mapping):
                raise ValueError(f"landmarks2d.points[{index}] must be an object")
            name = entry.get("name", entry.get("id"))
            if not isinstance(name, str) or not name.strip():
                raise ValueError(f"landmarks2d.points[{index}] needs a name")
            entries.append((name, entry.get("point", [entry.get("x"), entry.get("y")])))
    else:
        raise ValueError("landmarks2d.points must be an object or an array of named points")

    for name, raw in entries:
        if raw is None:
            continue
        if isinstance(raw, Mapping):
            if "x" in raw and "y" in raw:
                raw = [raw.get("x"), raw.get("y")]
            else:
                continue
        if not isinstance(raw, Sequence) or isinstance(raw, str | bytes) or len(raw) != 2:
            raise ValueError(f"landmark {name!r} must be null or a two-number coordinate pair")
        x = _finite(raw[0], f"landmark {name!r}[0]")
        y = _finite(raw[1], f"landmark {name!r}[1]")
        if space == "normalized-image":
            if width is None or height is None:
                raise ValueError(
                    "normalized-image landmarks need imageWidth/imageHeight on the landmarks "
                    "document or the camera"
                )
            if isinstance(width, bool) or not isinstance(width, int | float) or isinstance(height, bool) or not isinstance(height, int | float) or width <= 0 or height <= 0:
                raise ValueError("imageWidth/imageHeight must be positive numbers")
            if not (0.0 <= x <= 1.0 and 0.0 <= y <= 1.0):
                raise ValueError(f"normalized landmark {name!r} must be within [0, 1], got [{x}, {y}]")
            points[name] = (x * float(width), y * float(height))
        else:
            points[name] = (x, y)
    if not points:
        raise ValueError("landmarks document contains no observed landmark points")
    return points


def evaluate_controls(
    values: Mapping[str, float],
    *,
    observed_landmarks: Mapping[str, Point2] | None = None,
    camera: CameraParameters | None = None,
    silhouette_profiles: Mapping[str, Sequence[float]] | None = None,
    bands: int = DEFAULT_BANDS,
    reprojection_scale_pixels: float = DEFAULT_REPROJECTION_SCALE_PIXELS,
) -> CharacterEvaluation:
    """Score one named-control candidate by landmark reprojection and silhouette gaps."""
    if reprojection_scale_pixels <= 0.0 or not math.isfinite(reprojection_scale_pixels):
        raise ValueError("reprojection_scale_pixels must be a positive finite number")
    if (observed_landmarks and camera is None):
        raise ValueError("camera is required to evaluate landmark reprojection")
    world_landmarks = template_landmarks(values)
    errors: dict[str, float] = {}
    errors_by_region: dict[str, list[float]] = {region: [] for region in REGION_NAMES}
    if observed_landmarks:
        matched: list[str] = []
        for name, observed in observed_landmarks.items():
            if name not in world_landmarks:
                continue
            projected = project_landmark(world_landmarks[name], camera)  # type: ignore[arg-type]
            if projected is None:
                return CharacterEvaluation(
                    INVALID_SCORE,
                    {region: INVALID_SCORE for region in REGION_NAMES},
                    None,
                    {region: INVALID_SCORE for region in REGION_NAMES},
                    {},
                    {},
                    {},
                )
            error = math.hypot(projected[0] - observed[0], projected[1] - observed[1])
            errors[name] = error
            errors_by_region[LANDMARK_REGIONS[name]].append(error)
            matched.append(name)
        if not matched and not silhouette_profiles:
            raise ValueError("no observed landmark name matches the template landmark names")
    if not errors and not silhouette_profiles:
        raise ValueError("nothing to fit: supply observed landmarks and/or silhouette profiles")

    region_scores: dict[str, float] = {}
    neighborhood: dict[str, float] = {}
    for region in REGION_NAMES:
        values_list = errors_by_region[region]
        if values_list:
            rms = math.sqrt(sum(item * item for item in values_list) / len(values_list))
            score = 1.0 / (1.0 + rms / reprojection_scale_pixels)
            region_scores[region] = score
            neighborhood[region] = score

    reprojection_rms: float | None = None
    reprojection_score: float | None = None
    if errors:
        reprojection_rms = math.sqrt(sum(item * item for item in errors.values()) / len(errors))
        reprojection_score = 1.0 / (1.0 + reprojection_rms / reprojection_scale_pixels)

    silhouette_gaps: dict[str, float] = {}
    silhouette_scores: dict[str, float] = {}
    predicted = predict_profiles(values, bands)
    if silhouette_profiles:
        for view in ("front", "side"):
            if view not in silhouette_profiles:
                continue
            observed_profile = normalize_profile(silhouette_profiles[view], bands, label=f"{view} silhouette")
            predicted_profile = predicted[view]
            gap = sum(abs(a - b) for a, b in zip(predicted_profile, observed_profile, strict=True)) / bands
            score = max(0.0, 1.0 - gap)
            silhouette_gaps[view] = gap
            silhouette_scores[view] = score
            neighborhood[f"{view}Silhouette"] = score

    weighted_components: list[tuple[float, float]] = []
    if reprojection_score is not None:
        weighted_components.append((reprojection_score, 0.5))
    if "front" in silhouette_scores:
        weighted_components.append((silhouette_scores["front"], 0.25))
    if "side" in silhouette_scores:
        weighted_components.append((silhouette_scores["side"], 0.25))
    total_weight = sum(weight for _score, weight in weighted_components)
    primary = sum(score * weight for score, weight in weighted_components) / total_weight
    return CharacterEvaluation(
        primary,
        neighborhood,
        reprojection_rms,
        region_scores,
        errors,
        silhouette_gaps,
        silhouette_scores,
    )


def _named_controls(payload: Mapping[str, Any]) -> list[NamedControl]:
    # Custom controls are preserved in the document but do not drive template landmarks or
    # silhouette profiles, so probing them would only consume the evaluation budget.
    return [
        NamedControl(
            name=record["name"],
            value=float(record["value"]),
            lower=float(record["min"]),
            upper=float(record["max"]),
            locked=bool(record["locked"]),
            unit=record["unit"],
        )
        for record in payload["controls"]
        if record["name"] in CANONICAL_CONTROLS
    ]


def _fitted_payload(
    payload: Mapping[str, Any],
    fit_values: Mapping[str, float],
    changed_names: set[str],
) -> dict[str, Any]:
    fitted = copy.deepcopy(dict(payload))
    for record in fitted["controls"]:
        name = record["name"]
        if name in fit_values:
            record["value"] = float(fit_values[name])
            if name in changed_names:
                record["source"] = "fit"
    return normalize_control_payload(fitted)


def fit_character_controls(
    controls_payload: Any,
    *,
    observed_landmarks: Mapping[str, Point2] | None = None,
    camera: CameraParameters | None = None,
    silhouette_profiles: Mapping[str, Sequence[float]] | None = None,
    bands: int = DEFAULT_BANDS,
    config: NamedFitConfig | None = None,
    protected_by_control: Mapping[str, Sequence[str]] | None = None,
    reprojection_scale_pixels: float = DEFAULT_REPROJECTION_SCALE_PIXELS,
) -> dict[str, Any]:
    """Run named-control fitting and return a JSON-ready report."""
    payload = normalize_control_payload(controls_payload)
    controls = _named_controls(payload)
    fit_config = config or NamedFitConfig()
    initial_values = {control.name: control.value for control in controls}
    initial_eval = evaluate_controls(
        initial_values,
        observed_landmarks=observed_landmarks,
        camera=camera,
        silhouette_profiles=silhouette_profiles,
        bands=bands,
        reprojection_scale_pixels=reprojection_scale_pixels,
    )
    protected = protected_by_control
    if protected is None:
        protected = {
            control.name: tuple(
                name for name in CONTROL_PROTECTED_NEIGHBORHOOD.get(control.name, ())
                if name in initial_eval.neighborhood
            )
            for control in controls
        }

    def objective(values: Mapping[str, float]) -> ProbeEvaluation:
        evaluated = evaluate_controls(
            values,
            observed_landmarks=observed_landmarks,
            camera=camera,
            silhouette_profiles=silhouette_profiles,
            bands=bands,
            reprojection_scale_pixels=reprojection_scale_pixels,
        )
        return ProbeEvaluation(evaluated.score, evaluated.neighborhood)

    fit_result = fit_named_controls(controls, objective, fit_config, protected_by_control=protected)
    final_values = fit_result.values()
    final_eval = evaluate_controls(
        final_values,
        observed_landmarks=observed_landmarks,
        camera=camera,
        silhouette_profiles=silhouette_profiles,
        bands=bands,
        reprojection_scale_pixels=reprojection_scale_pixels,
    )
    changed_names = {change.control for change in fit_result.changes}
    fitted = _fitted_payload(payload, final_values, changed_names)
    matched = sorted(
        name for name in (observed_landmarks or {}) if name in template_landmarks(final_values)
    )
    return {
        "schemaVersion": SCHEMA_VERSION,
        "kind": KIND,
        "controls": {
            "input": payload,
            "fitted": fitted,
        },
        "locked": fit_result.locked(),
        "fit": fit_result.to_json(),
        "initial": initial_eval.to_json(),
        "final": final_eval.to_json(),
        "changes": [change.to_json() for change in fit_result.changes],
        "landmarks": {
            "used": matched,
            "count": len(matched),
            "observedCount": len(observed_landmarks or {}),
        },
        "silhouette": {
            "bands": bands,
            "views": [view for view in ("front", "side") if silhouette_profiles and view in silhouette_profiles],
        },
        "note": (
            "Named-control fitting optimizes the code-generated template landmarks and silhouette "
            "profiles against the supplied view(s). A single view remains a plausibility check, not "
            "full multi-view measurement evidence."
        ),
    }


def _load_json(path: Path, label: str) -> Any:
    try:
        return json.loads(path.expanduser().read_text(encoding="utf-8"))
    except FileNotFoundError as error:
        raise ValueError(f"{label} does not exist: {path}") from error
    except json.JSONDecodeError as error:
        raise ValueError(f"{label} is not valid JSON: {path}") from error


def _format_summary(report: Mapping[str, Any]) -> str:
    lines = [
        f"character control fit: score {report['initial']['score']:.6f} -> {report['final']['score']:.6f}",
        f"status={report['fit']['status']} evaluations={report['fit']['evaluations']} "
        f"changes={len(report['changes'])} locked={', '.join(report['locked']) or '-'}",
    ]
    for change in report["changes"]:
        unit = change.get("unit") or ""
        lines.append(
            f"  - {change['control']}: {change['before']:g}{unit} -> {change['after']:g}{unit} "
            f"(score {change['scoreBefore']:.6f} -> {change['scoreAfter']:.6f})"
        )
    final = report["final"]
    if final.get("reprojectionRmsPixels") is not None:
        lines.append(f"  reprojection rms: {final['reprojectionRmsPixels']:.3f} px")
    for view, gap in final.get("silhouetteGaps", {}).items():
        lines.append(f"  {view} silhouette gap: {gap:.5f}")
    return "\n".join(lines)


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--controls", type=Path, help="named-controls JSON from named_controls.py init")
    source.add_argument("--spec", type=Path, help="character spec carrying preSpecAssessment.anatomy.controls")
    parser.add_argument("--landmarks", type=Path, help="anatomy/landmarks JSON from extract_landmarks.py")
    parser.add_argument("--camera", type=Path, help="reference camera JSON from solve_camera_pose.py")
    parser.add_argument("--front-profile", type=Path, help="front silhouette profile JSON")
    parser.add_argument("--front-image", type=Path, help="front reference image for profile extraction")
    parser.add_argument("--side-profile", type=Path, help="side silhouette profile JSON")
    parser.add_argument("--side-image", type=Path, help="side/profile reference image for profile extraction")
    parser.add_argument("--bands", type=int, help=f"silhouette bands (default: profile length or {DEFAULT_BANDS})")
    parser.add_argument("--out", type=Path, help="write the fit report JSON here")
    parser.add_argument("--controls-out", type=Path, help="write the fitted controls JSON here")
    parser.add_argument("--in-place", action="store_true", help="write fitted controls back into --spec")
    parser.add_argument("--max-iterations", type=int, default=20)
    parser.add_argument("--max-evaluations", type=int, default=200)
    parser.add_argument("--min-improvement", type=float, default=1e-9)
    parser.add_argument("--probe-fraction", type=float, default=0.05)
    parser.add_argument("--plateau-iterations", type=int, default=3)
    parser.add_argument("--neighborhood-tolerance", type=float, default=1e-9)
    parser.add_argument("--reprojection-scale-pixels", type=float, default=DEFAULT_REPROJECTION_SCALE_PIXELS)
    parser.add_argument("--seed", type=int)
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)

    try:
        if args.in_place and args.spec is None:
            raise ValueError("--in-place requires --spec")
        if (args.front_profile and args.front_image) or (args.side_profile and args.side_image):
            raise ValueError("choose either a profile JSON or an image for each silhouette view")
        spec_document: dict[str, Any] | None = None
        if args.spec is not None:
            loaded = _load_json(args.spec, "spec")
            if not isinstance(loaded, dict):
                raise ValueError("spec must be a JSON object")
            spec_document = loaded
            assessment = spec_document.get("preSpecAssessment")
            anatomy = assessment.get("anatomy") if isinstance(assessment, Mapping) else None
            controls_payload = anatomy.get("controls") if isinstance(anatomy, Mapping) else None
            if controls_payload is None:
                raise ValueError(
                    "spec has no preSpecAssessment.anatomy.controls; create controls with "
                    "forge/stage2_spec/named_controls.py init and apply them first"
                )
        else:
            controls_payload = _load_json(args.controls, "controls")

        observed: dict[str, Point2] | None = None
        camera: CameraParameters | None = None
        if args.landmarks is not None:
            if args.camera is None:
                raise ValueError("--camera is required with --landmarks")
            camera = parse_camera_descriptor(_load_json(args.camera, "camera"))
            observed = parse_observed_landmarks(
                _load_json(args.landmarks, "landmarks"),
                image_width=camera.image_width,
                image_height=camera.image_height,
            )
        elif args.camera is not None:
            camera = parse_camera_descriptor(_load_json(args.camera, "camera"))
        if observed is None and not any(
            (args.front_profile, args.front_image, args.side_profile, args.side_image)
        ):
            raise ValueError("supply --landmarks and/or a front/side silhouette profile or image")

        raw_profiles: dict[str, list[float]] = {}
        for view, profile_path in (("front", args.front_profile), ("side", args.side_profile)):
            if profile_path is not None:
                raw_profiles[view] = normalize_profile(
                    _load_json(profile_path, f"{view} silhouette profile"), label=f"{view} silhouette"
                )
        resolved_bands = args.bands
        if resolved_bands is None:
            lengths = {len(widths) for widths in raw_profiles.values()}
            if len(lengths) > 1:
                raise ValueError("front and side silhouette profiles must have the same number of bands")
            resolved_bands = next(iter(lengths)) if lengths else DEFAULT_BANDS
        elif raw_profiles:
            for view, widths in raw_profiles.items():
                if len(widths) != resolved_bands:
                    raise ValueError(f"{view} silhouette profile has {len(widths)} bands; expected {resolved_bands}")

        silhouette_profiles: dict[str, list[float]] = {}
        silhouette_evidence: dict[str, Any] = {}
        for view, widths in raw_profiles.items():
            silhouette_profiles[view] = widths
            silhouette_evidence[view] = {"kind": "profile", "bands": len(widths)}
        for view, image_path in (("front", args.front_image), ("side", args.side_image)):
            if image_path is None:
                continue
            extracted = silhouette_profile_from_image(image_path, resolved_bands)
            silhouette_profiles[view] = list(extracted["widths"])
            silhouette_evidence[view] = {
                "kind": "image",
                "sourceImage": extracted["sourceImage"],
                "bands": extracted["bands"],
                "warnings": extracted["warnings"],
            }

        config = NamedFitConfig(
            max_iterations=args.max_iterations,
            max_evaluations=args.max_evaluations,
            min_improvement=args.min_improvement,
            probe_fraction=args.probe_fraction,
            plateau_iterations=args.plateau_iterations,
            neighborhood_tolerance=args.neighborhood_tolerance,
            seed=args.seed,
        )
        report = fit_character_controls(
            controls_payload,
            observed_landmarks=observed,
            camera=camera,
            silhouette_profiles=silhouette_profiles or None,
            bands=resolved_bands,
            config=config,
            reprojection_scale_pixels=args.reprojection_scale_pixels,
        )
        report["evidence"] = {
            "landmarks": args.landmarks.name if args.landmarks else None,
            "camera": args.camera.name if args.camera else None,
            "silhouette": silhouette_evidence,
        }
        if args.in_place and spec_document is not None:
            updated_spec = apply_controls_to_spec(spec_document, report["controls"]["fitted"])
            target = args.spec.expanduser().resolve()
            target.write_text(json.dumps(updated_spec, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            report["appliedSpec"] = str(target)
        if args.out is not None:
            out_path = args.out.expanduser().resolve()
            out_path.parent.mkdir(parents=True, exist_ok=True)
            out_path.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        if args.controls_out is not None:
            controls_out = args.controls_out.expanduser().resolve()
            controls_out.parent.mkdir(parents=True, exist_ok=True)
            controls_out.write_text(
                json.dumps(report["controls"]["fitted"], indent=2, ensure_ascii=False) + "\n",
                encoding="utf-8",
            )
    except (NamedControlError, FitInputError, ValueError, OSError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2

    if args.json:
        print(json.dumps(report, indent=2, ensure_ascii=False))
    else:
        print(_format_summary(report))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
