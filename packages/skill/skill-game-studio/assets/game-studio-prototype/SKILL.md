---
name: game-studio-prototype
description: "Build a first playable game from an approved brief and prove it plays."
user-invocable: false
disable-model-invocation: true
---

Build the smallest playable thing that answers the brief's riskiest question, then prove it with a
recorded run rather than with an opinion.

## References

Another Game Studio skill named in this body is a packaged file, not a skill to load: read its `SKILL.md` and the heading this body names. Resolve a packaged reference path against this body's base directory: the catalog entry reports it when this body is loaded as a skill, and it is the directory containing this file when the body is read as a reference. Project paths under `design/`, `docs/` or `production/` resolve against the selected game workspace. Do not call the `skill` tool for another Game Studio skill. A reference that does not resolve is a missing reference: report the path and stop the workflow, and do not substitute a shorter flow or a guessed skill.

## Before any workflow

Read `game_studio_artifacts` with `view: settings` for the workflow tier, `view: engine` for the
chosen engine and its start commands, and `view: artifacts` for the brief and any existing prototype.
The brief is the input; a prototype without an approved brief is a prototype of nothing.

The pinned upstream procedure is readable with `view: reference`, `reference: workflow:prototype`.

## prototype

1. Define the question the prototype must answer, in one sentence.
2. Load the concept context: pillars, the approved brief, the riskiest unknown.
3. Choose the prototype path: the dependency-free one-shot for a Web slice, or the engine starter.
4. Plan the prototype: the slice of the loop, the files it touches, the evidence it must produce.
5. Implement the slice, keeping input, simulation, rendering and content separable.
6. Playtest it with the person and debrief: what worked, what did not, what the next slice is.
7. Write the prototype report with the seeded replay, the captures and the answer to the question.
8. Run the creative-director review gate over the report.
9. Summarise the next step: grow the prototype, change the design, or stop.

Read `genre:chipsets` and the chipset for this game's genre (`genre:<slug>`) before fixing the
prototype's defaults, and follow its camera, card and feel decisions; where the concept asks for a
different choice, break the default on purpose and say why. A genre without a chipset is stated, not
guessed silently.

## Upstream reference

The pinned upstream instruction for every workflow this skill routes is one `game_studio_artifacts` call away:
`view: reference`, `reference: workflow:<name>`. Read it when the guidance above does not settle a step — it
carries the original procedure, checklists, thresholds and tool commands, mapped onto DSH tools and approval.

- `prototype` → `workflow:prototype`
