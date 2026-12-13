---
name: game-studio
description: "Plan, build, and verify game projects in DSH. Select the appropriate workflow for game design, playable prototypes, character animation, or playtests."
user-invocable: true
---

Use the game workspace selected by the person. If the workspace or engine is ambiguous, ask before writing anything. Review existing project settings and preserve any existing source and configuration. Use the Game Studio workspace facts when present to locate an engine conflict, missing brief, or missing QA evidence. A recorded stage or evidence file still needs review against the current build.

When resuming interrupted work, inspect the saved checkpoint with `game_studio_artifacts` using `view: resume`. Check it against the current Session and any active Ticket.

Load the next workflow with the DSH skill tool:

- `game-studio-start` for a new concept or an existing game that needs a brief.
- `game-studio-prototype` to build a first playable game from an approved brief.
- `game-studio-combat` to integrate a character's attack animation, controls, and hit timing.
- `game-studio-verify` to launch a build and collect reproducible playtest evidence.

For engine selection use game-studio-engine. For system design and implementation use game-studio-design and game-studio-story.

For engine-level implementation detail, load `game-studio-implementation`: it carries the recipes and
checks for the engines the studio detects (scene and node setup, input, physics, save systems, UI,
shaders, multiplayer, export and shipping) and points three.js work at `threejs-game-director`.

Use game-studio-team for specialist delegation, game-studio-cut for scope review, and game-studio-release for release readiness.

Use game-studio-content for art, audio, narrative, UI, accessibility and localization. Use game-studio-production for milestones, epics or retrospectives, game-studio-polish for balance and performance, and game-studio-grow to evolve a Web prototype.

Use game-studio-review for architecture, controls, source and design reviews; game-studio-settings for configuration and skill quality; and game-studio-maintain for patches, notes and live operations.

Load `game-studio-handoff` when approved game stories should run as Superagent Tickets.

## Web build

A Web game keeps one capability. Load `threejs-game-director` for the Web craft route: it is the studio's
craft layer, not a second studio, and it maps its craft phases onto the workflows above. A new Web game
starts from the packaged Three.js scaffold the craft pack ships; the studio's Web starter
(`../game-studio-engine/web-starter/create-web-starter.mjs --renderer three`) copies it with the studio
`project.yaml`, README and `verify-starter.mjs`, pinned three.js 0.186.1 and the scaffold's `dev`, `build`,
`test` and `smoke` commands. The route also owns the evidence chain: the capture set lives in
`production/qa/evidence/evidence.json`, each run writes its reports and screenshots under
`production/qa/evidence/<runId>/`, and `production/qa/smoke-<date>-<runId>.md` carries the dated verdict
`game-studio-verify` and the stage gate grade.

For authoring, call `game_studio_artifacts` with `view: templates`. Select the template by ID and request its heading with `section` when the tool returns an outline.

The original upstream text ships with the bundle. `game_studio_artifacts` with `view: reference` reads one
indexed file: `reference: workflow:<name>` opens an upstream workflow instruction, and a path such as
`.claude/rules/engine-code.md` opens a rule, role, genre or engine note. Adapt those steps to DSH tools and
approval; the reference text is read-only.

Use DSH questions for decisions and Superagent tickets when the work is assigned through a Superagent project.

## help

Old upstream name of `next-step`. Keep it working as an alias that runs that workflow; it must not
carry its own separate guidance.

## next-step

1. Read the workflow catalog through `game_studio_artifacts` and the project's current stage through
   `view: stage`.
2. List the skills that exist but are not in the catalog, so an unlisted capability is found rather
   than missed.
3. Read the session context: what was just done, what evidence exists, what is missing.
4. Recommend the single next step with the reason and the command that starts it, not a menu of every
   possibility.

## Upstream reference

The pinned upstream instruction for every workflow this skill routes is one `game_studio_artifacts` call away:
`view: reference`, `reference: workflow:<name>`. Read it when the guidance above does not settle a step — it
carries the original procedure, checklists, thresholds and tool commands, mapped onto DSH tools and approval.

- `help` → `workflow:help`
- `next-step` → `workflow:next-step`
