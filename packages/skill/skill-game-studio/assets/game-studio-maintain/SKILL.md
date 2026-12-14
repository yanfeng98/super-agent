---
name: game-studio-maintain
description: "Changelogs, patch notes, hotfixes and live operations after a game ships."
user-invocable: false
disable-model-invocation: true
---

Keep the shipped game honest: record what changed, ship fixes without losing the record, and describe
changes to players in their own language. Every workflow here depends on the contribution history
being trustworthy, so confirm provenance before writing any history claim.

## References

Another Game Studio skill named in this body is a packaged file, not a skill to load: read its `SKILL.md` and the heading this body names. Resolve a packaged reference path against this body's base directory: the catalog entry reports it when this body is loaded as a skill, and it is the directory containing this file when the body is read as a reference. Project paths under `design/`, `docs/` or `production/` resolve against the selected game workspace. Do not call the `skill` tool for another Game Studio skill. A reference that does not resolve is a missing reference: report the path and stop the workflow, and do not substitute a shorter flow or a guessed skill.

## Before any workflow

Read `game_studio_artifacts` with `view: settings` for the workflow tier and version scheme, and
`view: activity` for the recorded runs in this worktree. Confirm the provenance of the history you are
about to summarise: the commit range, the tag, or the release record. If the range cannot be
established, say so — an unverified changelog is worse than none.

The pinned upstream procedure is readable with `view: reference`, `reference: workflow:<name>`.

## changelog

Old upstream name of `write-changelog`. Keep it working as an alias that runs that workflow; do not
maintain a second changelog format.

## write-changelog

1. Parse the request: the range (from and to), the audience, and whether a player-facing section is
   wanted.
2. Gather change data for the range: commits, merged changes, closed issues and recorded runs.
3. Categorise each change: new features, improvements, bug fixes, balance changes, technical debt and
   refactoring, miscellaneous.
4. Generate the internal changelog with those categories, plus known issues and metrics.
5. Generate the player-facing changelog from the same data: features, improvements, fixes, balance
   changes and known issues, in player language.
6. Output both versions, then offer to write the file rather than writing it unasked.
7. Next steps: the release checklist, patch notes, or the milestone record.

The provenance check comes before any of this: establish the range and the tag, and refuse to
summarise history you cannot point at.

## patch-notes

1. Run the provenance check before reading any history.
2. Gather the same change data as the changelog, plus the player-facing context of the patch.
3. Detect the project's tone guide and template.
4. Categorise and translate technical changes into player language: what the player notices, not which
   module changed.
5. Write the patch notes; keep the order by player impact, and name anything the player can act on.

## hotfix

1. Assess severity: what is broken, for whom, and whether the game can wait for the normal release.
2. Create the hotfix record with the symptom, the suspected cause, the affected build and the owner.
3. Branch from the released tag, never from unreleased mainline.
4. Investigate and propose the smallest fix; record the alternative fixes rejected.
5. Verify on the released build's own configuration, then ship with the record updated.

## day-one-patch

1. Load the release context: the build, the platform set, the certification deadlines and the known
   issues list.
2. Scope the patch to what blocks launch or breaks the first session; everything else waits.
3. Write the rollback plan before implementing: what reverts to what, and who decides.
4. Implement the fixes inside that scope.
5. Run the patch QA gate over exactly the changed surface, then update the release record.

## team-live-ops

Delegate a live-operations pass through `game_studio_delegate` with the live-ops-designer,
community-manager and producer presets: the brief names the season or event scope, the telemetry it
relies on, the player-facing calendar and the approval chain. Upstream pipeline:
`workflow:team-live-ops`.

## Upstream reference

The pinned upstream instruction for every workflow this skill routes is one `game_studio_artifacts` call away:
`view: reference`, `reference: workflow:<name>`. Read it when the guidance above does not settle a step — it
carries the original procedure, checklists, thresholds and tool commands, mapped onto DSH tools and approval.

- `changelog` → `workflow:changelog`
- `day-one-patch` → `workflow:day-one-patch`
- `hotfix` → `workflow:hotfix`
- `patch-notes` → `workflow:patch-notes`
- `team-live-ops` → `workflow:team-live-ops`
- `write-changelog` → `workflow:write-changelog`
