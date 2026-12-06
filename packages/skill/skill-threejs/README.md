---
description: "The bundled three.js capability: the router entry that routes scenes, procedural worlds and technique, and the manifest-driven scene library whose rows become their own catalog entries."
kind: "package-reference"
---

# @deepseek-ai/dsh-skill-threejs

English | [中文](README.zh.md)

## Summary

This provider publishes the bundled three.js capability as one catalog entry per route. `dsh-threejs` is the router: it says which entry a task belongs to, names the pinned three.js 0.184 and its verified API notes, states the read-only snapshot rule and the copy-install-run-open loop, and gives the admission bar for a new scene. Every scene the packaged `scenes/manifest.json` indexes becomes its own entry with its own upstream attribution, so a scene is one snapshot directory plus one manifest row rather than a router edit.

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

Mount the provider beside the skill registry and `dsh-tool-skill`. The router registers under the provider name `dsh-threejs` at the bundled skill rank (600) and declares `shipped`, so the composer lists it with the other bundled skills; each scene registers under a provider named after its scene id.

```yaml
- id: skill-threejs
  name: '@deepseek-ai/dsh-skill-threejs'
```

| Field | Default | Meaning |
|---|---|---|
| `assetRoot` | packaged `assets/` | Absolute directory holding the `dsh-threejs` router directory and the `scenes/` library. Set it to serve a relocated copy, as tests do. |

A relative `assetRoot` fails at load. To withdraw the capability from a profile, replace the mounting row with `disabled: true`.

### What the catalog contains

| Entry | Reachable by | Attribution |
|---|---|---|
| `dsh-threejs` | Model and user | None: this project's own text |
| `dsh-scene-laas` | Model and user | `Braffolk/fable5-world-demo`, the LAAS scene repository |
| One entry per further manifest row | Model and user | The scene repository the row names |

The router's description routes the three routes it covers — reusing or displaying a scene, building a procedural world, and studying a scene's drawing method — so an ordinary task finds it without the user naming it. A scene entry's description is the row's own `description`, which routes reuse or study for that specific scene.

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
| `entryCommand` | yes | Command that opens the scene in a workspace copy. |
| `showcaseCommand` | yes | Command that serves its showcase at a loopback address. |
| `toolchain` | yes | Non-empty mapping of package name to the version the consumer must install. |
| `referenceMaterial` | yes | Non-empty list of paths inside the scene directory, such as reference frames and gate screenshots. |

Adding a scene is one `assets/scenes/<id>/` directory plus one row. A row whose scene directory, license file or reference material is missing, whose `commit` is not a pinned SHA, whose `id` repeats another row, or whose directory ships with no row, refuses the load with the offending field or directory named. An unknown field on the document or on a row is refused the same way, so a typo cannot silently drop a declaration.

### Observable success and failures

The router appears once in the catalog and loads the packaged body with a base directory inside the package; each scene row appears as its own entry and loads a body naming its upstream, commit, toolchain, commands and reference paths. Every path those bodies cite resolves inside the package.

A manifest that disagrees with the shipped directories fails while the plugin applies, before anything is registered, naming the field or directory at fault. The router keeps the shared bundled-provider failure semantics: a missing or invalid `SKILL.md` is omitted from a complete catalog and reported once through `ctx.logger.warn`, and a load returns `undefined` after invalidating the catalog. A composition without a skill registry leaves every row idle instead of reporting a pending dependency, and disposing the plugin removes every registration.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

`apply` resolves the asset root, reads and validates the scene manifest, then registers the router through the shared bundled provider and one provider per scene row. Registration order follows the manifest, so the rows keep the order their author wrote.

The shared bundled-provider source carries exactly one `upstream` attribution, and each entry here needs its own: this project for the router, the scene's repository for each scene. The scenes therefore register directly against `ctx.skills.registerProvider` rather than extending that helper, while keeping its behaviour — one provider per entry, `shipped`, the bundled rank, a directory resource base, and the deferred `skills` injection that leaves the row idle when the registry is absent. Scene rows were already validated at load, so their discovery never reports a failure and their bodies come from the row, not from a file read.

Manifest validation covers the document, each row and the shipped directories together. Field checks run on the row being read; the directory check runs after every row parses, so an orphan directory is reported against the same load as a bad row. Reference material and license paths are resolved against the scene directory and refused when they leave it.

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: asset resolution, manifest read, router and scene registration |
| [`src/scene-manifest.ts`](src/scene-manifest.ts) | Manifest document and row validation, and the shipped-directory agreement check |
| [`src/scene-library.ts`](src/scene-library.ts) | One provider per row, and the scene body rendered from its row |
| [`assets/dsh-threejs/SKILL.md`](assets/dsh-threejs/SKILL.md) | The router: which entry to load, the pinned version, the display loop and the admission bar |
| [`assets/dsh-threejs/references/threejs-api-notes.md`](assets/dsh-threejs/references/threejs-api-notes.md) | Verified API notes for the pinned three.js release |
| [`assets/dsh-threejs/references/techniques/`](assets/dsh-threejs/references/techniques) | Terrain, erosion, scatter, LOD and impostors, volumetric light, water |
| [`assets/scenes/manifest.json`](assets/scenes/manifest.json) | The scene library index, and the one place a scene is declared |
| [`assets/scenes/dsh-scene-laas/`](assets/scenes/dsh-scene-laas) | The pinned LAAS snapshot: the upstream source tree, its capture and comparison tooling, its working notes and status record, its brief, its reference frames and its gate screenshots |
| [`assets/scenes/dsh-scene-laas/SNAPSHOT.md`](assets/scenes/dsh-scene-laas/SNAPSHOT.md) | The snapshot record: upstream repository, pinned commit, shipped tree, excluded upstream-only paths and the re-sync procedure |
| [`assets/scenes/dsh-scene-laas/LICENSE`](assets/scenes/dsh-scene-laas/LICENSE) | The upstream MIT license notice, which travels with the copy |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Skill subsystem reference](../../../docs/subsystems/skills.md) — the registry, provider contract, and catalog rendering this package plugs into.
- [skill](../skill/README.md) — the registry and invocation policy types.
- [skill-img2threejs](../skill-img2threejs/README.md) — the reconstruction route that becomes another entry of this capability.
- [skill-rea](../skill-rea/README.md) — the sibling upstream-derived provider whose failure conventions the router follows.

-----

<a id="model-experience"></a>
## Model Experience

Indirectly, through `dsh-tool-skill`, which renders the catalog entries and the loaded bodies.

#### KV Cache effect

The router's description and every scene row's description sit in the session catalog from the first request, so the catalog grows with the number of shipped scenes. A body enters the conversation only at the load point: a session that never mentions a scene pays for its one-line description, not for the snapshot tree.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define what the bundled provider does not do. They are current package constraints, not a task backlog.

- **One scene, shipped as a pinned snapshot** — `dsh-scene-laas` carries the complete upstream tree of the LAAS world demo at its pinned commit, about 175 MB of source, tooling, working notes, reference frames and gate screenshots. Further scenes arrive as one snapshot directory plus one row; the rule that a row and its directory must agree is what keeps a partial copy from shipping as a shorter list.
- **No three.js dependency** — the package ships no renderer, bundler or browser automation. `three`, the scene's build tool and its capture tooling are installed by the consumer into the workspace copy, and a missing one is a refusal, not a skipped step. No DSH package gains a three.js runtime dependency.
- **Manual scene synchronization** — a snapshot is copied from an upstream commit by hand under the procedure recorded with it; no build step tracks a scene repository, so a snapshot drifts from its upstream until someone re-syncs it, and the pinned commit is what makes the drift visible.
- **No rendering verification** — this repository's tests cover the copy's integrity: catalog entries, loaded bodies, base directories, the manifest agreement, the path contract and the failure paths. A scene's own verification battery remains the authority on what it renders, and this repository neither re-runs nor re-judges its gates and floors.
- **English only** — the router and the reference notes are this project's English text; the plugin metadata is localized, but a scene's entry description and body stay in the language its manifest row uses.
- **No per-scene configuration** — the provider exposes one asset root and publishes exactly the rows the manifest declares.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

The router is this project's own text, so it carries no `upstream` label and the `/` menu groups it with the harness's built-in skills. Keep scene text out of it: a fact that belongs to one scene belongs in that scene's row or its snapshot, and the router states only the shared rules.

The manifest is the contract. A change to what a scene entry publishes is a manifest change plus the code that reads the new field, in the same commit; the package tests assert the row fields, the directory agreement and the failure messages, so a new required field fails there before it reaches a user.

Adding a scene: copy the snapshot into `assets/scenes/<id>/`, add its row to `assets/scenes/manifest.json`, run the package tests, and record the upstream repository and commit in the scene's own snapshot notes. Do not edit the router for a new scene.

</details>
