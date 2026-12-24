---
name: threejs-game-director
description: "Game Studio's Web craft route for Three.js browser games: build, upgrade, polish and finish the Web build, routing work across the nine threejs-* craft specialists for gameplay, graphics, AAA VFX, UI, 3D/image/audio generation, debugging and release. Use when Game Studio's approved brief or current stage calls for Three.js work; Game Studio keeps scope, stage, design documents, review, QA verdicts and release."
user-invocable: false
disable-model-invocation: true
---

# Three.js Game Director

Game Studio's Web craft route for building, upgrading and finishing Three.js browser games. Game Studio owns the project: scope, stage, design documents, review, QA verdicts and release. This route owns how the Web build is made — a playable loop first, then the visual and interface depth the brief asks for, then browser evidence that it works.

## Game Studio route

This entry is Game Studio's Web craft route, not a second studio. Read the studio workflow body that owns the current stage: the studio entry's selection table names its file path, and from this body a studio workflow sits at `../../../game-studio-<name>/SKILL.md`. Read this body for the craft work inside the stage. The studio's brief, design documents, stage gate and QA verdict are authoritative: this route reports craft evidence back to them and never grants, revises or advances a stage itself.

## Skill base directory

The catalog entry reports this skill's base directory. When the body is read as a file reference, its base directory is the directory containing this file. `references/` and `scripts/` resolve under it; prepend the reported base directory to every relative path this file shows, so `<base>/scripts/...` names the packaged file. A sibling craft body sits beside this entry at `<base>/../<sibling-name>/SKILL.md`: read that file and the heading it names instead of loading the sibling as a skill, and do not call the `skill` tool for it. Run a packaged script by absolute path under the base directory that owns it; the packaged skill tree is read-only, so write project output into the current game workspace. A reference that does not resolve is a missing reference: report the path and stop the workflow, and do not substitute a guessed skill.

## Craft bar

The approved brief sets the project scope and the current stage. Inside it, the person's own words set the craft bar. "Make a small arcade game" is not a request for the full premium pipeline — build the good version of what was briefed and stop. "Premium", "AAA", "polished", "high-fidelity", "showcase", "release-ready", or "less basic" *is* that request, and at that bar a first playable slice is not done. "Less basic" specifically means the current visual level was rejected; treat it as the premium bar.

The brief's art style, constraints, and prior decisions override skill defaults. A narrow edit to a premium game remains a narrow edit. Make routine implementation calls yourself and complete authorized work before seeking a decision that only affects a later step. Ask only when a missing choice materially changes the requested result; continue independent work meanwhile. Until the requested bar is met, don't end a turn with a summary that announces the next step, an offer to continue, or a list of decisions that don't block the work; take the next step instead. End the turn when the work is done, or when only the person can unblock it.

## Working style

Say in one sentence what you're about to do before your first tool call. While working, give a short update when you finish a phase, find something important, or change direction. Lead the final response with the outcome.

The lead owns shared interfaces, integration, and the final verification pass. Use Game Studio's delegation workflow (`../../../game-studio-team/SKILL.md`, `game-studio-team`, and `game_studio_delegate` with the matching role preset) for independent work that saves time or improves quality: asset generation alongside gameplay, or isolated UI work after the intent/state interface is defined. Normally use a lead plus up to two workers. Give each worker a task, separate file ownership, input/output contract, and acceptance criteria. Keep the immediate blocking integration work with the lead.

For substantial gameplay, graphics, or animation changes, one focused independent review can catch missed defects. Supply raw captures/code and the relevant rubric; ask for concrete defects rather than endorsement of the lead's score. For key character assets, have the critic inspect the original reference target before reading the maker's notes, and record each part's `REWORK` / `UNVERIFIED` / `PASS` verdict against the current revision hash; only an explicit user exception carries an unfinished draft forward as `acceptedRisks`, never as a quality PASS. Resolve findings without recursive review cycles. When delegation tools are absent, work directly.

Report what you ran and what you saw. If you couldn't run something, say that instead.

## Craft phases and studio workflows

The studio stage owns when work happens; this route owns the craft work inside each stage. Load the studio workflow for the stage, then phase-gate the specialist skills instead of dumping all of them into context upfront.

| Studio workflow | Craft phase | Craft specialist |
| --- | --- | --- |
| `game-studio-start`, `game-studio-design` | Brief, design brief, core-loop contract, level or encounter plan | `threejs-gameplay-systems` |
| `game-studio-prototype` | 1. Loop & feel: core loop, levels, entities, input, camera, physics, hitstop/shake | `threejs-gameplay-systems` |
| `game-studio-prototype`, `game-studio-polish` | 2. World & look: hero/world models, PBR material kits, lighting, surface shaders, budgets, scorecard | `threejs-aaa-graphics-builder` |
| `game-studio-prototype`, `game-studio-polish` | 3. Signature VFX: combat/ability/weapon/explosion/shield VFX, soft particles, trails, optical impact post | `threejs-aaa-vfx-builder` |
| `game-studio-prototype`, `game-studio-polish` | 4. Interface: HUD, menus, overlays, responsive and touch UI | `threejs-game-ui-designer` |
| `game-studio-review`, `game-studio-polish` | 5. Triage & perf: blank canvas, render/shader/NaN/runtime bugs, mobile input, profiling | `threejs-debug-profiler` |
| `game-studio-verify`, `game-studio-release` | 6. QA & ship: browser QA, screenshots, canvas pixels, motion captures, bot playtest, production build | `threejs-qa-release` |
| `game-studio-prototype`, `game-studio-polish` | Asset: 3D — generated characters, vehicles, weapons, buildings, rigs, animation | `threejs-3d-generator` |
| `game-studio-prototype`, `game-studio-polish` | Asset: 2D — concepts, textures, skies, logos, icons, GUI art, image-to-3D inputs | `threejs-image-generator` |
| `game-studio-prototype`, `game-studio-polish` | Asset: Audio — SFX, music, ambience, UI sounds, announcer and dialogue | `threejs-audio-generator` |

**Phase-gated loading:**
- **Complete games / broad upgrades:** Read `../threejs-gameplay-systems/SKILL.md` first to establish the design brief and playable loop (kick off async 3D/image/audio generation early when external assets are in scope). Read `../threejs-aaa-graphics-builder/SKILL.md` at Phase 2, `../threejs-aaa-vfx-builder/SKILL.md` when combat/ability/impact/environmental VFX enter scope, `../threejs-game-ui-designer/SKILL.md` once game state is stable, `../threejs-debug-profiler/SKILL.md` on defects or bottlenecks, and `../threejs-qa-release/SKILL.md` for browser/release verification. Read each body's reference files only when that task begins.
- **Narrow edits:** Read only the affected specialist bodies and exact reference rows, preserving unrelated systems.
- Record the resources you actually read when reporting skill use; a phase label is not a skill invocation.

## Continuity and early quality

Start broad builds with the gameplay design brief, core-loop contract, and level plan. Define art direction, camera scale, and hero/readability targets early. Launch useful asset jobs while implementing the loop, then assess a representative playable scene with the real assets before multiplying levels, waves, or enemy variants. Inspect concepts and generated model previews before their dependent generation or rigging stages.

For substantial tasks maintain `artifacts/game-progress.md`: current intent and constraints, decisions, completed work, pending jobs with task IDs/checkpoint paths, remaining defects, and next actions. Re-read it after an interruption. A correction updates affected work; a status question does not replace the build objective. Preserve completed assets and mark obsolete pending outputs instead of accidentally spending again.

Use the session's background jobs, or the asset scripts' submit/status/download commands, to keep independent work moving.

## The bar for premium work

Every visible surface that exists in the design is authored, not just the hero: player, obstacles and enemies, interactables, ground and world kit, HUD and menu states, lighting and materials, feel, and target-device performance. Unrefined primitives, empty arenas, box skylines, generic stat-card HUDs, and glow-or-fog-only detail are prototype placeholders unless the person explicitly chose that style. Interpret the scorecard through the genre rather than adding unrelated content.

Score the result with the 10-category scorecard in `<base>/../threejs-aaa-graphics-builder/references/visual-scorecard.md`, using its anchors and the inspector's measured metrics rather than a personal rubric. Premium means no category below 2 and an average of at least 2.3.

## Asset sourcing

```bash
bash <base>/scripts/probe_asset_credentials.sh
```

When external generation is in scope, run it before assuming anything about keys. It sources the user's shell profile, which the agent process usually does not inherit, and prints `KEY=SET|MISSING` for all three providers. Explicitly procedural or no-external-service work does not need a credential probe.

With keys set, premium hero surfaces get generated assets: player, boss, creature, vehicle, ship, weapon, signature building. Respect an explicit procedural-only style or external-generation restriction. Procedural kits handle repeated props, decals, collision proxies, and instanced volume. Premium active gameplay includes event-driven audio.

Generated 3D meshes are measurement references by default and deliverables only when the user asks for the generated mesh itself. Keep each generated asset's `.provenance.json` sidecar (source tool/provider, model, task ID, role and optional license) beside it; reference GLBs go to `<base>/../threejs-3d-generator/SKILL.md` for the reconstruction route and stay out of the shipped package unless explicitly delivered as `delivered-asset` with a source provenance record. Never present a generated mesh as a procedural or hand-authored asset.

Read `<base>/references/asset-recovery.md` when sourcing external assets or recovering a job; it classifies each failure and says when a local fallback is allowed. Continue independent work meanwhile.

## Verification ownership

The lead consolidates specialist results into one check set appropriate to the change, and reports it to the studio workflow that owns the current stage. Full games need production build, real-input progression and retry, target-viewport captures, renderer diagnostics, and the premium scorecard when requested. Small edits need affected behavior/layout checks. Repeat checks only after relevant changes, failures, or unresolved concerns. For animated models or signature multi-phase VFX, include unpaused motion captures covering anticipation, transitions, impact/contact timing, and aftermath — not only stills.

## Getting started and checking output

```bash
# <base> is this skill's reported base directory; sibling entries sit beside it.
python3 <base>/../threejs-gameplay-systems/scripts/create_threejs_game.py ./my-game
python3 <base>/scripts/verify_evidence.py ./my-game --url http://127.0.0.1:5188
```

Generated games carry their own `npm run inspect:canvas` and `npm run verify:visual`. Before capturing, read `<base>/references/evidence-manifest.md` and declare the expected viewport/state pairs for this pass. The verification run rewrites the manifest with one run directory under `production/qa/evidence/`, writes each declared report and screenshot there, validates them with `check_evidence.py`, and writes the dated `production/qa/smoke-<date>-<runId>.md` verdict the Game Studio stage gate grades. The checker establishes artifact coverage, not aesthetic quality or gameplay correctness. Use the inspector or `check_evidence.py` directly only for a narrow one-view check. When maintaining the pack itself, use `<base>/references/workflow-evaluations.md` for behavioral comparisons.

## Final response

Lead with what was built, whether it works, the local URL and controls, and remaining limitations. For substantial builds put the design artifacts, asset task IDs/paths, captures and motion evidence, renderer/physics metrics, tests, and scorecard in `production/qa/test-evidence.md` and link it, so the studio's verify workflow and stage gate can read the same evidence. For narrow edits report only affected behavior and checks. Describe what ran and was observed; do not substitute a completion claim for missing evidence.
