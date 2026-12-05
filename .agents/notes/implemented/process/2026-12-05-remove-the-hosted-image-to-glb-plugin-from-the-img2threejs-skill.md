# Agent Note: Remove the hosted image-to-GLB plugin from the img2threejs skill

Status: implemented

English | [中文](2026-12-05-remove-the-hosted-image-to-glb-plugin-from-the-img2threejs-skill.zh.md)

This note reverses the image-to-GLB half of [Bundle image-to-GLB and the GLB character pipeline with the img2threejs skill](2026-12-05-bundle-image-to-glb-and-the-glb-character-pipeline-with-the-img2threejs-skill.md); that note's GLB-reference integration decision stays current, as do the pinned-snapshot and manual-sync decisions in [Bundle the img2threejs base pipeline as a pinned skill snapshot](2026-12-04-bundle-the-img2threejs-base-pipeline-as-a-pinned-skill-snapshot-not-its-domain-p.md).

## Problem

The bundled `img2glb` plugin has one live path: it sends the reference image to a hosted TRELLIS Space. That hosted service cannot be used from this deployment, so the packaged home advertised an image → GLB capability that a run could never exercise. The offline `--probe` checked an image and planned output, but produced no mesh, and the router, install notes and plugin page still told a reader to reach for the plugin and install its user-side `gradio_client` / `huggingface_hub` packages. A capability that fails at its only useful step is worse than an absent one: it spends a run on a network dependency this project cannot satisfy.

The person requesting the change chose the local route: a GLB is produced with a local tool, or made by hand, and handed to the existing GLB-reference pipeline.

## Decision

Remove the `plugin-img2glb` snapshot from `plugin-home/plugins/img2glb/` and its row from `plugin-home/plugins.json`. Remove the router's image-to-GLB section and the install/plugin text that named the plugin, its hosted service and its `gradio_client` / `huggingface_hub` dependency, and remove `forge/tests/test_packaged_img2glb.py` plus its four collected cases.

The replacement instruction says that a GLB reference comes from a local image-to-3D tool such as Blender, TripoSR or Hunyuan3D, or from the user's own handmade asset. It runs in the user's workspace and is admitted to the existing route by `forge/stage1_intake/probe_glb.py`; the router never asks for a plugin install or a hosted call.

Everything the request protects stays: the `img2_core` subset, the packaged character plugin and its registry row, `integrations/glb_character_pipeline/`, `probe_glb`, `render-profile.v2` validation and the six-pass `compare_region_passes` comparison, along with their tests. The vendored core keeps its upstream `state.py` even though the removed plugin was its only consumer; it is part of the pinned `img2_core` snapshot the character tools resolve, and carrying one upstream module unchanged is preferable to diverging the subset.

The removal is recorded in the package README together with the removed snapshot's upstream commit `6f7b62a26ca7025a373f1579876ce8e8fff5bb00` (tag `v0.1.1`, from `img2threejs/plugin-img2glb`) and the files to copy back. The capability can return when the hosted service is reachable and a compatible client is available, or when an equivalent local generator is worth bundling.

## Alternatives considered

- **Keep the plugin and document that the hosted service is unavailable.** The packaged home would still advertise a provider whose live command cannot succeed, and the dependency notes would still send a reader to install packages for it. Documentation does not turn an unreachable service into a working capability.

- **Point the plugin at a different hosted provider.** The constraint is the hosted service, not one vendor; another deployment-managed endpoint carries the same access, availability and compatibility risk and would still be unavailable here.

- **Bundle a local image-to-3D runtime.** Model weights, GPU/CUDA requirements and per-model licenses make that a separate product decision, far beyond packaging a provider. The local route keeps that choice with the user and their tool.

- **Remove the GLB-reference route as well.** The request keeps it and it works from a user-supplied GLB; only the generator depended on the hosted service. `probe_glb`, the shared render profile and the six-pass comparison remain useful and tested.

- **Keep the plugin files but unregister the row.** The tree would still ship code, tests and dependency notes with no owner or caller, and every re-sync would carry it. Removing the snapshot whole keeps the packaged home equal to what runs.

## Consequences

A loaded `dsh-img2threejs` no longer turns an image into a GLB; the user must bring one from a local tool or by hand. In exchange the packaged home no longer claims a capability it cannot serve, the router and dependency notes match what runs, and the packaged suite loses four tests with its collected floor lowered from 1449 to 1445. Maintenance drops from four recorded snapshots to three: base pipeline plus integration, character plugin, and `img2_core`. Restoring the provider is a deliberate copy from the recorded upstream commit, not a configuration flip.
