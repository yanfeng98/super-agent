---
name: game-studio-verify
description: "Run a playable game build, exercise inputs, and collect reproducible evidence of player-visible behavior."
user-invocable: true
---

Open `game_studio_artifacts` with `view: qa` to resolve the required story evidence and review policy. Read `view: engine` for the Executor OS, configured run and smoke commands, and the supported input methods. Exercise the input methods required by the story. Launch the approved workspace build. Record the build and tool versions, exact launch command, input sequence, expected outcomes, and any random seed. Capture player-visible screenshots and browser or engine errors. Repeat the same sequence after changes.

Use the templates view's `test-evidence` for story verification and `test-plan` for QA planning.

For a Three.js combat check, record first render, attack initiation, visible motion, one intended hit event, recovery, and whether a second attack works. Save artifacts under the workspace's `production/qa/evidence/` when approved. Mark each assertion passed, failed, or unverified and distinguish automated observations from human playtesting.

For a Unity workspace that has adopted the Studio combat example, run its `node verify.mjs` check from the Unity project directory. Confirm that the run reports the real editor version, two bound bones, two completed attacks and two hits. Check the Game view separately for keyboard input, target feedback and visual motion.

For an Unreal workspace that has adopted the Studio combat example, use its `node verify.mjs` to build the Editor target and verify the procedural skin, contact and recovery. Record the commandlet result and separately play the sample with Space in the editor viewport.

## Game data in Git

The `check-assets.mjs` resource beside this skill checks JSON from Git objects. When game check setup is within the approved scope, copy it to the game repository as `scripts/game-studio/check-assets.mjs`. Run `node scripts/game-studio/check-assets.mjs --staged` before a commit to check exactly the staged data assets. Add `game-assets: node scripts/game-studio/check-assets.mjs --head` to Superagent's approved Execution checks to validate the committed tree on each Ticket and gate merge. Keep existing project checks in place. The check scopes to its current game directory inside the Git checkout. Use `--workflow minimal|standard|full` to match the approved design depth, and `--code-root <relative-directory>` when engine markers do not identify the source directory. Reports on missing headings, hardcoded tuning values and ownerless TODOs are advisory. A repo with its own pre-commit hook can add the staged command there after approval. Repair malformed JSON on the Ticket branch and obtain a new review for the corrected commit.
