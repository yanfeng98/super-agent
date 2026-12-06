# Ship three.js scene worlds as one built-in threejs skill with a scene library

English | [中文](spec.zh.md)

## Problem Statement

This repository has no three.js capability of its own for scenes. The person wants the procedural open-world demo at `https://github.com/Braffolk/fable5-world-demo` (project LAAS) to be part of this project so that later work can reuse such a scene directly, show it to them as material, and study its drawing method to inform other modelling — all shipped as a built-in component like the existing ones, with no clone of the upstream repository.

A separate checkout is not a workable delivery here. A session would have to be told where the checkout lives, a user would have to clone and update it, and the repository would record nothing about which upstream text a run actually followed. The same argument already moved the img2threejs reconstruction pipeline into a bundled skill, so an external checkout is an avoidable operational dependency rather than a design requirement.

The person then raised two requirements that shape the whole design: the integration is complete rather than partial — the whole upstream tree, not a curated subset — and future scene repositories must have a defined way to join, because "以后可能还有其他仓库也是场景复用". They also corrected the relationship between the reconstruction capability and the world capability: both are components of one three.js capability, not parallel siblings.

## Solution

One new workspace package, `@deepseek-ai/dsh-skill-threejs`, mounts a bundled provider that publishes several catalog entries from one skill family:

- `dsh-threejs` is the router: when to reuse a scene, how to display one, how to study one for technique, the shared three.js version and API notes, and the rule that a run works in the user's workspace.
- `dsh-scene-laas` carries the complete pinned LAAS snapshot: `src/`, `tools/`, `docs/`, `STATUS.md`, `PROJECT_LAAS_v2.md`, `reference/` and the `shots/` gate screenshots, with its upstream repository, commit and MIT license recorded.
- `dsh-img2threejs` moves into the same package unchanged in name, with its `forge/` pipeline, `plugin-home/`, `grimoire/`, `docs/` and its own standard-library suite, so the reconstruction route belongs to the same three.js capability without losing its upstream attribution or its gates.

Scenes are a **scene library**: `assets/scenes/<id>/` holds one snapshot plus a scene manifest row describing its identity, upstream repository, pinned commit, license, entry command, toolchain requirements and reference material. The provider reads the manifest at load, validates it against the shipped directories, and fails loudly on a mismatch rather than serving a shorter list. Adding a future scene repository is copying one snapshot directory and adding one manifest row; no router text changes and no new package is needed.

A snapshot is read-only resource material. Displaying a scene means copying the snapshot into the current workspace, installing its toolchain there, running its documented showcase command, and opening the resulting loopback page in the existing right-Sidebar browser tab — which already browses loopback HTTP(S) pages and is enabled on the Web profile. The static `reference/` frames and `shots/` gate screenshots are the material page a person can inspect without running anything. Nothing in this repository gains a three.js runtime dependency: `three` 0.184, vite and playwright are installed by the consumer into their workspace, and a missing toolchain is a named refusal instead of a skipped step.

## User Stories

1. As a DSH user, I want a `dsh-threejs` entry in my session's skill catalog, so that I can find the three.js scene capability without knowing which package implements it.
2. As a DSH user, I want to load `dsh-threejs` from the `/` menu, so that the routing text, the pinned three.js version and the API notes are in context before I start.
3. As a DSH user, I want a `dsh-scene-laas` entry, so that I can point a session at the whole open-world scene and use it as a reference without cloning anything.
4. As a DSH user, I want the loaded scene entry to name its own base directory, so that the model reads the snapshot by absolute path instead of guessing.
5. As a DSH user, I want the snapshot to contain the complete upstream tree, so that neither I nor the model has to fetch missing pieces from upstream later.
6. As a DSH user who wants to look at the scene, I want the entry to give me the exact commands that copy the snapshot into my workspace, install its toolchain and start its showcase, so that seeing it takes one pass rather than research.
7. As a DSH user, I want the running showcase opened in the existing right-Sidebar browser tab, so that the scene appears inside the GUI I am already using instead of in a separate window.
8. As a DSH user who cannot run WebGPU, I want the entry to say plainly that the showcase requires a Chromium browser with WebGPU and fails loudly without it, so that a black page is diagnosed instead of debugged.
9. As a DSH user, I want the reference frames and gate screenshots shipped with the scene, so that I can judge the scene's quality and composition without running it.
10. As a DSH user, I want the entry to explain how the scene is built — the passes, the phase order, the measured floors and the verification battery, so that I learn the drawing method rather than copying a demo.
11. As a DSH user modelling something else, I want the snapshot's technique notes and worked examples (terrain synthesis, erosion, scatter, LOD and impostors, volumetric light, water) to be reachable from the router, so that I can apply the method to my own subject.
12. As a DSH user, I want a missing toolchain to fail with the exact install command and the exact missing dependency, so that a refusal tells me what to do.
13. As a DSH user, I want all state and artifacts written into my workspace, so that the shipped skill directory stays read-only and my work stays versionable where my project is.
14. As a DSH user, I want `dsh-img2threejs` to keep working exactly as it does today after it moves into the threejs package, so that an existing reconstruction run is not interrupted.
15. As a DSH user, I want the reconstruction and the world-scene routes to be two entries of one capability, so that I choose a route inside three.js rather than between unrelated tools.
16. As a DSH user with a different scene repository in mind, I want the router to state how a new scene is admitted, so that I can tell what makes a scene acceptable before proposing one.
17. As a DSH maintainer, I want the scene library driven by a packaged manifest, so that adding a scene is one directory plus one row and the router text is not edited per scene.
18. As a DSH maintainer, I want every scene entry to carry its own upstream attribution, so that the `/` menu and session catalog distinguish third-party scenes from this project's own skills.
19. As a DSH maintainer, I want a manifest entry whose directory, commit record or license is missing to fail at load with the offending field named, so that a partial copy cannot ship as a shorter scene list.
20. As a DSH maintainer, I want a scene snapshot to record the upstream commit and license it was taken from, so that a later reader can tell which snapshot they are following and the notice travels with the copy.
21. As a DSH maintainer, I want the upstream-only or environment-specific parts of a scene repository left out by an explicit, recorded rule, so that the package contains the capability and nothing that contradicts this repository's build and release story.
22. As a DSH maintainer, I want the scene asset tree excluded from the repository's documentation, prose and translation gates the same way the other upstream-derived skill assets already are, so that shipping it needs no per-file exceptions.
23. As a DSH maintainer, I want the repository's workspace constraints and package-publishing checks to cover the new package's assets, so that the packaged tree actually ships.
24. As a DSH maintainer, I want the Web bundle to mount the new provider in place of the reconstruction provider's row, so that every Web profile gets the whole capability from one mount.
25. As a DSH maintainer, I want the package's own tests to check the manifest, the entry projection, the loaded base directory and the failure paths, so that a broken copy fails before the bundle ships it.
26. As a DSH maintainer, I want the reconstruction package's suite, gates and recorded adaptations to survive the move with their collected floor intact, so that refactoring the package boundary cannot silently reduce reconstruction coverage.
27. As a DSH user in a profile without a skill registry, I want the mounting row to stay idle instead of failing, so that a minimal composition still starts.
28. As a DSH user, I want the entry descriptions to route the model correctly — scene reuse, procedural world building, three.js technique study, image-to-3D reconstruction — so that ordinary tasks find the right entry without me naming it.
29. As a DSH maintainer, I want the upstream snapshots pinned and re-synced by hand with a recorded procedure, so that no build step depends on a moving external repository.
30. As a DSH user, I want the router to say which scene's toolchain is required before I start, so that a heavy download is a decision rather than a surprise.

## Implementation Decisions

**Package and provider.** One new workspace package in the skill family, `@deepseek-ai/dsh-skill-threejs`, following the packaged-provider pattern of the rust-anything, rea and img2threejs providers. It declares an identity, its skill directory names and the strict frontmatter parser, and delegates discovery, failure reporting and candidate projection to the shared `bundled-provider` subpath of the skill registry package.

**One registration per catalog entry.** The shared provider source carries exactly one `upstream` attribution, and each catalog entry needs its own: this project for the router, the scene's repository for each scene, and img2threejs's repository for the reconstruction entry. The package therefore registers one provider per entry rather than extending the shared helper — provider names are unique per registry layer, and per-entry registration keeps the existing per-provider `upstream`, failure reporting and idle-without-registry behaviour unchanged for every other packaged provider.

**Manifest read at load.** The scene manifest is a packaged JSON document read and validated while the plugin applies, so a manifest that disagrees with the shipped directories is a load-time failure naming the field, which is where a self-contained packaged misconfiguration belongs. Loading a scene entry validates that the snapshot directory the manifest names actually exists.

**Scene library layout.** Each scene lives in its own directory under the package's assets, named by scene id, with two entries at its root: the scene manifest row describing identity, upstream repository, pinned commit, license file, entry command, showcase command, toolchain requirements and reference material, and the snapshot tree itself. A snapshot keeps the upstream layout, including its source tree, its headless capture and comparison tooling, its working notes and status document, its brief, its reference frames and its gate screenshots. Upstream trees that exist only for upstream's own distribution or environment — installer scripts, CI workflows, release metadata, sponsor artwork, editor caches — are excluded by an explicit rule recorded with the snapshot, and no scene may be admitted with an excluded tree left implicit.

**Admission bar.** A scene snapshot is admitted only when it satisfies the same conditions as the first one: it reproduces its output from its own recorded inputs, it ships reference frames that its own verification compares against, it carries a license whose notice travels with the copy, and its upstream commit is pinned and recorded. A scene that cannot be run and judged is not admitted, because a scene no one can verify cannot be reused or studied.

**Read-only snapshots, workspace runs.** The skill directories are read-only resource material. Displaying or modifying a scene starts by copying its snapshot into the current workspace; all installed dependencies, build output, captured screenshots and generated state live there. This mirrors the reconstruction route, whose pipeline already refuses to write beside its own scripts.

**Display surface.** The showcase is the scene's own documented command, run in the workspace copy, opened at its loopback address in the existing right-Sidebar browser tab. That tab already browses loopback HTTP(S) pages and is enabled on the Web profile, so no client-side renderer, canvas host or new GUI surface is added. The router names the browser requirement — Chromium with WebGPU, no WebGL fallback — so an unsupported browser is a stated refusal rather than a black frame.

**Toolchain ownership.** The package ships no `node_modules` and no vendored bundle. `three` at the scene's pinned version, vite and playwright are installed by the consumer in the workspace, and a missing toolchain is a named refusal carrying the install command, in the same spirit as the reconstruction route's exit-2 dependency refusal. No package of this repository gains a three.js runtime dependency.

**Moving the reconstruction route.** The existing reconstruction package's contents move into the threejs package as its own catalog entry, keeping its skill directory name, its upstream attribution, its pipeline, its plugin home, its reference libraries, its GLB route, its standard-library suite and its recorded collected floor. Its adaptations to the loaded-base-directory contract stay as recorded. The move changes the provider's home and identity, not the reconstruction behaviour.

**Mounting and gates.** The Web bundle's host patch replaces the reconstruction provider row with one row for the threejs provider, so every Web profile's `/` menu offers the router and each scene and the reconstruction entry from one mount. The workspace constraint list that names packages publishing assets gains the new package, the upstream asset tree joins the existing exclusions for documentation, prose, translation-pairing and lint gates, and the language metadata for the plugin inventory is supplied for every UI language like the sibling bundled providers. A composition without a skill registry leaves the row idle because registration happens through a deferred injection.

**Router content.** The router states, in one place: which entries exist and when to use which; the pinned three.js version and where the verified API notes live; the copy-install-run-open loop for displaying a scene; the read-only snapshot and workspace-state rule; the toolchain the consumer must provide; the study path from a scene's passes and phase order to its verification battery; and the admission bar for a future scene.

## Testing Decisions

Good tests here check observable contracts rather than the upstream scene implementation: what the catalog contains, what loading returns, what the loaded base directory resolves to, and which failure is reported for a broken copy. They do not assert the rendering output of a scene, which belongs to the scene's own verification battery, not to this repository's test run.

Seams, highest first. The primary seam is the skill registry as seen by a real Cordis composition loaded from this repository's own loader configuration: the catalog lists exactly the router entry, the scene entries the manifest declares and the reconstruction entry; each entry carries its own description and upstream attribution; loading any entry returns its body with a base directory that resolves inside the package. The failure seam is one broken packaged file at a time: a missing snapshot directory, a manifest row with no pinned commit, a missing license file, and a malformed skill frontmatter each produce one reported failure naming the offending path or field, are omitted from an otherwise complete catalog, and remove the entry on load rather than serving a partial body. A manifest disagreeing with the shipped directories fails at load.

The second seam is the snapshot boundary: a path-contract test asserts that every path a router or scene entry cites resolves inside the package, so a partial copy fails here instead of in a user's run, and a scene manifest test asserts that every declared toolchain requirement and entry command is present and non-empty. A read-only test copies a snapshot into a temporary workspace, runs the reconstruction suite's own run and asserts the package tree is unchanged afterwards, extending the check the reconstruction route already ships.

Prior art: the rust-anything, rea and img2threejs provider suites drive a real composition and assert the catalog entry, the loaded body and the missing-file path; the reconstruction package's own tests already assert that the packaged plugin home, the GLB route and the loaded base directory work with nothing installed. The moved reconstruction suite is not retyped: it runs from its new home with its recorded collected floor as the acceptance that the move preserved it, and the repository's Node test run does not absorb it.

The Web bundle's bundled-skills test extends its expected row list to the new mount and drops the replaced row, so a preset that loses the row fails there. Manifest-driven catalog projection gets a unit test of its own: a manifest with two scene rows produces two entries in manifest order, and an unknown field or duplicate id is refused with the id named.

## Out of Scope

Integrating any upstream scene's source into this repository's own runtime, packages or build: the snapshot is read-only reference material and is never compiled by this repository's build. No three.js dependency is added to any DSH package, and no WebGL fallback, renderer shim or asset pipeline is introduced. The alternative display surface — a first-party client plugin mounting a WebGPU canvas inside the GUI — is not built: the showcase is served locally and opened in the existing browser tab. No automatic tracking of upstream scene repositories: snapshots are pinned and re-synced by hand under the recorded procedure. No localization of the upstream skill and scene text; the catalog entry and body stay in the upstream language, as the other upstream-derived bundled skills do. No admission of a second scene repository in this work: the library, its manifest and its admission bar are built so that the next scene is a data change, and this spec does not claim one. No re-verification of the scene's own rendering gates, floors or deviations: those ship as the upstream record and this repository neither re-runs nor re-judges them. No change to reconstruction behaviour, gates or thresholds beyond the move. No plugin-inventory artwork beyond the language metadata the sibling bundled providers require.

## Further Notes

The two decisions worth recording as ADRs are (1) absorbing a third-party scene repository as a pinned whole snapshot addressed through a manifest-driven scene library with one catalog entry per scene, rather than as a submodule, a dependency or a curated subset, and (2) placing the reconstruction route and the world-scene route in one threejs package as two entries, with one provider registration per entry so each keeps its own upstream attribution.

Facts a worker will need. The first scene's upstream is MIT licensed, copyright 2026 Remi Sebastian Kits, and its notice must travel with the snapshot. The scene pins three.js 0.184.0 and runs only on a Chromium WebGPU implementation: it fails loudly with diagnostics and has no WebGL path, so any display instruction must say so. The snapshot is around 21,000 lines of strict TypeScript plus about fifty gate screenshots and a generated-asset-free tree — the repository contains no image, model or audio assets, and every mesh, texture and light in its output is generated by code at boot, which is exactly why it is useful as study material. Its own working-notes document is long and is the scene's durable memory; it is shipped as material for the scene, not as documentation of this repository.

The reconstruction package's move must keep its recorded snapshot commits and its re-sync procedure current, because that procedure is the only record of how the packaged copy differs from upstream. Whichever worker moves it updates that record in the same change, and the recorded collected-test floor stays the acceptance that nothing was dropped.

A profile that names a scene entry while the scene's toolchain is absent is a documented setup gap, not a packaging defect; a scene entry whose snapshot is missing from the package is a packaging defect and must fail at load.
