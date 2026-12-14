---
name: game-studio-verify
description: "Plan QA coverage and run the smoke gate before a QA hand-off."
user-invocable: false
disable-model-invocation: true
---

Decide what must be tested and prove that it ran. A smoke gate that cannot run is a rejection, and a
plan whose stories have no classification is not a plan.

## References

Another Game Studio skill named in this body is a packaged file, not a skill to load: read its `SKILL.md` and the heading this body names. Resolve a packaged reference path against this body's base directory: the catalog entry reports it when this body is loaded as a skill, and it is the directory containing this file when the body is read as a reference. Project paths under `design/`, `docs/` or `production/` resolve against the selected game workspace. Do not call the `skill` tool for another Game Studio skill. A reference that does not resolve is a missing reference: report the path and stop the workflow, and do not substitute a shorter flow or a guessed skill.

## Before any workflow

Read `game_studio_artifacts` with `view: settings` for the QA tier, `view: engine` for the exact test
and smoke commands of the target platform, and `view: artifacts` for the evidence already recorded. The
bundle ships no test runner: the project's own commands are the only ones that count.

The pinned upstream procedure is readable with `view: reference`, `reference: workflow:<name>`.

Engine project checks ship in the engine, design and release bodies: `../game-studio-engine/checks/`,
`../game-studio-design/checks/` and `../game-studio-release/checks/`. Run the checker the build needs,
record its exit code, and never report a skipped or unavailable checker as passed.

## qa-plan

<!-- verdict: qa-plan -->

1. Fix the scope: the sprint, milestone or feature under test.
2. Load its stories, their acceptance criteria and the classification rules.
3. Classify each story: logic, integration, visual/feel, UI, performance, accessibility — the class
   decides the evidence type.
4. Generate the plan: per story the checks, the platform, the evidence to keep and the owner. Save it
   under `production/qa/`.

## smoke-check

<!-- verdict: smoke-gate -->

1. Parse the requested scope and platform.
2. Detect the test setup the project has: runner, command, and whether it can run here.
3. Run the automated suite and record the exact command, the result and the failures.
4. Check coverage against the critical paths the plan names.
5. Run the manual smoke checks the build needs, capturing evidence for each.
6. Emit the gate verdict: `PASS` only when the suite ran and the critical paths passed, `FAIL` when the
   suite could not run or a critical path fails. A skipped check is not a pass.

## Web craft evidence

A Three.js build keeps one evidence chain. The Web craft route's `verify_evidence.py` (in the
`../threejs-craft/skills/threejs-game-director/SKILL.md` body, `threejs-game-director`, at
`../threejs-craft/skills/threejs-game-director/scripts/`)
writes the declared capture set to `production/qa/evidence/evidence.json`,
captures every viewport/state pair into `production/qa/evidence/<runId>/`, validates the reports and
screenshots with `check_evidence.py`, and records `production/qa/smoke-<date>-<runId>.md`. Read that dated
report in `smoke-check`: the stage gate grades the same file, a quick run never passes, and a missing node,
Python or Playwright Chromium is a named refusal rather than a skipped check. The scaffold's `npm run smoke`
and `npm run inspect:canvas` are the project-local entry points; read
`../threejs-craft/skills/threejs-game-director/SKILL.md` (`threejs-game-director`) when the craft route owns
the build.

## Upstream reference

The pinned upstream instruction for every workflow this skill routes is one `game_studio_artifacts` call away:
`view: reference`, `reference: workflow:<name>`. Read it when the guidance above does not settle a step — it
carries the original procedure, checklists, thresholds and tool commands, mapped onto DSH tools and approval.

- `qa-plan` → `workflow:qa-plan`
- `smoke-check` → `workflow:smoke-check`
