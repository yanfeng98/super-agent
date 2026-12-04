#!/usr/bin/env python3
"""WS6 documentation and version metadata guard tests."""

from __future__ import annotations

import re
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
GRIMOIRE_BUILD = ROOT / "grimoire" / "build"
SKILL = ROOT / "SKILL.md"

# Both release paths anchor the version key at column zero: `scripts/release_metadata.py` with
# VERSION_PATTERN, and `.github/workflows/beta-release.yml` with an equivalent sed. Accept the
# stable and the beta spellings the beta workflow round-trips between.
SKILL_VERSION_PATTERN = re.compile(r"^version: (\d+\.\d+\.\d+(?:-beta\.\d+)?)$", re.MULTILINE)


class Ws6DocsTest(unittest.TestCase):
    def test_ws6_docs_exist(self) -> None:
        for relative_path in (
            "implicit_sdf_modeling.md",
            "visual_hull_reconstruction.md",
            "subdivision_surfaces.md",
        ):
            with self.subTest(relative_path=relative_path):
                self.assertTrue((GRIMOIRE_BUILD / relative_path).exists())

    def test_fitting_doc_mentions_divine_eye_loop(self) -> None:
        text = (GRIMOIRE_BUILD / "analysis_by_synthesis_fitting.md").read_text(encoding="utf-8")
        for marker in (
            "fit_against_divine_eye()",
            "correction_loop.decide()",
            "bestRawFidelity",
        ):
            with self.subTest(marker=marker):
                self.assertIn(marker, text)

    def test_skill_version_is_reachable_by_the_release_tooling(self) -> None:
        """Assert against the real SKILL.md, never a fixture.

        Nesting the key under a `metadata:` parent is valid YAML and reads fine to a human, so it
        survived review; both release paths then match nothing and abort -- the beta workflow with
        "SKILL.md must contain one supported version field", `release_metadata.py` with
        "must contain exactly one replaceable version". A fixture-only test cannot see that,
        because the fixture is the shape the tooling wants rather than the shape on disk.
        """
        match = SKILL_VERSION_PATTERN.search(SKILL.read_text(encoding="utf-8"))
        self.assertIsNotNone(
            match,
            "SKILL.md needs one unindented `version:` front-matter key for the release tooling",
        )


if __name__ == "__main__":
    unittest.main(verbosity=2)
