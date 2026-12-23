---
name: threejs-3d-generator
description: "Generate, texture, rig, animate, decimate, convert, and download 3D assets for Three.js games via the Tripo OpenAPI v3. Use for text-to-3D, image-to-3D, game-ready GLB/FBX hero characters, creatures, vehicles, buildings, props, weapons, auto-rigging, animation retargeting, model retexturing, and smart low-poly decimation; not for procedural kits (threejs-aaa-graphics-builder) or real-time VFX (threejs-aaa-vfx-builder). Pair with threejs-image-generator for concepts first."
user-invocable: false
disable-model-invocation: true
---

# Three.js 3D Generator

Production 3D assets for browser games, prepared for Three.js. Provider: Tripo OpenAPI v3 (`https://openapi.tripo3d.ai/v3`).

## Game Studio route

This entry is Game Studio's Web craft route for 3D assets, not a second studio: Game Studio owns project scope, stage, design documents, review, QA verdicts and release, and this entry owns how that part of the Web build is made.

## Skill base directory

The catalog entry reports this skill's base directory. When the body is read as a file reference, its base directory is the directory containing this file. `references/` and `scripts/` resolve under it; prepend the reported base directory to every relative path this file shows, so `<base>/references/...` names the packaged file. A sibling craft body sits beside this entry at `<base>/../<sibling-name>/SKILL.md`: read that file and the heading it names instead of loading the sibling as a skill, and do not call the `skill` tool for it. Run a packaged script by absolute path under the base directory that owns it; the packaged skill tree is read-only, so write project output into the current game workspace. A reference that does not resolve is a missing reference: report the path and stop the workflow, and do not substitute a guessed skill.

## References

| File | Read it when |
| --- | --- |
| `references/api-notes.md` | Tripo v3 endpoint paths, H-series vs P-series model versions, polling, postprocess, decimation, conversion, rigging, animation, downloads |
| `references/threejs-integration.md` | importing outputs into a browser game, GLB/FBX loading, root motion, animation wiring |
| `references/image-generator-workflows.md` | pairing `../threejs-image-generator/SKILL.md` (`threejs-image-generator`) for concepts, textures, UI art, or image-to-3D inputs |

## API key

The script reads `--api-key` or `TRIPO_API_KEY` (optional `TRIPO_BASE_URL` for regional endpoints). Keys never go in skill files, game code, or reports.

```bash
python3 <base>/scripts/threejs_3d_asset.py probe             # TRIPO_API_KEY=SET|MISSING
python3 <base>/scripts/threejs_3d_asset.py probe --validate  # checks GET /v3/account/balance
```

Keys defined only in a shell profile can be absent from the process env. If the plain probe unexpectedly prints MISSING, use `<base>/../threejs-game-director/scripts/probe_asset_credentials.sh`, which sources the profile and probes all three providers at once.

Download URLs expire quickly — download immediately after a task succeeds.

## Reference set first

For characters and complex props, use an approved multi-view turnaround rather than a lone single image: `front`, `profile` (side) and `rear` (back), plus head or hand detail views when they matter, generated with `<base>/../threejs-image-generator/SKILL.md` (`threejs-image-generator`) or supplied by the user. Show the views, get explicit user approval, and record them in `reference-set.json` (`dsh-img2threejs` `forge/stage1_intake/reference_set.py`): user-supplied views are observed; generated or derived views are `inferred` with a confidence value, and missing required views are declared with confidence. Review the generated mesh per branch (body, head, hair, outfit, accessory) against the matching approved view at the same view, camera, pose and scale (`forge/stage4_review/matching_view_review.py`), plus one unexposed-angle check for characters/complex props. For editable character proportions, define named controls with physical units, bounds, defaults and locks (`dsh-img2threejs` `forge/stage2_spec/named_controls.py`), then fit them with bounded ± probes against landmark reprojection and front/side silhouette gaps (`forge/stage4_review/character_control_fit.py`) instead of tuning blind; keep locked controls fixed and record the before/after values and protected-region checks. A single view or incomplete set is only a `plausibility-check`, never measurement evidence.
Record part-level `REWORK` (visible difference), `UNVERIFIED` (missing view, screenshot or independent review) or `PASS` (no visible difference on the current revision) bound to the current render/model SHA-256 with `dsh-img2threejs` `forge/stage4_review/part_revision_review.py`; `PASS` needs maker, an independent critic who inspected the original target before maker notes, and lead in order. A changed render, model or reference-set invalidates earlier verdicts; only a user can accept an unfinished draft as a carried exception, never as a quality PASS.

## Commands

```bash
python3 <base>/scripts/threejs_3d_asset.py --help
```

Text to 3D — `v3.5-20261108` *(default — H3.5 flagship, triangles-only, up to 2M standard / 5M detailed faces)*, `P2-20260801` *(P2.0 native-quad game assets)*, or `v3.1-20260211` *(H3.1, when HD quad topology is needed)*:

```bash
python3 <base>/scripts/threejs_3d_asset.py text \
  --prompt "game-ready sci-fi hover bike, sleek armored panels, strong readable silhouette, layered hard-surface detail, PBR materials, clean topology, centered pivot, front facing, no text" \
  --model v3.5-20261108 --face-limit 40000 --texture-quality detailed --geometry-quality detailed \
  --delight --checkpoint artifacts/hover-bike-job.json \
  --wait --download --out-dir assets/models/hover-bike
```

Image to 3D from a generated concept:

```bash
python3 <base>/scripts/threejs_3d_asset.py image \
  --image assets/concepts/hover-bike-front.png --model v3.5-20261108 --face-limit 40000 \
  --enable-image-autofix --texture-alignment original_image --texture-quality detailed --delight \
  --wait --download --out-dir assets/models/hover-bike
```

Status, download, and postprocess (`texture_model`, `rig-check`, `rig`, `retarget`, `conversion`, `decimate`; note `stylize_model` was removed in v3):

```bash
python3 <base>/scripts/threejs_3d_asset.py status TASK_ID
python3 <base>/scripts/threejs_3d_asset.py download TASK_ID --out-dir assets/models
python3 <base>/scripts/threejs_3d_asset.py postprocess --type conversion \
  --input TASK_ID --format GLB --face-limit 20000 --pivot-to-center-bottom \
  --wait --download --out-dir assets/models/glb
```

Animated character pipeline: generation, prerigcheck, validated rig with bounded retries, retargets, and downloads, routed by body plan. Use checkpoints and stop between stages to inspect before spending on dependent work:

```bash
python3 <base>/scripts/threejs_3d_asset.py character-pipeline \
  --prompt "stylized cyber runner character, T-pose, full body, game-ready outfit, readable silhouette" \
  --animations preset:idle,preset:walk,preset:run,preset:jump \
  --checkpoint artifacts/cyber-runner-job.json --stop-after model \
  --out-dir assets/models/cyber-runner

# After inspecting the downloaded model/preview:
python3 <base>/scripts/threejs_3d_asset.py resume artifacts/cyber-runner-job.json --stop-after rig
# After inspecting the validated rig:
python3 <base>/scripts/threejs_3d_asset.py resume artifacts/cyber-runner-job.json --stop-after animations

python3 <base>/scripts/threejs_3d_asset.py character-pipeline \
  --prompt "stylized wolf, quadrupedal stance, all four legs planted and separated, full body" \
  --rig-type quadruped --animations preset:quadruped:walk \
  --checkpoint artifacts/wolf-job.json --stop-after model --out-dir assets/models/wolf
```

## Resuming and Recovery

`--checkpoint PATH` is optional on `text`, `image`, `postprocess`, and `character-pipeline`. It records accepted task IDs immediately, stage status, and downloaded file fingerprints; no API keys or signed output URLs go in the checkpoint. Use a separate checkpoint per job. Existing checkpoints must be resumed, not overwritten, and concurrent use is locked.

For background single-task generation omit `--wait`, retain the printed task ID/checkpoint, and run `resume CHECKPOINT` later. Single-task resume waits/downloads that task only; it does not add rigging. Character resume reuses completed stages and continues through animations unless `--stop-after model|rig|animations` limits this invocation. Credentials still come from the current environment. The checkpoint records absolute local paths, so keep its referenced files in place.

The helper retries safe status/download reads with bounded backoff, never paid task submissions. Missing credentials, exhausted credits, invalid input, transient errors, and uncertain submissions are reported distinctly. On interruption, resume the existing job rather than starting over. If a POST may have succeeded but no task ID was received, find it in provider history and use `resume CHECKPOINT --task-id RECOVERED_ID`; do not invent an ID or submit a replacement blindly. Without a recoverable ID, report the uncertainty before any potentially duplicate charge.

For coordinated games follow `<base>/../threejs-game-director/references/asset-recovery.md`; continue independent implementation while generation runs. Explicitly procedural or no-external-service requests override generated-asset defaults. Record pending jobs and user corrections in the project note, preserving completed assets instead of repeating generation.

## Provenance, license and measurement reference

Every downloaded file gets a `<file>.provenance.json` sidecar recording its hash, `meshSource: "generative"`, `generativeAssist: true`, role (`measurement-reference` by default, or `delivered-asset` when the generated mesh itself ships), method, provider, model, task ID, source image and license record. Set `--asset-role`, `--asset-license`, `--asset-license-url`, `--asset-license-notes` and `--asset-license-verified` on the generation or download command; confirm the provider's actual terms instead of assuming generated output is unrestricted, and record the license you verified. `threejs_3d_asset.py record <asset>` writes the same sidecar for an already-downloaded or edited asset.

A generated mesh is a **measurement reference by default, not a default deliverable**. For characters and complex props that must be editable, riggable code, hand the generated GLB and its sidecar to `dsh-img2threejs`: `probe_glb.py <glb> --provenance <glb>.provenance.json --out glb-probe.json`, then use it through the GLB route (`new_sculpt_spec.py --glb-probe`, `render_bridge.py init --reference-provenance`). The reference stays an explicit `generativeAssist` input and is never shipped as the procedural output. When the user explicitly asks for the generated mesh itself as the shipped asset, use `--asset-role delivered-asset`, keep its provenance and license sidecar with it, and label it generative (`meshSource: "generative"`); never describe a generated mesh as a procedural `THREE.Group` or a hand-authored model.

## Rigging and animation guardrails

Hard-stop rules preventing the expensive failure modes (full measurements, preset tables, and engine fixes live in `references/api-notes.md` and `references/threejs-integration.md`):

| Rule | Requirement |
| --- | --- |
| Source mesh | One fused mesh in full-body symmetric T-pose/A-pose (arms away, legs separated, complete head-to-feet body, no fused props). Keep `--quad` and `--generate-parts` off; verify `rendered_image` before rigging. |
| Pre-rig check | Run free `rig-check` (`POST /v3/animations/rig-check`) first and use detected `rig_type`. `riggable=false` → regenerate pose, never force-rig. |
| Rig version routing | Humanoids & `others` → `v3.0-20260909` (default; supports `tripo`, `mixamo`, `actorcore`, `unity`, `unreal`, `vrm` specs); creatures → `v2.5-20260210`; legacy `v1.0-20240301` remains available via `--rig-model-version v1.0-20240301` (`character-pipeline` routes automatically). |
| Mandatory rig gate | Run `validate-rig rig-model.glb --rig-type <type>` before spending retarget credits; retry degenerate rigs within budget before regenerating the model. |
| Retarget input & format | Pass the **rig** task ID via `--input` (not generation ID). On `v3.0-20260909` and `v2.5` rigs: GLB works, up to 5 presets per task (map `NlaTrack*` by index). If overriding to legacy `v1.0-20240301`: one preset per task, `--model default`, `--out-format fbx` (v1.0 GLB bakes corrupt twist bones). |
| Root motion | **Avoid `--animate-in-place`** (historically corrupted v1.0/v2.5 bakes). Keep root motion baked and strip horizontal `Root.position` X/Z at import (`references/threejs-integration.md`). |
| External skeleton specs | Only `--spec tripo` works with Tripo preset retargeting. Choose `mixamo`, `unity`, `unreal`, `actorcore`, or `vrm` (`v3.0-20260909`) for external clip libraries (apply Blender Z-up Hips bind compensation from `references/threejs-integration.md` when retargeting Mixamo FBX onto Blender GLBs). |
| Post-download QA | Run `validate-animation <clip>` and verify `gltf.animations` track counts before wiring `AnimationMixer`. Creatures have 1 locomotion preset each (use `preset:slash`/`preset:shoot` for biped attacks; rig a dragon twice for ground + `avian` wing chains). |

## Quality

Improve the user's prompt with material, silhouette, camera readability, scale, and game-use constraints. Request GLB/PBR with face limits and texture quality matched to the performance budget — H3.5 (`v3.5-20261108`) defaults to high-density triangle meshes (up to 2M standard / 5M detailed) and rejects `--quad` / `--smart-low-poly`, so set `--face-limit` (20k+ on H3.5) and/or run `postprocess --type decimate` for runtime assets, or switch to `P2-20260801` for native low-poly quads. Use generated 3D as hero content and build the surrounding prop kit procedurally.

Inspect unpaused in-game motion after integration: clip transitions, deformation, root motion, foot sliding, and attack/contact timing. Use the QA motion pass for animated work; a successful download or skeleton check is not proof of good animation. For characters and complex props, compare the delivered mesh per branch against the approved matching views before release; a single-view render is a plausibility check, not measurement evidence.

Report task IDs, checkpoint/output paths, provenance sidecars, model version, texture and geometry settings, animations, conversion settings, Three.js import notes, renderer diagnostics before and after import, active-play screenshots, observed motion, and anything that failed. Put detailed evidence in the project artifact for the lead's consolidated report.
