"""The bundled character plugin runs from the packaged skill with nothing installed.

The snapshot carries the plugin home under `plugin-home/`, so `animated-character` is a profile of
the packaged pipeline rather than an external install: its nine rig steps resolve to packaged
tools, its G1-G12 gate runs on a plain interpreter, and running either leaves the read-only skill
directory unchanged. These tests are the package-level proof; the plugin's own suite under
`plugin-home/plugins/character/tests` remains the authority for the checks themselves.
"""

from __future__ import annotations

import contextlib
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PLUGIN = ROOT / "plugin-home" / "plugins" / "character"
STATE = ROOT / "forge" / "state.py"

sys.path.insert(0, str(ROOT / "forge" / "_shared"))
sys.path.insert(0, str(ROOT / "forge" / "stage3_build"))

import run_gates  # noqa: E402
from domains import registered_domains  # noqa: E402
from workflow_state import new_state, save_state  # noqa: E402

EXPECTED_RIG_ORDER = [
    "rig-contract-read",
    "glb-rig-reference",
    "mesh-repair",
    "mesh-freeze",
    "rig-payload-validate",
    "rig-bind",
    "mesh-parity-verify",
    "clip-measure",
    "rig-gates",
]


@contextlib.contextmanager
def _isolated_home():
    """A temporary HOME and an unset IMG2_HOME, so no real plugin install leaks into a test."""
    with tempfile.TemporaryDirectory() as tmp:
        prior = {name: os.environ.get(name) for name in ("IMG2_HOME", "IMG2THREEJS_HOME", "HOME")}
        os.environ.pop("IMG2_HOME", None)
        os.environ.pop("IMG2THREEJS_HOME", None)
        os.environ["HOME"] = tmp
        try:
            yield Path(tmp)
        finally:
            for name, value in prior.items():
                if value is None:
                    os.environ.pop(name, None)
                else:
                    os.environ[name] = value


def _clean_env(home: Path, *, allow_bytecode: bool = False) -> dict[str, str]:
    env = {
        name: value
        for name, value in os.environ.items()
        if name not in ("IMG2_HOME", "IMG2THREEJS_HOME", "PYTHONDONTWRITEBYTECODE")
    }
    env["HOME"] = str(home)
    if not allow_bytecode:
        env["PYTHONDONTWRITEBYTECODE"] = "1"
    return env


def _full_payload() -> dict:
    """The plugin suite's own all-pass payload, built in a subprocess so it leaves no bytecode."""
    program = (
        "import json, sys; sys.path.insert(0, sys.argv[1]); "
        "from test_gate_rigging import full_payload; print(json.dumps(full_payload()))"
    )
    proc = subprocess.run(
        [sys.executable, "-c", program, str(PLUGIN / "tests")],
        capture_output=True,
        text=True,
        env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"},
    )
    if proc.returncode != 0:
        raise AssertionError(f"could not build the plugin fixture payload: {proc.stderr}")
    return json.loads(proc.stdout)


def _tree(root: Path) -> dict[str, bytes]:
    return {
        path.relative_to(root).as_posix(): path.read_bytes()
        for path in sorted(root.rglob("*"))
        if path.is_file()
    }


class BundledProfile(unittest.TestCase):
    def test_the_packaged_home_serves_animated_character_with_nothing_installed(self) -> None:
        with _isolated_home():
            entry = registered_domains()["animated-character"]
        self.assertEqual([step_id for step_id, _ in entry["rigSteps"]], EXPECTED_RIG_ORDER)
        self.assertEqual(entry["setupAnchorBefore"], "local-spec-search")
        commands = dict(entry["rigSteps"])
        for step_id in ("glb-rig-reference", "mesh-freeze", "rig-payload-validate", "clip-measure", "rig-gates"):
            self.assertIn(str(PLUGIN), commands[step_id], step_id)
            self.assertNotIn("{plugin_dir}", commands[step_id], step_id)

    def test_an_installed_copy_does_not_duplicate_or_override_the_packaged_domain(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            installed = Path(tmp)
            domain_dir = installed / "plugins" / "character"
            domain_dir.mkdir(parents=True)
            (installed / "plugins.json").write_text(
                json.dumps({"version": 1, "plugins": [{"id": "character"}]}), encoding="utf-8"
            )
            (domain_dir / "domain.json").write_text(
                json.dumps({
                    "id": "animated-character",
                    "setupAnchorBefore": "local-spec-search",
                    "rigSteps": [["installed-only", "Run the installed copy"]],
                }),
                encoding="utf-8",
            )
            prior = os.environ.get("IMG2_HOME")
            os.environ["IMG2_HOME"] = str(installed)
            try:
                entry = registered_domains()["animated-character"]
            finally:
                if prior is None:
                    os.environ.pop("IMG2_HOME", None)
                else:
                    os.environ["IMG2_HOME"] = prior
        self.assertEqual([step_id for step_id, _ in entry["rigSteps"]], EXPECTED_RIG_ORDER)


class GateExecution(unittest.TestCase):
    def test_the_packaged_gate_evaluates_every_check_and_passes_the_fixture(self) -> None:
        payload = _full_payload()
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            path = root / "rig-gate-payload.json"
            path.write_text(json.dumps(payload), encoding="utf-8")
            proc = subprocess.run(
                [sys.executable, str(PLUGIN / "tools" / "gate_rigging.py"), "--payload", str(path)],
                cwd=root,
                capture_output=True,
                text=True,
                env=_clean_env(root),
            )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        verdict = json.loads(proc.stdout)
        self.assertEqual(verdict["kind"], "img2.gate-verdict")
        self.assertEqual((verdict["gate"], verdict["plugin"], verdict["status"]), ("rigging", "character", "pass"))
        gates = verdict["evidence"]["gates"]
        self.assertEqual([gate["id"] for gate in gates], [f"G{index}" for index in range(1, 13)])
        self.assertEqual({gate["status"] for gate in gates}, {"pass"})

    def test_the_terminal_gate_sweep_runs_the_packaged_plugin(self) -> None:
        payload = _full_payload()
        with _isolated_home() as tmp:
            workspace = Path(tmp) / "workspace"
            workspace.mkdir()
            state = new_state("subject.glb", profile="animated-character", spec="spec.json")
            for entry in state["checklist"]:
                entry["status"] = "done"
                entry["evidence"] = ["fixture"]
            state["currentPass"] = "complete"
            state["status"] = "complete"
            state["currentStep"] = "complete"
            save_state(workspace / ".img2threejs" / "state.json", state)
            payload_path = workspace / ".img2" / "artifacts" / "character" / "rig-gate-payload.json"
            payload_path.parent.mkdir(parents=True)
            payload_path.write_text(json.dumps(payload), encoding="utf-8")

            results = run_gates.run_gates_for_workspace(workspace)

        self.assertIn("character", results)
        self.assertEqual(results["character"]["results"][0]["status"], "pass")


class ReadOnlySkillDirectory(unittest.TestCase):
    def test_a_packaged_character_run_writes_nothing_inside_the_skill_directory(self) -> None:
        payload = _full_payload()
        before = _tree(ROOT)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            workspace = root / "workspace"
            workspace.mkdir()
            payload_path = root / "rig-gate-payload.json"
            payload_path.write_text(json.dumps(payload), encoding="utf-8")
            env = _clean_env(root, allow_bytecode=True)
            for command in (
                [
                    sys.executable,
                    str(STATE),
                    "init",
                    "--state",
                    ".img2threejs/state.json",
                    "--reference",
                    "subject.glb",
                    "--profile",
                    "animated-character",
                    "--spec",
                    "spec.json",
                ],
                [sys.executable, str(PLUGIN / "tools" / "gate_rigging.py"), "--payload", str(payload_path)],
            ):
                result = subprocess.run(command, cwd=workspace, capture_output=True, text=True, env=env)
                self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(_tree(ROOT), before, "a packaged character run changed the read-only skill directory")


class ExpectedDomains(unittest.TestCase):
    def test_the_manifest_lists_exactly_the_domains_the_registry_packages(self) -> None:
        """The manifest is what turns a missing registry or declaration into a named refusal, so a
        re-sync that adds or moves a packaged domain must update it or fail here."""
        expected = json.loads((ROOT / "plugin-home" / "expected-domains.json").read_text(encoding="utf-8"))
        registry = json.loads((ROOT / "plugin-home" / "plugins.json").read_text(encoding="utf-8"))
        declared: dict[str, str] = {}
        for row in registry["plugins"]:
            declaration = ROOT / "plugin-home" / "plugins" / row["id"] / "domain.json"
            if declaration.is_file():
                declared[row["id"]] = json.loads(declaration.read_text(encoding="utf-8"))["id"]
        listed = {row["id"]: row["domain"] for row in expected["plugins"]}
        self.assertEqual(listed, declared)


if __name__ == "__main__":
    unittest.main()
