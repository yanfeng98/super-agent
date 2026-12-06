"""Every `grimoire/` and `docs/` path the router or a packaged script cites must exist.

The skill directory is a copied snapshot, so a partial copy has to fail here rather than in a
user's run. Test modules are excluded: their fixtures deliberately name paths that belong to a
domain plugin or to an upstream-only tree.
"""

from __future__ import annotations

import re
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
CITATION = re.compile(r"(?<![\w/.-])((?:grimoire|docs)/[A-Za-z0-9_.\-/]+)")
TRAILING_PUNCTUATION = ".,;:)]}\"'`*"


def cited_paths(text: str) -> set[str]:
    """Relative `grimoire/` and `docs/` paths named in one text, with prose punctuation removed."""
    found: set[str] = set()
    for match in CITATION.finditer(text):
        relative = match.group(1).rstrip(TRAILING_PUNCTUATION).split("#", 1)[0]
        if relative:
            found.add(relative)
    return found


def citation_sources(root: Path) -> dict[str, str]:
    """The router text and every packaged script, excluding the suite's own modules."""
    sources = {"SKILL.md": (root / "SKILL.md").read_text(encoding="utf-8")}
    for script in sorted(root.glob("forge/**/*.py")):
        relative = script.relative_to(root)
        if "tests" in relative.parts:
            continue
        sources[relative.as_posix()] = script.read_text(encoding="utf-8")
    return sources


def missing_citations(root: Path) -> list[str]:
    """Sorted ``source: path`` entries whose cited path is absent under *root*."""
    missing: list[str] = []
    for source, text in sorted(citation_sources(root).items()):
        for relative in sorted(cited_paths(text)):
            if not (root / relative).exists():
                missing.append(f"{source}: {relative}")
    return missing


class PackagedPathsTest(unittest.TestCase):
    def test_the_install_page_documents_the_packaged_build(self) -> None:
        """A re-sync that restores the upstream install page would tell the reader to run the
        `npx` installer and link the skill into host directories, which this bundle does not load."""
        page = (ROOT / "docs" / "INSTALL.md").read_text(encoding="utf-8")
        self.assertNotIn("npx --yes img2threejs", page)
        self.assertNotIn("~/.claude/skills", page)
        self.assertIn("## 1. Nothing to install", page)
        self.assertIn("setup_env.sh", page)

    def test_every_citation_resolves_inside_the_packaged_skill(self) -> None:
        self.assertEqual(
            missing_citations(ROOT),
            [],
            "the packaged router or a packaged script cites a path the snapshot does not carry",
        )

    def test_the_check_reports_a_citation_whose_target_is_absent(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "SKILL.md").write_text(
                "Read `grimoire/absent.md` before the gate.\n", encoding="utf-8"
            )
            self.assertEqual(missing_citations(root), ["SKILL.md: grimoire/absent.md"])


if __name__ == "__main__":
    unittest.main()
