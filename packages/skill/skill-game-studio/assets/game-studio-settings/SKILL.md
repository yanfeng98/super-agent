---
name: game-studio-settings
description: "Inspect and change Game Studio project settings, and keep skill quality measurable."
user-invocable: false
disable-model-invocation: true
---

Own the project's configuration and the quality of the studio skills themselves. A settings change is a
recorded decision, not a conversation: read the resolved value, name the scope it changes, and write it
only where the project expects it.

## References

Another Game Studio skill named in this body is a packaged file, not a skill to load: read its `SKILL.md` and the heading this body names. Resolve a packaged reference path against this body's base directory: the catalog entry reports it when this body is loaded as a skill, and it is the directory containing this file when the body is read as a reference. Project paths under `design/`, `docs/` or `production/` resolve against the selected game workspace. Do not call the `skill` tool for another Game Studio skill. A reference that does not resolve is a missing reference: report the path and stop the workflow, and do not substitute a shorter flow or a guessed skill.

## Before any workflow

Read the resolved settings through `game_studio_artifacts` with `view: settings`: the value, where it
came from (project file, local override, legacy file, or the rigor default), and the ignored local
values. Never infer a resolved value from one file when the resolver already answered.

The pinned upstream procedure is readable with `view: reference`, `reference: workflow:<name>`.

## settings

Old upstream name of `project-settings`. The routing record resolves it to the workflow that opens the same settings process.

## project-settings

1. Parse the request: view all, view one key, set a project value, or set a local value.
2. Detect reserved keys that the studio writes itself and refuse to set them by hand.
3. View-all lists every resolved value with its source; view-one explains one key's resolution chain.
4. A project-level set writes the shared project file; a local set writes the local override the
   project keeps out of version control. Names and scopes are the resolver's, not invented.
5. After a write, read the resolved value back and show the diff, including any value the write
   displaced.

Read the pinned engine reference for the engine in scope (`engine:<name>`, which opens its VERSION.md)
and the module note the decision depends on (`engine:<name>/<path>`) before deciding; name the file you read,
and say when the engine has no reference for the point at issue.

## skill-improve

1. Take the named skill and its failing behaviour.
2. Run the baseline test that reproduces the failure.
3. Diagnose: which part of the skill body caused it, quoted.
4. Propose the smallest edit that fixes the cause.
5. Apply it, rerun the same test, and report the verdict with before and after evidence.
6. A skill change without a failing test to prove it is a rewrite, not an improvement.

## skill-test

Modes, one per run:

- `static` — structural lint: frontmatter, required sections, referenced paths that do not exist.
- `spec` — behavioural verification against the skill's own stated contract.
- `category` — rubric evaluation of a skill against its category's expectations.
- `audit` — coverage report across the skill set: which skills lack tests, which tests never fail.

Report the mode, the scope and the verdict per item; a skill with no test is reported as uncovered, not
as passing.

## Upstream reference

The pinned upstream instruction for every workflow this skill routes is one `game_studio_artifacts` call away:
`view: reference`, `reference: workflow:<name>`. Read it when the guidance above does not settle a step — it
carries the original procedure, checklists, thresholds and tool commands, mapped onto DSH tools and approval.

- `project-settings` → `workflow:project-settings`
- `settings` → `workflow:settings`
- `skill-improve` → `workflow:skill-improve`
- `skill-test` → `workflow:skill-test`
