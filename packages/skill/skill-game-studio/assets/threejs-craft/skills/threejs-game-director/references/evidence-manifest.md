# Current-Run Evidence

The manifest declares what one verification pass must capture. It checks coverage and file existence, not artistic quality, gameplay correctness, or whether an acknowledged state was implemented faithfully. Inspect the pictures, exercise real input, and check motion when animation matters.

## Declare the Capture Set

Choose states and viewports from the change before capturing. A full desktop/mobile game needs active play in both plus relevant failure, late-game, or stress states. A narrow desktop HUD fix can use only the affected desktop state. Do not drop a required entry because its capture failed. Use a fresh run ID and output directory when code or assets change; never relabel old reports as new evidence.

Write `production/qa/evidence/evidence.json` in the game project:

```json
{
  "version": 1,
  "runId": "pass-1",
  "captures": [
    { "mode": "desktop", "state": "active-play" },
    { "mode": "mobile", "state": "active-play" }
  ],
  "artifacts": ["assets/models/hero.glb", "production/qa/evidence/pass-1/locomotion.webm"]
}
```

`captures` must be nonempty, with distinct viewport/state pairs. `mode` is `desktop` or `mobile`. `state` is an exact hook state or explicitly `null` for an uncontrolled current-view capture; null does not prove active play or a boss encounter. `artifacts` is optional: declare only files this change actually requires. All relative paths resolve from the game project, not the manifest directory. Absolute paths and spaces are supported; project-relative paths are more portable.

The verification run owns the studio's evidence locations. It rewrites each capture's `report` into `production/qa/evidence/<runId>/<mode>-<state>.json` (or `<mode>-current-view.json`), writes the screenshot beside it, and leaves the manifest on disk with those paths. A report path declared anywhere else is replaced, because the studio's scan, QA view and stage gate read `production/qa/evidence/`.

## Run the Pass

From the project with its server running:

```bash
python3 <base>/scripts/verify_evidence.py . \
  --url http://127.0.0.1:5188 --seed 42
```

`<base>` is this skill's reported base directory (the game director entry). The run captures every declared pair in one browser, validates the declared reports with `check_evidence.py`, and writes `production/qa/smoke-<date>-<runId>.md` with the run ID and a full-run `Verdict: PASS` line. A missing, blank or error-recording capture, a validator failure or a missing toolchain records `Verdict: FAIL` and exits non-zero; it never records a pass. The run writes no quick-run marker, and the stage gate does not grade a quick report as a pass.

To recapture or re-check the declared set without the driver, run the tools directly:

```bash
node <base>/../threejs-qa-release/scripts/inspect-threejs-canvas.mjs \
  --manifest production/qa/evidence/evidence.json --url http://127.0.0.1:5188 --seed 42
python3 <base>/scripts/check_evidence.py . --manifest production/qa/evidence/evidence.json
```

The inspector writes each report to its declared path, with the screenshot beside it (same name, `.png`), and prints one summary line per capture. Without `--manifest`, its default output is `production/qa/evidence/canvas-inspection`. Screenshots are saved at CSS pixel size, so a mobile capture is 390 px wide rather than device resolution.

A named state calls and awaits `setState(name)`. The hook must finish scene setup and return `{ state: name }`. Named captures also require `setPausedForScreenshot(paused)`, which immediately stops simulation/state transitions while rendering continues. The inspector freezes immediately after setup, then awaits visual stabilization and rendered frames within a bounded preparation timeout. Missing hooks, unknown states, timeouts, or mismatched acknowledgments fail. Explicit `--seed` likewise requires a working seed hook. Implement hooks for real project states instead of faking acknowledgments. The inspector records `state`, `requestedState`, `appliedState`, and `runId` alongside existing diagnostics, pixel metrics, and screenshot paths.

Run the standalone inspector from the game directory. It resolves Playwright and PNG dependencies from its own installation or that project's npm packages; if missing, install `@playwright/test` and `pngjs` in the game, then `npx playwright install --no-shell chromium`. No npm dependencies need to live inside the packaged skill directories.

The checker reads only declared reports and verifies run ID, viewport, state fields, successful nonblank inspection, absence of recorded browser errors, and nontrivial artifact files. Historical reports elsewhere are ignored. Motion clips belong in `artifacts`, but their animation quality still needs visual inspection. Builds, input tests, audio, collision, and performance require their own observations; this file checker cannot prove those ran.

## Reports and Legacy Use

Put detailed findings in `production/qa/test-evidence.md` and keep the user-facing close-out concise. Markdown artifact links may be absolute or project-relative; use angle brackets for paths with spaces or parentheses, such as `[motion](<production/qa/evidence/pass-1/hero motion.webm>)`.

Without `--manifest`, `check_evidence.py --report <report.md>` only checks that cited files exist and cannot prove freshness or capture coverage; add `--manifest` to scope it to the declared set. Without a flag, the checker uses `production/qa/evidence/evidence.json` when it exists.
