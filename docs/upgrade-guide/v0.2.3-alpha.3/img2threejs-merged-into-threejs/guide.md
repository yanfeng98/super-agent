---
kind: upgrade-guide
description: "The @deepseek-ai/dsh-skill-img2threejs package is removed; its dsh-img2threejs entry now ships in @deepseek-ai/dsh-skill-threejs."
---

# `@deepseek-ai/dsh-skill-img2threejs` becomes the `dsh-img2threejs` entry of `@deepseek-ai/dsh-skill-threejs`

English | [中文](guide.zh.md)

## Change

In 0.2.3-alpha.3, the image-to-3D reconstruction skill shipped as `@deepseek-ai/dsh-skill-img2threejs`, mounted as row `skill-img2threejs`, and read its assets from that package's `assets/` directory. The package is removed: the same skill directory now ships inside [`@deepseek-ai/dsh-skill-threejs`](../../../../packages/skill/skill-threejs/README.md) at `assets/dsh-img2threejs/`, and the Web bundle mounts row `skill-threejs` of that package. The catalog entry `dsh-img2threejs`, its description, its `img2threejs/img2threejs` attribution and its packaged pipeline, plugin home, GLB route and suite are unchanged.

Affected: `cordis.yml`, profile patches, overlays, agent presets, and `package.json` files or imports that name `@deepseek-ai/dsh-skill-img2threejs` or patch the row `skill-img2threejs`, none of which resolve after the upgrade.

## Migration

1. Replace the package name in every `cordis.yml`, `cordis.patch.yml`, overlay, and `package.json`, including `$DSH_HOME/profiles/<profile>/cordis.patch.yml`:

   ```yaml
   - id: skill-threejs
     name: '@deepseek-ai/dsh-skill-threejs'
   ```

2. Change a patch row that targeted `id: skill-img2threejs` to `id: skill-threejs`. That row now publishes the `dsh-threejs` router, the packaged scenes and `dsh-img2threejs` together, so `disabled: true` withdraws the whole three.js capability, not only reconstruction.
3. Point a configured `assetRoot` at the new package's `assets/` directory, the one holding `dsh-threejs` and `dsh-img2threejs`.
4. Confirm with `dsh --profile <profile> --dump-config` that a `skill-threejs` row appears and no row names `@deepseek-ai/dsh-skill-img2threejs`, then load `/dsh-img2threejs` in a new Session and check that its body names a base directory inside `packages/skill/skill-threejs/assets/`.
