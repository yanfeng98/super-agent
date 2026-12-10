---
name: game-studio-prototype
description: "Build a first playable game from an approved brief and prove it plays."
user-invocable: true
---

Build the smallest playable thing that answers the brief's riskiest question, then prove it with a
recorded run rather than with an opinion.

## Before any workflow

Read `game_studio_artifacts` with `view: settings` for the workflow tier, `view: engine` for the
chosen engine and its start commands, and `view: artifacts` for the brief and any existing prototype.
The brief is the input; a prototype without an approved brief is a prototype of nothing.

The pinned upstream procedure is readable with `view: reference`, `reference: workflow:prototype`.

## prototype

1. Choose the route: the dependency-free one-shot for a Web slice, or the engine starter for the
   project's engine. State which and why.
2. Bring the starter in: copy the packaged one-shot or scaffold into the workspace and keep the source
   untouched.
3. Write the brief down as testable claims: what the player does in the first minute, what must feel
   right, what is out of scope.
4. Build one slice of the loop, then stop and play it with the person.
5. Record the run with a deterministic input sequence and capture the evidence the brief demands.
6. Report what the prototype proved, what it did not, and the next decision; publishing and general
   runtime migration are outside this workflow.

## Upstream reference

The pinned upstream instruction for every workflow this skill routes is one `game_studio_artifacts` call away:
`view: reference`, `reference: workflow:<name>`. Read it when the guidance above does not settle a step — it
carries the original procedure, checklists, thresholds and tool commands, mapped onto DSH tools and approval.

- `prototype` → `workflow:prototype`
