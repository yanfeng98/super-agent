# Three.js combat starter

This standalone starter creates an original eight-joint skinned character. The preview exports its rig and eased attack clip as GLB and loads that GLB through Three.js. The elbow sleeve uses normalized weights shared across two bones. The shoulder and forearm move on staggered curves, while the head and off hand counterbalance the strike. Press Space to attack and V to switch the camera.

Copy the entire directory into the approved game workspace. Add the entries from `gitignore.example` to the project's Git ignore rules and retain `npm-shrinkwrap.json` for reproducible installs.

1. Run `npm ci --ignore-scripts` from the game directory.
2. Run `npm start` and open the loopback URL printed by the command.
3. To run the browser check, provision Playwright Chromium with `npx playwright install chromium` and run `npm run smoke`. The verifier starts its own temporary server.
4. For Superagent, review the included spec and handoff under `docs/specs/threejs-combat/`. Import after approval. Once the locked dependencies and Chromium are available in the Executor environment, use `threejs-combat: node verify-threejs.mjs --head` as a named Execution check.

The check confirms the GLB loads with eight bones, the weighted elbow deforms and returns to its original pose, anticipation eases in, and two in-range strikes each register one contact at 0.44 seconds. A third strike against a distant target must miss. With `--head`, the check requires the tracked sample inputs and emits the verified commit ID. Evaluate animation feel separately in the playable preview.

Run `node verify-threejs.mjs --export-glb character.glb` to save the smoke-tested rig and attack as a new file. Compare it with the combat skill’s example rig contract when setting up a named GLB inspection in Superagent.

## Play the imported character

Place the exported, skinned GLB and its rig contract inside the game directory. Start a separate preview on a free loopback port if the generated test rig is already running.

```sh
node verify-threejs.mjs --serve --port 8766 --asset character.glb --contract rig-contract.json
```

Open the printed URL. Space plays the contract’s named attack and V changes the camera. Set `preview.palmOffset` in the forearm bone’s local coordinates and `preview.target` in preview world coordinates. `preview.translation`, `preview.scale`, and `preview.yaw` place the character on the stage. Tune `preview.reach`, `preview.verticalReach`, and `preview.recoveryBlend` to the approved strike and model.

Add `--head --asset character.glb --contract rig-contract.json` to the named browser check to exercise the actual committed asset. The replay loads that GLB, checks the mapped arm moves, tests an in-range strike and a miss, and confirms it blends back to its resting pose.

### Play the stepping strike

Generate and play the packaged character's authored step with the locked dependencies installed.

```sh
node verify-threejs.mjs --export-step-glb step-character.glb
node verify-threejs.mjs --asset step-character.glb --contract step-rig.example.json
node verify-threejs.mjs --serve --asset step-character.glb --contract step-rig.example.json
```

The verification checks the forward displacement and support foot through contact. The interactive preview uses Space for the attack and V for the second view. A game Ticket can commit the generated asset and its approved contract, then use the same asset checks with `--head`.
