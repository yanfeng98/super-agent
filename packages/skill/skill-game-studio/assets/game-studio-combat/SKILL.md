---
name: game-studio-combat
description: "Integrate and polish a 3D game character's attack animation, input, and game hit timing."
user-invocable: true
---

Integrate one playable attack: the clip, the contact window, and the response, verified in the game's
own camera rather than in an animation viewer.

## Before any workflow

Read `game_studio_artifacts` with `view: settings` for the workflow tier, `view: engine` for the run
and smoke commands, and `view: artifacts` for the asset manifest entry the character already has.
Check the engine, the GLB or model, the skeleton, the clips, the coordinate system and the existing
combat state before editing.

The pinned upstream procedure is readable with `view: reference`, `reference: workflow:team-combat`;
the packaged Three.js starter under `assets/game-studio-combat/examples/` is the reference fixture.

## team-combat

1. Agree one playable move and its acceptance criteria: impact frame, hit window, recovery, and what
   the player must feel.
2. Integrate idle, anticipation, contact and recovery with explicit state transitions, and configure
   blend durations independently of frame rate.
3. Gate the hit event to the intended contact window and record one event per attack against a target.
4. Audit the asset: named joints, skin weights, attack channels, root motion.
5. Rehearse in the game camera: pose deformation, foot sliding, blend continuity, visible contact
   against the hit event, re-entry after recovery, and range behaviour at close and far distance.
6. Delegate the specialist passes through `game_studio_delegate` (gameplay-programmer, technical-artist,
   qa-tester) and keep the evidence with the story.

## Upstream reference

The pinned upstream instruction for every workflow this skill routes is one `game_studio_artifacts` call away:
`view: reference`, `reference: workflow:<name>`. Read it when the guidance above does not settle a step — it
carries the original procedure, checklists, thresholds and tool commands, mapped onto DSH tools and approval.

- `team-combat` → `workflow:team-combat`
