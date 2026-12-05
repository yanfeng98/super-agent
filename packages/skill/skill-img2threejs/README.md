---
description: "The bundled img2threejs skill: the base reconstruction pipeline it carries, its pinned upstream snapshot, and the local adaptation delta maintainers replay."
kind: "package-reference"
---

# @deepseek-ai/dsh-skill-img2threejs

English | [中文](README.zh.md)

## Summary

This provider ships one bundled skill, `dsh-img2threejs`, turning a reference image into a quality-gated, animation-ready procedural Three.js model. The body is the [img2threejs](https://github.com/img2threejs/img2threejs) router at upstream commit `0c0c49bc168e648dbaf9c8c080474de0b3a941b6` (release skill-2.0.1, Apache-2.0), with the [plugin-character](https://github.com/img2threejs/plugin-character) animated-character domain at upstream commit `377ddf870e64d976eafaa94920f7b94db6628a0c` (v0.2.0, Apache-2.0). It carries the standard-library `forge/` pipeline, the in-repo `generic` and `character` profiles, the bundled `animated-character` profile with its nine Stage R rig steps and G1-G12 gate, the `grimoire/` and `docs/` reference libraries the router cites, and the `img2_core` subset that its tools and gate sweep resolve against. A reconstruction needs no clone, no link, and no install step.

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

Mount the provider beside the skill registry and `dsh-tool-skill`. It registers under the provider name `dsh-img2threejs` at the bundled skill rank (600) and declares `shipped`, so the composer lists it with the other bundled skills.

```yaml
- id: skill-img2threejs
  name: '@deepseek-ai/dsh-skill-img2threejs'
```

| Field | Default | Meaning |
|---|---|---|
| `assetRoot` | packaged `assets/` | Absolute directory holding the `dsh-img2threejs` skill directory. Set it to serve a relocated copy, as tests do. |

A relative `assetRoot` fails at load. To remove the skill from a profile, replace the mounting row with `disabled: true`.

### What the catalog contains

One entry, `dsh-img2threejs`, reachable by the model and by the user: its description matches requests about image-to-3D reconstruction, procedural Three.js, sculpt specs and staged code generation, and `/dsh-img2threejs` loads the body on demand. The entry carries the upstream project `img2threejs/img2threejs`, so the composer groups it apart from the harness-only skills.

A same-name skill from a nearer layer wins: a project or user skill directory supplies the catalog entry and body instead of this provider, and within one layer the bundled rank sorts last.

### Observable success and failures

The skill appears once in the catalog with its upstream description and attribution, and loads the packaged router body with a resource directory that points at the packaged skill directory. The body names the loaded base directory and asks the reader to write state and artifacts into the current workspace.

A missing or invalid `SKILL.md` is omitted from a complete catalog and reported once through `ctx.logger.warn`. Any other read error leaves discovery incomplete, so the registry retries it, and a load rejects rather than serving a partial body. Disposing the plugin removes the candidate. A composition without a skill registry leaves the mounting row idle instead of reporting a pending dependency.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The provider holds the skill directory name, reads `assets/<name>/SKILL.md` during discovery and again on each load, and validates the frontmatter contract before publishing a candidate. The directory name is the identity: a declared `name` that disagrees is invalid metadata. `description` is required and non-empty. `disable-model-invocation` and `user-invocable` are optional booleans and project into the registry's invocation policy; the packaged file declares neither, so the skill stays model- and user-invocable.

The provider attaches through a deferred `skills` injection, so a profile that removes the skill registry leaves the row idle instead of reporting a pending dependency.

Failures separate two cases. `ENOENT` and `ENOTDIR` persist until the file appears, so the skill is omitted from a complete catalog and a load returns `undefined` after invalidating the catalog. YAML, field, or naming errors are also persistent. Every other read error leaves the observation incomplete and propagates from a load.

The asset directory is read-only resource material for a reconstruction, not documentation for this repository: `forge/` scripts resolve their `grimoire/` and `docs/` inputs relative to the skill root, and the repository's documentation gates do not scan the `assets/` tree. All state and artifacts of a run belong to the user's workspace. Every packaged entry script disables bytecode caching before its local imports, so running one by absolute path leaves the skill directory unchanged.

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry, provider registration, failure reporting |
| [`assets/dsh-img2threejs/SKILL.md`](assets/dsh-img2threejs/SKILL.md) | The upstream router: order of operations, hard rules, and the loaded base-directory contract |
| [`assets/dsh-img2threejs/forge/`](assets/dsh-img2threejs/forge) | Standard-library reconstruction pipeline, the `generic` and `character` profiles, and the packaged Python suite |
| [`assets/dsh-img2threejs/plugin-home/`](assets/dsh-img2threejs/plugin-home) | The packaged plugin home: the character plugin's `domain.json`, tools, reference material and suite, the `img2_core` subset, and the registry that makes `animated-character` visible |
| [`assets/dsh-img2threejs/grimoire/`](assets/dsh-img2threejs/grimoire) | Reference library the router and scripts read at each stage |
| [`assets/dsh-img2threejs/docs/`](assets/dsh-img2threejs/docs) | Staged prompts, plugin and install notes, and material references cited by the router |
| [`assets/dsh-img2threejs/LICENSE`](assets/dsh-img2threejs/LICENSE) | The upstream Apache-2.0 license |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [img2threejs upstream](https://github.com/img2threejs/img2threejs) — the pinned source of the packaged text and its release history.
- [Skill subsystem reference](../../../docs/subsystems/skills.md) — the registry, provider contract, and catalog rendering this package plugs into.
- [skill](../skill/README.md) — the registry and invocation policy types.
- [skill-rust-anything](../skill-rust-anything/README.md) — the sibling packaged-provider shape this package follows.

-----

<a id="model-experience"></a>
## Model Experience

Indirectly, through `dsh-tool-skill`, which renders the catalog entry and the loaded skill body.

#### KV Cache effect

The entry's description sits in the session catalog from the first request. The body enters the conversation only at the load point, so a session that never asks about reconstruction pays for the description alone. The body is large: loading it is a deliberate context decision, not a default.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define what the bundled provider does not do. They are current package constraints, not a task backlog.

- **Remaining domains external** — the animated-character domain is packaged, but the CS2 weapon-skin and image-to-GLB plugins still install through the separate `img2` harness. A run that names one without it installed fails loudly instead of degrading to `generic`.
- **Packaged copy is authoritative** — an installed `plugin-character` copy does not override the bundled one: when the same domain id appears in both plugin homes, the packaged declaration wins and the installed copy contributes nothing. The same rule keeps a machine with the plugin already installed from turning every profile into the duplicate failure.
- **Manual synchronization** — two upstream snapshots arrive by copying a newer commit and replaying the recorded adaptations; no build step tracks either repository. The plugin snapshot includes its own suite, so a copy that went wrong fails in the packaged tests rather than in a user's run.
- **English only** — the skill body is the upstream English text; the plugin metadata is localized, but the catalog entry and body are not.
- **Showcase checks skip** — runtime TypeScript checks that need a showcase checkout skip without `IMG2THREEJS_SHOWCASE_ROOT`; the packaged tree ships no showcase.
- **Optional Playwright adapter omitted** — the upstream `scripts/capture_threejs_playwright.py` adapter is not packaged. A run captures through the host's browser tools, and `forge/stage4_review/render_bridge.py` remains the manifest authority.
- **No per-skill configuration** — the provider exposes one asset root and always publishes the packaged skill.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

The base snapshot is upstream commit `0c0c49bc168e648dbaf9c8c080474de0b3a941b6` (release skill-2.0.1). The plugin snapshot is upstream commit `377ddf870e64d976eafaa94920f7b94db6628a0c` (v0.2.0) from `img2threejs/plugin-character`; its runtime tree is unchanged from tag `v0.2.0` (`796dd9caf3f299958cf75b2294f54b37dc23ada9`), the later commits adding only the installer and internal OpenSpec evidence. The `img2_core` subset is upstream commit `76c6fd99912e4964c6df55dcfa25305eeb3db020` (tag `v0.5.0`) from `img2threejs/img2`. The packaging delta is:

1. Frontmatter `name` becomes `dsh-img2threejs`; description, license and version stay upstream's.
2. The "Canonical shared checkout" section becomes the loaded base-directory contract: prepend the reported base directory to every `forge/`, `grimoire/` and `docs/` path, and write state and artifacts into the current workspace. The loop's "run scripts from the skill root" line follows the same rule.
3. The "Forge Runtime Contracts" section replaces the showcase-checkout commands with the packaged standard-library suite command.
4. The `stage5_rig` docstrings point at the packaged rigging contract instead of the unpublished `PLAN_1.5_ANIMATION_READY_RIGS.md`, and the `img2` harness paragraph stops pointing at the unpackaged upstream README.
5. Upstream-only trees are excluded: the installer launcher (`bin/`), CI and release scripts (`scripts/`), sponsor artwork (`assets/`), `README.md`, `CHANGELOG.md`, `ROADMAP.md`, `CONTRIBUTING.md`, `CLAUDE.md`, `LAB-FINDINGS.md`, the `skills/` installer variants, and `integrations/`.
6. The packaged Python suite removes tests whose subject is an excluded tree: `test_issue_triage.py` (`scripts/issue_triage.py`), `test_release_metadata.py` (`scripts/release_metadata.py`), one `.gitignore` tracking check, two README/CHANGELOG release-metadata checks, and one `integrations/vision` project check. Its recorded collected floor drops from 1399 to 1391; the suite passes on a plain Python 3.10+ interpreter with `OK (skipped=64)`, the skips being showcase- and adapter-gated checks.
7. Every packaged entry script sets `sys.dont_write_bytecode = True` before its local imports, so an absolute-path run leaves no bytecode beside the read-only scripts.
8. The packaged suite adds `test_packaged_paths.py`, which resolves every `grimoire/` and `docs/` path cited by the router or a packaged script, and `test_packaged_run.py`, which initialises state and asks for the next step in a temporary workspace and asserts the skill directory is unchanged. The recorded collected floor rises from 1391 to 1395.
9. `plugin-character` is copied to `plugin-home/plugins/character/` from its upstream snapshot, excluding the npm installer (`cli/`), CI (`.github/`), internal OpenSpec notes (`.opencode/`), `.gitignore`, `README.md`, `CHANGELOG.md` and `CLI_QUICKSTART.md`. `SKILL.md` changes the install sentence to the packaged registration and points the suite command at the packaged harness; `domain.json`, `gates.json`, `plugin.json`, `tools/`, `reference/` and `tests/` stay upstream bytes.
10. `plugin-home/harness/img2_core/` carries the upstream `img2_core` subset (`__init__.py`, `paths.py`, `gate_runner.py`) and its Apache-2.0 `LICENSE`; `plugin-home/plugins.json` is the package-owned registry declaring the `character` plugin at the recorded commit.
11. The five plugin entry scripts that import `img2_core` (`gate_rigging`, `rig_glb_reference`, `rig_mesh_parity`, `anim_clip_features`, `anim_action_design`) fall back to a sibling `tools/_img2_local.py` when `$IMG2_HOME` points at a home without `harness/img2_core`; every packaged tool sets `sys.dont_write_bytecode = True` before its local imports, and `_img2_local.py` resolves the packaged harness relative to itself rather than baking an install path.
12. `forge/_shared/domains/__init__.py` reads a packaged plugin home in addition to the in-repo modules and the selected `$IMG2_HOME`. The packaged declaration wins on a duplicate domain id, so an installed copy of the same plugin contributes nothing instead of failing the whole registry.
13. `forge/stage3_build/run_gates.py` sweeps the packaged home first and then the selected `$IMG2_HOME`; each plugin's gate runner and gate child receive the home they were registered in, so a bundled plugin resolves the packaged harness. `emit_target.run_bounded` accepts the corresponding environment override.
14. Router and install-text adaptations: `SKILL.md` names `animated-character` as built in and removes the "requires the installed plugin-character" wording; `docs/PLUGINS.md`, `docs/INSTALL.md`, `docs/ARCHITECTURE.md`, the three Stage R documents and `docs/standard-prompts/build.md` state that the character plugin is packaged and needs no `img2 add`.
15. The packaged suite adds `test_packaged_plugin.py`: the profile registers from the packaged home with an isolated `HOME` and no `$IMG2_HOME`, the nine rig steps resolve to packaged absolute paths, an installed duplicate does not override it, the gate evaluates all twelve checks (G1-G12) to a pass on the plugin's fixture, the terminal gate sweep runs the packaged plugin, and a character run leaves the skill tree byte-identical. The recorded collected floor rises from 1395 to 1400; the suite is `Ran 1400 tests`, `OK (skipped=63)`.
16. The plugin's own suite ships under `plugin-home/plugins/character/tests/`; run it from there with `IMG2_HARNESS_DIR=<skill-base>/plugin-home/harness PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests` (`OK (skipped=5)` on a plain Python 3.10+ interpreter).

To re-sync the base, copy `SKILL.md`, `LICENSE`, `forge/`, `grimoire/` and `docs/` from a newer upstream commit into `assets/dsh-img2threejs/`, replay adaptations 1–8 and 12–14, re-drop the excluded tests, re-run `PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s forge/tests` from the skill directory, and update the commit and collected floor recorded here.

To re-sync the plugin, copy `SKILL.md`, `LICENSE`, `plugin.json`, `domain.json`, `gates.json`, `tools/`, `reference/` and `tests/` from the newer `plugin-character` commit into `plugin-home/plugins/character/`, replay adaptations 9, 11 and 16, update the row in `plugin-home/plugins.json`, and re-run the plugin suite as above. The `reference/` content hashes pinned by `tests/test_domain_declaration.py` fail if an upstream copy is incomplete. Re-copy `img2_core` from the newer `img2` tag when its core API version changes, and update the commit recorded here.

</details>
