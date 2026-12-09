---
name: game-studio-engine
description: "Select or adopt a Web, Godot, Unity, or Unreal game project in the current DSH workspace."
user-invocable: true
---

Use `game_studio_artifacts` with `view: engine` to inspect configured roots, commands and the default review presets. For remote work pass the Executor OS explicitly. Resolve an invalid root before conducting any source check. Inspect the workspace to detect the engine and exact version. Use package metadata and installed engine commands as evidence. For Web check package.json, Godot check project.godot, Unity check ProjectSettings/ProjectVersion.txt, and Unreal check the .uproject and its engine association. Ask the user when markers conflict or when creating a new project.

After approval, record engine and launch information in workspace project.yaml. Preserve unrelated YAML keys and existing setup. Check for the matching build tools. Report missing dependencies with the observed command failure. Do not mark an engine available until it has actually run.

For a new Web game, generate the approved Canvas, Phaser, PixiJS or Three.js scaffold into a fresh directory within the selected workspace. The variants share TypeScript game rules and the deterministic input hook.

```sh
node "/path/to/skill-game-studio/assets/game-studio-engine/web-starter/create-web-starter.mjs" --renderer three --title "Forest & Field" --output forest-field
```

In the new game directory, run `npm ci`, `npm run build` and `npm test`. Use the generated README for Chromium setup and the Superagent check of the reviewed commit. The starter smoke verifies boot and seeded movement. Use the separate combat fixture when a story requires a skinned character and attack timing.

For Godot, the packaged examples/godot-combat project demonstrates an original weighted mesh on Skeleton3D and an AnimationPlayer attack. Copy the example into an approved writable game workspace before running it. On a compatible installed Godot editor, `godot --headless --path <copied-workspace> -- --verify-studio` verifies a pose change, one hit per input and recovery. For a named Superagent check, use its `node verify.mjs --head` from the game root and set `GODOT_BIN` when needed. Compare the engine version, commit ID and success marker against the run you actually observed.

For Unity, copy the packaged `examples/unity-combat` project into an approved writable workspace. It targets Unity 6.3 LTS and includes a two-bone skinned arm, an attack preview, and a batch check. Run `node verify.mjs` from the Unity project directory with a compatible licensed editor on PATH or set `UNITY_EDITOR`. Use the emitted editor version and marker as batch evidence and run the Game view preview for player-visible evidence. Follow the example README to use the check in Superagent.

For Unreal, copy `examples/unreal-combat` into an approved writable game workspace. It targets Unreal 5.8 and includes a two-joint CPU-skinned arm. Set `UNREAL_ENGINE_ROOT` on the Executor and run `node verify.mjs` from the project directory to compile the exact worktree and run its commandlet. Record the emitted editor version, review the preview separately, and follow the example README to gate a Superagent Ticket on the batch result.

## Check engine settings against the game

Use `game_studio_artifacts` with `view: coherence` to compare `project.yaml` with engine files. Pass the Executor OS to select its configured commands. If an approved engine probe ran, pass its observed output as `installed_version`. A result marked NOT CHECKED needs evidence before it can support review.

The checker compares version series from Godot project features, the Unity ProjectVersion file, a numeric Unreal EngineAssociation or a Web bundler's npm lock. It also checks Godot's explicit renderer and physics settings, named export preset and literal script runner. For Web, it checks literal `npm run` and `npm test` script names.

Add only the approved, reproducible requirements to a named Superagent Execution check.

```text
engine-coherence: node "/path/to/skill-game-studio/assets/game-studio-engine/check-coherence.mjs" --head --require-match version.project --require-match godot.rendering
```

Use `--require-match` once for each selected comparison. A contradiction or missing evidence for a selected comparison blocks the check. Without required comparisons the command reports observations for review. Keep the engine's real build and smoke checks in the handoff.
