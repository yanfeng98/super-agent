#!/usr/bin/env python3
"""Generated-mesh provenance and explicit generativeAssist gating tests."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "forge"))
sys.path.insert(0, str(ROOT / "forge" / "_shared"))
sys.path.insert(0, str(ROOT / "forge" / "stage2_spec"))
sys.path.insert(0, str(ROOT / "forge" / "stage3_build"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from asset_provenance import (  # noqa: E402
    validate_asset_provenance,
    validate_generative_assist_block,
)
from generate_threejs_factory import generate  # noqa: E402
from new_sculpt_spec import apply_glb_probe, make_spec  # noqa: E402
from validate_sculpt_spec import validate_spec  # noqa: E402
from test_glb_reference import generated_provenance, write_png, write_triangle_glb  # noqa: E402

PROBE = ROOT / "forge" / "stage1_intake" / "probe_glb.py"
SPEC = ROOT / "forge" / "stage2_spec" / "new_sculpt_spec.py"


class ProbeProvenanceCliTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.glb = self.dir / "reference.glb"
        write_triangle_glb(self.glb)
        self.source_image = self.dir / "front.png"
        write_png(self.source_image)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_cli_flags_record_generative_assist_reference_and_provenance(self) -> None:
        out = self.dir / "glb-probe.json"
        provenance_out = self.dir / "provenance.json"
        proc = subprocess.run(
            [
                sys.executable, str(PROBE), str(self.glb),
                "--generative-assist", "--role", "measurement-reference",
                "--method", "image-to-3d", "--provider", "Tripo",
                "--model", "v3.5-20261108", "--task-id", "task-123",
                "--license", "Tripo provider terms", "--license-url", "https://example.test/terms",
                "--license-notes", "optional note",
                "--source-image", str(self.source_image),
                "--out", str(out), "--provenance-out", str(provenance_out),
            ],
            capture_output=True, text=True,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr + proc.stdout)
        probe = json.loads(out.read_text(encoding="utf-8"))
        self.assertEqual(probe["provenanceStatus"], "recorded")
        self.assertEqual(probe["meshSource"], "generative")
        self.assertIs(probe["generativeAssist"], True)
        self.assertEqual(probe["provenanceRole"], "measurement-reference")
        record = json.loads(provenance_out.read_text(encoding="utf-8"))
        self.assertEqual(record["kind"], "asset-provenance")
        self.assertEqual(record["asset"]["sha256"], probe["sha256"])
        self.assertEqual(record["provider"], "Tripo")
        self.assertEqual(record["license"]["name"], "Tripo provider terms")
        self.assertEqual(len(record["sourceImages"][0]["sha256"]), 64)
        self.assertEqual(validate_asset_provenance(record, expected_sha256=probe["sha256"]), [])

    def test_generated_mesh_without_license_is_accepted(self) -> None:
        proc = subprocess.run(
            [
                sys.executable, str(PROBE), str(self.glb),
                "--generative-assist", "--method", "image-to-3d",
                "--provider", "Tripo", "--model", "v3.5-20261108",
            ],
            capture_output=True, text=True,
        )
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        probe = json.loads(proc.stdout)
        self.assertEqual(probe["provenanceStatus"], "recorded")
        self.assertNotIn("license", probe["provenance"])
        self.assertEqual(validate_asset_provenance(probe["provenance"], expected_sha256=probe["sha256"]), [])

    def test_license_auxiliary_flags_require_a_license_name(self) -> None:
        proc = subprocess.run(
            [
                sys.executable, str(PROBE), str(self.glb),
                "--generative-assist", "--method", "image-to-3d",
                "--provider", "Tripo", "--model", "v3.5-20261108",
                "--license-url", "https://example.test/terms",
                "--license-notes", "optional note", "--license-verified",
            ],
            capture_output=True, text=True,
        )
        self.assertEqual(proc.returncode, 2, proc.stdout + proc.stderr)
        self.assertIn("--license is required when license metadata is supplied", proc.stdout + proc.stderr)

    def test_cli_flags_default_to_measurement_reference(self) -> None:
        proc = subprocess.run(
            [
                sys.executable, str(PROBE), str(self.glb),
                "--generative-assist", "--method", "image-to-3d",
                "--provider", "Tripo", "--model", "v3.5-20261108",
            ],
            capture_output=True, text=True,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr + proc.stdout)
        probe = json.loads(proc.stdout)
        self.assertEqual(probe["provenanceRole"], "measurement-reference")
        self.assertEqual(probe["provenance"]["role"], "measurement-reference")

    def test_provenance_file_cannot_be_combined_with_provenance_flags(self) -> None:
        provenance_path = self.dir / "provenance.json"
        provenance_path.write_text(json.dumps(generated_provenance(self.glb)), encoding="utf-8")
        proc = subprocess.run(
            [
                sys.executable, str(PROBE), str(self.glb),
                "--provenance", str(provenance_path), "--role", "measurement-reference",
            ],
            capture_output=True, text=True,
        )
        self.assertEqual(proc.returncode, 2, proc.stdout + proc.stderr)
        self.assertIn("cannot be combined", proc.stdout + proc.stderr)

    def test_non_object_asset_record_is_rejected(self) -> None:
        record = generated_provenance(self.glb)
        record["asset"] = "not-an-object"
        provenance_path = self.dir / "provenance.json"
        provenance_path.write_text(json.dumps(record), encoding="utf-8")
        proc = subprocess.run(
            [sys.executable, str(PROBE), str(self.glb), "--provenance", str(provenance_path)],
            capture_output=True, text=True,
        )
        self.assertEqual(proc.returncode, 2, proc.stdout + proc.stderr)
        self.assertIn("asset must be an object", proc.stdout + proc.stderr)

    def test_cli_provenance_file_is_revalidated_and_can_build_the_spec(self) -> None:
        provenance_path = self.dir / "provenance.json"
        provenance_path.write_text(json.dumps(generated_provenance(self.glb)), encoding="utf-8")
        probe_path = self.dir / "glb-probe.json"
        proc = subprocess.run(
            [
                sys.executable, str(PROBE), str(self.glb),
                "--provenance", str(provenance_path), "--out", str(probe_path),
            ],
            capture_output=True, text=True,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr + proc.stdout)

        spec_path = self.dir / "object-sculpt-spec.json"
        spec_proc = subprocess.run(
            [
                sys.executable, str(SPEC), "Reference Figure",
                "--glb-probe", str(probe_path), "--out", str(spec_path),
            ],
            capture_output=True, text=True,
        )
        self.assertEqual(spec_proc.returncode, 0, spec_proc.stderr + spec_proc.stdout)
        spec = json.loads(spec_path.read_text(encoding="utf-8"))
        self.assertEqual(spec["meshSource"], "procedural")
        self.assertTrue(spec["generativeAssist"]["enabled"])
        self.assertEqual(spec["generativeAssist"]["role"], "measurement-reference")
        self.assertEqual(spec["generativeAssist"]["provenance"]["provider"], "Tripo")
        errors, _warnings = validate_spec(spec)
        self.assertEqual(errors, [])
        generated = generate(spec, "blockout")
        self.assertIn('root.userData.meshSource = "procedural";', generated)
        self.assertIn('"enabled": true', generated)
        self.assertIn('"role": "measurement-reference"', generated)
        self.assertIn('"provider": "Tripo"', generated)

    def test_probe_rejects_delivered_asset_as_a_measurement_reference(self) -> None:
        probe_path = self.dir / "glb-probe.json"
        provenance_path = self.dir / "provenance.json"
        provenance_path.write_text(
            json.dumps(generated_provenance(self.glb, role="delivered-asset")), encoding="utf-8",
        )
        subprocess.run(
            [sys.executable, str(PROBE), str(self.glb), "--provenance", str(provenance_path), "--out", str(probe_path)],
            capture_output=True, text=True, check=True,
        )
        spec = make_spec("Reference Figure", None)
        with self.assertRaises(ValueError) as ctx:
            apply_glb_probe(spec, probe_path)
        self.assertIn("measurement-reference", str(ctx.exception))


class SpecProvenanceValidationTest(unittest.TestCase):
    def _spec(self) -> dict:
        return make_spec("Crate", None)

    def _record(self, **kwargs: object) -> dict:
        record = {
            "schemaVersion": 1,
            "kind": "asset-provenance",
            "meshSource": "generative",
            "generativeAssist": True,
            "role": kwargs.pop("role", "delivered-asset"),
            "method": "image-to-3d",
            "provider": "Tripo",
            "model": "v3.5-20261108",
            "taskId": "task-1",
            "asset": {"path": "models/crate.glb", "sha256": "a" * 64, "bytes": 1024, "kind": "mesh"},
        }
        record.update(kwargs)
        return record

    def test_generated_mesh_without_provenance_is_rejected(self) -> None:
        spec = self._spec()
        spec["meshSource"] = "generative"
        spec["generativeAssist"] = {"enabled": False}
        errors, _warnings = validate_spec(spec)
        self.assertTrue(any("generativeAssist.enabled=true" in error for error in errors), errors)

        spec = self._spec()
        spec["meshSource"] = "generative"
        spec["generativeAssist"] = {"enabled": True, "role": "delivered-asset"}
        errors, _warnings = validate_spec(spec)
        self.assertTrue(any("provenance" in error for error in errors), errors)

    def test_delivered_generated_mesh_requires_source_provenance(self) -> None:
        spec = self._spec()
        spec["meshSource"] = "generative"
        spec["generativeAssist"] = {
            "enabled": True,
            "role": "delivered-asset",
            "provenance": self._record(),
        }
        errors, _warnings = validate_spec(spec)
        self.assertEqual(errors, [], errors)
        generated = generate(spec, "blockout")
        self.assertIn('root.userData.meshSource = "generative";', generated)
        self.assertIn('"meshSource": "generative"', generated)
        self.assertNotIn("license", generated)

        licensed_spec = self._spec()
        licensed_spec["meshSource"] = "generative"
        licensed_spec["generativeAssist"] = {
            "enabled": True,
            "role": "delivered-asset",
            "provenance": self._record(license={"name": "optional license", "verified": True}),
        }
        self.assertEqual(validate_spec(licensed_spec)[0], [])
        self.assertIn('"optional license"', generate(licensed_spec, "blockout"))

        missing_provider = self._record()
        del missing_provider["provider"]
        self.assertTrue(
            any("provider" in failure for failure in validate_asset_provenance(missing_provider))
        )

    def test_delivered_asset_role_on_procedural_mesh_is_rejected(self) -> None:
        spec = self._spec()
        spec["meshSource"] = "procedural"
        spec["generativeAssist"] = {
            "enabled": True,
            "role": "delivered-asset",
            "provenance": self._record(role="delivered-asset"),
        }
        errors, _warnings = validate_spec(spec)
        self.assertTrue(
            any("measurement-reference" in error and "meshSource='generative'" in error for error in errors),
            errors,
        )

    def test_procedural_mesh_may_record_a_hand_authored_reference_provenance(self) -> None:
        spec = self._spec()
        spec["meshSource"] = "procedural"
        spec["generativeAssist"] = {
            "enabled": True,
            "role": "measurement-reference",
            "provenance": {
                "schemaVersion": 1,
                "kind": "asset-provenance",
                "meshSource": "procedural",
                "generativeAssist": False,
                "role": "measurement-reference",
                "method": "hand-authored",
                "asset": {"path": "refs/figure.glb", "sha256": "b" * 64, "bytes": 512, "kind": "mesh"},
            },
        }
        self.assertEqual(validate_generative_assist_block(spec["generativeAssist"], mesh_source="procedural"), [])
        errors, _warnings = validate_spec(spec)
        self.assertEqual(errors, [], errors)


if __name__ == "__main__":
    unittest.main()
