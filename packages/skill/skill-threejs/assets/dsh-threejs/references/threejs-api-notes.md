# three.js API notes for the pinned version

This capability is pinned to **three.js 0.184**. These notes record what the router
relies on and how to check a claim that disagrees. They are not a copy of the
upstream documentation: when a note and the installed package disagree, the
installed package wins, and the note is a defect to fix.

## Where the truth lives

The repository ships no three.js dependency. The version the workspace copy
installs is the one that decides behaviour, so read it before trusting memory or
older examples:

```sh
node -p "require('three/package.json').version"    # inside the workspace copy
```

A scene's manifest row names the exact version it expects. Install that version,
not "latest": the showcase is verified against it.

## What this capability relies on

- **ES modules only.** Import from `three` and from the add-on subpaths
  (`three/addons/...`). A `require`-style import fails under the ESM builds the
  scenes use.
- **Colour handling is on by default.** A run that sets colour-space options
  manually on textures and the renderer overrides scene-authored values and
  changes the look. Change them only when the scene itself does.
- **The WebGPU path is a separate renderer.** A scene that renders through WebGPU
  fails without a Chromium browser that implements it; there is no automatic
  fallback to a WebGL renderer, so an unsupported browser is a stated refusal.
- **Disposal is manual.** Geometries, materials, textures and render targets own
  GPU memory that a scene must release; a long-running showcase that swaps worlds
  leaks memory until it does.

## Re-verified on upgrade

Re-check these when the pin moves, because they are the ones most likely to change
between minor releases:

1. The renderer construction and its async initialisation, wherever the scene
   uses the WebGPU path.
2. Colour-space and tone-mapping defaults.
3. Any import path under `three/addons/`, which has moved between releases.
4. Deprecation warnings printed at boot: treat each as a migration, not noise.
