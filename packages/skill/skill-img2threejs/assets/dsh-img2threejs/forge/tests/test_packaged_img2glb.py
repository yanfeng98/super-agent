"""The packaged image-to-GLB plugin produces and verifies a GLB asset with nothing installed.

`plugin-home/plugins/img2glb/` is the upstream snapshot adapted to the packaged core: its tools
resolve `plugin-home/harness/img2_core`, write only into the caller's workspace, and set
`sys.dont_write_bytecode` so the read-only skill tree stays byte-identical. The offline `--probe`
path is pure standard library; the live TRELLIS call is out of scope here and needs network plus
user-side `gradio_client`/`huggingface_hub`.
"""

from __future__ import annotations

import contextlib
import json
import os
import struct
import subprocess
import sys
import tempfile
import unittest
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PLUGIN = ROOT / "plugin-home" / "plugins" / "img2glb"
PROBE = PLUGIN / "tools" / "img2glb.py"
GATE = PLUGIN / "tools" / "gate_glb_artifact.py"

sys.path.insert(0, str(ROOT / "forge" / "_shared"))

from domains import plugin_homes, registered_domains  # noqa: E402


def write_png(path: Path) -> None:
    def chunk(tag: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + tag + body + struct.pack(">I", zlib.crc32(tag + body) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)
    idat = zlib.compress(b"\x00\xff\x00\x00")
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b""))


def write_minimal_glb(path: Path) -> None:
    body = b"\x00" * 8
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"glTF" + struct.pack("<II", 2, 12 + len(body)) + body)


def tree(root: Path) -> dict[str, bytes]:
    return {
        path.relative_to(root).as_posix(): path.read_bytes()
        for path in sorted(root.rglob("*"))
        if path.is_file()
    }


@contextlib.contextmanager
def isolated_home():
    """A temporary HOME with no IMG2_HOME, so a real plugin install cannot contribute."""
    with tempfile.TemporaryDirectory() as tmp:
        prior = {name: os.environ.get(name) for name in ("HOME", "IMG2_HOME", "IMG2THREEJS_HOME")}
        os.environ["HOME"] = tmp
        os.environ.pop("IMG2_HOME", None)
        os.environ.pop("IMG2THREEJS_HOME", None)
        try:
            yield Path(tmp)
        finally:
            for name, value in prior.items():
                if value is None:
                    os.environ.pop(name, None)
                else:
                    os.environ[name] = value


def clean_env(home: Path) -> dict[str, str]:
    env = {
        name: value
        for name, value in os.environ.items()
        if name not in ("IMG2_HOME", "IMG2THREEJS_HOME", "PYTHONPATH", "PYTHONDONTWRITEBYTECODE")
    }
    env["HOME"] = str(home)
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    return env


class PackagedImg2Glb(unittest.TestCase):
    def test_the_plugin_manifest_and_registry_record_the_snapshot(self) -> None:
        manifest = json.loads((PLUGIN / "plugin.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["name"], "img2glb")
        self.assertEqual(manifest["capabilities"], [{"from": "image", "to": "glb"}])
        self.assertFalse((PLUGIN / "domain.json").exists(), "img2glb serves a capability, not a profile")
        registry = json.loads((ROOT / "plugin-home" / "plugins.json").read_text(encoding="utf-8"))
        row = next(row for row in registry["plugins"] if row["id"] == "img2glb")
        self.assertEqual(row["resolvedSha"], "6f7b62a26ca7025a373f1579876ce8e8fff5bb00")

    def test_the_packaged_home_serves_the_probe_and_the_gate_with_nothing_installed(self) -> None:
        before = tree(ROOT)
        with isolated_home() as home, tempfile.TemporaryDirectory() as tmp:
            workspace = Path(tmp)
            image = workspace / "photo.png"
            write_png(image)
            env = clean_env(home)

            probe = subprocess.run(
                [sys.executable, str(PROBE), "--probe", "--image", str(image), "--workspace", str(workspace)],
                capture_output=True, text=True, env=env,
            )
            self.assertEqual(probe.returncode, 0, probe.stderr)
            envelope = json.loads(probe.stdout)
            self.assertEqual(envelope["kind"], "img2.probe")
            self.assertEqual(envelope["wouldEmit"], [
                ".img2/artifacts/img2glb/photo.glb",
                ".img2/artifacts/img2glb/photo.report.json",
            ])
            state = json.loads((workspace / ".img2" / "state.json").read_text(encoding="utf-8"))
            self.assertEqual(state["plugins"]["img2glb"]["lastProbe"]["stem"], "photo")
            self.assertFalse((workspace / ".img2" / "artifacts").exists())

            write_minimal_glb(workspace / ".img2" / "artifacts" / "img2glb" / "photo.glb")
            gate = subprocess.run(
                [sys.executable, str(GATE), "--workspace", str(workspace), "--input", "photo.png"],
                capture_output=True, text=True, env=env,
            )
            self.assertEqual(gate.returncode, 0, gate.stderr)
            verdict = json.loads(gate.stdout)
            self.assertEqual(verdict["status"], "pass")
            self.assertEqual(verdict["plugin"], "img2glb")
        self.assertEqual(tree(ROOT), before, "running the packaged plugin changed the skill tree")

    def test_the_packaged_plugin_adds_no_domain_profile(self) -> None:
        with isolated_home():
            domains = registered_domains()
            homes = plugin_homes()
        self.assertIn("animated-character", domains)
        self.assertNotIn("img2glb", domains)
        self.assertEqual(homes[0], ROOT / "plugin-home")

    def test_the_vendored_core_carries_the_state_module_the_tools_import(self) -> None:
        core = ROOT / "plugin-home" / "harness" / "img2_core"
        for name in ("__init__.py", "paths.py", "gate_runner.py", "state.py"):
            self.assertTrue((core / name).is_file(), name)
        self.assertTrue((PLUGIN / "tools" / "_img2_local.py").is_file())
        self.assertIn("sys.dont_write_bytecode = True", PROBE.read_text(encoding="utf-8"))
        self.assertIn("sys.dont_write_bytecode = True", GATE.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
