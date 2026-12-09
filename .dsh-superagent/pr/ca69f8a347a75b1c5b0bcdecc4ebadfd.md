## Summary

Ship Game Studio as an opt-in DSH bundle and connect it to Superagent; an existing profile changes nothing until someone enables the bundle.

- New `@deepseek-ai/dsh-skill-game-studio`: 19 bundled game workflows, `game_studio_delegate` with 49 role presets, read-only `game_studio_artifacts` and `game_studio_checkpoint`, design-read and asset-write policies, phase, registry and engine checks, engine starters, and the pinned upstream Claude Code Game Studios snapshot (MIT) with its inventory and migration coverage.
- Superagent: workers and design Sessions keep the studio tools only when the enabled profile publishes them, refreshing on `tools/change`; workers get the game-specific instructions; named checks receive the Ticket base and reviewed head through `DSH_SUPERAGENT_CHECK_BASE`/`DSH_SUPERAGENT_CHECK_HEAD`; the merge gate only honors a recorded check whose commands and reviewed head still match.
- Wiring: CLI dependency, official optional-bundle catalog, Host project graph and aliases, a `./checks` package entry for the packaged Superagent commands, shipped locale metadata in all eight languages, bilingual README/Agent Note/spec, regenerated config catalog and module graph.
- The packaged commands import a dedicated `./checks` module instead of widening the plugin entry; the package publishes the emitted-tree JavaScript that module loads, plus its assets, upstream reference and `MIGRATION.md`.

### Smallest view

- `packages/skill/skill-game-studio/src/index.ts`, `src/checks.ts`, `package.json` — plugin entry, the check entry the packaged `.mjs` commands import, and the publication/export map.
- `apps/web/native/dsh-superagent/src/app/sessions.ts` — optional Studio tool mask and its `tools/change` refresh.
- `apps/web/native/dsh-superagent/src/app/runtime.ts` — check environment variables and the stricter recorded-check/merge guards.
- `packages/skill/skill-game-studio/README.md`, `MIGRATION.md`, `docs/specs/game-studio/spec.md` — what the bundle provides and which upstream behavior remains unported.

## Evidence

**Not applicable:** no UI change. The bundle is off by default and adds no client component, style, route, locale string or slot; its only person-facing surface is the existing optional-plugin card driven by package metadata.

**Baseline** `e5387aaa3f` (the parent this work starts from, where the integration existed only as an uncommitted tree); **changed** `ec6c24f674`.

**Behavior.** `packages/skill/skill-game-studio` tests: 15 files / 22 tests pass, including Loader enable/disable disposal, role delegation in a real child Session, design-read budget and section navigation, asset write validation, phase and registry checks, and session archive receipts. Superagent: 85 files, 1568 tests pass and 8 skip; the two failures in `tests/feishu-im.spec.ts` are pre-existing and untouched by this branch (that source and test are byte-identical to the base).

**Checks run.** `pnpm install --frozen-lockfile`; `pnpm run build:native-system`; `pnpm run typecheck` 5/5; `pnpm run build:artifacts` 15/15; `pnpm run build:check` 2/2; full `pnpm run lint` 0 warnings / 0 errors over 8384 files; `pnpm run publint` clean; `pnpm exec vitest run packages/skill/skill-game-studio` 22/22; the Superagent suite as above; `constraints`, `verify-plugin-entry-exports`, `verify-export-jsdoc`, `verify-package-meta`/`-paths`/`-readme-summaries`/`-readme-limitations`/`-readme-model-experience`, `verify-locale-metadata`, `verify-config-catalog`, `verify-module-graph`, `verify-official-bundle-catalog`, `verify-dependency-catalog`, `verify-tsconfig-paths`, `verify-node-next-types`, `verify-runtime-closure`, `verify-third-party-notices`, `verify-dsh-package-licenses`, `verify-skill-invocation-metadata`, `verify-agent-note-format`/`-classification`, `verify-md-wrap`/`-links`/`-budgets`, `verify-subsystem-pages`, `verify-public-repository-links`, `verify-cordis-config`, and the three bilingual pairs pass.

**Baseline failures not touched by this branch** (their cited files and policies are unchanged between `e5387aaa3f` and `HEAD`): `verify-cordis-catalog`/`verify-doc-graphs` (the three.js `ctx.sceneLibrary.list` return type `SceneLibraryListing` is not classified in `scripts/gen-cordis-catalog.ts`), `verify-translation-pairing` (the English-only `docs/specs/native-workbuddy-plugin|scene-projects-panel|session-bulk-delete/spec.md`), `verify-no-unknown-casts` (three `packages/client/ui-*` test files), `verify-empty-catch` (`evidence/design-artifacts-abandon.mjs`, `scripts/pre-commit-check.mjs`), `verify-repository-references` (`logs/*`, `packages/client/ui-projects` tests), and `verify-npm-install-layout` (npm exits 1 with no diagnostic and also fails with the package removed from the CLI dependency list).

## Merge Danger

**Door:** two-way. Reverting removes the opt-in package and its wiring. The Superagent changes are additive (two check environment variables) except the stricter merge gate, which no longer accepts a recorded check whose commands or reviewed head changed; reverting restores the previous acceptance. No persisted format, Session schema or wire API changes.

**Blast Radius:** limited to profiles that enable the bundle and to the Superagent host. The bundle is off by default; an enabled profile gains the studio tools only for workers and design Sessions, and its existing game workspaces stay read unless a Session writes there. Existing Tickets whose configured checks changed after their recorded run re-run the check instead of merging on the stale record. The new package adds one CLI dependency, one optional-bundle entry, published assets/upstream files and generated documentation.
