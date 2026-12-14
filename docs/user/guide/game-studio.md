# Plan and build a game with Game Studio

English | [中文](game-studio.zh.md)

Game Studio is an optional bundle that turns DSH into a game-development studio: nineteen workflows for a concept, a playable prototype, system design, stories, production tracking, review, QA, release and live operations, ten vendored Three.js craft skills, three tools, and roles a Session can delegate to. It ships switched off, so a profile that never enables it behaves exactly as before.

## What ships

| Surface | Contents |
|---|---|
| Workflows | `game-studio` (router), `-start`, `-design`, `-story`, `-content`, `-engine`, `-production`, `-polish`, `-review`, `-verify`, `-release`, `-maintain`, `-combat`, `-cut`, `-team`, `-handoff`, `-grow`, `-settings`, `-prototype` |
| Tools | `game_studio_artifacts` (sixteen read-only views), `game_studio_checkpoint`, `game_studio_delegate` |
| Roles | 49 presets taken from the pinned upstream studio, each with the tool grant its source declares |
| References | The pinned upstream tree: 78 workflow instructions, 61 genre chipsets, engine notes for Godot, Unity, Unreal and Web |
| Web craft | The ten vendored Three.js craft skills, with `threejs-game-director` as the Web craft route and nine specialists; the packaged scaffold, VFX kit, canvas inspector and evidence validator |

Only `game-studio` is a command. The other workflow names are packaged procedure bodies that the entry reads as files when it selects them.

## Enable it

Turn Game Studio on in the Web or Desktop **Plugins** page, or add it to a profile:

```sh
dsh plugin --profile <name> add @deepseek-ai/dsh-skill-game-studio
```

Reload the page so the catalog is current; a Session that was already open keeps the skills it started with.

## First session

Open the game workspace — the directory that holds `project.yaml`, or the engine project — and start a Session there. Type `/` and pick `game-studio`, or simply describe the work; the router chooses the workflow for the recorded stage. For example:

- "We have an idea for a ten-minute score chase; write the brief."
- "Build the first playable slice from the approved brief."
- "Design the combat system section by section."
- "Break this epic into stories a reviewer can check."
- "Is the design ready to move to production?"

Every workflow reads the project settings first (`rigor`, `docs.density`, local overrides), and a document section is written only after you approve it.

## Build a Web game

A Web game stays in one studio: the workflows own the brief, stage, design documents, review, gate and release, and `threejs-game-director` is the Web craft route inside them. It maps its craft phases onto those workflows and loads its nine specialists by phase, so the request stays `/game-studio` instead of switching to a second game entry.

Start a new Web game from the packaged scaffold. From the game workspace, run the studio's Web starter with the path of the installed package:

```sh
node <package>/assets/game-studio-engine/web-starter/create-web-starter.mjs --renderer three --title "<title>" --output game
cd game && npm ci && npm run dev
```

The starter writes the scaffold, the studio `project.yaml` with the `dev`, `build`, `test` and `smoke` commands, the README and `verify-starter.mjs`; `three` is pinned to 0.186.1 with a committed lock. `node verify-starter.mjs --head` runs from the game's directory as a Superagent check: it copies the committed game, installs the locked dependencies, builds it and runs the browser tests, and reports a missing browser or toolchain as blocked with the install command.

Verification keeps its evidence where the studio reads it. Declare the capture set in `production/qa/evidence/evidence.json`; the craft route's `verify_evidence.py` captures every declared viewport/state pair under `production/qa/evidence/<runId>/`, validates it with `check_evidence.py`, and writes `production/qa/smoke-<date>-<runId>.md`. The dated `Verdict:` line is what the `game-studio-verify` smoke check and the stage gate grade, and a missing, blank or error-recording capture fails instead of counting as a pass.

## Inspect before deciding

One tool carries the facts:

| View | Answers |
|---|---|
| `gate` | Is the evidence enough to advance a stage? `PASS`, `CONCERNS`, `NOT ASSESSED` or `FAIL` |
| `stage` | Which stage the files actually show |
| `engine`, `coherence` | Resolved engine settings, OS-aware commands, declared versus actual versions |
| `registries`, `design`, `qa` | Identifiers, GDD section coverage, story evidence |
| `rules` | The mechanically checkable rules: asset naming, bare `assert()`, unowned `TODO` |
| `roles` | Which tools one role may and may not use |
| `parity` | How far each workflow reflects its upstream instruction |
| `reference` | The pinned upstream text behind any step: `workflow:<name>`, `genre:<slug>`, `engine:<name>` |

## Read the original

A genre chipset or an engine note is one call away: `view: reference` with `reference: genre:action-roguelite`, or `reference: engine:godot` for that engine's VERSION note. A workflow that summarises a step points at the same text, so nothing is lost between this bundle and the pinned source.

## Detected engines and implementation recipes

`game_studio_artifacts` with `view: engine` first liststhe engines the workspace root identifies — Godot, Unity, Unreal, Web, Ebitengine, Bevy, Defold, LÖVE, pygame and Roblox — with the marker it saw, the support tier (A has native commands and coherence checks; B is recorded in `project.yaml` and takes its commands from the kit) and where the version comes from. A conflict is reported, not resolved: the recorded `project.yaml` engine stays authoritative.

For engine-level detail, the entry reads the packaged implementation body (`game-studio-implementation`). Its family indexes cover 76 topics: engine recipes (scene and node setup, input, physics, save systems, UI, shaders, multiplayer, export), cross-engine disciplines, genre build recipes and shipping workflows. It is a read-only vendored snapshot under Apache-2.0; open findings are listed in its `KNOWN-ISSUES.md`, and three.js work routes to the Web craft pack instead.

Engine, document and Steam checks ship as read-only Python 3.10+: `check_godot_project.py`, `check_unity_project.py`, `check_unity_build_size.py`, `check_docs.py` and `check_steam_build.py` under `assets/.../checks/`. Exit 1 means findings, exit 2 means the checker could not inspect, and a skipped run is never a pass.

## Gate a merge

The packaged checks run against a reviewed commit and can gate a Superagent merge:

```text
game-phase:      node <base>/assets/game-studio-review/check-phase.mjs --head
game-registries: node <base>/assets/game-studio-review/check-registries.mjs --head
game-coherence:  node <base>/assets/game-studio-engine/check-coherence.mjs --head --platform linux
game-assets:     node <base>/assets/game-studio-verify/check-assets.mjs --head
game-rules:      node <base>/assets/game-studio-maintain/check-rules.mjs --head
game-artifacts:  node <base>/assets/game-studio-review/inspect-project.mjs --head --require concept:engine-setup
```

Superagent supplies the base and reviewed head; `prepare-phase.mjs --base <sha> --to "<stage>"` previews the two stage edits and writes them only with `--apply`.

## Hand work over

The entry's handoff workflow turns approved stories into a spec and a handoff manifest inside the game workspace; Superagent's own import, dependency, worktree and review rules decide what starts and merges. Specialists are delegated through `game_studio_delegate`, and each starts with the tool grant its upstream role declares.

## Limits

- The bundle installs no engine: build, run and test commands use the workspace's own toolchain.
- Unity and Unreal examples ship with shell and batch checks; a real editor run was not performed.
- Roles carry no turn cap or memory scope, because the runtime offers neither.
- The three decidable rules are enforced; the other eleven upstream rules remain readable guidance.

## Continue

- [Use the built-in engineering skills](./engineering-skills.md)
- [Package README](../../../packages/skill/skill-game-studio/README.md)
- [Migration coverage](../../../packages/skill/skill-game-studio/MIGRATION.md)
