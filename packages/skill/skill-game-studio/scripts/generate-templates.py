"""Prepare the pinned Studio's authoring templates for native DSH retrieval."""
import argparse
import json
import re
import tarfile
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
PREFIX = ".claude/docs/templates/"
TARGET = BASE / "assets/game-studio/templates"

# These upstream assets describe their original runtime, or have a separately
# adapted DSH entry point. The unmodified versions remain in the pinned archive.
REFERENCE = {
    "SKILL-CONTRACT-TEMPLATE.md", "help-escalation.md",
    "help-where-you-are.md", "help-where-you-are-minimal.md", "session-state.md",
}
GROUPS = {
    "concept": "game-brief game-concept game-pillars pitch-document concept-doc-from-prototype start-paths",
    "design": "game-design-document systems-index level-design-document difficulty-curve economy-model faction-design design-doc-from-implementation quick-design-change quick-design-new-system quick-design-tuning",
    "content": "accessibility-requirements art-bible hud-design interaction-pattern-library narrative-character-sheet player-journey sound-bible ux-spec",
    "engine": "adoption-plan adoption-summary architecture-decision-record architecture-doc-from-code architecture-traceability technical-design-document",
    "qa": "bug-closure-record bug-report soak-test-protocol test-evidence test-plan prototype-report vertical-slice-report",
    "release": "certification-console certification-itch certification-none certification-steam certification-unknown changelog-internal changelog-template incident-response launch-checklist patch-notes-brief patch-notes-commentary release-checklist-template release-notes release-platform-requirements",
}
GROUP_OF = {key: group for group, names in GROUPS.items() for key in names.split()}


def entries(archive):
    for member in archive:
        if not member.isfile() or not member.name.startswith(PREFIX):
            continue
        path = Path(member.name.removeprefix(PREFIX))
        if path.name in REFERENCE or path.suffix not in {".md", ".yaml"}:
            continue
        if path.parent.as_posix() not in {".", "guidance"}:
            continue
        plain = archive.extractfile(member).read().decode("utf-8")
        yield member.name, path, plain


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    check = parser.parse_args().check
    migration = json.loads((BASE / "upstream/inventory.json").read_text(encoding="utf-8"))
    commit = json.loads((BASE / "upstream/upstream.json").read_text(encoding="utf-8"))["commit"]
    command_map = {
        row["path"].split("/")[2]: row["dshSkill"]
        for row in migration["workflows"] if row.get("dshSkill")
    }
    role_command = re.compile(r"(?<![\w:./-])/([\w-]+)(?![\w/.-])")
    path_map = {
        ".claude/genres/art-direction.md": "the game-studio-content workflow",
        ".claude/docs/coding-standards.md": "the project's coding standards",
        ".claude/docs/technical-preferences.md": "the Game Studio engine view",
    }
    with tarfile.open(BASE / "upstream/game-studios.tar.gz") as pinned:
        items = sorted(entries(pinned), key=lambda row: row[1].as_posix())

    def save(path, body):
        if check:
            if path.read_text(encoding="utf-8") != body:
                raise SystemExit(f"Generated Studio template is out of date: {path}")
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(body, encoding="utf-8")

    records = []
    for original, path, body in items:
        key = path.stem
        group = "guidance" if path.parts[0] == "guidance" else GROUP_OF.get(key, "production")
        body = role_command.sub(lambda match: command_map.get(match[1], match[0]), body)
        body = re.sub(r"\.claude/docs/templates/(?:guidance/)?([\w-]+)\.md",
                      lambda match: f"Game Studio template {match[1]}", body)
        for source, target in path_map.items():
            body = body.replace(source, target)
        if ".claude/" in body or "CLAUDE_PROJECT_DIR" in body:
            raise SystemExit(f"Unmapped original runtime reference in {original}")
        save(TARGET / path, body)
        records.append({"id": key, "group": group, "file": path.as_posix(), "upstream": original})

    pieces = {"revision": commit, "templates": records}
    save(TARGET / "catalog.json", json.dumps(pieces, indent=2) + "\n")


if __name__ == "__main__":
    main()
