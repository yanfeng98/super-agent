"""Locate and report the opt-in GLB pipeline's third-party Python dependencies.

numpy and Pillow are user-side: the packaged skill is read-only resource material and the
standard-library forge pipeline deliberately carries no third-party packages. Every entry point that
imports them calls `require_modules` first, so a missing package is a named refusal with the install
command instead of an ImportError traceback or, worse, a stage that skips and lets the run exit 0.
"""

from __future__ import annotations

import importlib
import sys
from pathlib import Path

PACKAGE_DIR = Path(__file__).resolve().parents[1]
SETUP_SCRIPT = PACKAGE_DIR / "setup_env.sh"

# module name -> distribution name shown to the reader
MODULES = {
    "numpy": "numpy",
    "PIL": "Pillow",
}


def setup_instruction() -> str:
    """The exact command pair that installs the dependencies into the current workspace."""
    return (
        f'  {SETUP_SCRIPT} "$PWD/.img2threejs/glb-pipeline-venv"\n'
        '  export IMG2THREEJS_GLB_PIPELINE_PYTHON="$PWD/.img2threejs/glb-pipeline-venv/bin/python"'
    )


def missing(modules: tuple[str, ...]) -> list[str]:
    """Module names from *modules* that cannot be imported by this interpreter."""
    absent: list[str] = []
    for module in modules:
        try:
            importlib.import_module(module)
        except ImportError:
            absent.append(module)
    return absent


def require_modules(modules: tuple[str, ...] = ("numpy", "PIL")) -> None:
    """Exit 2 with the install command when a required module is missing."""
    absent = missing(modules)
    if not absent:
        return
    labels = ", ".join(MODULES.get(name, name) for name in absent)
    sys.stderr.write(
        f"glb_character_pipeline: required Python package(s) missing: {labels}.\n"
        "These are not bundled with dsh-img2threejs; install them in a workspace-local virtual\n"
        "environment and point IMG2THREEJS_GLB_PIPELINE_PYTHON at that interpreter:\n"
        f"{setup_instruction()}\n"
    )
    raise SystemExit(2)


def versions(modules: tuple[str, ...]) -> dict[str, str]:
    """Import each module and report its version; empty for a module that lacks one."""
    found: dict[str, str] = {}
    for module in modules:
        value = importlib.import_module(module)
        found[module] = str(getattr(value, "__version__", "unknown"))
    return found
