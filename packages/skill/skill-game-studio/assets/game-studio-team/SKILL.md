---
name: game-studio-team
description: "Coordinate game design, gameplay engineering, technical art, audio, and QA through DSH delegation."
user-invocable: false
disable-model-invocation: true
---

Set an explicit phase goal and scope. Ask for DSH approval when a proposal changes the agreed design or implementation range.

Use game_studio_delegate with the matching game-studio role preset when the tool is available. The call inherits the current DSH workspace and permission policy. Each delegated brief must include the approved decision, relevant paths or excerpts, constraints, permitted changes and expected output. Assign independent analysis to specialist delegates. Keep a single writer for a shared file.

Choose only the relevant roles: game designer for gameplay rules, gameplay programmer for state and controls, technical artist for animation and rendering, sound designer for cue timing, and QA for reproduction and observable results. The parent reconciles findings and records unresolved disagreements for the person. When delegation is unavailable, perform the relevant reviews serially and report that execution mode.

When selecting an engine-specific code or primary specialist, consult `game_studio_artifacts` with `view: engine` and confirm the match against the work in scope.

## References

Another Game Studio skill named in this body is a packaged file, not a skill to load: read its `SKILL.md` and the heading this body names. Resolve a packaged reference path against this body's base directory: the catalog entry reports it when this body is loaded as a skill, and it is the directory containing this file when the body is read as a reference. Project paths under `design/`, `docs/` or `production/` resolve against the selected game workspace. Do not call the `skill` tool for another Game Studio skill. A reference that does not resolve is a missing reference: report the path and stop the workflow, and do not substitute a shorter flow or a guessed skill.

## Named pipelines

This body is the single delegation surface: read a pipeline's procedure through its discipline body
below, and do not load a second Game Studio skill or start a parallel pipeline. Keep one writer per
shared file.

- `team-audio` → `../game-studio-content/SKILL.md#team-audio`
- `team-combat` → `../game-studio-combat/SKILL.md#team-combat`
- `team-level` → `../game-studio-content/SKILL.md#team-level`
- `team-narrative` → `../game-studio-content/SKILL.md#team-narrative`
- `team-qa` → `../game-studio-polish/SKILL.md#team-qa`
- `team-ui` → `../game-studio-content/SKILL.md#team-ui`
- `team-polish` → `../game-studio-polish/SKILL.md#team-polish`
- `team-release` → `../game-studio-release/SKILL.md#team-release`
- `team-live-ops` → `../game-studio-maintain/SKILL.md#team-live-ops`

The pinned upstream instruction for every pipeline is readable with `game_studio_artifacts` and
`view: reference`, `reference: workflow:<name>`. Read one when the delegated brief needs the original
phase steps and decision points.
