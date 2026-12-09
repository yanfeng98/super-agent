# Phase assessment

Run `game_studio_artifacts` with `view: gate` from the game or the Superagent Ticket worktree. The current stage selects the next gate. An explicit target can be used for planning.

Resolve the listed assessment IDs. Reuse current playtest, review, smoke and build evidence. Record the reviewer, build, and the evidence path or measured result in each note. Record a missing observation as `not-assessed`. A measured failure is `fail`; a known risk that can be addressed in the next phase is `concern`.

In `solo` review mode the director panel is skipped. Otherwise delegate through `game_studio_delegate`. Use the director roles listed by the gate and provide the target, workflow tier, facts already established and the director's phase question. Record READY as `pass`, CONCERNS as `concern`, NOT READY as `fail`, and NOT ASSESSED as `not-assessed`. Do not speak for an unconsulted reviewer.

Write `production/gates/<target>.json` with the source and target named in the gate output, then rerun the gate. For example, this entry belongs to a `polish` to `release` assessment.

```json
{
  "version": 1,
  "from": "polish",
  "target": "release",
  "assessments": [
    { "id": "smoke-current", "result": "pass", "note": "QA replayed the candidate build at its recorded revision. See production/qa/smoke-2026-12-08.md." }
  ]
}
```

Review the verdict and source stage against the proposed Ticket. PASS needs the user's confirmation before a stage update. On CONCERNS, list every concern for explicit acceptance and record the user’s decision in the Ticket. FAIL and unresolved required observations block advancement. For an approved stage change, update `project.stage` and `production/stage.txt` together in the Ticket and verify that they agree before review and merge.

## Superagent merge check

On the Executor, add a named workspace check pointing to the installed Game Studio bundle.

```text
studio-phase: node "/path/to/skill-game-studio/assets/game-studio-review/check-phase.mjs"
```

The check compares the Ticket base with the reviewed candidate and uses the base's committed workflow settings. Put settings changes in a prior Ticket when they are intended to affect the gate. For a stage update, commit both stage files and the corresponding assessment record in the stage Ticket. The next phase is the only permitted transition.

When the user explicitly accepts all concerns, copy the exact criterion IDs (or the concern labels for automatic findings) into the record's `acceptedRisks` list. The configured check verifies the list against the committed evidence. The Superagent review remains the approval to merge the decision. Record the confirmation with the review. Tickets without a phase change can pass this check without an assessment.

To reproduce the check outside Superagent, pass `--base <ticket-base-sha> --head <reviewed-sha>` and run it from the game directory.
