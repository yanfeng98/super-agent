## Summary

Named definitions declare six validated limits; the root binds them at runtime and a breach reports a typed error naming the limit.

```diff
 definition load
   maxMembers, maxParallel, wallClockMs, maxTurnsPerMember,
   maxMessageBytes, maxUnreadBytes  -> positive-integer validation
+  baseDir, pollInterval            -> TEAM_INVALID_DEFINITION

 createTeam
   bind definition
+  bindBoundaries(root, definition.boundaries)

 task claim / lead reassign to in_progress
-  append in_progress task
+  assertParallel(working count)
+  breach -> error before append; task stays pending
```

### Smallest view

One new module holds `TeamBoundaryError` and `TeamBoundaryGuard`; `TeamService.bindBoundaries` binds limits to a live root and `checkBoundary` checks a prospective value. `createTeam` activates the limits of the definition it binds, and the task board consults `maxParallel` only at the transition into `in_progress`. No new tool, log event, persisted format, config key, package dependency or UI surface.

## Evidence

- `boundaries.spec.ts` (3 tests) and `definitions.spec.ts` (13 tests) pass: all six limits at, under and over the bound, typed error fields and message, and rejection of `baseDir`/`pollInterval`.
- `team.spec.ts` (45 tests) and `lifecycle.spec.ts` (7 tests) pass, including root-only binding, a descendant check naming the breached limit, a rejected claim that appends no `team/task` event, and enforcement after `createTeam` binds a definition.
- `pnpm run typecheck` (5 gates), `pnpm run build:check` (2 gates), `pnpm run verify-cordis-catalog`, `pnpm run verify-export-jsdoc` and translation pairing for the two edited bilingual pairs pass. The branch is rebased onto main and the diff against main has no conflict markers.
- **Not applicable:** no UI surface changed, so no visual comparison applies.

## Merge Danger

**Door:** two-way

Rebase onto main preserved both the merged lifecycle tools and this ticket's changes; conflicts were limited to shared docs, generated catalogs and imports. Reverting the feature commits restores the prior task behavior without data migration.

**Blast Radius:** package-local

Confined to `dsh-agent-team`: service, task-board transition, tests, README (EN/ZH), subsystem page (EN/ZH), generated Cordis API catalog and its type-link map. No new package dependency, persisted event, public config key or UI. Existing task transitions are unchanged when no boundaries are bound.
