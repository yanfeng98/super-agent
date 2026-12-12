## Summary

Post-merge recheck of the `0.3.0-alpha.1` upstream sync on `main` (upstream `741a7ae1a5`, merge `d3a574ae56`): no sync defect, nothing to fix. A per-path comparison of the merge tree against both parents accounts for every file — 10,292 local one-sided changes preserved, 3,711 of 3,723 upstream one-sided files byte-identical, and the remaining 189 both-changed files are conflict resolutions or regenerated artifacts — and the recorded gate, typecheck, lint, build, snapshot, e2e and native-suite results reproduce at the current tip. Adds one recheck log; no product code changed.

### Smallest view

- `logs/00153-复核上游0.3.0-alpha.1同步.md` (new) — the merge-tree method, the per-path result, the checks actually run, and two observations (a pre-existing test-side unhandled rejection, and the record-time count snapshot).

## Evidence

**Not applicable:** no UI change. The only file added is a log; the sync's committed before/after captures were re-inspected and match their record (marker `0.2.3-alpha.4-ae604e1` → `0.3.0-alpha.1-d3a574a`, Settings navigation loses the Plugins section while local entries stay).

**Merge integrity.** B=`da0d984253` (previous sync base), L=`ae604e1bc1` (local parent), U=`741a7ae1a5` (upstream), M=`d3a574ae56` (merge). Local one-sided: 10,292 files byte-identical, 43 deliberately adapted (pi-ai 1.9.0 dependency alignment, SessionData/SessionStore and AgentLoop test adapters, snapshot re-records, WorkBuddy projection test, two local SDK preset declarations). Upstream one-sided: 3,711 byte-identical, 12 intended local decisions (typed-errors baseline, preset declarations, dead CONTRIBUTING/README links, re-recorded sessions). Both changed: 181 conflict resolutions/regenerated artifacts, 7 local product decisions (wide-table policy, withheld-provider cases), 1 upstream rewrite that retired a local test adapter. No local change on an upstream-deleted path, no conflict markers, no lost additions or deletions.

**Checks run.** `pnpm run typecheck` 5/5; `pnpm run lint` 0 warnings/0 errors on 8,998 files; 19 generated-artifact `verify-*` gates plus `constraints`, `verify-cordis-config`, translation pairing (1,661 pairs), `verify-md-wrap` (3,434 files), `verify-md-links` (3,356), repository references, upgrade guides and public repository links — all clean, tree unchanged; focused suites for the 10 conflict areas (376 files / 7,248 cases: 7,247 passed, 1 skipped; 48 earlier failures were only the unbuilt native addon, after `build:native-system` the 11 affected files / 153 cases passed); `pnpm run build` 17/17 including `build:check`; `pnpm run hygiene` 34/34; `pnpm run test:snapshot` 325 passed / 3 skipped / 2 host prerequisites (no usable sandbox backend; Git 2.34.1 lacks `git worktree list -z`); settings e2e 39/40 — only the WebKit arm cannot launch on this host (missing `libgtk-4` and friends), every Chromium case passes, which validates `a35f9bdc76`'s scaffold change; preset parity 4/4; `dsh-superagent` 1,570, `dsh-im` 3,554, `dsh-connect-workbuddy` 4,223 passed.

**Recorded observations (not introduced by the sync).** `packages/api/session-controller/tests/agent.host.spec.ts` rejects its mocked resume before the implementation awaits it, producing one unhandled rejection; the file exits 1 though its 16 tests pass. The test was introduced locally at `16bdc1c4d1`; `agent.ts` only gained comments in this sync, so it is left for a separate ticket. The sync log and PR body counts are merge-time snapshots; at the rechecked tip `main` has 1,038 local commits and 10,541 files vs the baseline (+2,328,177/−3,991).

## Merge Danger

**Door:** two-way — deleting the new log restores the previous tree; no code, config, generated artifact, persisted Session format or wire API changed.

**Blast Radius:** one documentation file under `logs/`; no rendered surface, build output, runtime behavior or published package entry changes.
