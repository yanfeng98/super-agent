# Post-sync integrity audit of the local Superagent features

Audited revision: the tip of `main` that holds the sync merge recorded in
[`227900272ea9d7dbd7ceb5e99d549a27.md`](../.dsh-superagent/pr/227900272ea9d7dbd7ceb5e99d549a27.md) — upstream
deepseek-harness `0.2.3-alpha.3`, 1,150 commits — plus its follow-up commits (the dependency-graph fix, the
recorded-session refresh, the sync review corrections and the pre-push hook fix).
The audit ran in an independent worktree on branch `agent/audit-post-sync-b03a046e89ef`, with a fresh
`pnpm install` and `pnpm run build:artifacts` from this tree, never in the shared checkout.

The question was whether the upstream sync silently removed or weakened the fork's local behavior. Method: static
code and register review, the vendored suites, a real end-to-end design-chain drill in an isolated clone, panel
captures from isolated DSH homes, and mutation probes that deliberately break three key negative cases.

Result: no local behavior was removed or weakened by the sync. Three defects/drifts exist on `main` and are fixed
on this branch (a pre-existing failing bundle guard, two stale `NATIVE.md` registers, and a design-drill isolation
check that failed for a fresh record directory). The remaining findings are pre-existing gaps outside the sync,
recorded under "Findings not fixed" with an owner.

## Checks actually run

| Check | Command | Result |
| --- | --- | --- |
| Workspace build | `pnpm install --frozen-lockfile --prefer-offline` then `DSH_GATE_CONCURRENCY=2 pnpm run build:artifacts` | 14/14 gates passed (265 s) |
| Vendored Superagent suite | `pnpm --filter dsh-superagent exec vitest run --maxWorkers=2` | 83 files, 1,542/1,542 tests passed (94 s) |
| Vendored IM suite | `node --test --test-concurrency=4 test/*.test.mjs test/channels/*/*.test.mjs` (in `apps/web/native/dsh-im`) | 3,554 passed, 0 failed |
| Design chain drill | `DSH_DESIGN_E2E_OUT=evidence/post-sync-audit pnpm --filter dsh-superagent exec vitest run tests/design-e2e.spec.ts` | 3/3 tests passed; record below |
| Bundle guard (after fix) | `pnpm exec vitest run packages/bundle/web-app/tests/superagent-bundle.spec.ts` | 4/4 passed (it was 3/4 before the fix, see Item 4) |
| Aggregate type check | `pnpm run build:check` | 2/2 gates passed (65 s) |
| Documentation gates | `pnpm run test:docs` | 20/21 passed; the one failure is `verify-repository-references` naming only `logs/*` and `preview.zh.svg`, the pre-existing local baseline the sync PR already records |
| Lint of changed tests | `pnpm exec oxlint --config .oxlintrc.json <changed files>` | 0 warnings, 0 errors |

The build and the suites run against this tree's source and the built artifacts were regenerated here, so the
results are not the sync worktree's run reused.

## Item 1 — design chain

Verdict: **VERIFIED**, with one host-enforcement limit noted below (pre-existing, not caused by the sync).

The source diff of the sync across the vendored app is one import line (`src/client/text.ts`), so the chain code
survived the merge. The evidence below is code plus tests plus a fresh end-to-end record:
[`post-sync-audit/design-e2e/design-e2e.md`](post-sync-audit/design-e2e/design-e2e.md) and its
[`state.json`](post-sync-audit/design-e2e/state.json), written by the drill after it cloned this checkout at the
audited revision into a temporary repository and used a temporary state directory. The output directory did not
exist before that run, so the record also demonstrates the fresh-directory isolation check.

| Sub-item | Evidence |
| --- | --- |
| `设计：` prefix (both colon widths, Feishu mention without a space, leading whitespace, negative cases) | `src/core/design.ts:12` `PREFIX`, `:40` `designQuestion`; Feishu mention stripping `src/sources/feishu-im.ts:88`; tests `tests/design-intake.spec.ts:23,42,52,81`, `tests/feishu-im.spec.ts:370`, `tests/design-e2e.spec.ts:847-870`; record sections 1, 2 and the second describe |
| A design Ticket does not enter the implementation queue and cannot be a blocker | `src/core/evals.ts:89-103,332-341` accepts it gate-only with `scope: 'design'`; `src/core/tickets.ts:304-305` refuses a design Ticket on either side of an implementation dependency; `src/app/runtime.ts:1745-1746` keeps it off the merge worklist; tests `tests/core-engine.spec.ts:1836,1875` |
| Question/answer relay | `src/app/tools/executor.ts:202`, `src/app/notices.ts:141-147`, `src/app/tools/main.ts:381-398`, panel reply `src/client/ticket.tsx:100-122`; tests `tests/design-intake.spec.ts:196,225,253`; record section 3 (two relays and one panel reply) |
| Host writes artifacts (feature + tickets, derived spec path) | read-only session `src/app/sessions.ts:75,82,388-389,421-427`; structured writer `src/app/tools/executor.ts:52-88`, `src/app/runtime.ts:697-793`; fixed paths `src/app/design-artifacts.ts:19,21-25,104-110,118-152,193-233,236,238,252-284`; the manifest schema has no `spec` field and the host re-derives it (`:226`, `runtime.ts:777-780`); tests `tests/design-artifacts.spec.ts:51,58,71,97,110,128`, `tests/design-handoff.spec.ts:271,287,309`; record sections 4-6 |
| Slice proposal in parts and a separate whole-set confirmation | contract `prompts/design-work.md:16-21`, `docs/003-execution.md:133`, `docs/004-prompts.md:63`; host cap `src/app/tools/executor.ts:170` (1,000 characters); tests `tests/design-intake.spec.ts:131-170`; record section 7 shows a 1,183-character proposal in two labeled parts (611 and 708), `确认整份建议` on the last part still wrote no manifest, then a separate 188-character final question, and only its confirmation was followed by the manifest |
| `合并` and `按清单做` as the only handoff paths | exact whole-message parsing `src/core/design.ts:16-32`; requester-only merge and landed-manifest import `src/app/runtime.ts:826-915,925-963`; ordinary merge/import refusals `:1311,519-529`; `按清单做` before `合并` answers and creates nothing `:989-993`; tests `tests/design-handoff.spec.ts:160,329,383,410,422,493`; record sections 9, 11, 12 |

Limit worth naming: the parts/whole-confirmation rule is prompt- and documentation-enforced. The host caps a
question at 1,000 characters and only a manifest plus a loaded slicing skill can make a design Ticket ready, but
no host state records a proposal, its parts or a final confirmation. The drill scripts the model turns, so it
proves the documented flow and the host's ordering, not that a real model obeys the prompt. This is a pre-existing
design limit (the sync did not change it), not a post-sync regression; see "Findings not fixed".

## Item 2 — gates

Verdict: **VERIFIED**. Every gate is enforced in production code and pinned through the production path
(panel HTTP, `Runtime.mergeTicket`, real `ToolRuntime`, real git), not only by pure helpers.

| Gate | Code | Tests |
| --- | --- | --- |
| Dependency: no start | `src/app/dispatch.ts:242-253` (`frontierTicket` requires every `startAfter` merged), `:210-216` (`dispatchAllowsStart`), `src/app/runtime.ts:2145-2160` (`startWaiting`), `src/executor/dsh.ts:371-393` (refuses and re-checks at launch) | `tests/dispatch.spec.ts:87`, `tests/runtime.spec.ts:1993,2019`, `tests/handoff-import.spec.ts:217` |
| Dependency: no merge | `src/app/runtime.ts:1321-1331` and the duplicate `mergeGate` at `:1827-1836`; failed queue entries retry only once the gate opens `src/app/merge-queue.ts:61-71` | `tests/merge.spec.ts:291,307`, `tests/merge.spec.ts:68`, `tests/retro.spec.ts:34`, design drill section 11 |
| Review: unreviewed, changes requested, old-head approval, unresolved note | `src/core/model.ts:745-746` (`reviewApproved` requires an approval whose head equals the current review head), messages `src/app/runtime.ts:1895-1927`, applied at `:1344-1347` and re-applied after a rebase at `:1402-1404` | `tests/review-gate.spec.ts:39,61,71,81,94` (exact error strings through `POST tickets/<id>/merge`) |
| Merge binds the full SHA | `src/app/review.ts:46-47,169,496-508,532` (full `rev-parse`, merge by `expectedHead^{commit}`, post-merge head recorded); `src/app/runtime.ts:1342,1395-1416`; `slice(0,8)` only in display strings | `tests/review.spec.ts:152` (real git: merges the reviewed commit, refuses a moved branch and an unreadable ref), `tests/merge.spec.ts:574,594` |
| Design-artifact channel only on design Tickets | tool offered only there `src/app/tools/executor.ts:55,112`; read-only session `src/app/sessions.ts:75,82,422-432`; refusals `src/app/runtime.ts:1310-1312,829-831,519-529,699-701`; requester identity `:839` | `tests/design-handoff.spec.ts:130,138,410,422,493`, and the drill's live tool-mask section 4 |
| Permission gate exact phrase plus the unverified exemption | `src/app/design-skills.ts:72-85` (full-width colon, `trim()` only), `src/app/runtime.ts:660-680` (post-question, non-context, requester-only Input; `designSkillReply(meta.textAfterMentions ?? text)` must equal the phrase; unverified relay recorded as `local-relay`), `src/sources/feishu-im.ts:88-93`, `src/sources/local.ts:378-383`, `src/app/tools/main.ts:383,396` | `tests/design-skills.spec.ts:68,51,104`, `tests/design-handoff.spec.ts:180,245`, `tests/local.spec.ts:159` |

Mutation probes against these gates (not committed): removing the old-head equality in `reviewApproved` turned
`tests/review-gate.spec.ts` red (1 failed / 4 passed); making the open-note filter accept nothing turned the same
file red; making the permission reply a substring match turned `tests/design-handoff.spec.ts` red (1 failed / 15
passed); replacing the executor's `startBlocked` with `false` turned `tests/runtime.spec.ts` red (1 failed / 114
passed). The dependency start gate's enforcement point is the executor: `DshExecutor.start` refuses a first
Assignment whose `startAfter` dependency has not merged (`src/executor/dsh.ts:379-382`), and `launchQueued` re-checks
it for a launch queued before the dependency was recorded (`:391`); `tests/runtime.spec.ts:1993,2019` pin both. The
dispatch-layer checks (`frontierTicket`, `dispatchAllowsStart`, `startWaiting`) are redundant defenses: removing all
three left `tests/handoff-rehearsal.spec.ts` green because the executor gate still refused, which is expected defense
in depth, not a coverage hole.

## Item 3 — local UI surfaces

Verdict: **PRESENT**. The sync changed exactly one client import in the vendored panel
(`@deepseek-ai/dsh-client-ui-slots` → `.../client`), which the merge itself fixed; the four surfaces were untouched.
Captures use isolated `DSH_HOME`s built from this tree, 1440×900, default light theme.

| Surface | Evidence | Capture |
| --- | --- | --- |
| PR body section on a Ticket page | `src/app/pr.ts:11-117`, `src/app/runtime.ts:2470-2517`, `src/app/views/tickets.ts:187`, `src/client/ticket.tsx:502-510`; labels `PR 正文` / `PR body` (`src/client/locales.ts:98-103`); tests `tests/pr-body.spec.ts:146,155-160`, `tests/panel-execution.spec.tsx:710-719` | [`ui-pr-body.png`](post-sync-audit/ui-pr-body.png) — shows the body, body file `.dsh-superagent/pr/seed-pr.md`, body commit and the Summary/Smallest view sections |
| Design marker and phase | marker `src/client/rows.tsx:34`, `src/client/ticket.tsx:429`; data `src/app/views/records.ts:143`, `src/app/views/tickets.ts:175`; label `设计` / `Design` (`locales.ts:626`); phase transitions pinned by `tests/core-engine.spec.ts:1891-1916`, `tests/cards.spec.ts:192-204` | [`ui-design-ticket.png`](post-sync-audit/ui-design-ticket.png) and [`ui-design-row.png`](post-sync-audit/ui-design-row.png); [`ui-design-abandoned.png`](post-sync-audit/ui-design-abandoned.png) |
| Retro marker | `src/app/views/records.ts:140`, `src/app/views/tickets.ts:172`, `src/client/rows.tsx:33`, `src/client/ticket.tsx:428`; label `复盘` / `Retro` (`locales.ts:624-625`); tests `tests/retro.spec.ts:62-88`, `tests/panel-execution.spec.tsx:73-82` | [`ui-retro-ticket.png`](post-sync-audit/ui-retro-ticket.png), [`ui-retro-row.png`](post-sync-audit/ui-retro-row.png) |
| Execution page grouping | filters `src/app/api.ts:18`, grouping `src/app/views/tickets.ts:49-62`, `src/app/views/records.ts:209-231`, panel `src/client/execution.tsx:190-198`; labels `locales.ts:671-693`; tests `tests/panel-execution.spec.tsx:41-72,690-708` | [`ui-execution-settled.png`](post-sync-audit/ui-execution-settled.png) — Settled / no merge needed selected, with Merged and Completed rows |

One pre-existing gap: `design.phase` is computed and shipped in both row and page payloads, but no client module
renders it; the panel shows the `设计` marker and the ordinary stage mark, not an interview/slicing phase label.
That is not sync damage (the client code was untouched), and it is recorded under "Findings not fixed".

## Item 4 — the six NATIVE registers

Verdict: four **CONSISTENT**, two **STALE** and fixed here.

`native/craft-anything`, `native/rea`, `native/rust-anything` and `native/fast-anything` match their trees: the
baseline versions/commits, the kept and deliberately left-out paths, the build scripts and staged executables, the
MCP mounts and preset rows, the tool counts where source lists allow corroboration, and the documented fixture and
formatting exceptions. Neither the sync merge nor its follow-ups change a file under `native/`.

`apps/web/native/dsh-superagent/NATIVE.md` was stale in five places and is updated:

- item 1 named "0.2.2 client packages" — now names the synced client packages;
- item 3 named Loader `1.0.0-rc.9` / Include `1.2.0` — the tree has `1.2.0-alpha.2` for both;
- item 4 pointed at the removed `src/sources/feishu-loops.ts` — retargeted to the historical note plus the live
  dsh-im-backed loop `src/sources/feishu-im-loops.ts`;
- item 29 wrote dsh-im's test directory as `tests/` — it is `test/`;
- the checks line said 1,541 tests — the suite has 1,542.

It also lacked any record of the sync's own adaptations to this package. New item 43 records the sync round only:
the React 19 devDependencies and types, the `dsh-client-ui-slots/client` import, and the `dsh-tool-registry-native`
mounts in the two design tests. New item 44 records the design drill's `git status --porcelain -uall` sampling,
which this audit added, so a future sync re-applies both. The pre-sync React dedupe in `vitest.config.ts` is not
part of the sync round and the register no longer claims it. The "How it is mounted" paragraph now names the export
the bundle guard checks, `./lib/feishu-watch.js`.

`apps/web/native/dsh-im/NATIVE.md` was stale in two places and is updated: the declared DSH compatibility is
`0.2.2-rc.5` while the tree is `0.2.3-alpha.3` (now recorded as a declaration nothing in this checkout enforces: the
manifest type calls DSH compatibility declarative, and no code reads `dsh.compatibility` or `dshReleases`; the React
18.3.1 devDependencies are recorded as test-only because the client bundle externalizes React), and the final count
said 3,545 instead of 3,554. A new note records that upstream now ships its
own IM subsystem (`vendor/im/*`, `packages/experimental/im` — package name `@deepseek-ai/dsh-im` —,
`im-bundle`, `im-session-commands`, `packages/connector/*`) which the Web bundle does not mount beside
`@xmanrui/dsh-im`.

Sync-added/renamed packages and scripts: no script the registers name was removed or renamed (the sync added
`verify-client-package-consumer-types.ts`, `verify-theme-attributes.ts`, `pre-push-typecheck.mjs`,
`semver-range.mjs` and some tests). The Web bundle still mounts only `@xmanrui/dsh-im` and `dsh-superagent`.

The one real failure found: `packages/bundle/web-app/tests/superagent-bundle.spec.ts:52` expected
`./lib/feishu-im.js` while `apps/web/native/dsh-superagent/package.json` declares and tsdown emits
`./lib/feishu-watch.js`. The mismatch dates from the pre-sync change that took Feishu intake from dsh-im, and the guard failed on `main`. Fixed the
expectation; the test now passes 4/4. This is the regression check for that fix.

## Item 5 — test effectiveness

Five deliberate breakages, each reverted immediately and never committed, turned the targeted test red:

| Mutation | Test | Result |
| --- | --- | --- |
| `src/core/design.ts` prefix loses its `^` anchor (a `设计：` inside a sentence would open a design Ticket) | `tests/design-intake.spec.ts` | 1 failed / 12 passed |
| `src/core/model.ts` `reviewApproved` drops the approval-head equality (an old-head approval would merge) | `tests/review-gate.spec.ts` | 1 failed / 4 passed |
| `src/app/runtime.ts` open-note filter drops unresolved notes (a merge would ignore an open note) | `tests/review-gate.spec.ts` | 1 failed / 4 passed |
| `src/app/runtime.ts` permission reply becomes a substring match (`不允许使用副本：…` would allow the copy) | `tests/design-handoff.spec.ts` | 1 failed / 15 passed |
| `src/executor/dsh.ts` `startBlocked` returns `false` (a first Assignment would start before its dependency merges) | `tests/runtime.spec.ts` | 1 failed / 114 passed |

The start-gate probe targets the enforcement point. The dispatch-layer start checks are redundant with it; removing
all three alone stays green (Item 2), so the executor probe is the one that proves the start gate is covered.

## Fixes on this branch

1. `packages/bundle/web-app/tests/superagent-bundle.spec.ts` — the guard now reads the export the package declares
   (`./lib/feishu-watch.js`), 4/4 pass.
2. `apps/web/native/dsh-superagent/NATIVE.md` — stale versions/paths/counts corrected and the 0.2.3-alpha.3
   adaptation entry added.
3. `apps/web/native/dsh-im/NATIVE.md` — compatibility/React/test-count facts corrected and the upstream IM
   subsystem note added.
4. `apps/web/native/dsh-superagent/tests/design-e2e.spec.ts` — the drill samples the shared
   checkout with `git status --porcelain -uall`, so a record directory that does not exist before the run is
   compared file by file instead of as one untracked path. Without this, the drill failed its isolation assertion
   for a fresh output directory while nothing outside had changed. The drill now passes, and the record linked above
   was regenerated with an output directory the run itself created.

## Findings not fixed (pre-existing, outside the sync, owner noted)

- **Design phase is dead data in the panel.** The payload carries it, no client module renders it and no locale
  key exists; the panel shows the `设计` marker and the ordinary stage. Owner: Superagent panel.
- **No panel test pins the Design badge**, and the `review` / `working` filter pills and `reviewFilterHint` have no
  panel assertion. Owner: Superagent panel tests.
- **The panel offers Merge/Discard on an ended design Ticket, and the merge queue accepts a design Ticket**,
  refusing only when the merge runs (`src/app/runtime.ts:1311`). The Eval pipeline and the merge worklist already
  exclude design work; the explicit queue and the page controls do not. Owner: Superagent runtime/panel.
- **The parts/whole-confirmation rule has no host-side enforcement** and the drill cannot detect model
  non-compliance because it scripts the model turns. Owner: design-chain prompts/host design.
- **`pnpm run test:docs` fails `verify-repository-references`** on `logs/*` and `preview.zh.svg`; reproduced in the
  sync PR on the pre-merge tree. Owner: local documentation baseline.
- **Worktree tests that need `git worktree list -z` (Git 2.36)** are not runnable on this host's Git 2.34.1, the
  same 46 baselines the sync PR records. Owner: environment.
- **No automated gate checks the path-like references in `NATIVE.md`**, which is how the dead `feishu-loops.ts`
  and `tests/` entries survived. A small existence check is a possible follow-up; it needs an allowlist for
  historical references to removed files (item 31 names several on purpose). Owner: native integrations.

## Uncertainties and limits

- This audit did not run the repository-wide `pnpm run test` or `test:coverage`; CI owns those, and the audited
  surfaces are covered by the suites above.
- Recorded-session snapshots were not re-recorded here; the sync refreshed them and the audit changed no
  model-visible behavior.
- WebKit browser tests cannot launch on this host (missing system libraries), as the sync PR already noted.
- The UI evidence is presence-only: no UI code changed, so there is no meaningful before/after pair. The capture
  scripts take screenshots and verify by eye/page text; they do not assert the labels, so the label evidence is
  the locale and test citations above.
- The design and IM drills use scripted stand-ins for the model (and, for IM, for the remote service). They
  exercise the production host paths, not a live model's compliance.
- The drill record's section 13 "Findings" paragraph is the drill's fixed template text from its introduction, not
  a finding of this run; this run found no design-flow deviation (see Item 1).
