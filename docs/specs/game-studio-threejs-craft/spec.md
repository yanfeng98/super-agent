# Fuse the Three.js game skills pack into Game Studio as its Web craft layer

English | [中文](spec.zh.md)

## Problem Statement

The person asked whether the `majidmanzarpour/threejs-game-skills` pack can be integrated into this project. The pack is ten three.js game skills — a director, gameplay systems, AAA graphics, AAA VFX, game UI, debug/profiling, QA/release, and three asset generators — shipped with a Vite + TypeScript game scaffold, a strict-TypeScript VFX kit, a Playwright canvas inspector and an evidence validator.

Today the pack reaches an agent only through `npx skills add` or a checkout against the user's runner. Nothing in this repository pins the text a run followed, the user installs and updates it by hand, and an offline run cannot rely on it at all. This repository already turned the same situation down for a scene repository and for the image-to-3D pipeline: both are pinned, read-only snapshots inside a bundled provider.

The repository also already owns the game-making entry. Game Studio is an optional bundle with nineteen workflows, a project settings and stage model, stage gates, role presets, artifact and checkpoint tools, and a Web engine whose only three.js support is a thin starter template. That starter boots a game but carries no craft guidance for gameplay, graphics, VFX, UI, debugging or browser evidence, so a premium three.js game request falls back on the pack installed outside the repository.

The person rejected two parallel routes. The pack must fuse into the existing game-making capability, with Game Studio owning the project layer and the pack owning the Web craft layer, so the pair does more than either alone. `dsh-threejs` is scene reuse, procedural-world study and image-to-3D reconstruction, not game production, so it is not the entry. Fusion has to settle three collisions: the pack's director duplicates Game Studio's routing; the pack's skills address siblings through `../<skill>` and runner install roots; and the pack targets three.js ^0.184 while this repository pins three.js 0.186.1.

## Solution

One optional bundle, one capability. Enabling Game Studio adds the ten three.js craft entries to the same catalog the nineteen studio workflows already use, and disabling it removes all of them together. Game Studio keeps what a project needs: stage, brief and design documents, production tracking, review, QA plan and stage gate, release, role delegation, the artifact and checkpoint tools, engine settings and the Web starter. The pack supplies what a Web build needs: the director as the Web craft route, the nine specialists loaded by phase, and the packaged scaffold, VFX kit, canvas inspector and evidence validator they use.

The ten entries keep the names the pack publishes, and each states that it is the Web craft route inside Game Studio rather than a second studio. The director no longer owns scope or stage; it maps its craft phases onto the studio's workflows and keeps the quality bar, the scorecard, asset sourcing, recovery and verification ownership.

A Web game starts from the scaffold the pack ships, which replaces the thin three.js starter template. The scaffold and the copied VFX kit run on the repository's pinned three.js 0.186.1, declare the scripts the starter contract requires — build, test and smoke — and carry a committed dependency lock. A fresh starter builds, tests and smokes through the studio's existing verification command.

Evidence lands where Game Studio already looks. The canvas inspector captures the declared viewport/state set, the evidence validator checks it, and the run leaves its manifest, reports, screenshots and a dated smoke verdict under `production/qa/`, so `game-studio-verify` and the stage gate read one capability's evidence instead of a separate folder. A missing toolchain — node, python3, uv for the image generator, Playwright Chromium — is a named refusal with its install command, never a skipped check.

The capability stays offline and attributed: no clone, no global install, no runtime dependency on three.js in any DSH package, and the upstream repository, pinned commit and MIT notice travel with the copy. The bundle remains off by default, so a profile that never enables it behaves exactly as before.

## User Stories

1. As a DSH user making a Web game, I want the ten three.js craft skills inside the Game Studio bundle, so that enabling one bundle gives me the whole game capability.
2. As a DSH user, I want the studio workflows and the craft skills to appear as one capability, so that I do not choose between two competing game entries.
3. As a DSH user, I want the craft entries to keep the names the pack publishes, so that the pack's own routing text and any reference I read still resolve.
4. As a DSH user, I want each craft entry to say it is Game Studio's Web craft route, so that I know when to load it instead of treating it as a separate studio.
5. As a DSH user starting a Web game, I want the prototype workflow to hand me the packaged three.js scaffold, so that the first playable slice starts from the base the evidence flow expects.
6. As a DSH user, I want the scaffold to install the repository's pinned three.js version, so that what I build matches the engine note the studio verified.
7. As a DSH user, I want the scaffold to declare a smoke command, so that the studio's smoke gate can run it without a hand-written script.
8. As a DSH user, I want the canvas inspector to capture every viewport/state pair I declare in one browser, so that one pass produces comparable evidence.
9. As a DSH user, I want each capture line to report PASS/FAIL, GPU, pixel metrics, over-budget rows, error counts and file paths, so that I can judge a run from one line.
10. As a DSH user, I want the evidence validator to check the declared run ID, viewports, states, non-blank captures and artifacts, so that coverage is proven rather than asserted.
11. As a DSH user, I want the evidence to land where Game Studio already looks, so that the verify workflow and the stage gate see it without special configuration.
12. As a DSH user, I want the smoke verdict to be a dated report in the studio's format, so that the QA gate can grade the run.
13. As a DSH user, I want the scaffold, VFX kit and references at the repository's three.js version, so that copied code matches the installed library.
14. As a DSH user, I want a missing toolchain to fail as a named refusal with its install command, so that a stalled run is diagnosed instead of guessed.
15. As a DSH user generating models, images or audio, I want the three asset skills to stay optional and credential-gated, so that a procedural game needs no paid API.
16. As a DSH user, I want asset jobs and their recovery recorded in the workspace, so that an interruption does not spend credits twice.
17. As a DSH user, I want the packaged skill directories read-only, so that my state and captures live in my workspace and the shipped tree stays intact.
18. As a DSH user, I want a fresh Web starter to build, test and smoke through one command chain, so that the first build proves itself.
19. As a DSH user, I want the studio's engine view to report the Web build baseline, so that I can tell which three.js version the project runs.
20. As a DSH user, I want the verify workflow to keep its verdict rules, so that a skipped capture cannot become a pass.
21. As a DSH user fixing one HUD, I want the craft layer to run narrowly, so that a small edit does not trigger a full studio pass.
22. As a DSH user, I want the craft entries to route by description, so that a game request finds the director without naming it.
23. As a DSH user, I want the upstream repository, pinned commit and MIT notice recorded, so that I can tell which text I followed.
24. As a DSH user, I want the bundle to stay off by default, so that a profile that never enables it behaves as before.
25. As a DSH maintainer, I want the pack as a pinned snapshot inside the existing package, so that adding it needs no new package, bundle row or release surface.
26. As a DSH maintainer, I want a second provider for the pack, so that each attribution stays truthful and the studio's upstream archive is not mixed with it.
27. As a DSH maintainer, I want the pack's upstream-only files excluded by a recorded rule, so that the package ships the capability and nothing that contradicts the build story.
28. As a DSH maintainer, I want the pack's asset tree excluded from the documentation, prose, translation and lint gates the same way sibling upstream trees are, so that shipping it needs no per-file exceptions.
29. As a DSH maintainer, I want the catalog and parity records to distinguish vendored craft skills from ports of the studio's upstream workflows, so that parity stays honest.
30. As a DSH maintainer, I want a broken packaged file to fail at load with the offending path, so that a partial copy cannot ship as a shorter catalog.

## Implementation Decisions

**Package and provider.** The pack joins `@deepseek-ai/dsh-skill-game-studio` as a second bundled provider registered from the same plugin. The provider carries the pack's own upstream attribution (`majidmanzarpour/threejs-game-skills`) and the ten skill directory names; the studio's existing provider keeps its own upstream. Both use the shared bundled-provider discovery, load and failure semantics: a missing or invalid `SKILL.md` is reported once, omitted from a complete catalog, and removes its entry on load; a composition without a skill registry leaves the registration idle; disposing the plugin removes every registration. Provider names stay unique within the registry.

**Snapshot layout and record.** The pack ships verbatim under the package's assets root: one directory per skill, with each skill's `references/`, `scripts/` and `assets/` kept inside its own directory, because the scaffold, VFX kit, scorecard anchors, inspector and validator are resolved relative to their owning skill. A packaged record states the upstream repository, the pinned commit, the MIT license file that travels with the copy, the shipped tree, the excluded upstream-only paths and the re-sync procedure. Every path a packaged entry cites resolves inside the package; nothing is fetched at run time.

**Excluded upstream-only files.** The installer, the root `scripts/` tree including its maintainer tests, the root `package.json` and lock, the root `README.md` and `AGENTS.md`, `.gitignore`, every skill's `agents/openai.yaml`, CI and release metadata are excluded by the recorded rule. The license stays. The exclusion rule is part of the snapshot record so a later re-sync replays it instead of rediscovering it.

**Addressing adaptation.** Every packaged entry's sibling and `this-skill-dir` paragraph is rewritten to the loaded base-directory contract: the catalog entry reports the skill's base directory, siblings resolve beside it by their published names, and every relative path in the body and references is prefixed with that base directory. Runner install roots and the pack's per-runner discovery chain are removed. Scripts keep resolving their own inputs relative to themselves, so an absolute-path run needs no install location.

**Director demotion.** The director becomes the Web craft route, not a total game entry. It states that Game Studio owns scope, stage, design documents, review, QA verdicts and release, and that the director owns how the Web build is made. Its phase table maps onto studio workflows — design and brief to start/design, the playable loop to prototype, graphics, VFX and UI to their phases, debugging to review/polish, release evidence to verify/release — and the nine specialists load by phase. The director keeps the quality bar, the visual scorecard, asset sourcing and recovery, and verification ownership; delegation guidance stays generic where DSH tools exist, naming the studio's delegation surface rather than a runner-specific one.

**Three.js baseline.** Game work pins three.js `0.186.1` and `@types/three` `0.186.0` exactly, matching the studio's Web engine note and starter. The scaffold's dependency ranges become exact pins with a committed lock, every `^0.184` reference in the packaged text becomes `0.186.1`, and the VFX kit, scaffold TypeScript and references are re-checked against the repository's packaged r177–r186 change note. The scaffold keeps its test hooks, seeded RNG, Playwright capture and bot-playtest templates.

**Starter replacement.** The Web starter's `three` variant becomes the pack scaffold: `create-web-starter` copies the complete scaffold tree for that renderer instead of three template files, writes the studio's `project.yaml` (Web engine, run/build/test/smoke commands), the studio README and `verify-starter.mjs`, and keeps a committed `package.json`, lock and `src/main.ts`. The scaffold gains the `smoke` script and whatever build/test scripts the starter contract requires. `verify-starter.mjs` is unchanged and must pass on the new variant. The thin three template is removed rather than kept beside it.

**Evidence contract.** The inspector's manifest, reports and screenshots live under `production/qa/evidence/` (`evidence.json` plus one run directory), and each verification pass writes a dated smoke report in `production/qa/smoke-<date>-<runId>.md` carrying the run ID and a full-run `Verdict: PASS` line. The inspector and validator defaults, help text and the packaged router and references are updated to those paths. No quick-run marker is written. Game Studio's existing evidence scan, QA view and stage gate read these locations without new scanning code; a pass requires the declared capture set and the validator's result, and a missing toolchain is a named refusal.

**Catalog and parity distinction.** The ten craft entries are vendored skills, not ports of the studio's 78 upstream workflows. The catalog, parity record and migration coverage keep the studio's port accounting unchanged and record the pack as its own vendored family; the existing assertion that every packaged `game-studio-*` directory parses stays at nineteen, and the composition expectation grows to twenty-nine entries. No craft skill is claimed as a studio workflow port.

**Documentation.** The package README states the two providers, the entry families, the attribution, the starter contract, the evidence locations and the known limits. The Game Studio user guide gains the Web craft route, the starter and the evidence chain. The spec and its Chinese pair follow the repository's pairing contract; the upstream skill text stays in its own language.

**Gates and shipping.** The pack's asset tree joins the existing upstream-asset exclusions for documentation, prose, translation pairing and lint gates; the package's published-assets workspace constraint covers it; no client UI, locale or plugin-inventory artwork changes. The bundle remains optional and switched off by default.

## Testing Decisions

Good tests here check observable contracts rather than the pack's own implementation: which catalog entries exist, what each loaded body names and where its base directory resolves, which failure is reported for a broken copy, what a fresh starter produces, and whether Game Studio sees the evidence a pass wrote. They do not assert the rendered quality of a generated game; the pack's verification battery remains the authority there.

Seams, highest first. The primary seam is the skill registry as seen by a real Cordis composition loaded from this repository's own loader configuration: the catalog lists the nineteen studio workflows plus the ten craft entries, each craft entry carries its published name, a description that routes it, the pack's upstream attribution and a base directory inside the package, and loading any craft entry returns its rewritten body. The failure seam breaks one packaged file at a time — a missing `SKILL.md`, a frontmatter name that disagrees with its directory, a missing reference the body cites — and each produces one reported failure naming the path, is omitted from an otherwise complete catalog, and returns no body on load.

The starter seam starts from a temporary workspace: `create-web-starter --renderer three` produces the scaffold, the studio `project.yaml` with run/build/test/smoke commands, the README and `verify-starter.mjs`, and a committed lock; then `verify-starter` copies the committed tree, installs locked dependencies, builds and runs the project's tests. A missing browser or toolchain is reported as blocked with the install command, never as a pass. Prior art: the studio's composition, skill-body and workflow end-to-end suites, and the reconstruction package's packaged-path and packaged-run tests.

The evidence seam runs the inspector and validator over a temporary game workspace and asserts the manifest, run directory, screenshots and dated smoke report land under `production/qa/`; then the studio's artifact tool and workspace context report the evidence and the stage gate grades the smoke verdict. A declared capture that is missing, blank, or recorded with an error fails. A pin-contract test asserts the scaffold, lock and packaged text carry exactly `0.186.1`/`0.186.0` and no `^0.184` remains, and a path-contract test asserts every path cited by the craft entries resolves inside the package.

## Out of Scope

No change to the `dsh-threejs` capability: scene reuse, procedural-world study, image-to-3D reconstruction and their three.js 0.184 snapshot pin stay as they are, and the two capabilities do not cross-reference each other.

No new package, bundle row, release surface or default-on behaviour: the fused capability lives inside the existing optional Game Studio bundle and switches with it. No DSH tool, client surface, locale or plugin-inventory artwork is added for the pack, and no CI job runs the inspector or validator.

No rewrite of the upstream skill text beyond the recorded adaptations: no localization, no consolidation of the ten entries into one router body, no replacement of the pack's references with this repository's prose, and no port into TypeScript. The pack's own maintainer tests stay outside the Node test run.

No paid-provider runs, no engine installers, and no re-verification or re-judging of the upstream visual scorecard, workflow evaluations or recorded gates. No new studio roles, no change to the nineteen workflows' stage model or gate rules, and no automatic tracking of the upstream repository beyond the pinned snapshot and its recorded re-sync procedure.

Superseded in part by Game Studio skill fusion (`../game-studio-skill-fusion/spec.md`): the `game-studio` entry is now the model-visible route across all thirty Game Studio skills, so these ten entries are no longer separately routed by the model. Their bodies, base-directory addressing and craft content stay unchanged, and this note records the routing and visibility supersession. Their published commands were later retired by [Game Studio publishes one command](../../upgrade-guide/v0.3.0-alpha.1/game-studio-single-entry/guide.md), so `/game-studio` is the only Game Studio command.

## Further Notes

Facts a worker needs. The upstream is `majidmanzarpour/threejs-game-skills` at commit `def2d5b2525bde4cfc1a4f4be33049f7a09c60c9`, MIT licensed, copyright 2026 Majid Manzarpour; the notice must travel with the copy. The pack's ten directories are `threejs-game-director`, `threejs-gameplay-systems`, `threejs-aaa-graphics-builder`, `threejs-aaa-vfx-builder`, `threejs-game-ui-designer`, `threejs-debug-profiler`, `threejs-qa-release`, `threejs-3d-generator`, `threejs-image-generator` and `threejs-audio-generator`; the scaffold lives under `threejs-gameplay-systems/assets/threejs-vite-game/`, the VFX kit under `threejs-aaa-vfx-builder/assets/vfx-kit/`, the inspector under `threejs-qa-release/scripts/`, the validator under `threejs-game-director/scripts/`, and the scorecard anchors under `threejs-aaa-graphics-builder/assets/scorecard-anchors/`.

Game Studio's provider carries exactly one upstream, so the pack needs its own provider; the composition suite currently expects nineteen `game-studio-*` directories and the catalog lists them, while the parity record accounts for 78 upstream workflows and must not absorb the craft entries. The Web starter currently copies three template files plus canvas boilerplate and requires committed `package.json`, `npm-shrinkwrap.json` and `src/main.ts`; `verify-starter.mjs` runs `npm ci`, `npm run build` and `npm test` in a temporary copy and accepts `DSH_GAME_STUDIO_NPM_OFFLINE=1`. The thin three template already declares `smoke`, unit and end-to-end tests and a single-file build; the pack scaffold declares build, preview, Playwright tests, `verify:visual` and `inspect:canvas`, ships `package-lock.json` rather than a shrinkwrap, and needs a smoke script and locked exact pins.

Game Studio's evidence detectors read `production/qa/evidence/` files or run directories and `production/qa/test-evidence.md`, and its smoke gate only grades a file named `production/qa/smoke-YYYY-MM-DD*.md` with a non-quick `Verdict:` line, so the evidence paths above are a contract, not a preference. The r177–r186 change note records the release changes that matter here, including the `PCFSoftShadowMap` removal, `Clock` deprecation, `FileLoader.load` returning nothing, `Source` becoming `TextureSource`, `Object3D.dispose`, and `matrixWorldNeedsUpdate`; the pack already uses `PCFShadowMap` and no `Clock`, but every copy of three.js advice in the packaged references is re-checked, not assumed.

Toolchain ownership stays with the consumer: `python3` for the scaffold, validator and asset generators, `uv` for the image generator's inline dependencies, node and a Playwright Chromium for the inspector and starter tests, and the game workspace's own `npm install` for the scaffold. The pack's maintainer checks — shell syntax, skill validation and helper tests under `scripts/` — are not shipped and not run by this repository.
