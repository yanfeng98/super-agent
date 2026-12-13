---
name: game-studio-handoff
description: "Hand approved Game Studio work to Superagent as dependency-ordered tickets with playable acceptance and evidence."
user-invocable: true
disable-model-invocation: true
---

Use an approved game brief or system design in the selected game repository. Confirm the implementation scope and dependency slices before producing a handoff. Each slice needs a player-visible outcome or a concrete dependency, a clean workspace boundary, and evidence that a reviewer can reproduce.

Use the Superagent `eng-to-superagent` contract. In an ordinary Game Studio session, put the approved design in `docs/specs/<feature>/spec.md` and prepare the handoff beside it at `docs/specs/<feature>/superagent.yml`. A Superagent design Executor submits the same feature spec and slices with its design tools. Keep every entry's `key`, `title`, `worktree_name`, `depends_on` and `acceptance` fields. Cite the specific Game Studio workflow and required playtest or engine check in the approved acceptance criteria. Keep commands and expected outcomes in the spec so workers can reproduce them from their worktrees.

Report the spec path, manifest path, and first unblocked entries. The requester approves import and dispatch from the Superagent orchestration session. A design Ticket follows the host's separate merge and dispatch confirmations. Skill invocation prepares the handoff and grants no dispatch or merge permission.

For an implementation Ticket, use the approved worktree. Load the Game Studio workflows named in its accepted scope, and use `game-studio-verify` for player-visible changes. Put a launch recipe and retained evidence in the Ticket report. Use `orchestrator_report` for decisions and review, with actual test outcomes and human-playtest gaps. The Ticket's ordinary checks and review decide readiness.

The combat skill's `examples/threejs-combat` includes a standalone game and its three-ticket handoff under `docs/specs/threejs-combat/`. Copy the whole approved example into the selected game directory to keep the launch and review paths together. For a character GLB Ticket, name the asset and rig contract in its acceptance and run the committed GLB and playback checks from game-studio-combat. Include approved joint landmarks if the mesh required binding.
