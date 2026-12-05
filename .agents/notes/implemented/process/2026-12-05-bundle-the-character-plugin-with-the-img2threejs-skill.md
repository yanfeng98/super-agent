# Agent Note: Bundle the character plugin with the img2threejs skill, keeping the other domains external

Status: implemented

English | [中文](2026-12-05-bundle-the-character-plugin-with-the-img2threejs-skill.zh.md)

The domain-plugin boundary in [Bundle the img2threejs base pipeline as a pinned skill snapshot](2026-12-04-bundle-the-img2threejs-base-pipeline-as-a-pinned-skill-snapshot-not-its-domain-p.md) is narrowed by this note for the character domain; the base-pipeline, pinned-snapshot and manual-sync decisions there remain current. The GLB-mediated route is packaged by [Bundle image-to-GLB and the GLB character pipeline with the img2threejs skill](2026-12-05-bundle-image-to-glb-and-the-glb-character-pipeline-with-the-img2threejs-skill.md); its image-to-GLB provider is removed because its hosted service cannot be used ([Remove the hosted image-to-GLB plugin from the img2threejs skill](2026-12-05-remove-the-hosted-image-to-glb-plugin-from-the-img2threejs-skill.md)), which leaves this note's character decision current.

## Problem

The previous decision bundled the reconstruction pipeline but left every domain plugin external: an `img2 add img2threejs/plugin-character` installed the animated-character domain, and a run that named `animated-character` without it failed loudly. That made the bundled skill stop one step short of the capability a character reconstruction needs — rigging, skin conditioning, clip measurement and the rigging gate — and kept a machine-level clone, a harness install and a host link on the path to an animated result.

The person asking for the bundled skill then asked for the character plugin too, with four acceptance points: `animated-character` appears in the profile list and is usable, the nine Stage R steps and the G1-G12 gate run, the skill directory stays read-only while artifacts go to the workspace, and the upstream commit plus the local delta are recorded for later manual sync. The prior note had already named the audit surface this raises — package size, dependencies, maintenance — and called absorbing a plugin a deliberate migration rather than a mount-row change.

The measured surface is small and public. `plugin-character` is Apache-2.0, 1.4 MB with its tests, pure Python standard library, and already declares its domain as data (`domain.json`, `gates.json`) plus its own suite; the harness core it imports (`img2_core`) is three small modules. Nothing private is involved, unlike the `environment` plugin the previous note excluded on access grounds.

## Decision

Bundle `plugin-character` as a second pinned snapshot under `assets/dsh-img2threejs/plugin-home/`, laid out as a plugin home: `plugins.json`, `plugins/character/` and the `img2_core` subset at `harness/`. A reconstruction starts `--profile animated-character` with nothing installed, and the packaged copy is authoritative: the domain registry reads the packaged home in addition to `$IMG2_HOME`, and an installed plugin declaring the same domain id contributes nothing.

The packaged home is reached through the mechanisms the upstream project already has rather than through a new abstraction. The plugin's own entry scripts resolve the packaged core through the harness's sibling `_img2_local.py` convention, with a guard that ignores a `$IMG2_HOME` whose `harness/img2_core` is absent and that disables bytecode writes; the base pipeline's gate sweep reads the packaged registry and runs each plugin's gate runner with the home that registered it. `{plugin_dir}` is still substituted by the registry, so every rig step names the packaged tools by absolute path.

The other domains stay external at this decision. CS2 weapon skins, image-to-GLB and the private environment plugin still install through the harness, and a run naming one without it still fails loudly. (A later note packages the image-to-GLB provider and the GLB-mediated route; the provider is removed because its hosted service cannot be used, so image-to-GLB stays external.) The bundled plugin's `domain.json` remains the sole authority for the rig-step order; the base pipeline names no domain and gains no character-specific rule. The router and install text now say the character plugin is packaged and needs no `img2 add`.

The snapshots introduced here are pinned and re-synced by hand (the later image-to-GLB note adds the integration snapshot; its plugin snapshot is removed and the GLB-mediated integration stays): the base at `0c0c49bc168e648dbaf9c8c080474de0b3a941b6`, the plugin at `377ddf870e64d976eafaa94920f7b94db6628a0c` (runtime identical to `v0.2.0`), and `img2_core` at `76c6fd99912e4964c6df55dcfa25305eeb3db020` (`v0.5.0`). The package README records the copy exclusions, the adaptation list — including the tool guards, registry merge, gate-sweep change and doc edits — and the suite commands and collected floors for both packaged suites.

## Alternatives considered

- **Keep the plugin external.** This preserves the previous boundary exactly, but it is what the request explicitly asked to remove: a person who loads the bundled skill still cannot animate a character without a machine-level install.
- **Absorb the domain as an in-repo `forge/_shared/domains/animated_character.py` module.** This would make the profile visible with the smallest loader change, but it would duplicate the plugin's canonical declaration or turn `domain.json` into a file read by a wrapper that the plugin's own order pin does not cover, and it would leave `gates.json` and the terminal sweep outside the bundled path.
- **Absorb the rest of the plugin layer too.** The previous note rejected this on ownership and access grounds — the private environment plugin cannot be included, and each extra domain doubles the manual-sync surface — and this request names only the character plugin.
- **Rewrite the plugin's tools in TypeScript.** That would discard a measured, fixture-backed rig suite and make every upstream fix a port instead of a copy, which the request did not ask for.

## Consequences

A loaded `dsh-img2threejs` now reconstructs, rigs and gates an animated character with no clone, harness install or host link, and the first run against a fixture proves all twelve checks (G1-G12) evaluate. The package grows by about 1.3 MB, mostly the plugin's tests and reference material, and its maintenance becomes two recorded snapshots plus the three vendored core modules; a newer plugin release needs the plugin copy, the adaptation replay and both suites. An installed `plugin-character` becomes inert — documented, and proved by a test — which is the price of deterministic packaged behavior. The core API pin has to move with the plugin's `requires.coreApi`; the bundled gate sweep reports that mismatch today through the gate runner's own refusal rather than silently skipping a gate.
