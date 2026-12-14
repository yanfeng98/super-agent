---
name: game-studio-story
description: "Turn an approved epic into implementable stories and carry each one to done."
user-invocable: false
disable-model-invocation: true
---

Turn approved design into work a single implementer can finish and a reviewer can check, then close
each story against evidence rather than against intention.

## References

Another Game Studio skill named in this body is a packaged file, not a skill to load: read its `SKILL.md` and the heading this body names. Resolve a packaged reference path against this body's base directory: the catalog entry reports it when this body is loaded as a skill, and it is the directory containing this file when the body is read as a reference. Project paths under `design/`, `docs/` or `production/` resolve against the selected game workspace. Do not call the `skill` tool for another Game Studio skill. A reference that does not resolve is a missing reference: report the path and stop the workflow, and do not substitute a shorter flow or a guessed skill.

## Before any workflow

Read `game_studio_artifacts` with `view: settings` for the workflow tier, `view: artifacts` for the
story's own files, and `view: registries` for the requirement identifiers the story must cite. A story
that names no governing decision is not ready; say which decision is missing.

The pinned upstream procedure is readable with `view: reference`, `reference: workflow:<name>`.

## create-stories

1. Fix the epic and the workflow settings.
2. Load the epic, its governing ADRs, the systems design and the entity registry.
3. Type each story: implementation, content, balance, or verification; the type decides its evidence.
4. Draft each story with a player-visible outcome, the acceptance criteria that can be checked, the
   files or systems in scope, the governing ADRs, and the evidence it must produce.
5. Run the QA lead review over the set for gaps and duplicates.
6. Show the set once and ask for the batch decision; then write the stories under the epic folder.

Read the pinned engine reference for the engine in scope (`engine:<name>`, which opens its VERSION.md)
and the module note the decision depends on (`engine:<name>/<path>`) before deciding; name the file you read,
and say when the engine has no reference for the point at issue.

## dev-story

1. Read the story and its acceptance criteria.
2. Check it can start: dependencies closed, design questions answered, the branch and workspace known.
3. Mark it in progress in the project's own record.
4. Choose the implementer: this Session or a delegate through `game_studio_delegate` with the preset the
   story's discipline needs.
5. Hand out the work with the scope, the constraints and the evidence expected.
6. Check the result against the story's criteria before calling it done.

Read the pinned engine reference for the engine in scope (`engine:<name>`, which opens its VERSION.md)
and the module note the decision depends on (`engine:<name>/<path>`) before deciding; name the file you read,
and say when the engine has no reference for the point at issue.

## story-done

<!-- verdict: story-acceptance -->

1. Read the story and the settings that govern its checks.
2. Establish what the story is checked against: its criteria, its governing ADRs and its test evidence.
3. Verify each criterion individually and record the evidence for each.
4. Run the evidence review: automated test result, capture, or playtest note, per criterion type.
5. Record deviations and any scope change; a criterion that changed needs approval, not a footnote.
6. Run the review gates, then close the story with the verdict and its evidence.

## Upstream reference

The pinned upstream instruction for every workflow this skill routes is one `game_studio_artifacts` call away:
`view: reference`, `reference: workflow:<name>`. Read it when the guidance above does not settle a step — it
carries the original procedure, checklists, thresholds and tool commands, mapped onto DSH tools and approval.

- `create-stories` → `workflow:create-stories`
- `dev-story` → `workflow:dev-story`
- `story-done` → `workflow:story-done`
