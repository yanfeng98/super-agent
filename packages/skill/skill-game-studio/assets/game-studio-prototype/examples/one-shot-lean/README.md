# Beacon Field prototype

Copy this directory into your game workspace. Start a local server with `python3 -m http.server 8767 --bind 127.0.0.1`, then visit `http://127.0.0.1:8767/`. Press Enter to start, use the arrow keys to collect beacons, and press P to pause.

- `?seed=0` selects a repeatable run. The baseline seed lives in `assets/data/prototype.json`.
- `?scene=figures` frames the player and beacon for capture.
- `?manual=1&seed=0` exposes `window.game` for test drivers. Call `press('Enter')`, `hold('ArrowRight', true)`, `step(30)`, and `snapshot()` to record a half-second run.
- `?tune` opens a development panel on loopback. Try the values, export a patch, and attach the JSON to a Superagent Ticket.

In the Ticket worktree, run `node tune-config.mjs --check patch.json` to validate the proposal against the baseline, then `node tune-config.mjs --apply patch.json` to apply it. Rerun the agreed seeded input and commit `assets/data/prototype.json`. Review the tuning diff alongside the playtest evidence.

Run a named acceptance check against the reviewed Git commit. If the starter lives below the repository root, change to its directory in the check command.

```text
prototype-tuning: node tune-config.mjs --check --head
```

Run `node share.mjs --check` as the Ticket check for a shareable build. After review, `node share.mjs --export` writes a fresh `dist-*` directory from the committed snapshot. Serve that directory for playtests. Its `build.json` records the source commit and SHA-256 of each game file.

## Reproducible browser playtest

`playtest.json` defines a fixed seed and a sequence of keyboard actions with expected scenes and minimum scores. Run `node verify-playtest.mjs` with Playwright and Chromium available. If Playwright is provisioned separately, add `--playwright /path/to/playwright/index.mjs`. The runner repeats the input, compares it to a run without directional input, checks pause and result behavior, and verifies the figure canvas renders.

As a Superagent named check, run from the game directory and point to the installed bundle’s runner on the Executor.

```text
prototype-replay: node "/path/to/skill-game-studio/assets/game-studio-prototype/examples/one-shot-lean/verify-playtest.mjs" --head --brief --playwright "/path/to/playwright/index.mjs"
```

`--head` reads the source, tuning values and replay plan from Git. Set `--evidence <new-directory>` on a deliberate evidence run to save the result screenshot, figure screenshot and replay JSON. The screenshots are available for human review of readability and feel.

## Brief and text evidence

Add `--brief` to check the approved `brief.md` against `playtest-brief.json`. The brief checklist derives IDs from item order under Features, First minute, Challenge, Look and references, and the in-scope entries under Your systems. Map each item to a measured check or record `missing`, `broken`, or `not_assessed` with its reason. The starter example covers movement and score, start and pause, the result, and the figure marks. Record human feel and visual judgments in the Ticket review.

The Chromium check measures visible DOM labels and instrumented Canvas text on title and result screens at 960×680 and 390×844, plus the desktop figure screen. It flags text outside the viewport, sizes under 14 CSS pixels, contrast below 3:1, and overlaps covering at least a quarter of the smaller box. The optional `replay.json` includes measured text and the brief checklist.
