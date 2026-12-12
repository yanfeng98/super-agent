#!/usr/bin/env python3
"""Run one Three.js evidence pass and record the studio's dated smoke verdict.

The pass reads the declared capture set, writes the manifest and run directory
under production/qa/evidence/, captures every declared viewport/state pair with
the canvas inspector, validates the captures with check_evidence.py, and writes
production/qa/smoke-<date>-<runId>.md. A failed capture or an unavailable
toolchain exits non-zero and records Verdict: FAIL; it never records a pass.

    python3 verify_evidence.py ./my-game --url http://127.0.0.1:5188
    python3 verify_evidence.py ./my-game --manifest production/qa/evidence/evidence.json

The run is the authority for the studio's evidence locations: every capture
report and its screenshot land in production/qa/evidence/<runId>/, and the
dated smoke report is the file the Game Studio stage gate grades.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
from datetime import date
from pathlib import Path

EVIDENCE_DIR = Path("production/qa/evidence")
SMOKE_DIR = Path("production/qa")
DEFAULT_MANIFEST = EVIDENCE_DIR / "evidence.json"
IDENTIFIER = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")

USAGE = (
    "Run one evidence pass: write the canonical manifest under "
    "production/qa/evidence/, capture every declared viewport/state pair, "
    "validate the captures, and write the dated smoke verdict."
)


def relative(path: Path, project: Path) -> str:
    """Return one workspace-relative path, or the absolute path when it escapes."""
    try:
        return path.resolve().relative_to(project).as_posix()
    except ValueError:
        return path.as_posix()


def validate_identifier(value: object, label: str) -> None:
    if not isinstance(value, str) or IDENTIFIER.fullmatch(value) is None:
        raise ValueError(f"{label} must be a 1-128 character identifier starting with a letter or digit")


def prepare_manifest(project: Path, manifest_path: Path) -> dict:
    """Rewrite the declared capture set into the studio's canonical evidence layout."""
    if not manifest_path.is_file():
        raise ValueError(
            f"write the capture set at {relative(manifest_path, project)} first "
            "(mode desktop|mobile and state name or null for each capture)"
        )
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except (OSError, ValueError, UnicodeDecodeError) as exc:
        raise ValueError(f"cannot read manifest {relative(manifest_path, project)}: {exc}") from exc
    if not isinstance(manifest, dict):
        raise ValueError("manifest must be a JSON object")
    if type(manifest.get("version")) is not int or manifest["version"] != 1:
        raise ValueError("manifest version must be 1")
    run_id = manifest.get("runId")
    validate_identifier(run_id, "manifest runId")
    captures = manifest.get("captures")
    if not isinstance(captures, list) or not captures:
        raise ValueError("manifest requires a nonempty captures list")

    seen: set[tuple[str, str | None]] = set()
    declared: list[tuple[dict, Path]] = []
    for index, capture in enumerate(captures):
        if not isinstance(capture, dict):
            raise ValueError(f"capture {index} must be an object")
        mode = capture.get("mode")
        if mode not in ("desktop", "mobile"):
            raise ValueError(f"capture {index} mode must be desktop or mobile")
        if "state" not in capture:
            raise ValueError(f"capture {index} requires state (a name or null)")
        state = capture["state"]
        if state is not None:
            validate_identifier(state, f"capture {index} state")
        key = (mode, state)
        if key in seen:
            raise ValueError(f"duplicate capture {mode}/{state or 'current-view'}")
        seen.add(key)
        name = f"{mode}-{state}" if state is not None else f"{mode}-current-view"
        declared.append((capture, EVIDENCE_DIR / run_id / f"{name}.json"))

    for capture, report in declared:
        capture["report"] = report.as_posix()
        # These are this run's own outputs; a stale report must not outlive a failed capture.
        for stale in (project / report, project / report.with_suffix(".png")):
            stale.unlink(missing_ok=True)

    manifest["captures"] = captures
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return manifest


def run(command: list[str], cwd: Path) -> tuple[int, str]:
    """Run one child tool from the game directory and return its exit code and output."""
    try:
        completed = subprocess.run(
            command, cwd=cwd, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, check=False
        )
    except OSError as exc:
        return 1, f"{exc}\n"
    output = completed.stdout or ""
    if output:
        print(output, end="" if output.endswith("\n") else "\n")
    return completed.returncode, output


def read_capture(project: Path, capture: dict) -> tuple[str, str]:
    """Return the PASS/FAIL status and detail for one declared capture report."""
    report = project / capture["report"]
    name = f"{capture['mode']}/{capture.get('state') or 'current-view'}"
    if not report.is_file():
        return "MISSING", f"{name}: report not written at {capture['report']}"
    try:
        data = json.loads(report.read_text(encoding="utf-8"))
    except (OSError, ValueError, UnicodeDecodeError) as exc:
        return "FAIL", f"{name}: cannot read report {capture['report']}: {exc}"
    result = data.get("result") if isinstance(data, dict) else None
    if not isinstance(result, dict) or result.get("ok") is not True:
        reason = result.get("reason") if isinstance(result, dict) else None
        return "FAIL", f"{name}: capture is not a non-blank canvas{'' if reason is None else f' ({reason})'}"
    for field in ("consoleErrors", "pageErrors"):
        errors = data.get(field, [])
        if not isinstance(errors, list) or errors:
            return "FAIL", f"{name}: recorded {field} {errors!r}"
    shot = data.get("screenshotPath")
    if not isinstance(shot, str) or not (project / shot).is_file():
        return "FAIL", f"{name}: screenshot missing or unreadable"
    return "PASS", f"{name}: {capture['report']} ({shot})"


def render_smoke(day: str, run_id: str, manifest_relative: str,
                 rows: list[tuple[str, str]], validator_code: int, refusal: str | None,
                 verdict: str) -> str:
    """Render the dated smoke report the Game Studio stage gate reads."""
    passed = sum(1 for status, _ in rows if status == "PASS")
    lines = [
        f"# Smoke Check {day} - {run_id}",
        "",
        f"- Date: {day}",
        f"- Run ID: {run_id}",
        "- Scope: full",
        f"- Manifest: {manifest_relative}",
        f"- Captures: {passed}/{len(rows)} passed",
        f"- Validator: {'passed' if validator_code == 0 else 'failed'}",
        "",
        "## Captures",
        "",
    ]
    lines.extend(f"- {status} {detail}" for status, detail in rows)
    lines.extend(["", "## Failures", ""])
    failures = [f"- {status} {detail}" for status, detail in rows if status != "PASS"]
    if validator_code != 0:
        failures.append("- The evidence validator rejected the declared capture set; see its output above.")
    if refusal is not None:
        failures.append(f"- {refusal}")
    lines.extend(failures or ["- None."])
    lines.extend(["", f"## Verdict: {verdict}", ""])
    return "\n".join(lines)


def write_smoke(project: Path, day: str, manifest: dict, manifest_path: Path,
                rows: list[tuple[str, str]], validator_code: int, refusal: str | None,
                verdict: str) -> Path:
    """Write the dated smoke report and return its path."""
    body = render_smoke(day, manifest["runId"], relative(manifest_path, project), rows, validator_code, refusal, verdict)
    smoke = project / SMOKE_DIR / f"smoke-{day}-{manifest['runId']}.md"
    smoke.parent.mkdir(parents=True, exist_ok=True)
    smoke.write_text(body, encoding="utf-8")
    return smoke


def refuse(project: Path, day: str, manifest: dict, manifest_path: Path, message: str) -> int:
    """Print a named refusal with its remedy and record the failed pass."""
    print(f"Evidence run refused: {message}", file=sys.stderr)
    rows = [read_capture(project, capture) for capture in manifest["captures"]]
    smoke = write_smoke(project, day, manifest, manifest_path, rows, 1, f"Toolchain: {message}", "FAIL")
    print(f"Evidence {relative(smoke, project)}: Verdict: FAIL", file=sys.stderr)
    return 1


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=USAGE)
    parser.add_argument("project", nargs="?", default=".", help="game project directory (default: .)")
    parser.add_argument(
        "--manifest",
        default=str(DEFAULT_MANIFEST),
        help=f"capture manifest, relative to the project (default: {DEFAULT_MANIFEST.as_posix()})",
    )
    parser.add_argument("--url", default="http://127.0.0.1:5188", help="running game URL (default: http://127.0.0.1:5188)")
    parser.add_argument("--seed", type=int, help="seed the game through its seed(N) test hook")
    parser.add_argument("--wait", type=int, help="settle milliseconds before each capture")
    parser.add_argument("--date", help="report date as YYYY-MM-DD (default: today)")
    parser.add_argument("--node", default="node", help="Node.js executable for the canvas inspector (default: node)")
    args = parser.parse_args(argv)

    project = Path(args.project).expanduser().resolve()
    if not project.is_dir():
        print(f"Not a directory: {project}", file=sys.stderr)
        return 1
    day = date.today().isoformat() if args.date is None else args.date
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", day) is None:
        print("--date must be YYYY-MM-DD", file=sys.stderr)
        return 1

    manifest_path = Path(args.manifest)
    if not manifest_path.is_absolute():
        manifest_path = project / manifest_path
    manifest_path = manifest_path.resolve()
    try:
        manifest = prepare_manifest(project, manifest_path)
    except (OSError, ValueError) as exc:
        print(f"Evidence run refused: {exc}", file=sys.stderr)
        return 1

    scripts = Path(__file__).resolve().parent
    inspector = scripts.parents[1] / "threejs-qa-release" / "scripts" / "inspect-threejs-canvas.mjs"
    validator = scripts / "check_evidence.py"
    node = shutil.which(args.node)
    if node is None:
        return refuse(project, day, manifest, manifest_path,
                      "node is required for the canvas inspector. Install Node.js from https://nodejs.org/ and rerun.")
    if not inspector.is_file():
        return refuse(project, day, manifest, manifest_path,
                      f"the packaged canvas inspector is missing at {inspector}")
    if not validator.is_file():
        return refuse(project, day, manifest, manifest_path,
                      f"the packaged evidence validator is missing at {validator}")

    command = [node, str(inspector), "--manifest", str(manifest_path), "--url", args.url]
    if args.seed is not None:
        command.extend(["--seed", str(args.seed)])
    if args.wait is not None:
        command.extend(["--wait", str(args.wait)])
    inspector_code, inspector_output = run(command, project)
    refusal = None
    if inspector_code != 0 and "Missing inspector dependency" in inspector_output:
        refusal = (
            "the canvas inspector toolchain is incomplete. Install @playwright/test and pngjs in the "
            "game project, then run `npx playwright install --no-shell chromium`, and rerun"
        )
        print(f"Evidence run refused: {refusal}; the pass is recorded as FAIL, never as a pass.",
              file=sys.stderr)
    validator_code, _ = run(
        [sys.executable or "python3", str(validator), str(project), "--manifest", str(manifest_path)],
        project,
    )

    rows = [read_capture(project, capture) for capture in manifest["captures"]]
    full = inspector_code == 0 and validator_code == 0 and refusal is None
    if full:
        full = all(status == "PASS" for status, _ in rows)
    smoke = write_smoke(project, day, manifest, manifest_path, rows, validator_code, refusal,
                        "PASS" if full else "FAIL")
    print()
    print(f"Evidence {relative(smoke, project)}: Verdict: {'PASS' if full else 'FAIL'}")
    return 0 if full else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
