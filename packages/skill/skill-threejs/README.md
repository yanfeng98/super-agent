---
description: "The bundled three.js capability: the router entry that routes scenes, procedural worlds and technique, the manifest-driven scene library whose rows become their own catalog entries, and the image-to-3D reconstruction entry."
kind: "package-reference"
---

# @deepseek-ai/dsh-skill-threejs

English | [中文](README.zh.md)

## Summary

This provider publishes the bundled three.js capability as one catalog entry per route. `dsh-threejs` routes a task to its entry and states the pinned three.js 0.184, the read-only snapshot rule and the admission bar for a new scene. Scenes indexed by the packaged `scenes/manifest.json` become their own entries under the scene repository's attribution, so a scene is one snapshot directory plus one row. `dsh-img2threejs` keeps its name, upstream attribution and packaged reconstruction pipeline, so reconstruction and world scenes are two routes of one capability.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mount the provider beside the skill registry and `dsh-tool-skill`. The router registers under the provider name `dsh-threejs` at the bundled skill rank (600) and declares `shipped`, so the composer lists it with the other bundled skills; the reconstruction entry registers under `dsh-img2threejs`, and each scene registers under a provider named after its scene id.

```yaml
- id: skill-threejs
  name: '@deepseek-ai/dsh-skill-threejs'
```

| Field | Default | Meaning |
|---|---|---|
| `assetRoot` | packaged `assets/` | Absolute directory holding the `dsh-threejs` router directory, the `dsh-img2threejs` reconstruction directory and the `scenes/` library. Set it to serve a relocated copy, as tests do. |

A relative `assetRoot` fails at load. To withdraw the capability from a profile, replace the mounting row with `disabled: true`.

### What the catalog contains

| Entry | Reachable by | Attribution |
|---|---|---|
| `dsh-threejs` | Model and user | None: this project's own text |
| `dsh-img2threejs` | Model and user | `img2threejs/img2threejs`, the reconstruction project |
| `dsh-scene-laas` | Model and user | `Braffolk/fable5-world-demo`, the LAAS scene repository |
| One entry per further manifest row | Model and user | The scene repository the row names |

The router's description routes the three routes it covers — reusing or displaying a scene, building a procedural world, and studying a scene's drawing method — so an ordinary task finds it without the user naming it. The reconstruction entry keeps the description it shipped with, which matches image-to-3D reconstruction, detail-accurate object rebuilds, sculpt specs and staged code generation. A scene entry's description is the row's own `description`, which routes reuse or study for that specific scene.

A same-name skill from a nearer layer wins: a project or user skill directory supplies the catalog entry and body instead of this provider, and within one layer the bundled rank sorts last.

### The scene library

`assets/scenes/manifest.json` holds one row per shipped scene:

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | Scene id: the directory name, the catalog entry name and the provider name. Kebab-case, and it may not reuse the router's name. |
| `description` | yes | Catalog description that routes the model to this scene. |
| `upstream` | yes | Repository the snapshot was taken from, as `owner/repository`. |
| `commit` | yes | Full lowercase 40-character commit SHA the snapshot is pinned to. |
| `license` | yes | License file inside the scene directory, whose notice travels with the copy. |
| `preview` | yes | Scene-relative path of the image that is the scene's own picture: an existing browser-supported image file inside the scene directory. |
| `entryCommand` | yes | Command that copies the scene into the workspace; `<scene>` stands for the scene's loaded base directory, which the entry substitutes. |
| `installCommand` | yes | Command that installs the toolchain in the workspace copy. |
| `showcaseCommand` | yes | Command that serves the showcase. |
| `showcaseUrl` | yes | HTTP(S) loopback address the showcase serves, which the entry opens in the right-Sidebar Browser tab. |
| `toolchain` | yes | Non-empty mapping of package name to the version the consumer must install. |
| `referenceMaterial` | yes | Non-empty list of paths inside the scene directory, such as reference frames and gate screenshots. |

A scene id may not reuse a name this package already publishes, so the router and the reconstruction entry stay addressable. Adding a scene is one `assets/scenes/<id>/` directory plus one row. A row whose scene directory, license file, preview image or reference material is missing, whose `commit` is not a pinned SHA, whose `showcaseUrl` is not an HTTP(S) loopback address, whose `id` repeats another row, or whose directory ships with no row, refuses the load with the offending field or directory named. A preview that is empty, absolute, leaves the scene directory, names a directory, names a missing file or names a file that is not a browser-supported image refuses the load the same way, naming the row and `preview`. An unknown field on the document or on a row is refused the same way, so a typo cannot silently drop a declaration.

The provider mounts one read-only scene library surface beside the catalog. The Remote `sceneLibrary.list()` answers without an Active Session and does not vary by workspace: it returns one record per row in manifest order, carrying the id, description, upstream repository, pinned commit, preview image, the reference frames in declaration order, gate screenshots grouped by the phase directories the declared directories hold, and the four display steps of the scene entry. `GET /api/scene-library/image?scene=<id>&image=<scene-relative path>` serves only an image that listing declares, with the file's media type; an unknown scene, an undeclared or traversing path, a non-image and a missing file are refused, and nothing writes to a snapshot. The display steps are projections of the same render that produces the entry body, so the panel and the entry cannot drift. Consumer code imports the record types from `@deepseek-ai/dsh-skill-threejs/types`.

A scene entry loads its material page first — the reference frames and gate screenshots, readable with nothing installed — and then one numbered display chain: copy the snapshot into the workspace, install the toolchain there, serve the showcase, open its loopback address in the right-Sidebar Browser tab. Each toolchain package carries its exact install command, so a missing package is a named refusal with the command that fixes it rather than a skipped step. The scene's own record states what the run produces beyond that chain: the environment-gate notices a browser without WebGPU shows, the stall a software adapter causes, and the errors a missing toolchain raises.

### Observable success and failures

The router appears once in the catalog and loads the packaged body with a base directory inside the package; the reconstruction entry appears once under `dsh-img2threejs` with the reconstruction project's attribution and loads the packaged reconstruction body, whose base directory is the packaged reconstruction directory; each scene row appears as its own entry and loads a body naming its upstream, commit, toolchain, commands and reference paths. Every path those bodies cite resolves inside the package.

A manifest that disagrees with the shipped directories fails while the plugin applies, before anything is registered, naming the field or directory at fault. The router and the reconstruction entry keep the shared bundled-provider failure semantics: a missing or invalid `SKILL.md` is omitted from a complete catalog and reported once through `ctx.logger.warn`, and a load returns `undefined` after invalidating the catalog. A composition without a skill registry leaves every row idle instead of reporting a pending dependency, and disposing the plugin removes every registration.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

`apply` resolves the asset root, reads and validates the scene manifest, then registers the router and the reconstruction entry through the shared bundled provider, one provider per scene row, and the scene library Remote beside them. Registration order is the router, the reconstruction entry, then the manifest rows, so the rows keep the order their author wrote.

The shared bundled-provider source carries exactly one `upstream` attribution, and each entry here needs its own: this project for the router, the reconstruction project for `dsh-img2threejs`, the scene's repository for each scene. The router and the reconstruction entry therefore each build one source and register it through the shared helper, which owns their discovery, failure reporting and candidate projection. The scenes register directly against `ctx.skills.registerProvider` only because their extra attribution would otherwise be a second shared source; they keep the same behaviour — one provider per entry, `shipped`, the bundled rank, a directory resource base, and the deferred `skills` injection that leaves the row idle when the registry is absent. Scene rows were already validated at load, so their discovery never reports a failure and their bodies come from the row, not from a file read.

The reconstruction directory is read-only resource material: `forge/` scripts resolve their `grimoire/` and `docs/` inputs relative to the skill root, every packaged entry script disables bytecode caching before its local imports, and a run keeps its state and artifacts in the user's workspace. The Python suite that ships in `forge/tests` remains the authority for the pipeline's deterministic gates; it is not part of the repository's Node test run.

Manifest validation covers the document, each row and the shipped directories together. Field checks run on the row being read; the directory check runs after every row parses, so an orphan directory is reported against the same load as a bad row. Reference material and license paths are resolved against the scene directory and refused when they leave it. The preview path is resolved the same way and its leading bytes are read to identify a browser-supported image, so the listing and the endpoint share one image test and never declare an image the endpoint cannot serve.

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: asset resolution, manifest read, and registration of the router, the reconstruction entry and the scenes |
| [`src/img2threejs.ts`](src/img2threejs.ts) | The reconstruction entry: its provider identity, upstream attribution, skill directory and registration |
| [`src/scene-manifest.ts`](src/scene-manifest.ts) | Manifest document and row validation, the preview image check, and the shipped-directory agreement check |
| [`src/scene-library.ts`](src/scene-library.ts) | One provider per row, and the entry body plus its four display steps rendered once from the row |
| [`src/scene-images.ts`](src/scene-images.ts) | The raster media types the library serves and the shared leading-byte reader |
| [`src/scene-surface.ts`](src/scene-surface.ts) | The presentation records: preview, reference frames, phase groups and display steps |
| [`src/scene-remote.ts`](src/scene-remote.ts) | The `sceneLibrary` Remote and its read-only image endpoint |
| [`src/types.ts`](src/types.ts) | Public presentation record types shared with Client consumers |
| [`assets/dsh-threejs/SKILL.md`](assets/dsh-threejs/SKILL.md) | The router: which entry to load, the pinned version, the display loop and the admission bar |
| [`assets/dsh-threejs/references/threejs-api-notes.md`](assets/dsh-threejs/references/threejs-api-notes.md) | Verified API notes for the pinned three.js release |
| [`assets/dsh-threejs/references/techniques/`](assets/dsh-threejs/references/techniques) | Terrain, erosion, scatter, LOD and impostors, volumetric light, water |
| [`assets/scenes/manifest.json`](assets/scenes/manifest.json) | The scene library index, and the one place a scene is declared |
| [`assets/scenes/dsh-scene-laas/`](assets/scenes/dsh-scene-laas) | The pinned LAAS snapshot: the upstream source tree, its capture and comparison tooling, its working notes and status record, its brief, its reference frames and its gate screenshots |
| [`assets/scenes/dsh-scene-laas/SNAPSHOT.md`](assets/scenes/dsh-scene-laas/SNAPSHOT.md) | The snapshot record: upstream repository, pinned commit, shipped tree, excluded upstream-only paths, the re-sync procedure, and the showcase run with the notices it shows without WebGPU and the errors a missing toolchain raises |
| [`assets/scenes/dsh-scene-laas/LICENSE`](assets/scenes/dsh-scene-laas/LICENSE) | The upstream MIT license notice, which travels with the copy |
| [`assets/dsh-img2threejs/SKILL.md`](assets/dsh-img2threejs/SKILL.md) | The reconstruction router: order of operations, hard rules, and the loaded base-directory contract |
| [`assets/dsh-img2threejs/forge/`](assets/dsh-img2threejs/forge) | Standard-library reconstruction pipeline, its profiles and its packaged Python suite |
| [`assets/dsh-img2threejs/plugin-home/`](assets/dsh-img2threejs/plugin-home) | The packaged plugin home: the character plugin, the `img2_core` subset, and the registry plus expected-domains manifest |
| [`assets/dsh-img2threejs/integrations/glb_character_pipeline/`](assets/dsh-img2threejs/integrations/glb_character_pipeline) | The GLB-reference reconstruction route and its workspace-local dependency setup |
| [`assets/dsh-img2threejs/grimoire/`](assets/dsh-img2threejs/grimoire) | Reference library the reconstruction router and scripts read at each stage |
| [`assets/dsh-img2threejs/docs/`](assets/dsh-img2threejs/docs) | Staged prompts, plugin and install notes, and material references cited by the reconstruction router |
| [`assets/dsh-img2threejs/LICENSE`](assets/dsh-img2threejs/LICENSE) | The upstream Apache-2.0 license of the reconstruction snapshot |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Skill subsystem reference](../../../docs/subsystems/skills.md) — the registry, provider contract, and catalog rendering this package plugs into.
- [skill](../skill/README.md) — the registry and invocation policy types.
- [img2threejs upstream](https://github.com/img2threejs/img2threejs) — the pinned source of the reconstruction snapshot and its release history.
- [skill-rea](../skill-rea/README.md) — the sibling upstream-derived provider whose failure conventions the router follows.

-----

<a id="model-experience"></a>
## Model Experience

Indirectly, through `dsh-tool-skill`, which renders the catalog entries and the loaded bodies.

#### KV Cache effect

The router's description, the reconstruction entry's description and every scene row's description sit in the session catalog from the first request, so the catalog grows with the number of shipped scenes. A body enters the conversation only at the load point: a session that never mentions a scene pays for its one-line description, not for the snapshot tree. The reconstruction body is large, so loading it is a deliberate context decision rather than a default.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define what the bundled provider does not do. They are current package constraints, not a task backlog.

- **One scene, shipped as a pinned snapshot** — `dsh-scene-laas` carries the complete upstream tree of the LAAS world demo at its pinned commit, about 175 MB of source, tooling, working notes, reference frames and gate screenshots. Further scenes arrive as one snapshot directory plus one row; the rule that a row and its directory must agree is what keeps a partial copy from shipping as a shorter list.
- **No three.js dependency** — the package ships no renderer, bundler or browser automation. `three`, the scene's build tool and its capture tooling are installed by the consumer into the workspace copy, and a missing one is a refusal, not a skipped step. No DSH package gains a three.js runtime dependency.
- **Manual scene synchronization** — a snapshot is copied from an upstream commit by hand under the procedure recorded with it; no build step tracks a scene repository, so a snapshot drifts from its upstream until someone re-syncs it, and the pinned commit is what makes the drift visible.
- **No rendering verification** — this repository's tests cover the copy's integrity: catalog entries, loaded bodies, base directories, the manifest agreement, the path contract and the failure paths. A scene's own verification battery remains the authority on what it renders, and this repository neither re-runs nor re-judges its gates and floors.
- **Display depends on the Sidebar Browser** — a scene's entry opens the showcase's loopback address in the right-Sidebar Browser tab. Desktop ships that tab enabled; a Web profile opts in by enabling its `ui-sidebar-browser` row. WebGPU remains the scene's own requirement, because the Browser tab renders the page but cannot give a browser a GPU it lacks.
- **English only** — the router and the reference notes are this project's English text; the plugin metadata is localized, but a scene's entry description and body stay in the language its manifest row uses.
- **No per-scene configuration** — the provider exposes one asset root and publishes exactly the rows the manifest declares.
- **Reconstruction package is user-side in dependencies and domains** — `numpy` and `Pillow` for the GLB route are not bundled; a missing package is an exit-2 refusal naming `integrations/glb_character_pipeline/setup_env.sh`, never a skipped stage. The CS2 weapon-skin and private environment plugins still install through the separate `img2` harness, and a run that names one without it installed fails loudly instead of degrading to `generic`.
- **The reconstruction snapshot is synchronized by hand** — three upstream snapshots (base and integration, character plugin, `img2_core`) arrive by copying a newer commit and replaying the adaptations recorded in this README's Dev Note; no build step tracks those repositories. The packaged `plugin-home/expected-domains.json` and `plugin-home/plugins.json` must change together.
- **Reconstruction pipeline gates run outside the Node test run** — the packaged `forge/tests` suite runs on a plain Python 3.10+ interpreter from the packaged reconstruction directory and is the authority for the pipeline's deterministic gates; the repository's Vitest run covers only the catalog entry, the loaded body and the packaged tree.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

The router is this project's own text, so it carries no `upstream` label and the `/` menu groups it with the harness's built-in skills. Keep scene text out of it: a fact that belongs to one scene belongs in that scene's row or its snapshot, and the router states only the shared rules.

The manifest is the contract. A change to what a scene entry publishes is a manifest change plus the code that reads the new field, in the same commit; the package tests assert the row fields, the directory agreement and the failure messages, so a new required field fails there before it reaches a user.

Adding a scene: copy the snapshot into `assets/scenes/<id>/`, add its row to `assets/scenes/manifest.json`, run the package tests, and record the upstream repository and commit in the scene's own snapshot notes. Do not edit the router for a new scene.

The base snapshot is upstream commit `0c0c49bc168e648dbaf9c8c080474de0b3a941b6` (release skill-2.0.1); the `integrations/glb_character_pipeline/` snapshot comes from that same commit and was previously excluded. The character plugin snapshot is upstream commit `377ddf870e64d976eafaa94920f7b94db6628a0c` (v0.2.0) from `img2threejs/plugin-character`; its runtime tree is unchanged from tag `v0.2.0` (`796dd9caf3f299958cf75b2294f54b37dc23ada9`), the later commits adding only the installer and internal OpenSpec evidence. The `img2_core` subset is upstream commit `76c6fd99912e4964c6df55dcfa25305eeb3db020` (tag `v0.5.0`) from `img2threejs/img2`. The packaging delta is:

1. Frontmatter `name` becomes `dsh-img2threejs`; description, license and version stay upstream's.
2. The "Canonical shared checkout" section becomes the loaded base-directory contract: prepend the reported base directory to every `forge/`, `grimoire/`, `docs/`, `integrations/` and `plugin-home/` path, and write state and artifacts into the current workspace. The loop's "run scripts from the skill root" line follows the same rule.
3. The "Forge Runtime Contracts" section replaces the showcase-checkout commands with the packaged standard-library suite command.
4. The `stage5_rig` docstrings point at the packaged rigging contract instead of the unpublished `PLAN_1.5_ANIMATION_READY_RIGS.md`, and the `img2` harness paragraph stops pointing at the unpackaged upstream README.
5. Upstream-only trees are excluded: the installer launcher (`bin/`), CI and release scripts (`scripts/`), the gitignored showcase `runtime/` tree, sponsor artwork (`assets/`), `README.md`, `CHANGELOG.md`, `ROADMAP.md`, `CONTRIBUTING.md`, `CLAUDE.md`, `LAB-FINDINGS.md`, the `skills/` installer variants, and every `integrations/` subtree except `glb_character_pipeline/`.
6. The packaged Python suite removes tests whose subject is an excluded tree: `test_issue_triage.py` (`scripts/issue_triage.py`), `test_release_metadata.py` (`scripts/release_metadata.py`), one `.gitignore` tracking check, two README/CHANGELOG release-metadata checks, and one `integrations/vision` project check. Its recorded collected floor drops from 1399 to 1391; the suite passes on a plain Python 3.10+ interpreter with `OK (skipped=64)`, the skips being showcase- and adapter-gated checks.
7. Every packaged entry script sets `sys.dont_write_bytecode = True` before its local imports, so an absolute-path run leaves no bytecode beside the read-only scripts.
8. The packaged suite adds `test_packaged_paths.py`, which resolves every `grimoire/` and `docs/` path cited by the router or a packaged script, and `test_packaged_run.py`, which initialises state and asks for the next step in a temporary workspace and asserts the skill directory is unchanged. The recorded collected floor rises from 1391 to 1395.
9. `plugin-character` is copied to `plugin-home/plugins/character/` from its upstream snapshot, excluding the npm installer (`cli/`), CI (`.github/`), internal OpenSpec notes (`.opencode/`), `.gitignore`, `README.md`, `CHANGELOG.md` and `CLI_QUICKSTART.md`. `SKILL.md` changes the install sentence to the packaged registration and points the suite command at the packaged harness; `domain.json`, `gates.json`, `plugin.json`, `tools/`, `reference/` and `tests/` stay upstream bytes.
10. `plugin-home/harness/img2_core/` carries the upstream `img2_core` subset (`__init__.py`, `paths.py`, `gate_runner.py`, `state.py`) and its Apache-2.0 `LICENSE`; `plugin-home/plugins.json` is the package-owned registry declaring the `character` plugin at its recorded commit, and `plugin-home/expected-domains.json` is the package-owned manifest declaring that the snapshot must serve `animated-character` from that plugin.
11. The five plugin entry scripts that import `img2_core` (`gate_rigging`, `rig_glb_reference`, `rig_mesh_parity`, `anim_clip_features`, `anim_action_design`) fall back to a sibling `tools/_img2_local.py` when `$IMG2_HOME` points at a home without `harness/img2_core`; every packaged tool sets `sys.dont_write_bytecode = True` before its local imports, and `_img2_local.py` resolves the packaged harness relative to itself rather than baking an install path.
12. `forge/_shared/domains/__init__.py` reads a packaged plugin home in addition to the in-repo modules and the selected `$IMG2_HOME`. The packaged declaration wins on a duplicate domain id, so an installed copy of the same plugin contributes nothing instead of failing the whole registry.
13. `forge/stage3_build/run_gates.py` sweeps the packaged home first and then the selected `$IMG2_HOME`; each plugin's gate runner and gate child receive the home they were registered in, so a bundled plugin resolves the packaged harness. `emit_target.run_bounded` accepts the corresponding environment override.
14. Router and install-text adaptations: `SKILL.md` names `animated-character` as built in and removes the "requires the installed plugin-character" wording; `docs/PLUGINS.md`, `docs/INSTALL.md`, `docs/ARCHITECTURE.md`, the three Stage R documents and `docs/standard-prompts/build.md` state that the character plugin is packaged and needs no `img2 add`.
15. The packaged suite adds `test_packaged_plugin.py`: the profile registers from the packaged home with an isolated `HOME` and no `$IMG2_HOME`, the nine rig steps resolve to packaged absolute paths, an installed duplicate does not override it, the gate evaluates all twelve checks (G1-G12) to a pass on the plugin's fixture, the terminal gate sweep runs the packaged plugin, and a character run leaves the skill tree byte-identical. The recorded collected floor rises from 1395 to 1400; the suite is `Ran 1400 tests`, `OK (skipped=63)`.
16. The plugin's own suite ships under `plugin-home/plugins/character/tests/`; run it from there with `IMG2_HARNESS_DIR=<skill-base>/plugin-home/harness PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests` (`OK (skipped=5)` on a plain Python 3.10+ interpreter).
17. `integrations/glb_character_pipeline/` is copied from the base snapshot with `requirements.txt`, `setup_env.sh` and `python/check_dependencies.py` added. The dependencies are user-side: `setup_env.sh` creates a workspace-local venv and installs numpy/Pillow; the Node scripts are copied by the reader into a writable directory and pointed at with `IMG2THREEJS_GLB_NODE_DIR`. `build-character.sh` runs the dependency check before Stage 2 and the gated UV bake, and every script that imports numpy/Pillow calls `python/dependency_support.require_modules` first, so a missing package exits 2 with the setup command instead of skipping a stage. Every integration Python entry sets `sys.dont_write_bytecode = True` before its local imports, so an absolute-path run leaves the read-only skill tree unchanged.
18. Router, prompt and install-text adaptations: `SKILL.md` gains the base-directory paths, the local-GLB guidance and the packaged integration dependency rule; `docs/GLB_CHARACTER_PROMPT.md` and `docs/GLB_CHARACTER_POLISH_PROMPT.md` replace the `uv sync` / checkout commands with the packaged setup and workspace paths; `docs/INSTALL.md` and `docs/PLUGINS.md` name the GLB-reference integration as packaged and its dependencies as user-side. `docs/GLB_CHARACTER_ANIMATION_PROMPT.md` gains the base-directory rule.
19. The packaged suite adds `test_packaged_glb_route.py` (8: the probe → shared profile → six-pass comparison route, the dependency check's refusal, the orchestrator's refusal, the script-level refusals, the three prompt documents naming the packaged setup, the measure script leaving the skill tree unchanged, the setup script refusing a skill-local venv, and the integration snapshot inventory). The recorded collected floor is 1454; discovery collects 1454 tests with no failed import, and the runner reports `Ran 1417 tests`, `OK (skipped=63)` (37 cases belong to classes whose `setUpClass` skips the class).

20. `docs/INSTALL.md` describes the packaged build rather than the upstream installer: nothing is installed or linked, sections 1, 2, 4, 5 and 7 give the loaded-base-directory/update/manual-copy story, section 3 keeps the plugin and user-side GLB dependency steps, and the troubleshooting table names packaged failure modes. `docs/ARCHITECTURE.md` and `docs/TOKEN_COST.md` point their excluded upstream README/roadmap references at the upstream URLs.

21. Steps that named the gitignored upstream `runtime/scripts/` mesh exporters now say the host's browser tooling produces the same JSON, in `SKILL.md` (step 7a), `grimoire/scripts.md`, `docs/GLB_ANIMATED_CHARACTER_PROMPT.md` and `docs/STAGE_R_TEST_PLAN.md`; the cheatsheet's `scripts/character_audit.sh` and `integrations/mesh3d/generate_reference_mesh.py` entries state that neither is packaged and that reference meshes come from a local tool. `forge/stage1_intake/run_vision_adapter.py` reports the user-side `integrations/vision` boundary instead of naming an `uv sync` command the snapshot cannot run, and `forge/stage4_review/vertex_region_gate.py`'s docstring describes the mesh JSON without naming the absent helper.

22. `forge/state.py` names the registry failure when a `--profile` value is refused instead of argparse's bare "invalid choice", so a corrupt packaged `plugins.json` or `domain.json` reports the file at fault. `forge/tests/test_domain_registry.py` adds that case and `test_packaged_paths.py` guards the install page; the recorded collected floor rises from 1445 to 1447.

23. `plugin-home/expected-domains.json` declares the domain the packaged home must serve (`character` → `animated-character`). `forge/_shared/domains/__init__.py` reads it for the packaged home and refuses with the missing path when the registry, its row, or the plugin's `domain.json` is absent, or when the declaration serves another domain; a home with neither `plugins.json` nor the manifest still contributes no bundled profile. The existing state-CLI guard keeps `generic` runs working and names the missing file when `animated-character` is refused. `test_domain_registry.py` adds six cases and `test_packaged_plugin.py` one manifest/registry consistency case; the recorded collected floor rises from 1447 to 1454, `Ran 1417 tests`, `OK (skipped=63)`. `docs/INSTALL.md`'s troubleshooting row now says the run names the missing file.

24. The packaged checklist prints commands that run from the user's workspace. Every base-owned step names `{base}/forge/...` or `{base}/grimoire/...`, `new_state()` substitutes that placeholder with the running skill tree, and `_format_command()` also resolves legacy relative `forge/`-style paths contributed by a third-party `domain.json`; `forge/_shared/domains/character.py` and the packaged `domain.json` use the placeholder for their setup steps. `spec-authoring` no longer prints a blanket `--augmentation spec-augmentation.json --domain <profile>` (which made the guaranteed next command exit 2 for `generic`, `character` and `animated-character`): a domain profile gets `--domain`, and `--augmentation` only when the domain's setup steps left that workspace artifact. `orchestrate_passes.quality_first_material_gaps` now honors the same `textureless` declaration the strict validator enforces, so a flat-paint subject that passes `--strict-quality` can also build its material pass. `test_workflow_state.py` adds three cases, `test_textureless_material.py` one, `test_packaged_run.py` now expects the absolute first command, and the recorded collected floor rises from 1454 to 1458.

25. Multi-view reference matching is implemented in the base pipeline and documented in `grimoire/intake/reference_set.md` (plus `grimoire/readiness/standard_character_pipeline.md`, `grimoire/review/gates_reference.md`, `grimoire/scripts.md`, `grimoire/character/*`, `docs/ARCHITECTURE.md` and `SKILL.md`). `forge/stage1_intake/reference_set.py` builds, approves and validates the approved turnaround set (required front/side/back by subject, explicit user approval, generated/inferred views and hidden regions with confidence, declared missing views, `multi-view-measurement` vs `plausibility-check`). `forge/stage4_review/matching_view_review.py` requires a matching approved reference view per branch (body/head/hair/outfit/accessory) with the same view role, camera role, azimuth, pose, scale and pixel dimensions, creates paired sheets, and requires an unexposed-angle render for characters/complex props. `append_review.py` requires a passing, non-stale `--matching-view-review-json` for visual `continue` and records `verificationLevel`; `workflow_state.py` adds setup `reference-set-approval` and pass `matching-view-review` steps. `forge/tests/test_reference_set.py` (8) and `forge/tests/test_matching_view_review.py` (8) cover the new gates; `test_pipeline.py`'s review test creates and approves a reference set and matching review, and `test_target_reference_conformance.py`'s minimal completion record carries a matching-view review. The recorded collected floor rises from 1458 to 1474; `python3 -m unittest discover -s forge/tests` reports `Ran 1437 tests`, `OK (skipped=63)`.


26. The multi-view reference matching audit aligned the pass gates and failure handling with item 25: `orchestrate_passes.py`, `validate_sculpt_spec.py` and `generate_threejs_factory.py` now require a passing `matchingViewReview` (the same rule as `append_review.py`) before a visual `continue` completes a pass, and `orchestrate_passes.py` plus `new_sculpt_spec.py` list the matching-view review in `nextRequiredEvidence`. `append_review.py` revalidates `reference-set.json` and each reviewed render hash, so a changed reference or render image rejects a stale report. `matching_view_review.py` reports a missing reference image or failed comparison-sheet creation in the review JSON instead of aborting. `workflow_state.py` reads the reference-set subject from the domain's optional `referenceSubject` (`character` and `animated-character` declare it) instead of passing arbitrary profile ids as subjects. `SKILL.md` places step 1d before pre-spec assessment. `test_matching_view_review.py` adds three cases (11 total) and the recorded collected floor rises from 1474 to 1477; discovery collects 1477 tests with no failed import, and the runner reports `Ran 1440 tests`, `OK (skipped=63)`.

27. Generated-mesh source/license records and the explicit `generativeAssist` marker are implemented across the GLB route and the game skills. A shared record module validates asset records (file hash, `meshSource: procedural|generative`, `generativeAssist`, role `measurement-reference|delivered-asset`, method, provider/model, task id, license and source images). `probe_glb.py` accepts a record file or source flags (`--generative-assist`, `--method`, `--provider`, `--model`, `--task-id`, `--license`, `--role`, `--source-image`), rejects invalid or hash-mismatched records, records the record status, `meshSource`, `generativeAssist`, role and record itself, and warns when none is supplied. `new_sculpt_spec.py --glb-probe` writes the admitted reference into the spec as `meshSource: procedural` plus `generativeAssist.enabled: true` with role `measurement-reference` and the record; `validate_sculpt_spec.py` requires full source/license records for any `meshSource: generative` delivered mesh with role `delivered-asset`; `generate_threejs_factory.py` emits `root.userData.meshSource` and `root.userData.generativeAssist`. `render_bridge.py init` requires the reference record for a GLB and validation re-checks it. The Tripo helper writes a source/license record sidecar on download and offers a subcommand for an existing asset; the game-studio/Three.js image, 3D generator, QA, review, content and implementation-kit docs require source/license records and forbid presenting generated meshes as procedural. New record tests (11) and `test_glb_reference.py` (3 new) cover the gates; the recorded collected floor rises from 1477 to 1488, discovery collects 1488 tests with no failed import, and the runner reports `Ran 1451 tests`, `OK (skipped=63)`.

28. The generated-mesh provenance audit fixed the default role and CLI conflicts: the Tripo helper now records generated downloads, `record`, and pre-provenance checkpoints as `measurement-reference` unless `--asset-role delivered-asset` is requested (matching the skill and Game Studio docs), while `record` still defaults procedural assets to `delivered-asset`; `probe_glb.py` refuses combining `--provenance` with provenance flags instead of silently ignoring them, rejects a non-object `asset`, and checks `--provenance-out` before writing `--out`; the 3D generator SKILL command and render-bridge doc wording match the probe contract. `test_asset_provenance.py` adds three cases (11 total), `threejs-source-record.spec.ts` adds two cases and disables Python bytecode writes so the vendored file check stays stable; the recorded collected floor rises from 1488 to 1491, discovery collects 1491 tests with no failed import, and the runner reports `Ran 1454 tests`, `OK (skipped=63)`.

29. Named character control fitting is implemented across the character template and `fit_params.py`. `forge/stage2_spec/named_controls.py` defines nine canonical controls (`height` in mm; `headHeight`, `shoulderWidth`, `chestDepth`, `waistHipRatio`, `hipWidth`, `legLength`, `faceWidth`, `noseLength` in percent), each with physical unit, bounds, default, lock flag and source, and derives `anatomy` proportions, millimetre measurements and face landmarks; CLI `init|validate|apply|from-anatomy` writes, checks and applies them. `new_sculpt_spec.py --controls` drives the humanoid template's torso, head, chest depth, waist and nose from those measurements, and `validate_sculpt_spec.py` rejects malformed controls or `anatomy` drift. `fit_params.py` gains `fit_named_controls()` with bounded ± probes, locked controls, a protected neighborhood and before/after change records. `forge/stage4_review/character_control_fit.py` scores 19 template landmarks by reprojection through the solved reference camera against the `landmarks2d.points` scaffolded by `extract_landmarks.py`, plus front/side banded silhouette gaps from the feet; `--in-place` writes fitted controls back into the spec's anatomy. `SKILL.md`, `grimoire/`, `docs/ARCHITECTURE.md` and the game-studio Three.js generator, QA and review skills record the same contract; a single-view fit stays a plausibility check. `test_named_controls.py` (12) and `test_named_control_fit.py` (15) cover the schema, derivation, validator, probes, locks, neighborhood rejection, reprojection/silhouette scoring and CLI; the recorded collected floor rises from 1491 to 1518, discovery collects 1518 tests with no failed import, and the runner reports `Ran 1481 tests`, `OK (skipped=63)`.

30. The named-control fit audit aligned the gate, geometry and docs: `character_control_fit.py` now derives mouth/nose landmarks from the same `faceLandmarks` fractions as `named_controls.py`, ignores `points` metadata keys, accepts `{"widths": [...]}` profile objects in `evaluate_controls`, excludes custom controls from the fit budget, and filters its default protected map to reported metrics; its `CONTROL_PROTECTED_NEIGHBORHOOD` comment now states protected rather than allowed metrics. `fit_params.py` rejects protected metrics missing from the baseline objective instead of silently skipping them. `named_controls.py` rejects head/leg percentages that leave no room for a neck and torso and keeps `eyeLine < noseBase < mouthLine` ordered; `new_sculpt_spec.py` drives chest and abdomen attachment radii from `chestDepthMm` and `waistWidthMm` so those controls reach the emitted geometry; `validate_sculpt_spec.py` checks `anatomy.measurements` drift; `forge/_shared/domains/character.py` adds named-control init and fit steps to the character checklist. Docs and CLI signatures were corrected, and `test_named_controls.py` (14) plus `test_named_control_fit.py` (18) add five cases; the recorded collected floor rises from 1518 to 1523, discovery collects 1523 tests with no failed import, and the runner reports `Ran 1486 tests`, `OK (skipped=63)`.

31. Part-and-revision-bound review verdicts are enforced across the review gates. `forge/_shared/part_revision_policy.py` defines `REWORK` (visible difference), `UNVERIFIED` (missing view, screenshot or independent review) and `PASS` (no visible difference on the current revision) bound to a part and the current render/model SHA-256; `PASS` requires maker, independent critic (`targetReviewedBeforeMakerNotes=true`) and lead in order with distinct reviewers, and the conservative role verdict wins. `forge/stage4_review/part_revision_review.py` provides `record|validate|accept-exception|status`: changed render/model/reference hashes invalidate earlier verdicts and user exceptions, and only a user can accept an unfinished draft as a hash-bound carried exception, keeping its rejected verdict while the review entry and `partReviewSummary` record `qualityVerdict: EXCEPTION-ACCEPTED` (never a quality PASS), exported with hashes and unfinished checks for Game Studio review via `status --game-studio-out production/qa/part-review-summary.md` after `append_review.py`. `append_review.py` requires a passing or user-exception-accepted `--part-review-json` for visual `continue`; `orchestrate_passes.py`, `validate_sculpt_spec.py` and `generate_threejs_factory.py` require the embedded `partReview` in `reviewHistory`, and the required-evidence guidance names the part review; `workflow_state.py` adds the `part-revision-review` pass step. `test_part_revision_review.py` (22) covers role order, conservative rollup, freshness, hash-bound user exceptions, stale revisions, Game Studio export and gate integration; the recorded collected floor rises from 1523 to 1545, discovery collects 1545 tests with no failed import, and the runner reports `Ran 1508 tests`, `OK (skipped=63)`.

32. Code-generated continuous parametric humanoid/face template replaces the primitive component tree for characters that opt in with `new_sculpt_spec.py --character --parametric-template [--controls CONTROLS] [--face-controls FACE.json]`. `forge/stage2_spec/parametric_humanoid.py` generates deterministic JSON geometry from the nine canonical named controls plus optional face controls (`jawWidth`, `cheekboneWidth`, `eyeSpacing`, `eyeLine`, `noseBase`, `mouthLine`, `noseProtrusion`, `browRidge`, `jawDepth`): one shared vertex/face/UV buffer, 4-influence skin weights over 17 code-generated bones, 19 canonical landmark anchors (12 surface vertices pinned to exact fitted coordinates, 7 skeletal joints), and sparse relative facial morph targets (`jawOpen`, `blink`, `smile`, `browRaise`). CLI `generate|validate|landmarks` validates closed outward shell topology, UVs, weight normalization, skeleton, landmark positions and morph deltas; no external template weights or art assets are used. `character_control_fit.py` delegates its landmark and silhouette-profile math to the same module so fitting and geometry stay aligned; `validate_sculpt_spec.py` accepts and checks `primitive: "parametric-humanoid"` with `geometryDescriptor.humanoidTemplate`; `generate_threejs_factory.py` emits `buildParametricHumanoidGeometry` with `morphAttributes.position`, `morphTargetsRelative = true`, authored `skinIndex`/`skinWeight` and binds the template to the skeleton without recomputing weights. `forge/_shared/domains/character.py` adds the template generation step to the character checklist. `test_parametric_humanoid.py` (24) and `test_primitive_watertightness.py` cover the shared buffers, closed outward shells, landmark/fitter parity, face controls, canonical extremes, morph targets, validation, CLI, spec/rig derivation, factory emission and in-place fit synchronization; the recorded collected floor rises from 1545 to 1569, discovery collects 1569 tests with no failed import, and the runner reports `Ran 1532 tests`, `OK (skipped=63)`.

The image-to-GLB plugin was removed on 2026-12-05. `plugin-img2glb` at upstream commit `6f7b62a26ca7025a373f1579876ce8e8fff5bb00` (tag `v0.1.1`) from `img2threejs/plugin-img2glb` called a hosted TRELLIS Space for its only live path, and that hosted service cannot be used here, so a GLB reference is now produced with a local tool (Blender, TripoSR, Hunyuan3D) or by hand and admitted by `forge/stage1_intake/probe_glb.py`. The plugin tree, its `plugin-home/plugins.json` row, `forge/tests/test_packaged_img2glb.py` and the `gradio_client`/`huggingface_hub` notes were removed with it; the vendored `img2_core` and `state.py` remain because the character plugin resolves that core. To restore the plugin, copy `SKILL.md`, `LICENSE`, `plugin.json`, `gates.json`, `steps.json`, `tools/` and `tests/` from that commit into `plugin-home/plugins/img2glb/`, restore the registry row and the image-to-GLB router/install text, re-add the `test_packaged_img2glb.py` subject, and raise the collected floor by 4.

To re-sync the base, copy `SKILL.md`, `LICENSE`, `forge/`, `grimoire/`, `docs/` and `integrations/glb_character_pipeline/` from a newer upstream commit into `packages/skill/skill-threejs/assets/dsh-img2threejs/`, replay adaptations 1–8, 12–14 and 17–18, re-drop the excluded tests, re-run `PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s forge/tests` from that directory, and update the commit and collected floor recorded here.

To re-sync the character plugin, copy `SKILL.md`, `LICENSE`, `plugin.json`, `domain.json`, `gates.json`, `tools/`, `reference/` and `tests/` from the newer `plugin-character` commit into `packages/skill/skill-threejs/assets/dsh-img2threejs/plugin-home/plugins/character/`, replay adaptations 9, 11 and 16, keep the row in `plugin-home/plugins.json` and the declaration in `plugin-home/expected-domains.json` in step (adaptation 23), and re-run the plugin suite as above. The `reference/` content hashes pinned by `tests/test_domain_declaration.py` fail if an upstream copy is incomplete. Re-copy `img2_core` from the newer `img2` tag when its core API version changes, and update the commit recorded here.

</details>
