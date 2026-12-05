# Agent Note: Bundle image-to-GLB and the GLB character pipeline with the img2threejs skill

Status: implemented

English | [中文](2026-12-05-bundle-image-to-glb-and-the-glb-character-pipeline-with-the-img2threejs-skill.zh.md)

This note narrows the external-domain boundary again for the image-to-GLB provider and the GLB-mediated route, extending [Bundle the character plugin with the img2threejs skill](2026-12-05-bundle-the-character-plugin-with-the-img2threejs-skill.md). The pinned-snapshot and manual-sync decisions from [Bundle the img2threejs base pipeline as a pinned skill snapshot](2026-12-04-bundle-the-img2threejs-base-pipeline-as-a-pinned-skill-snapshot-not-its-domain-p.md) remain current. The image-to-GLB half is reversed because its hosted service cannot be used ([Remove the hosted image-to-GLB plugin from the img2threejs skill](2026-12-05-remove-the-hosted-image-to-glb-plugin-from-the-img2threejs-skill.md)); the GLB-reference integration decision here remains current.

## Problem

The bundled skill reconstructed, rigged and animated a character from images, but stopped short of the GLB-mediated route the upstream project documents. Two pieces were missing. The `img2glb` provider — an `image → glb` capability installed through the `img2` harness — was left external, so a person holding a reference image but no GLB could not produce one with the packaged skill. The `integrations/glb_character_pipeline/` integration was excluded from the base snapshot on the previous note's packaging rule, so the three upstream prompts (build → polish → animation) cited paths the skill did not carry even though the router already described the six-pass, render-profile-v2 track. A run that reached that track had to clone the upstream repository.

The integration is not standard-library code: it needs `numpy` and `Pillow` for the SDF splat and bake, plus `playwright`/`esbuild` for the Node-side capture and round-trip checks. The forge core and the other packaged plugins are deliberately stdlib-only, and the skill directory is read-only resource material. A packaged copy therefore has to answer two questions the previous snapshots never faced: where the third-party packages come from, and what happens when they are absent. Upstream's own orchestrator answers the second badly — its Stage 2 skipped when numpy was missing and the run exited 0 after re-encoding an empty directory, which is the precise silent failure the request calls out.

## Decision

Bundle both pieces as pinned snapshots and keep the third-party packages user-side.

`plugin-img2glb` at upstream `6f7b62a26ca7025a373f1579876ce8e8fff5bb00` (tag `v0.1.1`) ships under `plugin-home/plugins/img2glb/`, registered in the packaged home beside `character`. It declares a capability, not a domain, so it adds no `--profile` choice and the domain registry ignores it. Its tools resolve the packaged `img2_core` through the same `_img2_local.py` convention the character plugin uses; the packaged core gains `state.py`, which the tools import for workspace state. The live TRELLIS call still needs network access and `gradio_client`/`huggingface_hub`; the packaged skill says so and the tool exits 2 with the install names. The offline `--probe` path is pure standard library and is what the package tests exercise.

`integrations/glb_character_pipeline/` at upstream `0c0c49bc168e648dbaf9c8c080474de0b3a941b6` ships from the same base commit that was already pinned, so both snapshots come from one upstream commit. `numpy` and `Pillow` are **not bundled**: `requirements.txt` names them, `setup_env.sh` creates a workspace-local virtual environment and installs them, and `python/check_dependencies.py` reports the imported versions. The orchestrator runs that check before Stage 2 and before the gated UV bake, and each script that imports numpy/Pillow calls `python/dependency_support.require_modules` first, so a missing package exits 2 with the setup command instead of skipping a stage. `setup_env.sh` refuses a venv path inside the skill tree. The Node scripts are copied by the reader into a writable directory (`IMG2THREEJS_GLB_NODE_DIR`) because `node_modules` cannot be installed into read-only assets.

The route itself stays instruction text plus scripts. `probe_glb`, the shared `render-profile.v2` validation and the six-pass `compare_region_passes` comparison were already packaged and tested; this change adds an end-to-end package test that runs them together from the packaged tree. The router, the three prompts, `docs/INSTALL.md` and `docs/PLUGINS.md` now name the packaged paths and the user-side dependency rule.

## Alternatives considered

- **Keep image-to-GLB external.** That preserves the previous note's boundary, but the request explicitly asks for an image → GLB asset from the packaged skill, and the router already told a reader to consult the harness for that edge.
- **Bundle numpy and Pillow.** Wheels are platform- and Python-version-specific, and the package is a Node workspace; vendoring them would make the skill platform-locked, grow it by tens of megabytes, and still need a resolver for the user's interpreter. Stating the user-side install and failing loud is the honest option.
- **Keep upstream's silent Stage 2 skip and document it.** Documentation does not stop a run that already exits 0 with no geometry. The request names this as the behavior not to ship.
- **Vendor the integration into `forge/`.** That would make every reconstruction install numpy/Pillow to run a route that only applies when a GLB reference exists, and it moves an opt-in companion-showcase tool into the stdlib core's dependency contract.
- **Run `uv sync --project <skill>/integrations/...` as upstream does.** It writes `.venv` inside the read-only skill directory, so it cannot be the packaged instruction; `requirements.txt` plus a workspace venv works with or without `uv`.

## Consequences

A loaded `dsh-img2threejs` now produces a GLB from an image and runs the GLB-reference build → polish → animation route from the packaged tree, with the six-pass comparison and render-profile-v2 validation reachable end to end. The integration's Python and Node dependencies remain a user-side install, and every missing package is a named exit-2 refusal rather than a skipped stage. The package grows by about 290 KB for the integration and 70 KB for the plugin. Maintenance becomes four recorded snapshots (base + integration, character plugin, image-to-GLB plugin, `img2_core`) with the adaptation list and resync procedure in the package README; a newer integration commit must replay the dependency guard and the `uv sync` path rewrite.
