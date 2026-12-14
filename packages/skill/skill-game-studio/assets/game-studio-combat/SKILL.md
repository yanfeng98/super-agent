---
name: game-studio-combat
description: "Integrate and polish a 3D game character's attack animation, input, and game hit timing."
user-invocable: false
disable-model-invocation: true
---

Integrate one playable attack: the clip, the contact window, and the response, verified in the game's
own camera rather than in an animation viewer.

## References

Another Game Studio skill named in this body is a packaged file, not a skill to load: read its `SKILL.md` and the heading this body names. Resolve a packaged reference path against this body's base directory: the catalog entry reports it when this body is loaded as a skill, and it is the directory containing this file when the body is read as a reference. Project paths under `design/`, `docs/` or `production/` resolve against the selected game workspace. Do not call the `skill` tool for another Game Studio skill. A reference that does not resolve is a missing reference: report the path and stop the workflow, and do not substitute a shorter flow or a guessed skill.

## Before any workflow

Read `game_studio_artifacts` with `view: settings` for the workflow tier, `view: engine` for the run
and smoke commands, and `view: artifacts` for the asset manifest entry the character already has.
Check the engine, the GLB or model, the skeleton, the clips, the coordinate system and the existing
combat state before editing.

The pinned upstream procedure is readable with `view: reference`, `reference: workflow:team-combat`;
the packaged Three.js starter under `assets/game-studio-combat/examples/` is the reference fixture.

## team-combat

1. Resolve the configuration: rigor, review mode and the combat scope.
2. Fix the team: gameplay-programmer, technical-artist, ai-programmer, sound-designer, qa-tester, with
   the game-designer holding the design decision.
3. Agree one playable move and its acceptance criteria: impact frame, hit window, recovery, and what
   the player must feel.
4. Integrate idle, anticipation, contact and recovery with explicit state transitions, and configure
   blend durations independently of frame rate.
5. Gate the hit event to the intended contact window and record one event per attack against a target.
6. Audit the asset: named joints, skin weights, attack channels, root motion.
7. Rehearse in the game camera: pose deformation, foot sliding, blend continuity, visible contact
   against the hit event, re-entry after recovery, and range behaviour at close and far distance.
8. Delegate the specialist passes through `game_studio_delegate`, keeping one writer per shared file,
   and write the evidence into the story's record.

## Upstream reference

The pinned upstream instruction for every workflow this skill routes is one `game_studio_artifacts` call away:
`view: reference`, `reference: workflow:<name>`. Read it when the guidance above does not settle a step — it
carries the original procedure, checklists, thresholds and tool commands, mapped onto DSH tools and approval.

- `team-combat` → `workflow:team-combat`
