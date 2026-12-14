---
name: game-studio-cut
description: "Cut scope deliberately: what leaves the release, what it costs, and who decides."
user-invocable: false
disable-model-invocation: true
---

Reduce scope on purpose. A cut is a recorded decision with a stated consequence, not a quiet omission.

## References

Another Game Studio skill named in this body is a packaged file, not a skill to load: read its `SKILL.md` and the heading this body names. Resolve a packaged reference path against this body's base directory: the catalog entry reports it when this body is loaded as a skill, and it is the directory containing this file when the body is read as a reference. Project paths under `design/`, `docs/` or `production/` resolve against the selected game workspace. Do not call the `skill` tool for another Game Studio skill. A reference that does not resolve is a missing reference: report the path and stop the workflow, and do not substitute a shorter flow or a guessed skill.

## Before any workflow

Read `game_studio_artifacts` with `view: settings` for the workflow tier and the project's release
goal, and `view: artifacts` for the epics, stories and milestones that exist. Read the milestone or
release definition the cut applies to.

The pinned upstream procedure is readable with `view: reference`, `reference: workflow:cut`.

## cut

1. Read what exists: the scope under pressure, its epics and their state.
2. Propose the cuts with their effect: what the player loses, what the schedule gains, and what breaks
   if the cut is reversed later.
3. For a commercial goal (sell, early access, publisher), state the dates the cut makes possible and
   the ones it does not.
4. Present the options and let the person pick; the pick is the decision.
5. Record the cut in the milestone or release definition with the reason and the reversibility, then
   commit it. Never remove the cut items from the record — mark them cut.

## Upstream reference

The pinned upstream instruction for every workflow this skill routes is one `game_studio_artifacts` call away:
`view: reference`, `reference: workflow:<name>`. Read it when the guidance above does not settle a step — it
carries the original procedure, checklists, thresholds and tool commands, mapped onto DSH tools and approval.

- `cut` → `workflow:cut`
