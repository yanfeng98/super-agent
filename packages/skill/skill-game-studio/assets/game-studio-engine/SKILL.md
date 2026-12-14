---
name: game-studio-engine
description: "Choose, pin and verify the game engine, and adopt an existing project safely."
user-invocable: false
disable-model-invocation: true
---

Own the engine decision and the compatibility facts that follow from it. The engine version is recorded
once, read everywhere, and checked against the build rather than remembered.

## References

Another Game Studio skill named in this body is a packaged file, not a skill to load: read its `SKILL.md` and the heading this body names. Resolve a packaged reference path against this body's base directory: the catalog entry reports it when this body is loaded as a skill, and it is the directory containing this file when the body is read as a reference. Project paths under `design/`, `docs/` or `production/` resolve against the selected game workspace. Do not call the `skill` tool for another Game Studio skill. A reference that does not resolve is a missing reference: report the path and stop the workflow, and do not substitute a shorter flow or a guessed skill.

## Before any workflow

Read `game_studio_artifacts` with `view: engine` for the resolved engine values, code and test roots,
the OS-aware commands and the committed performance budgets, and `view: coherence` for the declared
versus actual engine settings. The bundle installs no engine: every command it prints needs the
project's own toolchain.

Engine project checks ship read-only under `checks/`: `check_godot_project.py <project>`,
`check_unity_project.py <project>` and `check_unity_build_size.py <project>`. Exit 1 reports findings and
exit 2 means the checker could not inspect the project; a skipped or unavailable run is not a pass.

The pinned upstream procedure is readable with `view: reference`, `reference: workflow:<name>`.

For engine-specific implementation recipes and the checker that proves them, read
`../implementation-kit/skills/game-studio-implementation/SKILL.md` (`game-studio-implementation`) and its
engine index; the kit never replaces this skill's engine decision, version pin or coherence check.

## Detect the engine

`game_studio_artifacts` with `view: engine` reports what the workspace root identifies before you ask:
`project.godot` (Godot), `*.uproject` or `Config/DefaultEngine.ini` (Unreal), `Assets/` with
`ProjectSettings/` (Unity), an Ebitengine dependency in `go.mod`, a `bevy` dependency in `Cargo.toml`,
`phaser` / `pixi.js` / `three` in `package.json` (Web), `game.project` (Defold), `conf.lua` or `love.*`
(LÖVE), `import pygame` (pygame), and a `.rbxlx` or Rojo `*.project.json` (Roblox).

Two markers that share a file extension need the disambiguation rule: a `.csproj` beside `project.godot`
stays Godot, and Unity needs `Assets/` plus `ProjectSettings/`, not any `.cs` file. A `game.project` beside
`main.lua` is Defold, not LÖVE; a generic `go.mod` is not Ebitengine; a Rust crate is Bevy only when it
depends on `bevy`. Several Web dependencies are listed together: prefer the renderer the request imports and
ask one targeted question when it is still unclear. Never pick an engine from a file extension alone.

Detection is advisory. The recorded `project.yaml` engine stays authoritative, and a conflict is reported
rather than resolved by overwriting. Tier A engines have native commands and coherence checks. Tier B engines are
recorded by name in `project.yaml`, their commands are copied from the implementation kit body
(`../implementation-kit/skills/game-studio-implementation/SKILL.md`) into `commands`, and coherence stays
manual; the engine view says so instead of inventing defaults.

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
(`web-starter/create-web-starter.mjs --renderer three`) copies the craft pack's scaffold
with those exact pins, a committed lock and the `dev`, `build`, `test` and `smoke` scripts, so the generated
`project.yaml` makes the engine view report the commands the scaffold runs. Craft work for that build reads
`../threejs-craft/skills/threejs-game-director/SKILL.md` (`threejs-game-director`), the Web craft route
inside the studio, and a verification pass keeps its evidence under `production/qa/` for
`../game-studio-verify/SKILL.md` (`game-studio-verify`) and the stage gate.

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
