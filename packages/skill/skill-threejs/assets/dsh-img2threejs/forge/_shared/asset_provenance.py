"""Validate asset provenance records and the explicit generative-assist marker.

A generated or imported mesh is never presented as a procedural Three.js factory.  The
`generativeAssist` block records that an external mesh assisted the build, and the `asset-provenance`
record carries where the asset came from (method, provider, model, task) and under what license it
may be used.  A mesh used only as a measurement reference keeps the delivered model procedural; a
generated mesh delivered as the final asset must set `meshSource: generative` and `role:
delivered-asset`.
"""

from __future__ import annotations

import hashlib
import re
from pathlib import Path
from typing import Any

SCHEMA_VERSION = 1
KIND = "asset-provenance"
MESH_SOURCES = frozenset({"procedural", "generative"})
ROLES = frozenset({"measurement-reference", "delivered-asset"})
ASSET_KINDS = frozenset({"mesh", "image", "rig", "animation", "texture"})
HEX_SHA256 = re.compile(r"^[0-9a-f]{64}$")


def sha256_file(path: Path) -> str:
    """Return the lowercase SHA-256 of one file."""
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _non_empty_string(value: Any) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _license_failures(license_record: Any, label: str) -> list[str]:
    failures: list[str] = []
    if not isinstance(license_record, dict):
        return [f"{label} must be an object with the license name or terms"]
    if not any(_non_empty_string(license_record.get(key)) for key in ("name", "spdx", "terms")):
        failures.append(f"{label} must name the license (spdx, name or terms)")
    for key in ("name", "spdx", "terms", "url", "notes", "attribution"):
        if license_record.get(key) is not None and not isinstance(license_record.get(key), str):
            failures.append(f"{label}.{key} must be a string")
    if "verified" in license_record and not isinstance(license_record.get("verified"), bool):
        failures.append(f"{label}.verified must be true or false")
    return failures


def validate_asset_provenance(
    record: Any,
    *,
    expected_sha256: str | None = None,
) -> list[str]:
    """Return the validation failures of one `asset-provenance` record."""
    failures: list[str] = []
    if not isinstance(record, dict):
        return ["asset provenance must be a JSON object"]
    if record.get("schemaVersion") != SCHEMA_VERSION:
        failures.append(f"asset provenance schemaVersion must be {SCHEMA_VERSION}")
    if record.get("kind") != KIND:
        failures.append(f"asset provenance kind must be {KIND!r}")

    mesh_source = record.get("meshSource")
    if mesh_source not in MESH_SOURCES:
        failures.append("asset provenance meshSource must be procedural or generative")
    assisted = record.get("generativeAssist")
    if not isinstance(assisted, bool):
        failures.append("asset provenance generativeAssist must be true or false")
        assisted = False
    if mesh_source == "generative" and assisted is not True:
        failures.append("generative mesh provenance must set generativeAssist=true")
    if mesh_source == "procedural" and assisted is not False:
        failures.append("procedural mesh provenance must set generativeAssist=false")

    role = record.get("role")
    if role not in ROLES:
        failures.append("asset provenance role must be measurement-reference or delivered-asset")

    method = record.get("method")
    if not _non_empty_string(method):
        failures.append("asset provenance method must be a non-empty string")
    elif mesh_source == "generative" and method.strip().lower() == "procedural":
        failures.append("generative mesh provenance cannot name a procedural method")

    asset = record.get("asset")
    recorded_sha: str | None = None
    if not isinstance(asset, dict):
        failures.append("asset provenance asset must be an object")
    else:
        recorded_sha = asset.get("sha256")
        if not isinstance(recorded_sha, str) or not HEX_SHA256.fullmatch(recorded_sha):
            failures.append("asset provenance asset.sha256 must be a lowercase SHA-256 digest")
        if expected_sha256 is not None and recorded_sha != expected_sha256:
            failures.append(
                "asset provenance sha256 does not match the probed file "
                f"({recorded_sha!r} != {expected_sha256!r})"
            )
        if asset.get("path") is not None and not isinstance(asset.get("path"), str):
            failures.append("asset provenance asset.path must be a string")
        if asset.get("kind") is not None and asset.get("kind") not in ASSET_KINDS:
            failures.append("asset provenance asset.kind is not a recognized asset kind")
        if asset.get("bytes") is not None and (
            not isinstance(asset.get("bytes"), int) or isinstance(asset.get("bytes"), bool) or asset["bytes"] < 0
        ):
            failures.append("asset provenance asset.bytes must be a non-negative integer")

    if mesh_source == "generative":
        for key in ("provider", "model"):
            if not _non_empty_string(record.get(key)):
                failures.append(f"generative mesh provenance requires a non-empty {key}")
        failures.extend(_license_failures(record.get("license"), "generative mesh provenance license"))
    elif record.get("license") is not None:
        failures.extend(_license_failures(record.get("license"), "asset provenance license"))

    task_id = record.get("taskId")
    if task_id is not None and not _non_empty_string(task_id):
        failures.append("asset provenance taskId must be a non-empty string when present")

    source_images = record.get("sourceImages")
    if source_images is not None:
        if not isinstance(source_images, list):
            failures.append("asset provenance sourceImages must be an array")
        else:
            for index, image in enumerate(source_images):
                label = f"asset provenance sourceImages[{index}]"
                if not isinstance(image, dict):
                    failures.append(f"{label} must be an object")
                    continue
                if not _non_empty_string(image.get("path")):
                    failures.append(f"{label}.path must be a non-empty string")
                if image.get("sha256") is not None and (
                    not isinstance(image.get("sha256"), str) or not HEX_SHA256.fullmatch(image["sha256"])
                ):
                    failures.append(f"{label}.sha256 must be a lowercase SHA-256 digest")
    return failures


def validate_generative_assist_block(
    block: Any,
    *,
    mesh_source: str = "procedural",
) -> list[str]:
    """Validate the spec's `generativeAssist` block against its declared `meshSource`."""
    failures: list[str] = []
    if mesh_source not in MESH_SOURCES:
        return ["meshSource must be procedural or generative"]
    if not isinstance(block, dict):
        return ["generativeAssist must be an object with enabled and provenance"]
    enabled = block.get("enabled")
    if not isinstance(enabled, bool):
        failures.append("generativeAssist.enabled must be true or false")
        enabled = False
    role = block.get("role")
    provenance = block.get("provenance")
    if not enabled:
        if mesh_source == "generative":
            failures.append("meshSource 'generative' requires generativeAssist.enabled=true")
        if role is not None:
            failures.append("generativeAssist.role must be omitted when generativeAssist.enabled is false")
        if provenance is not None:
            failures.append(
                "generativeAssist.provenance must be omitted when generativeAssist.enabled is false"
            )
        return failures
    if mesh_source == "generative":
        if role != "delivered-asset":
            failures.append(
                "meshSource 'generative' requires generativeAssist.role='delivered-asset'; "
                "a generated mesh cannot be delivered as procedural"
            )
    elif role != "measurement-reference":
        failures.append(
            "a procedural mesh with generativeAssist requires role='measurement-reference'; "
            "delivering the generated mesh directly requires meshSource='generative'"
        )
    if role not in ROLES:
        failures.append("generativeAssist.role must be measurement-reference or delivered-asset")
    if not isinstance(provenance, dict):
        failures.append("generativeAssist.provenance must carry the source asset provenance record")
        return failures
    failures.extend(
        f"generativeAssist.provenance: {failure}"
        for failure in validate_asset_provenance(provenance)
    )
    if mesh_source == "generative" and (
        provenance.get("meshSource") != "generative" or provenance.get("generativeAssist") is not True
    ):
        failures.append(
            "a delivered generative mesh requires provenance describing a generative asset "
            "(meshSource='generative', generativeAssist=true)"
        )
    if isinstance(role, str) and provenance.get("role") != role:
        failures.append(
            f"generativeAssist.role {role!r} disagrees with provenance role "
            f"{provenance.get('role')!r}"
        )
    return failures
