---
name: game-studio-start
description: "Start a game project: find a concept, then write the approved brief."
user-invocable: true
disable-model-invocation: true
---

Take a person from an idea to an approved one-page brief. Nothing here builds: the brief is the
stop condition, and the implementation scope is confirmed before it is saved.

## Before any workflow

Read `game_studio_artifacts` with `view: settings` for the workflow tier and density, `view: artifacts`
for what the workspace already contains, and `view: engine` when an engine was already chosen. A
workspace with an existing brief is continued, not replaced, unless the person asks otherwise.

The pinned upstream procedure is readable with `view: reference`, `reference: workflow:<name>`.

For genre build recipes, load `game-studio-implementation` and read the genre index after the concept
is chosen; the genre chipset stays the design hook and the recipe only adds how to build it.

## brainstorm

1. Find the concept with the person: genre and platform anchors, the fantasy, the core loop, what the
   player does in the first minute, and what makes it worth making.
2. Suppose options rather than one answer; state the trade-off of each.
3. Record the pillars that follow from the chosen option; a pillar that cannot fail a decision is not a
   pillar.
4. At minimal rigor, produce the one-page brief instead and stop there.
5. Write the concept to `design/gdd/game-concept.md` once approved.

## start

1. Read the project: what exists, what stage it is at, what the last run left behind.
2. Ask where the person is: new concept, existing game needing structure, or resuming.
3. Route to the workflow that fits that answer.
4. Show what you assume about the project — engine, platforms, scope, stage — and ask for corrections
   before saving anything.
5. Ask how much to confirm from then on: every decision, the major ones, or none. The answer sets the
   automation mode for the rest of the session.

## Upstream reference

The pinned upstream instruction for every workflow this skill routes is one `game_studio_artifacts` call away:
`view: reference`, `reference: workflow:<name>`. Read it when the guidance above does not settle a step — it
carries the original procedure, checklists, thresholds and tool commands, mapped onto DSH tools and approval.

- `brainstorm` → `workflow:brainstorm`
- `start` → `workflow:start`
