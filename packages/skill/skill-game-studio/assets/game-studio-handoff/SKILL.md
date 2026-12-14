---
name: game-studio-handoff
description: "Hand approved Game Studio work to Superagent as dependency-ordered tickets with playable acceptance and evidence."
user-invocable: false
disable-model-invocation: true
---

Use an approved game brief or system design in the selected game repository. Confirm the implementation scope and dependency slices before producing a handoff. Each slice needs a player-visible outcome or a concrete dependency, a clean workspace boundary, and evidence that a reviewer can reproduce.

## References

Another Game Studio skill named in this body is a packaged file, not a skill to load: read its `SKILL.md` and the heading this body names. Resolve a packaged reference path against this body's base directory: the catalog entry reports it when this body is loaded as a skill, and it is the directory containing this file when the body is read as a reference. Project paths under `design/`, `docs/` or `production/` resolve against the selected game workspace. Do not call the `skill` tool for another Game Studio skill. A reference that does not resolve is a missing reference: report the path and stop the workflow, and do not substitute a shorter flow or a guessed skill.

Use the Superagent `eng-to-superagent` contract. In an ordinary Game Studio session, put the approved design in `docs/specs/<feature>/spec.md` and prepare the handoff beside it at `docs/specs/<feature>/superagent.yml`. A Superagent design Executor submits the same feature spec and slices with its design tools. Keep every entry's `key`, `title`, `worktree_name`, `depends_on` and `acceptance` fields. Cite the specific Game Studio workflow and required playtest or engine check in the approved acceptance criteria. Keep commands and expected outcomes in the spec so workers can reproduce them from their worktrees.

Report the spec path, manifest path, and first unblocked entries. The requester approves import and dispatch from the Superagent orchestration session. A design Ticket follows the host's separate merge and dispatch confirmations. Skill invocation prepares the handoff and grants no dispatch or merge permission.

For an implementation Ticket, use the approved worktree. Read the Game Studio workflow body the studio entry's selection table names for the accepted scope, and read `../game-studio-verify/SKILL.md` (`game-studio-verify`) for player-visible changes. Put a launch recipe and retained evidence in the Ticket report. Use `orchestrator_report` for decisions and review, with actual test outcomes and human-playtest gaps. The Ticket's ordinary checks and review decide readiness.

The combat body (`../game-studio-combat/SKILL.md`) ships `../game-studio-combat/examples/threejs-combat/`, which includes a standalone game and its three-ticket handoff under `docs/specs/threejs-combat/`. Copy the whole approved example into the selected game directory to keep the launch and review paths together. For a character GLB Ticket, name the asset and rig contract in its acceptance and run the committed GLB and playback checks from `../game-studio-combat/SKILL.md` (`game-studio-combat`). Include approved joint landmarks if the mesh required binding.
