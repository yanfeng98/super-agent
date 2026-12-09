---
name: game-studio-review
description: "Review game source, system designs, controls and phase readiness with concrete evidence."
user-invocable: true
---

Use the approved brief, design documents, input bindings, game source and latest playable build. Produce file or section references, player impact, a way to observe the issue, and a proposed fix or decision. Scope phase review to the declared release or production criteria.

For stage readiness, call `game_studio_artifacts` with `view: gate` in the current game Session or Ticket worktree. Resolve required missing evidence and manually assess all required unverified items before proposing advancement. The default gate target follows the recorded stage. If the user requests a different target, report the source-stage mismatch. Use the artifact view for catalog inventory. Inspect `view: design` for per-system section coverage and `view: qa` for test evidence requirements. Treat these observations as inventory and open the files that affect the decision. Report manual and unverified steps separately. A catalog-required flag reflects the pinned catalog. Apply the approved workflow tier, phase criteria and recorded exceptions before a verdict. Show the evidence and proposed verdict, then ask for an explicit stage decision before editing `project.yaml` through the normal DSH tools. Record the reviewed build and any accepted concerns in the stage decision. Superagent Tickets report the evidence through their existing review and merge flow.

For a shell or Superagent check, copy `inspect-project.mjs`, `committed-artifacts.mjs`, `artifact-scan.mjs` and `artifact-catalog.json` from this skill to the same directory under `scripts/game-studio/` in the game repo. Scan locally with `node scripts/game-studio/inspect-project.mjs --path minimal`. When the approved acceptance names an artifact, add a named check like `game-brief: node scripts/game-studio/inspect-project.mjs --head --path minimal --require minimal:game-brief`. `--head` scopes observations to committed files in the current game directory. The check enforces only artifact keys explicitly passed with `--require`.

For architecture and systems mapping, trace ownership of game state, dependencies, data flows, engine entry points and test fixtures. Reverse-document behavior from inspected code and observed runs, marking assumptions. For input manifests, list actions by platform or device, defaults, mapping conflicts and accessibility coverage. When a design changes, list affected documents, source owners, tests and follow-up decisions.

For a defensive security review, inspect authorized source for input validation, trust boundaries, save handling and accidental exposure. Report remediation and verification through ordinary regression tests. Keep the review in the selected workspace.

For phase transitions, open [Phase assessment](phase-assessment.md) to collect the requested quality and director observations, rerun the gate, and record the stage decision in the Superagent Ticket.

## Prepare an approved stage advance

Use `game_studio_artifacts` with `view: stage` to compare the recorded phase with the phase suggested by workspace files. The report keeps unresolved code roots visible. Use `view: gate` to assess the next transition and record any accepted concerns in the phase assessment.

Run the bundled helper from the selected game worktree after the owner approves the phase transition. Pass the approved Ticket base object ID when working in Superagent.

```sh
node "/path/to/skill-game-studio/assets/game-studio-review/prepare-phase.mjs" --base "$TICKET_BASE" --to production
node "/path/to/skill-game-studio/assets/game-studio-review/prepare-phase.mjs" --base "$TICKET_BASE" --to production --apply
```

The first command previews the required changes. The second updates `project.yaml` and `production/stage.txt` after evidence and accepted risks pass. Review the diff and commit through the existing Ticket workflow. The phase check reruns the gate on the committed candidate against its recorded base.

## Review game registries

Use `game_studio_artifacts` with `view: registries` to inspect the candidate entity, technical requirement and architecture registries. Keep existing entity names and requirement IDs in their original sections. Deprecate an obsolete entity or requirement. For a requirement with a replacement, retain its original ID and set a quoted status such as `"superseded-by: TR-combat-002"`.

Use the registries view with a registry_lookup value of an entity name, TR ID or game-relative file path to locate its registry records and story citations. For an unused number, pass next_id as tr, adr, bug, asset, td, story, sprint or season. Supply id_scope as the system slug for tr or epic folder slug for story. The DSH write and edit tools report removed entity names and requirement IDs after saving. Repair the saved change before requesting review. Recheck the worktree before using the suggested number when several Tickets touch the same registry.

When registry checking is in the approved scope, add a named Superagent Execution check pointing to the bundled script.

```text
studio-registries: node "/path/to/skill-game-studio/assets/game-studio-review/check-registries.mjs"
```

The script uses the Ticket base and reviewed commit. It reports removed identifiers, duplicates, invalid statuses, malformed sections, missing registry paths and unknown TR IDs cited in story and epic Markdown. A game without registry files can continue. Investigate unsupported custom sections or legacy layouts before enabling the check for an existing game.
