# Three.js Image Generator Pairing

Read `<base>/../threejs-image-generator/SKILL.md` (`threejs-image-generator`) when a strong 2D input improves `threejs-3d-generator` output or when the final asset is 2D rather than 3D. The current image provider is Google's Gemini image API.

## 2D To 3D Reference Images

Generate clean reference images before image-to-3D for:

- Characters: an approved turnaround of `front`, `profile` (side) and `rear` (back) plus `head-front` and `head-side` controls (and hand details when needed), all at the same T-pose/A-pose, plain background, framing and scale. A lone single view is a plausibility-check input, not measurement evidence.
- Creatures: approved front/side/rear silhouettes, clear limb count, readable anatomy.
- Vehicles: front/side/rear or three-quarter concepts, clear wheels/thrusters/wings, material zones.
- Buildings: front/side/rear elevation, roof silhouette, doors/windows, scale cues.
- Weapons/tools: side view, readable handle/blade/barrel proportions, material callouts.
- Props/pickups: centered object, plain background, strong silhouette, no text baked in unless wanted.
- Terrain/world modules: tileable rocks, cliffs, rails, gates, arena pieces, modular set dressing.

For characters and complex props, first generate the multi-view turnaround set with `threejs-image-generator` (its "Turnaround reference sheets for 3D" section), record generated views as `inferred` with confidence, show them to the user and wait for explicit approval before handing any view to `threejs-3d-generator` or `dsh-img2threejs` `reference_set.py`. For the actual prompt wording (image-to-3D reference, riggable character/creature, turnaround sheet, texture/material, logo/icon/UI, sky/background), use the templates in `threejs-image-generator`'s SKILL.md under "Prompt patterns" — that skill is the canonical source. The notes here cover only how those references pair into the 3D pipeline.

## 2D-Only Assets

Textures, trim sheets, decals, logos, icons, menu art, and backdrop cards go straight to `threejs-image-generator` (its `SKILL.md` lists the cases). Use 3D generation only for objects that need real geometry.

## 3D Generator Handoff

After generating a 2D reference (use `--aspect-ratio 1:1` for props/vehicles or `3:4` for full-body T-pose characters, and repeatable `--input-image` on `gemini-nano-banana-3` / `gemini-3-pro-image` / `gemini-3.1-flash-image` to keep faction palettes consistent):

1. Save the approved images in the working project, usually `assets/concepts/<name>/turnaround/`; user-supplied views are observed, generated views are `inferred` with confidence and require explicit user approval before use.
2. Use the `threejs-3d-generator` `image` command with `--image <path>` (uploads via Tripo v3 `POST /v3/files` automatically); for an approved turnaround use the front view as the image input and keep the other approved views for review.
3. Use `--enable-image-autofix` for rough images.
4. Use `--texture-alignment original_image` when visual match matters.
5. Use `--texture-alignment geometry` when structural accuracy matters.
6. Download generated 3D outputs immediately after success. Keep each output's `.provenance.json` sidecar; its `--asset-role` defaults to `measurement-reference` when the GLB is only a reconstruction reference, and set `delivered-asset` when the generated mesh itself ships. License metadata (`--asset-license` and related flags) is optional.
7. For characters and complex props, review each branch (body, head, hair, outfit, accessory) against its matching approved view at the same view/camera/pose/scale, plus one unexposed-angle render; record single-view or incomplete evidence as `plausibility-check`, never measurement evidence.

## Avoid

- Crowded scene images for single-object 3D generation.
- Cropped limbs, hidden backs, extreme perspective, motion blur, or heavy depth of field.
- Tiny UI/logo text in 3D model textures unless text fidelity is noncritical.
