"""Domain profiles the base pipeline can run.

The base pipeline names no domain. It asks this registry what is available, and a domain contributes
its own steps, its own evidence collection and its own track. Each module in this package declares a
single `DOMAIN` mapping; registration is by presence, not by the base holding a list of names.

This is the extension point the CS2 extraction needs. Today both entries are in-repo. When a domain
moves out to a plugin, its module leaves this directory and the harness supplies the same mapping
instead -- the base pipeline does not change either way, which is the property being bought here.

Required keys:
    id                  the profile identifier a run is started with
Optional keys, each defaulting to "contributes nothing":
    setupSteps          ((step_id, command), ...) spliced into the setup phase
    setupAnchorBefore   base step id to splice before; required when setupSteps is non-empty
    passSteps           ((step_id, command), ...) spliced into every correction pass
    passAnchorBefore    base step id to splice before; required when passSteps is non-empty
    specCollection      an extra local-evidence collection to search
    referenceSubject    the `reference_set.py --subject` keyword for this domain's intake set;
                        defaults to `generic` (the stored subject of reference-set.json)
    rigSteps            ((step_id, command), ...) appended after the FINAL steps as the rig track;
                        no anchor -- the rig phase always follows the terminal steps (v1.5.2)
"""

from __future__ import annotations

import importlib.util
import json
import os
from pathlib import Path
from typing import Any, Final

_PACKAGE_DIR: Final = Path(__file__).resolve().parent
_EXPECTED_DOMAINS_FILE: Final = "expected-domains.json"

_REQUIRED: Final = ("id",)
_ALLOWED: Final = {
    "id",
    "setupSteps",
    "setupAnchorBefore",
    "passSteps",
    "passAnchorBefore",
    "specCollection",
    "referenceSubject",
    "rigSteps",
}


class DomainRegistryError(ValueError):
    pass


def _load_module(path: Path) -> Any:
    spec = importlib.util.spec_from_file_location(f"_img2_domain_{path.stem}", path)
    if spec is None or spec.loader is None:
        raise DomainRegistryError(f"cannot load domain module {path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _validate(entry: Any, source: Path) -> dict[str, Any]:
    if not isinstance(entry, dict):
        raise DomainRegistryError(f"{source.name}: DOMAIN must be a mapping")
    for key in _REQUIRED:
        if not entry.get(key):
            raise DomainRegistryError(f"{source.name}: DOMAIN is missing required key {key!r}")
    unknown = sorted(set(entry) - _ALLOWED)
    if unknown:
        # Refused rather than ignored: a typo'd key would otherwise silently contribute nothing.
        raise DomainRegistryError(f"{source.name}: DOMAIN has unknown key(s) {unknown}")
    subject = entry.get("referenceSubject")
    if subject is not None and (not isinstance(subject, str) or not subject.strip()):
        raise DomainRegistryError(f"{source.name}: referenceSubject must be a non-empty string")
    for steps_key, anchor_key in (("setupSteps", "setupAnchorBefore"), ("passSteps", "passAnchorBefore")):
        if entry.get(steps_key) and not entry.get(anchor_key):
            raise DomainRegistryError(f"{source.name}: {steps_key} needs {anchor_key}")
    return entry


def registered_domains() -> dict[str, dict[str, Any]]:
    """Every domain profile available to this run, keyed by id.

    Three sources, treated identically once loaded: modules in this package (in-repo domains),
    `domain.json` in the plugin home packaged with the skill, and `domain.json` in each plugin the
    user installed through the harness. A domain that moves between them changes nothing for the
    base pipeline -- that equivalence is the point of the registry.

    The packaged home is always read, so the bundled character plugin stays available on a machine
    that happens to have its own `$IMG2_HOME`. When both homes declare one domain id, the packaged
    copy is the built-in provider and the installed copy contributes nothing; without that rule a
    machine with the same plugin installed would turn every profile into the duplicate refusal.
    The packaged home is validated against `expected-domains.json`, so a registry or declaration it
    was built with but no longer carries is a named failure rather than a shorter profile list.
    """
    found: dict[str, dict[str, Any]] = {}

    def claim(entry: Any, source: Path) -> None:
        entry = _validate(entry, source)
        if entry["id"] in found:
            # Two providers claiming one id is ambiguous; the base must not pick one.
            raise DomainRegistryError(f"domain id {entry['id']!r} is declared twice")
        found[entry["id"]] = entry

    for path in sorted(_PACKAGE_DIR.glob("*.py")):
        if path.name == "__init__.py":
            continue
        module = _load_module(path)
        entry = getattr(module, "DOMAIN", None)
        if entry is None:
            raise DomainRegistryError(f"{path.name}: a domain module must declare DOMAIN")
        claim(entry, path)

    bundled = _bundled_home()
    bundled_ids: set[str] = set()
    if bundled is not None:
        expected = _expected_domains(bundled)
        for path, entry in _domains_from_home(bundled, expected):
            claim(entry, path)
            bundled_ids.add(entry["id"])

    for path, entry in _domains_from_home(_img2_home()):
        if entry.get("id") in bundled_ids:
            continue
        claim(entry, path)

    return found


def _img2_home() -> Path:
    return Path(os.environ.get("IMG2_HOME") or Path.home() / ".img2")


def _bundled_home() -> Path | None:
    """The plugin home copied beside this pipeline, when the snapshot carries one.

    Derived from this file rather than from `$IMG2_HOME`: the skill is relocated as one directory,
    and a home with neither a registry nor an expected-domains manifest contributes no bundled
    profile instead of failing every run. The manifest makes a home that lost its registry, or one
    of its domain declarations, still visible to the registry (see `_expected_domains`).
    """
    home = _PACKAGE_DIR.parents[2] / "plugin-home"
    if (home / "plugins.json").is_file() or (home / _EXPECTED_DOMAINS_FILE).is_file():
        return home
    return None


def _expected_domains(home: Path) -> dict[str, str]:
    """The plugin-id -> domain-id pairs a packaged home declares it must serve.

    A copied snapshot can lose its registry or one plugin's `domain.json` without any JSON error;
    the profile then vanished from the list with no trace. This manifest is the snapshot's own
    statement of what is required, so `_domains_from_home` can name the missing file instead of
    contributing one fewer domain. Only the packaged home has one; a user's `$IMG2_HOME` may
    legitimately hold any subset of plugins.
    """
    manifest = home / _EXPECTED_DOMAINS_FILE
    try:
        document = json.loads(manifest.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise DomainRegistryError(f"cannot read the packaged domain manifest at {manifest}: {exc}") from exc
    plugins = document.get("plugins") if isinstance(document, dict) else None
    if not isinstance(plugins, list):
        raise DomainRegistryError(f"{manifest}: expected a 'plugins' array")
    expected: dict[str, str] = {}
    for row in plugins:
        if not isinstance(row, dict):
            raise DomainRegistryError(f"{manifest}: every plugins row must be an object")
        plugin_id, domain_id = row.get("id"), row.get("domain")
        if not isinstance(plugin_id, str) or not plugin_id:
            raise DomainRegistryError(f"{manifest}: every plugins row needs a non-empty 'id'")
        if not isinstance(domain_id, str) or not domain_id:
            raise DomainRegistryError(f"{manifest}: plugin {plugin_id!r} needs a non-empty 'domain'")
        unknown = sorted(set(row) - {"id", "domain"})
        if unknown:
            raise DomainRegistryError(f"{manifest}: plugin {plugin_id!r} has unknown key(s) {unknown}")
        if plugin_id in expected:
            raise DomainRegistryError(f"{manifest}: plugin {plugin_id!r} is listed twice")
        expected[plugin_id] = domain_id
    return expected


def plugin_homes() -> tuple[Path, ...]:
    """Plugin homes this run reads registries from, packaged home first.

    The packaged home is always present in a complete snapshot; the selected `$IMG2_HOME` follows
    unless it is the same directory. A reader that needs per-plugin files (gates) uses the home it
    found the plugin in, because that same home holds the harness core the plugin resolves against.
    """
    homes: list[Path] = []
    bundled = _bundled_home()
    if bundled is not None:
        homes.append(bundled)
    external = _img2_home()
    if external != bundled:
        homes.append(external)
    return tuple(homes)


def _domains_from_home(home: Path, expected: dict[str, str] | None = None) -> list[tuple[Path, Any]]:
    """Domain declarations from the plugins registered in one plugin home.

    Reads the harness registry rather than globbing the plugins directory, so a checkout left behind
    by a removed plugin does not silently contribute steps. A plugin that ships no `domain.json`
    simply contributes no domain -- it may still provide capabilities.

    `expected` is the packaged home's manifest (`_expected_domains`). With it, a registry that is
    absent or does not register an expected plugin, and an expected plugin whose declaration is
    missing or declares another domain, are named packaging defects instead of a smaller profile
    list. The selected `$IMG2_HOME` passes none, because a user home may hold any subset.
    """
    registry = home / "plugins.json"
    if not registry.is_file():
        if expected:
            wanted = ", ".join(f"{plugin_id!r} ({domain_id!r})" for plugin_id, domain_id in expected.items())
            raise DomainRegistryError(
                f"the packaged plugin registry {registry} is missing, but {home / _EXPECTED_DOMAINS_FILE} "
                f"expects it to register {wanted}; the skill snapshot is incomplete"
            )
        return []
    try:
        rows = json.loads(registry.read_text(encoding="utf-8")).get("plugins") or []
    except (OSError, json.JSONDecodeError) as exc:
        raise DomainRegistryError(f"cannot read the plugin registry at {registry}: {exc}") from exc

    registered = {(row or {}).get("id") for row in rows}
    for plugin_id, domain_id in (expected or {}).items():
        if plugin_id not in registered:
            raise DomainRegistryError(
                f"{registry} does not register the packaged plugin {plugin_id!r}, whose domain "
                f"{domain_id!r} this snapshot expects; the skill snapshot is incomplete"
            )

    out: list[tuple[Path, Any]] = []
    for row in rows:
        plugin_id = (row or {}).get("id")
        if not plugin_id:
            continue
        declaration = home / "plugins" / plugin_id / "domain.json"
        if not declaration.is_file():
            if expected and plugin_id in expected:
                raise DomainRegistryError(
                    f"the packaged plugin {plugin_id!r} is registered in {registry} but its domain "
                    f"declaration {declaration} is missing; the skill snapshot is incomplete"
                )
            continue
        try:
            entry = json.loads(declaration.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise DomainRegistryError(f"cannot read {declaration}: {exc}") from exc
        if expected and plugin_id in expected:
            declared = entry.get("id") if isinstance(entry, dict) else None
            if declared != expected[plugin_id]:
                raise DomainRegistryError(
                    f"{declaration} declares domain {declared!r}, but {home / _EXPECTED_DOMAINS_FILE} "
                    f"expects {expected[plugin_id]!r}"
                )
        # Steps arrive as JSON arrays; the splice unpacks them as (id, command) pairs. {plugin_dir}
        # is resolved here, the same substitution the harness performs, so a checklist command a
        # plugin supplied is runnable from the workspace without the caller knowing where it lives.
        plugin_dir = str(declaration.parent)
        for key in ("setupSteps", "passSteps", "rigSteps"):
            if key in entry:
                try:
                    entry[key] = tuple(
                        (step_id, command.replace("{plugin_dir}", plugin_dir)) for step_id, command in entry[key]
                    )
                except (TypeError, ValueError, AttributeError) as exc:
                    # Unpacking used to run before validation, so a malformed row surfaced as a bare
                    # ValueError/AttributeError instead of an error naming the file at fault.
                    raise DomainRegistryError(
                        f"{declaration}: {key!r} rows must be [id, command] pairs of strings"
                    ) from exc
        out.append((declaration, entry))
    return out


def domain_profile(profile: str) -> dict[str, Any] | None:
    """The registered domain for `profile`, or None for the generic pipeline."""
    if profile == "generic":
        return None
    domains = registered_domains()
    if profile not in domains:
        known = ", ".join(sorted(["generic", *domains]))
        raise DomainRegistryError(
            f"no installed provider serves profile {profile!r}; available: {known}. "
            "Install the domain plugin that provides it, or start the run as generic."
        )
    return domains[profile]
