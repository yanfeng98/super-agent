---
description: "The bundled img2threejs skill: the base reconstruction pipeline it carries, its pinned upstream snapshot, and the local adaptation delta maintainers replay."
kind: "package-reference"
---

# @deepseek-ai/dsh-skill-img2threejs

English | [中文](README.zh.md)

## Summary

This provider ships one bundled skill, `dsh-img2threejs`, turning an object or character reference image into a quality-gated, animation-ready procedural Three.js model. The body is the [img2threejs](https://github.com/img2threejs/img2threejs) router at upstream commit `0c0c49bc168e648dbaf9c8c080474de0b3a941b6` (release skill-2.0.1, Apache-2.0). It carries the standard-library `forge/` pipeline, the in-repo `generic` and `character` profiles, and the `grimoire/` and `docs/` reference libraries the router cites, so a reconstruction needs no clone, no link, and no install step.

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

- **Base pipeline only** — domain profiles stay external. The animated-character rigging, CS2 weapon-skin and image-to-GLB plugins install through the separate `img2` harness, and a run that names one without it installed fails loudly instead of degrading to `generic`.
- **Manual synchronization** — upstream changes arrive by copying a newer commit and replaying the recorded adaptations; no build step tracks the upstream repository.
- **English only** — the skill body is the upstream English text; the plugin metadata is localized, but the catalog entry and body are not.
- **Showcase checks skip** — runtime TypeScript checks that need a showcase checkout skip without `IMG2THREEJS_SHOWCASE_ROOT`; the packaged tree ships no showcase.
- **Optional Playwright adapter omitted** — the upstream `scripts/capture_threejs_playwright.py` adapter is not packaged. A run captures through the host's browser tools, and `forge/stage4_review/render_bridge.py` remains the manifest authority.
- **No per-skill configuration** — the provider exposes one asset root and always publishes the packaged skill.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

The snapshot is upstream commit `0c0c49bc168e648dbaf9c8c080474de0b3a941b6` (release skill-2.0.1). The packaging delta is:

1. Frontmatter `name` becomes `dsh-img2threejs`; description, license and version stay upstream's.
2. The "Canonical shared checkout" section becomes the loaded base-directory contract: prepend the reported base directory to every `forge/`, `grimoire/` and `docs/` path, and write state and artifacts into the current workspace. The loop's "run scripts from the skill root" line follows the same rule.
3. The "Forge Runtime Contracts" section replaces the showcase-checkout commands with the packaged standard-library suite command.
4. The `stage5_rig` docstrings point at the packaged rigging contract instead of the unpublished `PLAN_1.5_ANIMATION_READY_RIGS.md`, and the `img2` harness paragraph stops pointing at the unpackaged upstream README.
5. Upstream-only trees are excluded: the installer launcher (`bin/`), CI and release scripts (`scripts/`), sponsor artwork (`assets/`), `README.md`, `CHANGELOG.md`, `ROADMAP.md`, `CONTRIBUTING.md`, `CLAUDE.md`, `LAB-FINDINGS.md`, the `skills/` installer variants, and `integrations/`.
6. The packaged Python suite removes tests whose subject is an excluded tree: `test_issue_triage.py` (`scripts/issue_triage.py`), `test_release_metadata.py` (`scripts/release_metadata.py`), one `.gitignore` tracking check, two README/CHANGELOG release-metadata checks, and one `integrations/vision` project check. Its recorded collected floor drops from 1399 to 1391; the suite passes on a plain Python 3.10+ interpreter with `OK (skipped=64)`, the skips being showcase- and adapter-gated checks.
7. Every packaged entry script sets `sys.dont_write_bytecode = True` before its local imports, so an absolute-path run leaves no bytecode beside the read-only scripts.
8. The packaged suite adds `test_packaged_paths.py`, which resolves every `grimoire/` and `docs/` path cited by the router or a packaged script, and `test_packaged_run.py`, which initialises state and asks for the next step in a temporary workspace and asserts the skill directory is unchanged. The recorded collected floor rises from 1391 to 1395.

To re-sync, copy `SKILL.md`, `LICENSE`, `forge/`, `grimoire/` and `docs/` from a newer upstream commit into `assets/dsh-img2threejs/`, replay adaptations 1–8, re-drop the excluded tests, re-run `PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s forge/tests` from the skill directory, and update the commit and collected floor recorded here.

</details>
