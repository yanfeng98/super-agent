---
name: game-studio-combat
description: "Integrate and polish a 3D game character's attack animation, input, and game hit timing."
user-invocable: true
---

Check the game engine, character GLB or model, skeleton, clips, coordinate system, and existing combat state. Agree on one playable move and its acceptance criteria before editing. For Three.js, load `dsh-threejs` or `dsh-img2threejs` when their implementation or model checks are relevant.

Integrate idle, anticipation, contact, and recovery with explicit state transitions. Configure blend durations and timing independently of rendering frame rate. Gate game hit events to the intended contact window and record one event per attack against a given target. Review pose deformation, foot sliding, blend continuity, relation between visible contact and the hit event, and re-entry after recovery.

Use a repeatable input sequence and collect evidence from more than one view when available. Report whether the input model was already rigged and whether the clip was provided, retargeted, or authored. For an unskinned GLB, bind the mesh using approved landmarks or use the project’s authoring tool.

For the standalone Three.js sample, copy `examples/threejs-combat` from this skill into the approved game workspace. It includes the playable fixture, locked dependencies, smoke script and Superagent handoff. Run its `npm start` and `npm run smoke` according to the example README. Use the Git `--head` smoke mode for Superagent review. For a different game adapt verification to its own acceptance and preserve real player input.

For a skinned attack, inspect weights around flexing joints and compare the deformed mesh at wind-up, contact, and return. Test near and distant targets at the same contact frame. Use the Three.js starter to rehearse these checks, then compare animation feel in the actual game camera.

## Inspect a project GLB

Copy `rig-contract.example.json` into the game’s reviewed assets and replace its bone names, clip name, contact time and minimum blended elbow count with the approved asset contract. Inspect the exported GLB from the game directory.

```text
character-rig: node "/path/to/skill-game-studio/assets/game-studio-combat/inspect-glb-rig.mjs" --head --asset assets/characters/player.glb --contract assets/characters/player-rig.json
```

The check reads both inputs from the reviewed commit. It validates the mapped hierarchy, normalized vertex weights, shared upper-arm and forearm weights, and interpolated rotation tracks that move through the contact time. Use the engine playtest to evaluate the actual pose, contact and recovery. Repair or bind the skin and author or transfer the clip, then rerun the check.

Run without `--head` for a local export check. The current inspector reads embedded, uncompressed GLB 2.0 data. The standalone Three.js fixture can produce an audited sample with `node verify-threejs.mjs --export-glb character.glb`.

Once the GLB audit passes, use the Three.js example’s imported-asset mode to play the same committed file. Review the contact placement in both camera angles before approving the Ticket.

## Bind an unskinned GLB mesh

Copy `rig-landmarks.example.json` and enter the exact name of the mesh node, the joint hierarchy, and the head and tail of each joint in mesh-local coordinates. List the root first with a null parent, and list each child after its parent. Apply the selected mesh node's transform before exporting an embedded, uncompressed GLB with triangle primitives. Set `blendDistance` in the same units as the model.

```
node "/path/to/skill-game-studio/assets/game-studio-combat/bind-glb-mesh.mjs" --asset player.glb --landmarks player-landmarks.json --output player-bound.glb
```

The tool creates a skin with normalized weights and up to four influences per vertex, using the nearest joint segment and its connected joints. Fit the landmarks to the mesh and check deformation with a flexed elbow, hips and shoulders in the intended game camera. Close limbs, clothing and fingers may need manual weight painting or topology adjustments.

Map the new joint names in a target rig contract. Transfer or author an attack, then use the named GLB and playback checks on the committed result. Record the landmarks and the final asset in the character Ticket so the setup can be reproduced.

## Transfer a GLB attack to another skinned rig

Prepare a rig contract for each character with corresponding roles. Set the target contract’s `clip` to the new animation name and keep the approved contact time. If the characters face different directions in the glTF coordinate system, set the target contract’s `sourceToTarget` to the unit quaternion that aligns their facing directions.

```sh
node "/path/to/skill-game-studio/assets/game-studio-combat/retarget-glb-attack.mjs" --source source.glb --source-contract source-rig.json --target target.glb --contract target-rig.json --output target-with-attack.glb
```

The command transfers mapped rotation tracks and optional position tracks while retaining the target skin and previous clips. It writes a new GLB. This workflow handles already-skinned rigs with decomposed transforms and uniform joint scale. Use the game’s animation tool when the move calls for IK or engine-driven locomotion.

Commit the output GLB and target rig contract in the character Ticket. Run the named asset inspection and Three.js imported preview checks. Evaluate reach and the recovery pose in the target camera before approving the animation.

### Preserve the step and check foot placement

Add `translationTracks` to both contracts for the joint roles that already have authored translation keys. For example, map a hips joint as `root` and name the trailing and leading leg roles. The retargeter transfers the offset from the source rest pose into the target's parent coordinate system. Set the target's `translationScale` when their proportions require a different step distance. It applies to the selected translation tracks. Keep unrequested positions in the target rest pose.

For browser acceptance, set `preview.contactDisplacements` to the expected role offsets from rest in preview world units. Use `preview.displacementTolerance` to match the game's tolerance. Set `preview.plantedFeet` to the support-leg roles, with a bone-local sole offset and maximum allowable drift in scene units.

```json
{
  "contactDisplacements": { "root": [0.525, 0, 0] },
  "displacementTolerance": 0.02,
  "plantedFeet": {
    "supportLeg": { "offset": [0, -0.78, 0], "maxDrift": 0.02 }
  }
}
```

These fields belong inside `preview`. The smoke samples the support foot through anticipation and at the exact contact time. It also verifies remaining translated joints return to rest after recovery. The offsets should reflect the game camera, unit scale and approved move. Use the actual game controller when the animation must advance the collision capsule, drive navigation or persist a new actor position.
