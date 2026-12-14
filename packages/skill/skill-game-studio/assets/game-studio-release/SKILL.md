---
name: game-studio-release
description: "Release and launch readiness: checklists, gates and the release team pass."
user-invocable: false
disable-model-invocation: true
---

Prove the build is ready before it ships: the checklists read the project's own evidence, and a
checklist item without evidence is reported as unproven, never assumed.

## References

Another Game Studio skill named in this body is a packaged file, not a skill to load: read its `SKILL.md` and the heading this body names. Resolve a packaged reference path against this body's base directory: the catalog entry reports it when this body is loaded as a skill, and it is the directory containing this file when the body is read as a reference. Project paths under `design/`, `docs/` or `production/` resolve against the selected game workspace. Do not call the `skill` tool for another Game Studio skill. A reference that does not resolve is a missing reference: report the path and stop the workflow, and do not substitute a shorter flow or a guessed skill.

## Before any workflow

Read `game_studio_artifacts` with `view: settings` for the release workflow tier and version scheme,
`view: artifacts` for the evidence the project recorded, `view: coherence` for the declared versus
actual engine and build settings, and `view: gate` for the release transition criteria.

The pinned upstream procedure is readable with `view: reference`, `reference: workflow:<name>`, which
also carries the checklist templates.

Before an upload, run the read-only Steam build check `checks/check_steam_build.py <app-build.vdf>`.
It validates the app build script, depot scripts and content folders without running `steamcmd`, opening
the network or reading credentials; exit 1 reports findings and exit 2 means it could not inspect.

## release-checklist

<!-- verdict: release-check -->

1. Fix the version and the platform set under review.
2. Load the project context: stage, milestones, QA plan and open risks.
3. Scan the build's health for the platform: build and packaging result, configuration per platform,
   save-data compatibility, performance against budget.
4. Produce the checklist with each item's verdict and evidence path. Save it beside the release record.

## launch-checklist

1. Parse the scope: launch, store submission, or a platform certification pass.
2. Gather the project context: release checklist result, milestones, risks and QA plan.
3. Scan the build's health for launch blockers.
4. Generate the checklist grouped by readiness area, with owners and evidence per item:
   code readiness, content readiness, quality assurance, store and distribution, infrastructure,
   community and marketing, operations.
5. Confirm what only a person can: dates, store commitments, support coverage and the go/no-go.
6. An item is `done` only when its evidence exists; otherwise it is `open` with the gap named.

## team-release

Delegate a release pass through `game_studio_delegate` with the producer, technical-director and QA
presets: the brief names the version, the platforms, the certification deadlines, the evidence each
gate needs and who signs off. Upstream pipeline: `workflow:team-release`.

## Upstream reference

The pinned upstream instruction for every workflow this skill routes is one `game_studio_artifacts` call away:
`view: reference`, `reference: workflow:<name>`. Read it when the guidance above does not settle a step — it
carries the original procedure, checklists, thresholds and tool commands, mapped onto DSH tools and approval.

- `launch-checklist` → `workflow:launch-checklist`
- `release-checklist` → `workflow:release-checklist`
- `team-release` → `workflow:team-release`
