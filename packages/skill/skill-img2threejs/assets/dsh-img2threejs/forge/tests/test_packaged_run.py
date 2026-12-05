"""The packaged pipeline runs from a workspace through absolute paths under the skill root."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
STATE = ROOT / "forge" / "state.py"
NEXT = ROOT / "forge" / "next.py"


def tree(root: Path) -> dict[str, bytes]:
    """Every file under *root*, keyed by relative path, with its bytes."""
    return {
        path.relative_to(root).as_posix(): path.read_bytes()
        for path in sorted(root.rglob("*"))
        if path.is_file()
    }


class PackagedRunTest(unittest.TestCase):
    def test_init_and_next_name_the_first_action_from_a_temporary_workspace(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            workspace = Path(directory)
            state = workspace / ".img2threejs" / "state.json"
            init = subprocess.run(
                [
                    sys.executable,
                    str(STATE),
                    "init",
                    "--state",
                    str(state),
                    "--reference",
                    "reference.png",
                    "--profile",
                    "generic",
                    "--spec",
                    "object-sculpt-spec.json",
                ],
                cwd=workspace,
                capture_output=True,
                text=True,
            )
            self.assertEqual(init.returncode, 0, init.stderr)
            self.assertTrue(state.is_file(), "state.py init did not create the workspace state file")
            payload = json.loads(state.read_text(encoding="utf-8"))
            self.assertEqual(payload["status"], "active")
            self.assertEqual(payload["currentStep"], "image-analysis")

            following = subprocess.run(
                [sys.executable, str(NEXT), "--state", str(state)],
                cwd=workspace,
                capture_output=True,
                text=True,
            )
            self.assertEqual(following.returncode, 0, following.stderr)
            self.assertIn("LOCAL_STATE status=active step=image-analysis", following.stdout)
            self.assertIn(
                f"next command: Read {ROOT}/grimoire/intake/image_analysis.md", following.stdout
            )
            self.assertEqual(sorted(path.name for path in workspace.iterdir()), [".img2threejs"])

    def test_the_run_writes_nothing_inside_the_skill_directory(self) -> None:
        before = tree(ROOT)
        with tempfile.TemporaryDirectory() as directory:
            workspace = Path(directory)
            state = workspace / ".img2threejs" / "state.json"
            for command in (
                [
                    sys.executable,
                    str(STATE),
                    "init",
                    "--state",
                    str(state),
                    "--reference",
                    "reference.png",
                    "--profile",
                    "generic",
                    "--spec",
                    "object-sculpt-spec.json",
                ],
                [sys.executable, str(NEXT), "--state", str(state)],
            ):
                result = subprocess.run(command, cwd=workspace, capture_output=True, text=True)
                self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            tree(ROOT), before, "a packaged run changed the read-only skill directory"
        )


if __name__ == "__main__":
    unittest.main()
