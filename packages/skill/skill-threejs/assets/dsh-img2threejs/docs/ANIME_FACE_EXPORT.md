# Anime rendering, face layers and terminal exports

Three opt-in capabilities extend the character track without changing the default procedural factory: `animeRender` (code-generated cel shading), `faceLayers` (editable expression, teeth and eye layers), and `forge/stage3_build/export_formats.py` (terminal GLB / OBJ / CSV / PNG artifacts). None of them downloads assets or replaces the TypeScript factory with a generated mesh.

## Anime rendering (`animeRender`)

`forge/stage2_spec/anime_render.py` validates and resolves an editable cel profile; `new_sculpt_spec.py --anime-render [PROFILE.json]` compiles it into the spec. Omitting the path uses the canonical profile: `renderMode: "cel"`, `bands: 3`, `shadowTint: "#7a6a95"`, `rimColor: "#fff4e0"`, `rimStrength: 0.35`, `outlineWidth: 0.004`, `outlineColor: "#241c2e"`, `eyeHighlight: true`, `glossyLayers: ["eyes"]` and a normalized `keyLightDirection`. Bands are integers from 2 to 6, outline width is bounded to 0.02 m, and all colors are `#rrggbb`. Unknown fields and out-of-range values fail loud.

The factory emits `createAnimeGradientTexture(bands, shadowTint)` (an in-code `THREE.DataTexture` with `NearestFilter` and `NoColorSpace`), `applyAnimeRender(root, meshes, profile, wireframe)` and `root.userData.animeRender` with material/outline/glossy counts. The ramp's dark-band luminance comes from `shadowTint` (Three.js `MeshToonMaterial` samples the ramp's red channel, so full RGB shadow tint appears in the PNG preview but not in the WebGL toon ramp), and `keyLightDirection` positions the key light in `create*LookDevLights`. `applyAnimeRender` skips zero-opacity hidden pivot geometry, replaces each non-glossy, opaque mesh material with `THREE.MeshToonMaterial` carrying the gradient ramp, preserving `baseColor`, `side`, transparency and texture/vertex-color flags, and adds a normal-extruded `BackSide` ink outline child (sharing the morph influences of a skinned mesh). Components whose `faceLayer` is listed in `glossyLayers` (`eyes` or `teeth`) keep their physical material so eyes and catchlights stay glossy when `eyeHighlight` is enabled. The rim is a flat emissive tint, not a view-dependent Fresnel shader; the gradient ramp has no external image.

## Expression, teeth and eyes (`faceLayers`)

`forge/stage2_spec/face_layers.py` layers three independently editable representations onto a `--parametric-template` spec, and `new_sculpt_spec.py --face-layers [PROFILE.json]` compiles them inline. Without the path, the canonical profile defines eight expression presets (`neutral`, `happy`, `sad`, `surprised`, `blink`, `winkLeft`, `winkRight`, `pucker`), two exclusive channel groups, upper/lower teeth coupled to `jawOpen`, and mirrored sclera/iris/catchlight pairs coupled to `blink`.

- **Expression** adds five sparse relative facial morph deltas (`blinkLeft`, `blinkRight`, `eyeWide`, `frown`, `mouthPucker`) to the template's four base channels (`jawOpen`, `blink`, `smile`, `browRaise`). Deltas are computed analytically from the template's own landmarks and vertex buffer; presets map channel names to weights in `[0, 1]` and are refused when a preset mixes an exclusive group.
- **Teeth** adds `face-teeth-upper` and `face-teeth-lower` closed ellipsoid components anchored to the `mouth-line` landmark, tagged `faceLayer: "teeth"`, with a `jawOpen` coupling whose travel per weight is derived from head height.
- **Eyes** adds mirrored `face-eye-l/r`, `face-iris-l/r` and `face-catchlight-l/r` components anchored to `eye-left`/`eye-right`, tagged `faceLayer: "eyes"`, with iris/catchlight ordered in front of the sclera and a `blink` coupling clamping catchlight scale.

`forge/stage4_review/face_layer_gate.py` is a HARD gate over the exact compiled spec: morph coverage and non-zero displacement, preset exclusivity, landmark anchoring, sagittal mirror symmetry, front-to-back eye ordering, layer separation, enabled-flag consistency, coupling targets/bounds and compiler metadata agreement. An absent or malformed layer is a failure, never `unevaluated`. `validate_sculpt_spec.py` re-measures the gate on the spec bytes and `orchestrate_passes.py` requires it on visual passes. The factory emits `root.userData.faceLayers` with channels, presets, couplings and anchors; applying preset weights to `morphTargetInfluences` and coupled component transforms is left to the downstream runtime driver.

## Terminal exports (`export_formats.py`)

`forge/stage3_build/export_formats.py <spec> --out-dir <dir> [--formats glb,obj,csv,png] [--force] [--json]` is a terminal transform of the authoritative spec. It skips hidden pivot geometry, materializes the `parametric-humanoid` mesh and `ellipsoid`/`sphere`/`box` components, and refuses unsupported primitives, rotated transforms, empty format lists and unsafe `targetId` filenames rather than dropping them. Outputs are deterministic and indexed by `export-manifest.json` with byte sizes and SHA-256 digests.

| Format | Content | Stated limit |
| --- | --- | --- |
| GLB | glTF 2.0 container with uncompressed POSITION/NORMAL/TEXCOORD_0/JOINTS_0/WEIGHTS_0, dense morph targets, 17 skin joints with inverse bind matrices in the scene hierarchy, PBR materials and an `expressions` animation clip with one keyframe per expression preset | No external textures embedded; verified by re-parsing through `_shared/glb_container.py` and checking accessor bounds |
| OBJ | `o`/`g`/`usemtl` groups per component and layer, with transformed positions, UVs, normals and triangular faces | No MTL file is emitted |
| CSV | `layer,channel,kind,value,min,max,default,unit,target` table of named controls, face controls, morph channels, expression presets and couplings | Channel table, not mesh vertex data |
| PNG | 256x256 orthographic front-view cel preview rasterized in pure Python with quantized diffuse bands, key-light direction and depth-outline pass | Code-generated preview, not a browser WebGL render; never a visual fidelity gate |

The exporter is pure Python 3.10+ standard library, reusing `make_comparison_sheet.write_png_rgb` and `_shared/glb_container.parse_glb`. It never writes into the read-only skill directory.
