# Native dsh-connect-workbuddy

This directory is the source-vendored copy of [`dingminhua/dsh-connect-workbuddy`](https://github.com/dingminhua/dsh-connect-workbuddy) that this DeepSeek Harness fork builds as a native WorkBuddy connector. It is not installed from npm, and it is not a third-party profile plugin. The upstream project remains the development home; this fork vendors a release and records the small build and host-binding delta below so a newer release can be copied in and the delta replayed.

## Baseline

- Upstream release: `v5.36.1`
- Upstream commit: `45a5ba2e556ebecca8ee3cf5a695e21d8809b83f` ("fix(media): 换号改用 vault id，修池首 14018 账号永远换不走（#358）")
- Package version: `5.36.1`
- License: MIT. The upstream `LICENSE`, `THIRD_PARTY_NOTICES.md`, author and copyright fields are preserved.
- Upstream source, tests, documentation, locale files, icons, the bundled Turing SDK worker and the build scripts are kept in their upstream layout.

## What is built

The package keeps its own tsdown configuration:

- `lib/index.js` — the ESM Host entry (both WorkBuddy providers, settings, routes, tools, search provider, CLI bridge and diagnostic CLI), with `lib/bin.js` as the `dsh-connect-workbuddy` diagnostic command.
- `lib/client.js` — the CommonJS browser bundle emitted through the shell's module-loader banner under the module id `dsh-connect-workbuddy`. That id is also the bundle row id in `cordis.patch.yml`.

The fork's Web application composition mounts the row; that dependency and patch entry arrive with the default-mount slice of the same handoff, recorded in `docs/specs/native-workbuddy-plugin/superagent.yml`. No profile edit or `dsh plugin add` is needed once it lands.

## Local modifications from upstream

1. **Private workspace package.** `pnpm-workspace.yaml` lists `apps/web/native/dsh-connect-workbuddy`, and `scripts/build.ts` runs its `build` script before the Web shell build, so `lib/client.js` exists when the shell serves it. `package.json` sets `private: true`, declares every `@deepseek-ai/*` dependency and peer with the workspace protocol, and aligns the non-workspace pins with this checkout: `@earendil-works/pi-ai` `^1.6.0`, React and React DOM `^19.3.1` with `@types/react`/`@types/react-dom` `~19.3.0`, TypeScript `^6.0.3`, tsdown `^0.22.2`, vitest `^4.1.11` and jsdom `^29.1.1`. Package name, version, author, copyright, repository, homepage, issue links, `bin`, `icon`, `exports`, `files` and the bundle patch stay as upstream wrote them.
2. **No install-time build.** The upstream `prepare` script is removed, because a pnpm workspace install must not build this package. `prepack` stays so `scripts/check-pii.mjs` still guards any accidental pack, but no lifecycle in this workspace runs it; `build` stays the explicit gate.
3. **Root package-manager files stay with the fork.** The upstream `.git`, `pnpm-lock.yaml` and `pnpm-workspace.yaml` are not copied: the fork root owns workspace membership and the lockfile. The upstream `.github` CI definition, `.gitignore` and `.gitattributes` are kept, so the vendored repository checks keep reading the files they expect and the generated `lib/` output stays ignored.
4. **Upstream whitespace preserved.** The fork's root `.gitattributes` disables the trailing-whitespace check for this directory, as it already does for the vendored `rea` and `craft-anything` trees, so the few upstream lines with deliberate Markdown hard breaks and final blank lines stay byte-identical for the next sync.
5. **Retired client settings package removed.** Upstream imported the type-only augmentations of `@deepseek-ai/dsh-client-ui-settings-plugins` and injected it. This fork retired that package in favour of the Plugins page (`@deepseek-ai/dsh-client-ui-plugin-manager`) and `settings.section` from `@deepseek-ai/dsh-client-ui-settings`, which the card already registers against. The two type-only imports, the tsdown client external, the `dsh.client.inject` entry, and the peer/dev declarations are removed; no registration path changed.
6. **Test alignment.** `tests/client-host-contract.spec.ts` now expects the three remaining injected client packages, and `tests/issue283-optional-client-ui-peers.spec.ts` checks workspace ranges instead of the published host-line range. `tests/dsh-line.spec.ts` is dropped: it pinned npm semver host ranges (`>=0.1.7-rc.1 <0.3.0-0`) and the shipped-bundle compatibility gate, and neither applies to a private workspace package. The three model-label suites import `SlotCore` from the package's source client entry (`@deepseek-ai/dsh-client-ui-slots/src/client/index.ts`): this fork's package root is the empty Host row and the built `./client` entry is a module-loader bundle, so neither can be constructed in a Node test.
7. **Repository gate exemption.** `scripts/verify-application-entrypoints.ts` skips `apps/web/native/`: this vendored tree keeps its upstream shebang dev scripts, and its `bin` is the diagnostic CLI run through `dsh plugin exec`, not an application launcher. The linter and the baseline inventory already exempt the same directory.
8. **Provider-seam integration coverage.** `tests/provider-core.spec.ts` mounts the plugin against this fork's `@deepseek-ai/dsh-llm` runtime, a real loopback shim and a fake gateway, and covers both routes, model discovery, catalog multipliers, a streamed tool call and the quota failure mapping. The upstream suite tests the adapter, shim and store separately; this file is the end-to-end seam test the handoff requires.
9. **WSL terminal isolation.** `tests/setup-per-file-home.ts` deletes `WSLENV`, `WT_SESSION` and `WT_PROFILE_ID`. Windows Terminal exports them into a WSL shell, and the `atRestSpawnEnv` cases assert the plugin does not add `WSLENV`; without the deletion those tests read the terminal's environment instead of the plugin's decision. A CI runner without those variables is unaffected.
10. **Host-surface seam coverage.** `tests/host-surfaces.spec.ts` boots a real Loader profile with `@deepseek-ai/dsh-settings`, `@deepseek-ai/dsh-config-editor`, `@deepseek-ai/dsh-llm` and, for the HTTP case, `@deepseek-ai/dsh-host-webserver`. It asserts that the WorkBuddy namespace is the `include:dsh-connect-workbuddy` entry id the Web bundle uses, that the usage and account-credits read routes answer from the plugin's state without token material while the write route stays non-anonymous, and that the five model choices written through `__save` reach the profile patch and survive a fresh boot. `tests/session-projections.spec.ts` registers the host's own `modelSelection` and `workingDirectory` units on the fork's real `@deepseek-ai/dsh-session-projection` registry and drives the plugin readers against them; the CLI bridge's `workingDirectory` key is exported as `WORKING_DIRECTORY_PROJECTION_KEY` so that test binds to the plugin's spelling. The tests add dev-only workspace dependencies (`dsh-app-boot`, `dsh-config-editor`, `dsh-session`, `dsh-session-projection`, `dsh-agent`, `dsh-working-directory`).

## Syncing a newer upstream release

1. Copy the upstream `.gitattributes`, `.github/`, `.gitignore`, `AGENTS.md`, `CHANGELOG.md`, `CONTRIBUTING.md`, `LICENSE`, `README.md`, `README.en.md`, `RELEASING.md`, `THIRD_PARTY_NOTICES.md`, `awesome-dsh-plugin-submission/`, `cordis.patch.yml`, `docs/`, `evidence/`, `icons/`, `locale/`, `native/`, `screenshots.json`, `scripts/`, `src/`, `tests/`, `tools/`, `tsconfig.json`, `tsconfig.client.json`, `tsdown.config.ts`, `vitest.config.ts` and `vitest.card.config.ts` over this directory. Do not copy its `.git`, `pnpm-lock.yaml` or `pnpm-workspace.yaml`.
2. Re-apply every item in **Local modifications from upstream** and update the baseline above.
3. Run `pnpm install`, then the checks below, then the fork's Web build and a Web boot check.

## Checks

- `pnpm --filter dsh-connect-workbuddy run build` builds both entries and runs `scripts/verify-entry-artifacts.mjs`.
- `pnpm --filter dsh-connect-workbuddy run typecheck` compiles the Host and Client tsconfigs against this checkout's workspace packages.
- Run `pnpm run build:artifacts` from the repository root first: the seam tests import the workspace packages' built entries. Then `pnpm --filter dsh-connect-workbuddy run test` runs the vendored vitest suite.
- `pnpm run build:check` and `pnpm run lint` cover the repository aggregates; `apps/web/native/` stays outside the linter corpus so upstream style survives syncs.
