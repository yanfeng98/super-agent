# Native WorkBuddy plugin

English | [中文](spec.zh.md)

## Problem Statement

This fork of DeepSeek Harness ships its Web and Desktop surfaces with native plugins built from the repository itself, but the WorkBuddy connection is still an external npm bundle that each profile has to install by hand. The person uses WorkBuddy's domestic and international models daily and relies on the plugin's model catalog, credit readings, account pool, settings page and diagnostic commands. They want that connection to be part of this build like the other native plugins: present in the repository, compiled with the Web application, mounted by default in the Web composition, visible in Settings and switchable through plugin management, and kept current as upstream improves. They also need it to keep working across this fork's DSH upgrades and to preserve every existing feature, because the plugin is the only way they reach these models.

The plugin talks to WorkBuddy through the desktop application's sign-in and unofficial endpoints, so the integration carries the same account and terms-of-service risk the external bundle already documents. The request is explicitly to ship it by default, not merely to make it installable.

## Solution

Vendor the upstream repository at its v5.36.1 release (commit 45a5ba2e556ebecca8ee3cf5a695e21d8809b83f) into the fork as a private native plugin under apps/web/native/dsh-connect-workbuddy, keeping the upstream source layout, tests, documentation and visual identity so periodic re-vendoring stays a reviewable diff. Adapt only the packaging, build and host-binding seams that this fork's current DSH packages require.

The vendored plugin is mounted by the shipped Web application bundle as an always-present row, so existing and new Web profiles (Desktop runs the same composition) get it after updating without reinstalling anything. Its visible entry is the Settings WorkBuddy section, and its composition row can be switched off and on through plugin management. All upstream features are preserved with their upstream defaults: both providers, the model catalog and management, account handling, credit readings, account pool and check-in, promotional and busy indicators, the optional image and video tools, the optional WorkBuddy web search provider, the optional CodeBuddy CLI bridge, and the diagnostic CLI. Chargeable and privileged capabilities stay off until the user enables them, exactly as upstream ships them.

The upstream repository remains the development home. The fork records the vendored baseline and every local adaptation, and re-syncs by copying a newer upstream release and replaying the small delta. The previous external installation is removed from any profile that has it, because its bundle patch would otherwise insert the same row identity and shadow or duplicate the native copy.

## User Stories

1. As a Web or Desktop user, I want WorkBuddy's models in the model picker after signing in to the WorkBuddy desktop application, without installing a plugin first.
2. As the owner of an existing Web profile, I want the native integration active after updating the build, without recreating my profile or losing settings.
3. As a user with both domestic and international WorkBuddy accounts, I want both provider groups available at the same time, isolated from each other.
4. As a user, I want each model's credit multiplier and current promotional badge shown in the picker, so that I can choose what a request will cost.
5. As a user, I want to enable and disable individual models, choose a default reasoning tier, mark image input, allow a no-thinking tier, and set a context budget, with my choices saved as a draft until I confirm.
6. As a user, I want to see the accounts found in the WorkBuddy desktop application, sign in by scanning a code, import and export account records, and delete an account from the plugin without touching the desktop application's own sign-in.
7. As a user, I want a read-only credit reading beside the composer that follows the region of the model my session is using and refreshes on a configurable interval.
8. As an account-pool user, I want to choose pool members, batch check in and test them, and optionally let the plugin switch accounts when a request fails, with the documented deterministic ordering.
9. As a user, I want daily automatic check-in to stay off until I enable it, so that no benefit is claimed on my behalf by default.
10. As a user, I want to see unclaimed benefits, model busy levels and queue positions, so that I can decide when and with which account to send a request.
11. As a user, I want image and video generation tools to appear only after I opt in per region, with their real charges made clear before I use them.
12. As a user, I want WorkBuddy search to be available as an optional search provider, off by default and selected independently of other providers.
13. As a user, I want the CodeBuddy CLI bridge and its slash command only after I enable them, so that the default tool set stays unchanged.
14. As a user, I want the plugin's diagnostic commands to report sign-in, region, catalog and account state without opening the browser.
15. As a user, I want a dedicated Settings page with the account, model, capability and diagnostic views, and an optional sidebar panel that I can leave off.
16. As a user, I want the plugin listed in Settings with its own title, description and icon, and its composition row switchable off and back on through plugin management.
17. As a user, I want switching the plugin off to stop its background activity and requests, and switching it on again to restore the same settings, accounts and catalog choices.
18. As a user, I want the plugin's risk, privacy and disclaimer notices kept in the build, because the integration is unofficial.
19. As a Windows user, I want the same behavior as on macOS and Linux, including credential file protection and path handling.
20. As a macOS or Linux user, I want the same behavior as on Windows, with no platform-specific installation step.
21. As a user who already installed the external bundle, I want a documented migration that removes it cleanly before the native copy takes over.
22. As a maintainer, I want the vendored copy to keep the upstream file layout and style, so that re-vendoring a newer release is a reviewable diff rather than a rewrite.
23. As a maintainer, I want the vendored baseline commit and every local adaptation recorded, so that the next sync can replay them deliberately.
24. As a maintainer, I want the plugin's build, type check and tests wired into this repository's checks, so that a DSH upgrade cannot silently break it.
25. As a maintainer, I want a test that boots the real Web composition and proves the plugin row loads, both providers register and the client bundle is served.
26. As a maintainer, I want the plugin's tests to run without network access, without the WorkBuddy application and without real accounts, using fixtures and fake gateways.
27. As a maintainer, I want the plugin to keep its upstream defaults for chargeable and privileged features, so that a default-on install does not spend credits or take over search without a deliberate opt-in.
28. As a security reviewer, I want the desktop application's authentication files to remain read-only and the plugin's own credential vault to stay under the harness home, as upstream implements it.
29. As a privacy reviewer, I want this integration to add no telemetry of its own and to keep the plugin's documented privacy behavior.
30. As a user with existing sessions, I want provider identities, model identities and the settings namespace unchanged, so that recorded model selections and saved settings keep working.
31. As a user, I want the plugin's settings and panel surfaces to keep their upstream look and behavior rather than being redesigned.
32. As a user without the WorkBuddy application installed, I want a clear, actionable diagnostic instead of a silent empty model list.
33. As a maintainer, I want the plugin's own test suite to run in the repository's check pipeline, so that its 160 existing tests keep protecting the vendored copy.
34. As a user, I want the integration to change no default model selection and to leave conversations that do not use WorkBuddy models unaffected.
35. As a user of the headless, SDK or ACP profiles, I want the plugin not to be mounted by default, while still being installable as a standalone bundle if I choose.
36. As a maintainer, I want a documented upstream-drift risk and a named place to record each sync, so that future upgrades know what to expect.

## Implementation Decisions

### Placement and identity

- The vendored plugin lives at apps/web/native/dsh-connect-workbuddy as a private workspace package named dsh-connect-workbuddy, matching the existing native-plugin precedent (dsh-im and dsh-superagent). It is not published to npm by this fork and carries no @deepseek-ai scope.
- The package version tracks the upstream release it came from (baseline 5.36.1). Author, copyright, license, repository, homepage and issue links continue to name the upstream project and its author.
- The vendored tree keeps the upstream layout and style: source files, tests, docs, locale files, icons, the native Turing SDK worker, build scripts and the existing tsdown configuration. apps/web/native already exempts vendored plugins from the repository linter and from the packages TypeScript programs, which is what makes periodic re-vendoring practical.
- A native-build note at the top of the README states which upstream release this copy is, that it is the build this fork ships, and where upstream development continues. The existing upstream documentation, including privacy, risk, known limitations and the disclaimer, stays in the tree.

### Default composition

- The package becomes a dependency of the shipped Web application bundle, and that bundle's patch inserts the plugin row under the row identity dsh-connect-workbuddy with no configuration override. The plugin's own defaults apply.
- Because the row belongs to the Web application bundle, every Web profile gets it on its next start, including profiles created before this change, and Desktop runs the same composition. No profile template change and no migration step are needed for default-on.
- The plugin appears in Settings as its own WorkBuddy section with its locale title, description and icon. The Plugins page does not render rows of built-in profile bundles, so the composition row is switched through plugin management rather than a page card. Default-on does not change the user's selected model or any other plugin's behavior.
- The package keeps its own bundle patch for standalone installation in other profiles. No shipped profile other than the Web composition selects it by default, so headless, SDK, SDK-minimal and ACP profiles do not load it unless a profile lists it.

### Build, type and test wiring

- A build gate builds the plugin's host and client entries in the repository's artifact build, and the Web build depends on that gate, so the client bundle exists before the shell serves it.
- A type-check gate and a test gate run the plugin's own TypeScript compilation and vitest suite in the repository's check pipeline. The plugin's own tsconfig and test configuration remain authoritative.
- The plugin keeps its own tsdown outputs: an ESM host entry with the diagnostic CLI entry, and a CommonJS browser bundle emitted through the module-loader banner with the module id dsh-connect-workbuddy. That id must equal the row/module identity used by the Web roster.
- Workspace adaptation: every @deepseek-ai dependency uses the workspace protocol, schemastery comes from the workspace, @earendil-works/pi-ai is aligned with this fork's pinned 1.6.0, and the client build uses the repository's React 19 line. Published semver peer ranges for in-tree packages are replaced by workspace ranges; the upstream peer ranges survive only where the package remains independently installable.
- The package must be resolvable from the running installation the same way the other native plugins are, so the row loads without a per-profile install.

### Runtime compatibility

- Provider ids workbuddy and workbuddy-global, the shared model identity, the settings namespace, the credential vault location and the usage paths stay unchanged. Existing sessions, model selections, saved settings and vault files therefore keep working across the switch from the external bundle to the vendored copy.
- Only the seams this fork's current DSH packages require are adapted: the retired settings-plugins client package is removed from the client inject list and from imports; settings-section registration uses the current `settings.section` path, which is the plugin's visible entry because the Plugins page draws no card for a built-in profile bundle; the slot surfaces the plugin already uses keep their current names and semantics; React 19 upgrades the client types and any obsolete React 18 usage; llm and pi-ai API drift is reconciled against the versions this fork ships.
- Behavior parity is the contract. No upstream feature is removed, and no new feature is added. Compatibility shims that exist only for DSH lines this fork no longer supports may be dropped when they are dead in this tree, and each such drop is recorded in the vendored delta.
- The host entry keeps working when optional services are absent, as upstream already implements: a composition without the Web server or settings service still loads the provider, and the full experience appears only where those services exist.

### Feature parity and defaults

- The full 5.36.1 feature set is preserved: dual providers; catalog, multipliers, promotional badges, busy levels and queue positions; per-model enablement, reasoning tier, image input, no-thinking tier and context budget; account discovery, scan sign-in, vault, import and export; the credit reading and per-account balance panel; the account pool, batch check-in and test, auto-switch ordering and check-in schedule; benefits; the image and video tools; the WorkBuddy search provider; the CodeBuddy CLI bridge and its command; the diagnostic CLI; the settings page; and the optional sidebar panel.
- Chargeable or privileged capabilities keep their upstream defaults off: image generation, video generation, WorkBuddy search, the CLI bridge, daily automatic check-in, the sidebar panel, usage identity headers, prompt-order rewriting, session-title rewriting and channel-reject continuation. Enabling one is an explicit user action.
- The providers stay registered even with no usable credentials, because the settings page is the sign-in entry; with no account, no models are listed. The desktop application's authentication files remain read-only, and the plugin's own vault stays under the harness home.
- No default model selection changes, and conversations that use other providers are unaffected.

### Upstream sync

- The upstream GitHub repository remains the development home. This fork vendors a release, it does not become the plugin's upstream.
- The vendored baseline is recorded as release v5.36.1 at commit 45a5ba2e556ebecca8ee3cf5a695e21d8809b83f, together with a delta document that lists every local adaptation to the vendored tree: package metadata and workspace ranges, the build and test gates, React 19, the retired host packages removed from the client inject list, and any dead compatibility shim dropped.
- The sync procedure is deliberate and manual: choose a newer upstream release, copy its tree, replay the recorded delta, run the plugin's suite and the repository's build, type check and composition test, then update the baseline and the delta. No automatic updater and no runtime dependency on the published npm package are introduced.
- Because upstream targets DSH 0.1.7 through the 0.2.x line while this fork tracks a later 0.2.3 line, each sync includes a drift review; the delta doc records what had to change and why.

### Migration and coexistence

- An external installation of the same plugin must be removed from any profile that has it before the native row is relied on. Otherwise the profile's bundle patch inserts the same row identity after the Web application bundle, and the two copies shadow or duplicate each other. The native-build README documents the removal and how to confirm it.
- No automatic uninstallation is performed. Accounts, saved settings and the credential vault survive the switch because their identities and locations do not change.
- The vendored copy is the only supported copy in this fork; reinstalling the npm package into a profile is not a supported configuration.

### Risk, licensing and privacy

- The upstream MIT license, copyright and third-party notices are retained in the vendored tree, and any attribution the upstream project carries for borrowed work is preserved.
- The integration remains unofficial. The WorkBuddy, Tencent and DeepSeek disclaimer, the account-risk notice and the known limitations stay visible. Shipping it by default is an explicit decision of this fork, recorded as a decision record, not a claim of authorization.
- The integration adds no telemetry. The plugin's own privacy behavior, local-only credentials and per-user sign-in remain unchanged; no credential is shared between users or machines.

### Documentation

- The README gains the native-build note and the migration note; a sync/delta document records the baseline and local adaptations.
- The plugin's existing feature, risk, privacy and platform documents remain the authoritative description of behavior; this fork does not rewrite them.
- The plugin's Settings section reads its title and icon from the package, so the shipped product shows the upstream copy and artwork without new text.

## Testing Decisions

A good test here asserts observable behavior at the plugin's public surfaces: a plugin row loads or does not, a provider appears in the model catalog, an HTTP endpoint answers, a tool is or is not registered, a client surface renders, and a command prints. Tests must not reach into the plugin's internal helpers, and they must never contact WorkBuddy or read a real user's credentials or application data.

Seam 1, the highest and most valuable: boot the real shipped Web composition (the base bundle and the Web application bundle as the running product assembles them) and assert the plugin's row loads, both providers register, the plugin's client bundle is served under its module id, the settings section and the plugin management row exist (the Plugins page lists the row in its inventory but draws no card for a built-in profile bundle), and switching the row off removes the providers. This extends the existing Web composition tests rather than inventing a new harness, and it is the test that proves the default-on claim end to end.

Seam 2: the plugin's own vitest suite, kept with the vendored tree and run by the repository's check pipeline. It already covers the host behavior, the browser components, the credential and catalog logic, the tools and the CLI with fixtures, fake gateways and temporary homes. The integration keeps that suite authoritative and only adapts it where the fork's API versions differ. Tests remain network-free and account-free, and Windows-specific cases stay in the suite.

Seam 3: the build and type-check gates. The host and client bundles must both build with the plugin's tsdown configuration, the client bundle's module id must match the row identity, and the plugin's TypeScript must compile against this fork's workspace types. A broken client build is invisible at boot, so this seam is checked explicitly rather than inferred from the host build.

Prior art in this repository: the existing native plugins' build gates in the artifact build, the Web composition and profile tests that boot the real bundle layers, the plugin-manager tests that pin bundle and row listing, and the whole-client test tier that imports client sources through path aliases. The integration should follow those shapes rather than add a parallel harness.

Coverage: apps/web/native sources are outside the packages per-file coverage gate, exactly as the other vendored native plugins are. The integration requires the plugin's own suite to pass and does not add repository-wide coverage thresholds for the vendored tree.

Required new coverage for the integration itself: a composition test for default-on and switch-off, a composition or build assertion that the client bundle is served with the right module id, and a check that no models appear without credentials while the providers remain registered. The remaining behavior is covered by the plugin's own suite.

## Out of Scope

Publishing the vendored package to npm, taking over the upstream repository or its release process, or changing the upstream project's maintenance model.

New WorkBuddy features, behavior changes, or fixes that upstream does not have; the vendored copy is a faithful port of one upstream release plus the smallest binding adaptations.

Redesigning the plugin's settings page, sidebar panel, credit reading or other UI into the repository's design system. The upstream look and interaction are kept, consistent with the other vendored native plugins.

Automatic synchronization with upstream releases, an updater in the running application, or a runtime dependency on the published npm package.

Mounting the plugin by default in the headless, SDK, SDK-minimal or ACP profiles. It remains installable there as a standalone bundle but is not part of those compositions.

Changing how WorkBuddy is reached, replacing the desktop sign-in, obtaining official API access, or obtaining authorization from Tencent or WorkBuddy. The account and terms-of-service risk remains the user's own.

Changing billing, credit accounting or account-pool economics.

Automatically uninstalling the external npm plugin from existing profiles; the operator performs that migration with the documented steps.

Meeting the packages per-file coverage gate for apps/web/native sources, or refactoring the vendored code to the packages code-style gates. The vendored-tree exemption is the established policy for native plugins.

Translating the plugin's upstream documentation into the repository's bilingual documentation format, or folding its documents into the product documentation tree.

## Further Notes

The shape follows this fork's own precedent rather than the package-publishing convention: dsh-im and dsh-superagent are private vendored plugins under apps/web/native, excluded from the repository linter so upstream style can be preserved for syncs, built by their own scripts, and mounted by the Web application bundle. A published @deepseek-ai package would have forced the per-file coverage, JSDoc, error-handling and typing gates onto roughly 150 vendored source files and made every upstream sync a merge rather than a copy, which is why the vendored placement was chosen.

The plugin is large and mature: about 150 source files and 160 test files at v5.36.1, with a host face (providers, credentials, catalog, account pool, tools, search provider, CLI bridge, diagnostic CLI), a browser face (settings page, credit reading, model label, quota notice, sidebar panel, busy overlay) and a native worker. The slices stage verification of that surface; they are not incremental feature construction, because the whole tree is vendored at once and then made to work under this fork's current packages.

WorkBuddy is an unofficial integration that uses the desktop application's sign-in and private endpoints. The upstream project already documents account-ban and interface-change risk and states that it is unrelated to Tencent, WorkBuddy and DeepSeek. Default-on was an explicit request by this fork's owner after seeing that description; the risk documents stay in the tree, and the decision record captures why this fork accepts the risk.

Provider ids, the shared model identity, the settings namespace and the credential vault location are compatibility surfaces. Changing any of them would break recorded model selections, saved settings or existing vault files, so a future change must treat them as a migration rather than a rename.

Upstream drift is the main long-term risk. The plugin declares support for DSH 0.1.7 through 0.2.x, while this fork tracks a later 0.2.3 line; a DSH upgrade can change the settings, slot, llm or pi-ai APIs the plugin binds to. The sync procedure and the delta document exist so the next person sees which seams were adapted rather than rediscovering them.

The plugin's host code starts background refreshes and timers when mounted. Without a WorkBuddy account it stays quiet and lists no models, but the default-on decision does mean its startup path runs in every Web profile; the composition test should notice a load failure rather than let it surface as missing models only.

The plugin's own documentation remains the source of truth for feature behavior. This specification records the integration contract, not a second copy of the plugin manual.
