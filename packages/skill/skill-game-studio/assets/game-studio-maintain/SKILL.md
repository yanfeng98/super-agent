---
name: game-studio-maintain
description: "Plan and verify post-launch game fixes, release notes and live operations."
user-invocable: true
---

Start from the deployed version, target platforms, incident or release goal, and approved scope. For a fix, record reproduction and impact, choose the smallest patch, verify the fix and regression in the matching build. Identify affected save data and rollback constraints before preparing a release.

For change notes, follow the game's version format and distinguish player-visible changes and known issues. Match claims to verified artifacts. For live operations, document schedule, ownership, telemetry, and how to resume or stop safely. Use the DSH release-workspace policy for approvals. Require explicit authorization before publishing, tagging, or changing a live service.

For interrupted work, call `game_studio_artifacts` with `view: resume`. Compare the checkpoint with the actual branch, current scope and live Superagent Ticket before taking an action. Start from the current Ticket when its status, scope or recorded results differ. For an approved workspace checkpoint, use the packaged `checkpoint.md` as a template for `production/session-state/active.md` and update its bounded block through the normal DSH file tools. Record the observed run result and one concrete next step.

## Resume a game Ticket

Before handing back unfinished work, use `game_studio_checkpoint` with `action: save`, `current_task`, and `next_step`. Include the branch, the last verified result, and any blocker when they matter. The tool updates the marked checkpoint in `production/session-state/active.md` while retaining the surrounding notes. On resume, use `game_studio_artifacts` with `view: resume` and compare the checkpoint with the current Superagent Ticket and Git branch.

Use `action: append` with `note` for narrative history. Use `rotation-preview` to see the archive destination, then `rotate` when asked to archive the narrative. Rotation saves a content-addressed copy under `production/session-logs/` before trimming the active file. The checkpoint remains in the worktree. Both tools honor `features.session_state: off`.

Keep `production/session-state/` and `production/session-logs/` local to the worktree. Add both paths to the game’s ignore rules when initializing its session-state layout. Put durable acceptance evidence in the Ticket report or under the game’s approved QA evidence directory.

When the DSH Executor has Git and the archive path is ignored, changed checkpoints are also archived at turn end. The automatic archive leaves the active file available for the next session.

Use `game_studio_artifacts` with `view: activity` to inspect the worktree’s archived activity. The log records recent commit subjects, tracked file status, and started and terminal states for local DSH Game Studio specialists. The report counts each run once and shows incomplete receipts separately from terminal results. Git activity and changed checkpoints are archived at turn end. Delegation events are archived when the native DSH runtime reports them.
