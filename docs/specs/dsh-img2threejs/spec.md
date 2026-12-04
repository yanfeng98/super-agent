# Bundle the img2threejs reconstruction skill as a built-in DSH skill

## Problem Statement

Today an img2threejs reconstruction needs a separate checkout of the upstream `img2threejs/img2threejs` repository before anything can run. An agent session must be told where that checkout lives, a user must clone it and keep it current, and every host that wants the skill has to be linked to the same directory by the upstream `npx img2threejs install` launcher, which writes into host skill directories outside this project. That makes the capability unavailable to a session that has no checkout, ties the result to whichever copy happened to be linked, and leaves no record in this repository of which upstream text an agent actually followed. This project already ships its own skills as workspace packages that the Web bundle mounts, so an external checkout is an avoidable operational dependency rather than a design requirement.

The person asking for this framed it plainly: merge that project into this one so it works like a native skill, and stop needing to clone it.

## Solution

Ship the upstream skill text, its deterministic Python tooling and its reference library as one built-in skill of this repository, mounted by the Web bundle exactly like the existing bundled skills. A session in any Web profile then lists one `dsh-img2threejs` entry, and loading it delivers the router text plus a base directory, so the reconstruction scripts and reference material are reachable without a clone, a link, or an install step.

The bundled skill carries the upstream base pipeline only: the `generic` and in-repo `character` profiles, `forge/` (pure Python 3.10+ standard library), `grimoire/` and `docs/` reference libraries that `forge/` reads. Domain plugins that live in other repositories — animated character rigging, the CS2 weapon domain, image-to-GLB — remain an external, on-demand install through the upstream `img2` harness. A run that names such a profile without it installed still fails loudly instead of silently degrading to `generic`, which is the upstream behaviour and stays so here.

A reconstruction still runs in the user's workspace: the skill directory is read-only resource material, scripts are invoked by absolute path under the loaded skill's base directory, and all state and artifacts (`.img2threejs/state.json`, specs, renders, review history) are written into the current workspace.

## User Stories

1. As a DSH user who wants a Three.js model from a reference image, I want the `dsh-img2threejs` skill to appear in my session's skill catalog, so that I can start a reconstruction without cloning anything.
2. As a DSH user, I want to load the skill from the `/` menu in the composer, so that the full staged workflow is in context before I describe my image.
3. As a DSH user, I want the loaded skill to name its own base directory, so that the model can invoke the reconstruction scripts by absolute path without guessing.
4. As a DSH user, I want the router text to state the order of operations and every hard rule in one always-loaded file, so that a run follows the upstream pipeline instead of improvising.
5. As a DSH user, I want the `forge/` scripts to run on a plain Python 3.10+ interpreter with no pip install, so that a fresh machine needs no Python environment work.
6. As a DSH user, I want the `grimoire/` and `docs/` reference material the scripts and rules cite to be present, so that a run that reaches a gate can read its contract.
7. As a DSH user reconstructing an object, I want the `generic` profile to work with nothing else installed, so that the most common case needs no setup.
8. As a DSH user reconstructing a character, I want the built-in `character` profile (contract reads plus landmark extraction) to work with nothing else installed, so that character intake is gated even without a plugin.
9. As a DSH user who wants a rigged, animated character, I want the skill to keep naming the `animated-character` profile and to fail loudly when its plugin is absent, so that I am told what to install rather than getting a model that silently lacks a rig.
10. As a DSH user working on a weapon skin, I want the CS2 domain to remain an external plugin, so that this repository does not take on that domain's contracts and reference material.
11. As a DSH user, I want state, specs, renders and review history written into my workspace rather than into the skill directory, so that the installed skill stays immutable and my work is versionable where my project is.
12. As a DSH maintainer, I want a missing or malformed packaged skill file reported once and omitted from the catalog, so that one bad file cannot take the catalog down.
13. As a DSH maintainer, I want the skill to declare its upstream project, so that the `/` menu groups it apart from skills this project authored.
14. As a DSH maintainer, I want the upstream commit this text was copied from recorded, so that a later reader can tell which snapshot they are following.
15. As a DSH maintainer, I want the repository's own gates (workspace constraints, doc graphs, link checks) to already cover the new package, so that shipping it does not need per-change exceptions.
16. As a DSH maintainer, I want the upstream-only release tooling, installer launcher and sponsor artwork left out, so that the package contains the capability and nothing that contradicts this repository's release or install story.
17. As a DSH maintainer, I want the package's own tests to check the packaged skill text and its registration, so that a broken copy fails before the Web bundle ships it.
18. As a DSH user in a profile that has no skill catalog, I want the mounting row to stay idle instead of failing, so that a minimal composition still starts.
19. As a DSH user, I want the skill's description to route the model correctly (image-to-3D, procedural Three.js, sculpt spec, staged code generation), so that ordinary tasks find it without me naming it.
20. As a DSH user, I want the upstream installer's instruction to link this skill into `~/.claude/skills` or `~/.codex/skills` replaced by the loaded-base-directory contract, so that following the text does not fight this project's skill loading.

## Implementation Decisions

One new workspace package under the skill family, named `@deepseek-ai/dsh-skill-img2threejs`, following the packaged-provider pattern already used by the rust-anything, fast-anything, craft-anything and rea providers: it declares an identity, a skill directory name, and a frontmatter parser, and delegates discovery, failure reporting and candidate projection to the shared `bundled-provider` subpath of the skill registry package.

The packaged skill directory is `dsh-img2threejs` under the package's `assets/`, so the directory name equals the frontmatter `name` the strict parser requires. The catalog entry therefore reads `dsh-img2threejs`, matching this repository's convention of prefixing built-in skills; the upstream body keeps its own internal references to `img2threejs` unchanged.

The asset tree carries, at the skill directory root, the router `SKILL.md` and the runtime trees `forge/`, `grimoire/` and `docs/`. Those three are runtime inputs, not documentation for this repository: `forge/` scripts resolve `grimoire/` and `docs/` paths relative to the skill root, and a vocabulary collection plus a material registry are read as data. `docs/` therefore ships inside the skill directory rather than as repository documentation, and is excluded from this repository's documentation pairing and prose gates by the same exclusion mechanism its other upstream-derived skill assets already use.

Upstream-only trees are not packaged: the `npx` installer launcher, GitHub workflow and release scripts, the README, changelog and roadmap, the sponsor artwork, and the optional `integrations/` environments. The package README replaces them as the maintainer-facing entry point, and the upstream commit the snapshot came from is recorded there together with the local adaptations.

The upstream upstream-skill text is adapted in exactly the places where the checkout assumption is hard-coded: the section that instructs installing this repository as a symlinked checkout into host skill directories is replaced with the loaded-base-directory contract (invoke `<base directory>/forge/...`, write state and artifacts into the current workspace), and the test-commands section is replaced with the packaged paths. No rule, gate threshold, schema or pipeline order changes.

The package mounts as one row in the Web bundle's host patch beside the other bundled skills, so every Web profile's `/` menu offers it, and its tools are not involved because the capability is the skill text plus the interpreter, not a model tool. A composition without the skill registry leaves the row idle, because the provider registers through a deferred injection.

Recorded upstream commit and license notice ship with the assets; the package publishes its assets directory alongside the built entry, and is registered in the workspace constraint list that names packages publishing `assets/`.

The test suite that ships inside `forge/tests` is reduced to the tests that exercise packaged paths: upstream tests that reach outside the skill root (a sibling `integrations/` environment, a release-metadata script, a showcase checkout) either move into the package's own test suite as path-contract checks or are dropped with the reason recorded in the package README. The suite's own collected-test floor is adjusted to the reduced set rather than left to fail.

## Testing Decisions

Good tests here check observable contracts, not the upstream implementation: that the catalog lists exactly one `dsh-img2threejs` entry with the upstream description and upstream attribution; that loading it returns the packaged router body with the loaded base directory resolvable; that a packaged `forge/` script actually runs and refuses invalid input; and that a missing or malformed packaged skill file is reported once, omitted from a complete catalog, and removes the entry on load.

Prior art in this repository: the rust-anything, rea and craft-anything provider suites drive a real Cordis composition from the repository's own loader config and assert the catalog entry, the loaded body and the missing-file failure path. The new package follows that shape, plus one end-to-end check that a script under the packaged skill root executes through an absolute path against a temporary workspace.

Python side: the packaged `forge/tests` suite runs on plain `python3` (standard library only) and is the authority for the pipeline's deterministic gates. It is not part of the repository's Node test run; the package README states the command and the reduced-suite boundary. A path-contract test asserts that every `grimoire/` and `docs/` path the skill text or the scripts cite resolves inside the packaged skill root, so a partial copy fails at the package's own suite rather than at a user's run.

The Web bundle's bundled-skills test extends its expected row list with the new mount, so a preset that drops the row fails there.

## Out of Scope

Domain plugins remain external and out of scope: the animated-character rigging and animation track, the CS2 weapon-skin domain, and the image-to-GLB provider stay installable only through the upstream `img2` harness. No tool surface is added — the capability is instruction text plus a Python interpreter, so there is no new model tool, no MCP server, and no settings key. No GUI surface, no plugin-inventory artwork, and no localization of the upstream skill body: the catalog entry is English, as the other upstream-derived bundled skills are.

Also out of scope: tracking upstream releases automatically; the snapshot is pinned and re-synced by hand. The upstream showcase gallery, its demo sources and its browser capture scripts are not bundled, so the visual gates that need a showcase checkout still skip with their upstream message. Replacing the pipeline's own gates, thresholds or schemas is not part of this work — the packaging must not change reconstruction behaviour.

## Further Notes

The decision worth recording as an ADR is the scope boundary: this repository takes on the base pipeline as a pinned snapshot and refuses to absorb the domain-plugin layer, even though the plugin layer is what makes character rigging and weapon skins exact. The trade-off is explicit — a bundled static-reconstruction skill that works with no setup, versus an installed harness that adds exactness. An ADR is warranted because the boundary is hard to reverse (absorbing plugins later means owning their contracts and reference material) and a future reader would reasonably ask why the bundled skill stops at `character`.

A second decision worth recording is why the asset tree is a skill directory rather than repository documentation: `forge/` reads its reference libraries by relative path, so the copy must stay one directory that can be pointed at, and the repository's doc gates are kept off it rather than reshaping the material.

Two facts a worker will need: the upstream license is Apache-2.0 and its notice must ship with the assets, and the upstream repository vendors no domain logic, so a missing profile is a documented setup gap rather than a packaging defect.
