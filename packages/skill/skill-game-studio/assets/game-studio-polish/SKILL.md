---
name: game-studio-polish
description: "Balance, performance, QA evidence and test health for a game in DSH."
user-invocable: true
---

Measure the game, prove the measurements, and keep the test estate honest. Every workflow here reads
the project's own data and evidence and writes a report or a test asset; none of them changes gameplay
values without an approved decision.

## Before any workflow

Read `game_studio_artifacts` with `view: settings` for the workflow tier, rigor and local overrides,
`view: engine` for the OS-aware build, run, test and smoke commands and the committed performance
budgets, and `view: artifacts` for what evidence already exists. A report that cannot read its input
says which input is missing instead of estimating.

The pinned upstream procedure is readable with `view: reference`, `reference: workflow:<name>`, which
also carries the report templates and the engine-specific guidance these steps cite.

## balance-check

1. Fix the balance domain: which system's numbers are under review.
2. Read the data files that hold those numbers and the design document that states their intent.
3. Compare measured values against intent: monotonicity, breakpoints, dominant strategies, dead
   options, and any value outside the documented range.
4. Report the findings with the values that produced them and a recommendation per finding. Balance
   findings are proposals; changing a value needs approval and a recorded reason.

## consistency-check

1. Load the entity registry and locate the GDDs in scope.
2. Scan for conflicts first: names, identifiers and values that differ between the registry and the
   documents.
3. Investigate only the conflicts the scan surfaced; do not re-read every document.
4. Report each conflict with both sources quoted.
5. Propose registry corrections separately from document corrections, and apply neither without
   approval.

## perf-profile

1. Resolve the budget enforcement mode from the project settings.
2. Fix the scope: one system or the whole frame.
3. Load the committed performance budgets (frame time, draw calls, memory, load time) for the target
   platform.
4. Analyse the code and the recorded captures for the costs that budget governs, naming the file and
   the call site of each hot path.
5. Report measured against budget, the headroom, and the highest-value fix. A profile without captures
   states that it is static analysis only.

## playtest-report

Two modes. `new` produces the empty report template for a session; `analyze <path>` turns existing
playtest notes into structured findings. The report covers session info, test focus, first
impressions, gameplay flow, usability and accessibility observations, bugs found, and quotes worth
keeping. Write it under `production/qa/playtests/`. Never invent an observation: an unanswered section
stays empty and is named in the summary.

## regression-suite

1. Load the systems index, the fixed-bug record and the existing suite manifest.
2. Map coverage over the critical paths and over every fixed bug.
3. Detect drift: paths without coverage, tests that no longer match a fixed bug, and bugs whose
   regression test was removed.
4. Write the report and the suite manifest under `tests/`, listing each test's path, the path or bug it
   guards, and the command that runs it.

## soak-test

1. Load the build's run commands and the stability risks the project records.
2. Define observation checkpoints: duration, sampling interval, the metrics to watch and the thresholds
   that fail the run.
3. Produce the protocol document: pre-session setup, the run, what to record at each checkpoint, and
   the stop conditions.
4. A soak result is evidence only when the protocol, the raw observations and the verdict are kept
   together under `production/qa/`.

## test-evidence-review

1. Load the stories in scope and locate their evidence files.
2. Review automated tests for what they actually assert: logic and integration coverage, not just
   execution.
3. Review manual evidence for visual and feel claims: captures, recordings, before/after pairs.
4. Report per story: evidence present, evidence adequate, and the gap named. A story with no evidence
   is not reviewed as passing.

## test-flakiness

1. Locate the CI or local test logs for the scope.
2. Parse the results per test across runs.
3. Identify flaky tests by failure pattern, not by a single failure.
4. Recommend the action per test: quarantine, fix, or remove with the reason.
5. Write the report under `production/qa/` and update the suite manifest when a test is quarantined.

## test-setup

1. Detect the engine, language and existing test state.
2. Present the plan before writing: directories, framework, CI workflow and the smoke seed.
3. Create the directory structure and the test runner configuration.
4. Add the CI workflow that runs the suite on the project's own commands.
5. Add one smoke test that proves the harness runs, then summarise what to run next.

## test-helpers

Generate assertion helpers in the project's own test framework: engine-specific fixtures for the
selected engine, plus domain helpers for the systems in scope. Never introduce a bare `assert()` or a
second assertion library. Announce every helper's purpose and the file it lands in; helpers that no
test uses are not added.

## team-polish

Delegate a polish pass through `game_studio_delegate` with the technical-artist, sound-designer and QA
presets: the brief names the systems, the acceptance bar, the captures to compare and the budget the
work must stay inside. Upstream pipeline: `workflow:team-polish`.

## team-qa

Delegate a QA pass through `game_studio_delegate` with the qa-tester and technical-director presets:
the brief names the build, the platforms, the critical paths, the evidence format and the verdict rule.
Upstream pipeline: `workflow:team-qa`.

Every delegation states the approved decision, the files or excerpts it needs, its constraints, the
permitted changes and the expected output, and keeps one writer per shared file.

## Upstream reference

The pinned upstream instruction for every workflow this skill routes is one `game_studio_artifacts` call away:
`view: reference`, `reference: workflow:<name>`. Read it when the guidance above does not settle a step — it
carries the original procedure, checklists, thresholds and tool commands, mapped onto DSH tools and approval.

- `balance-check` → `workflow:balance-check`
- `consistency-check` → `workflow:consistency-check`
- `perf-profile` → `workflow:perf-profile`
- `playtest-report` → `workflow:playtest-report`
- `regression-suite` → `workflow:regression-suite`
- `soak-test` → `workflow:soak-test`
- `team-polish` → `workflow:team-polish`
- `team-qa` → `workflow:team-qa`
- `test-evidence-review` → `workflow:test-evidence-review`
- `test-flakiness` → `workflow:test-flakiness`
- `test-helpers` → `workflow:test-helpers`
- `test-setup` → `workflow:test-setup`
