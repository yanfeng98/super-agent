#!/usr/bin/env python3
"""Prove this interpreter can run the opt-in GLB character pipeline.

Exits 0 and prints the imported versions when every requested package is present; exits 2 with the
workspace-local install commands otherwise. Run it before a build, and through the packaged
orchestrator (`build-character.sh`) automatically. It deliberately does not try to install anything:
the packages are user-side, and a silent install or a skipped stage is exactly the failure this
check exists to prevent.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))

from dependency_support import MODULES, missing, setup_instruction, versions  # noqa: E402

MINIMUM_PYTHON = (3, 11)


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--require",
        default="numpy,PIL",
        help="comma-separated Python module names that must import (default: numpy,PIL)",
    )
    return parser.parse_args(argv)


def main(argv: list[str]) -> int:
    args = parse_args(argv)
    modules = tuple(name.strip() for name in args.require.split(",") if name.strip())
    unknown = [name for name in modules if name not in MODULES]
    if unknown:
        print(
            f"check_dependencies: unsupported requirement name(s) {unknown}; "
            f"known: {', '.join(sorted(MODULES))}",
            file=sys.stderr,
        )
        return 2
    if sys.version_info < MINIMUM_PYTHON:
        print(
            "check_dependencies: the GLB character pipeline needs Python "
            f">= {MINIMUM_PYTHON[0]}.{MINIMUM_PYTHON[1]}; this interpreter is "
            f"{sys.version_info.major}.{sys.version_info.minor}.",
            file=sys.stderr,
        )
        return 2
    absent = missing(modules)
    if absent:
        labels = ", ".join(MODULES[name] for name in absent)
        print(
            f"check_dependencies: required Python package(s) missing: {labels}.\n"
            "They are not bundled with dsh-img2threejs. Install them in a workspace-local virtual\n"
            "environment and point IMG2THREEJS_GLB_PIPELINE_PYTHON at that interpreter:\n"
            f"{setup_instruction()}",
            file=sys.stderr,
        )
        return 2
    for module, version in versions(modules).items():
        print(f"{module} {version} ({sys.executable})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
