---
name: game-studio-engine
description: "Choose, pin and verify the game engine, and adopt an existing project safely."
user-invocable: true
---

Own the engine decision and the compatibility facts that follow from it. The engine version is recorded
once, read everywhere, and checked against the build rather than remembered.

## Before any workflow

Read `game_studio_artifacts` with `view: engine` for the resolved engine values, code and test roots,
the OS-aware commands and the committed performance budgets, and `view: coherence` for the declared
versus actual engine settings. The bundle installs no engine: every command it prints needs the
project's own toolchain.

The pinned upstream procedure is readable with `view: reference`, `reference: workflow:<name>`.

## setup-engine

1. Parse the request: choose an engine, pin a version, refresh, or upgrade between versions.
2. Guided mode, when no engine is named: present the supported options with what each implies for the
   project's platforms, input methods and performance budgets.
3. Look up the pinned version and record it in the project settings; the resolved value must come from
   the settings file, not from a comment.
4. Update the technology-stack section of the project instructions to match.
5. Populate the technical preferences the checks read, then verify the coherence view reports declared
   and actual values as matching.

Read the pinned engine reference for the engine in scope (`engine:<name>`, which opens its VERSION.md)
and the module note the decision depends on (`engine:<name>/<path>`) before deciding; name the file you read,
and say when the engine has no reference for the point at issue.

## Web baseline

A Three.js Web build pins three.js `0.186.1` with `@types/three` `0.186.0`. The studio's Web starter
(`game-studio-engine/web-starter/create-web-starter.mjs --renderer three`) copies the craft pack's scaffold
with those exact pins, a committed lock and the `dev`, `build`, `test` and `smoke` scripts, so the generated
`project.yaml` makes the engine view report the commands the scaffold runs. Craft work for that build loads
`threejs-game-director`, the Web craft route inside the studio, and a verification pass keeps its evidence
under `production/qa/` for `game-studio-verify` and the stage gate.

## adopt

1. Detect the project state: what template generation, documents and settings exist.
2. Audit the format of each existing artifact against the current template — compliance, not existence.
3. Classify the gaps by cost and risk, then prioritise them.
4. Build the migration plan as ordered steps, each with the file it touches and its verification.
5. Present the summary and ask before writing anything; adoption never rewrites an approved document
   without that approval.

## Upstream reference

The pinned upstream instruction for every workflow this skill routes is one `game_studio_artifacts` call away:
`view: reference`, `reference: workflow:<name>`. Read it when the guidance above does not settle a step — it
carries the original procedure, checklists, thresholds and tool commands, mapped onto DSH tools and approval.

- `adopt` → `workflow:adopt`
- `setup-engine` → `workflow:setup-engine`
