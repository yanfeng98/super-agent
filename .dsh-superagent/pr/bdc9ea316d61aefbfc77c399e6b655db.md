## Summary

Named definitions declare six validated limits; the root binds them at runtime and a breach reports a typed error naming the limit.

```diff
 definition load
   maxMembers, maxParallel, wallClockMs, maxTurnsPerMember,
   maxMessageBytes, maxUnreadBytes  -> positive-integer validation
+  baseDir, pollInterval            -> TEAM_INVALID_DEFINITION

 task claim / lead reassign to in_progress
-  append in_progress task
+  assertParallel(working count)
+  breach -> error before append; task stays pending
```

### Smallest view

One new module holds `TeamBoundaryError` and `TeamBoundaryGuard`; `TeamService.bindBoundaries` binds limits to a live root and `checkBoundary` checks a prospective value. The task board consults `maxParallel` only at the transition into `in_progress`. No new tool, log event, persisted format, config key, package dependency or UI surface.

## Evidence

- `boundaries.spec.ts` (3 tests) and `definitions.spec.ts` (13 tests) pass: all six limits at, under and over the bound, typed error fields and message, and rejection of `baseDir`/`pollInterval`.
- `team.spec.ts` (45 tests) passes: root-only binding, a descendant check naming the breached limit, and a rejected claim that appends no `team/task` event.
- `pnpm run typecheck` (5 gates), `pnpm run build:check` (2 gates), `pnpm run verify-cordis-catalog`, `pnpm run verify-export-jsdoc` and staged translation pairing pass. Four corpus-wide `test:docs` gates and `verify-typed-errors` fail on pre-existing entries in untouched files; the two bilingual pairs edited here verify clean.
- **Not applicable:** no UI surface changed, so no visual comparison applies.

## Merge Danger

**Door:** two-way

Dependency `team-definition-loading` (`bd39cbafaa`, "load and validate named team definitions") is already in this branch's history. The two new `TeamService` methods are additive; reverting the commit restores the previous task transitions without data migration.

**Blast Radius:** package-local

Confined to `dsh-agent-team`: service, task-board transition, tests, README (EN/ZH), subsystem page (EN/ZH), generated Cordis API catalog and its type-link map. No new package dependency, persisted event, public config key or UI surface. Existing task transitions are unchanged when no boundaries are bound.
