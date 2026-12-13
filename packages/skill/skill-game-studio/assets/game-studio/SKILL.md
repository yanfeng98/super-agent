---
name: game-studio
description: "Plan, build, and verify game projects in DSH. One Game Studio entry routes the seven stages — concept, systems design, technical setup, pre-production, production, polish and release — to the workflow that owns the current step."
user-invocable: true
---

Game Studio publishes this entry to the model; the other Game Studio skills remain available to people as model-hidden aliases. Every procedure is a packaged body beside this file: read the body a workflow names instead of calling the `skill` tool for another Game Studio skill. Resolve each reference against this skill's base directory, and read the heading named after `#`. A missing reference stops the workflow; do not substitute a shorter flow or a guessed skill.

Use the game workspace selected by the person. If the workspace or engine is ambiguous, ask before writing anything. Review existing project settings and preserve any existing source and configuration. Use the Game Studio workspace facts when present to locate an engine conflict, missing brief, or missing QA evidence. A recorded stage or evidence file still needs review against the current build.

When resuming interrupted work, inspect the saved checkpoint with `game_studio_artifacts` using `view: resume`. Check it against the current Session and any active Ticket.

Read the recorded stage with `game_studio_artifacts` and `view: stage`. By default select the recorded stage's next required step and read the body its workflow names. A named request selects its workflow only when that workflow belongs to the current stage or is cross-cutting; otherwise report the mismatch between the request and the recorded stage and ask, rather than running it silently. Before reading the procedure, name the selected workflow and the reference you are about to read.

## Flow

<!-- BEGIN ROUTING TABLE -->
Stages run in this order: **Concept** → **Systems Design** → **Technical Setup** → **Pre-Production** → **Production** → **Polish** → **Release**.

### 1. Concept

| Step | Workflow | Reference |
| --- | --- | --- |
| Brainstorm | `brainstorm` | `../game-studio-start/SKILL.md#brainstorm` |
| Game Concept Document | artifact | — |
| Engine Setup | `setup-engine` | `../game-studio-engine/SKILL.md#setup-engine` |
| Concept Review | `design-review` | `../game-studio-review/SKILL.md#design-review` |
| Art Bible | `art-bible` | `../game-studio-content/SKILL.md#art-bible` |
| Systems Map | `map-systems` | `../game-studio-review/SKILL.md#map-systems` |

### 2. Systems Design

| Step | Workflow | Reference |
| --- | --- | --- |
| System GDDs | `design-system` | `../game-studio-design/SKILL.md#design-system` |
| Per-System Design Review | `design-review` | `../game-studio-review/SKILL.md#design-review` |
| Cross-GDD Review | `review-all-gdds` | `../game-studio-review/SKILL.md#review-all-gdds` |
| Consistency Check | `consistency-check` | `../game-studio-polish/SKILL.md#consistency-check` |

### 3. Technical Setup

| Step | Workflow | Reference |
| --- | --- | --- |
| Architecture Document | `create-architecture` | `../game-studio-review/SKILL.md#create-architecture` |
| Architecture Decisions (ADRs) | `architecture-decision` | `../game-studio-production/SKILL.md#architecture-decision` |
| Architecture Review | `architecture-review` | `../game-studio-production/SKILL.md#architecture-review` |
| Control Manifest | `create-control-manifest` | `../game-studio-review/SKILL.md#create-control-manifest` |
| Accessibility Requirements | artifact | — |
| Interaction Pattern Library | artifact | — |
| Test Framework Setup | `test-setup` | `../game-studio-polish/SKILL.md#test-setup` |

### 4. Pre-Production

| Step | Workflow | Reference |
| --- | --- | --- |
| Visual Entity & Screen Inventory | artifact | — |
| Asset Specs | `asset-spec` | `../game-studio-content/SKILL.md#asset-spec` |
| UX Specs (key screens) | `ux-design` | `../game-studio-content/SKILL.md#ux-design` |
| UX Review | `ux-review` | `../game-studio-content/SKILL.md#ux-review` |
| Prototype | `prototype` | `../game-studio-prototype/SKILL.md#prototype` |
| Create Epics | `create-epics` | `../game-studio-production/SKILL.md#create-epics` |
| Create Stories | `create-stories` | `../game-studio-story/SKILL.md#create-stories` |
| First Sprint Plan | artifact | — |
| Vertical Slice | `vertical-slice` | `../game-studio-content/SKILL.md#vertical-slice` |

### 5. Production

| Step | Workflow | Reference |
| --- | --- | --- |
| Sprint Plan | `sprint-plan` | `../game-studio-production/SKILL.md#sprint-plan` |
| Story Readiness Check | `story-readiness` | `../game-studio-review/SKILL.md#story-readiness` |
| Implement Stories | `dev-story` | `../game-studio-story/SKILL.md#dev-story` |
| Code Review | `code-review` | `../game-studio-review/SKILL.md#code-review` |
| Story Done Review | `story-done` | `../game-studio-story/SKILL.md#story-done` |
| QA Plan | `qa-plan` | `../game-studio-verify/SKILL.md#qa-plan` |
| Bug Report / Triage | `bug-report` | `../game-studio-production/SKILL.md#bug-report` |
| Sprint Retrospective | `retrospective` | `../game-studio-production/SKILL.md#retrospective` |
| Team Orchestration (optional) | delegation | — |
| Scope Check | `scope-check` | `../game-studio-production/SKILL.md#scope-check` |
| Sprint Status | `sprint-status` | `../game-studio-production/SKILL.md#sprint-status` |

### 6. Polish

| Step | Workflow | Reference |
| --- | --- | --- |
| Performance Profile | `perf-profile` | `../game-studio-polish/SKILL.md#perf-profile` |
| Balance Check | `balance-check` | `../game-studio-polish/SKILL.md#balance-check` |
| Asset Audit | `asset-audit` | `../game-studio-content/SKILL.md#asset-audit` |
| Playtest Sessions (×3) | `playtest-report` | `../game-studio-polish/SKILL.md#playtest-report` |
| Polish Team Pass | `team-polish` | `../game-studio-polish/SKILL.md#team-polish` |
| Security Audit | `security-audit` | `../game-studio-review/SKILL.md#security-audit` |
| Localization QA | `localize` | `../game-studio-content/SKILL.md#localize` |
| Release Checklist | `release-checklist` | `../game-studio-release/SKILL.md#release-checklist` |
| Changelog | `write-changelog` | `../game-studio-maintain/SKILL.md#write-changelog` |
| Changelog (alias) | `changelog` (alias of `write-changelog`) | `../game-studio-maintain/SKILL.md#write-changelog` |
| Patch Notes | `patch-notes` | `../game-studio-maintain/SKILL.md#patch-notes` |

### 7. Release

| Step | Workflow | Reference |
| --- | --- | --- |
| Launch Checklist | `launch-checklist` | `../game-studio-release/SKILL.md#launch-checklist` |
| Coordinated Release | `team-release` | `../game-studio-release/SKILL.md#team-release` |

### Cross-cutting points

| Point | Workflow | Reference |
| --- | --- | --- |
| Stage gate at every phase transition | `gate-check` | `../game-studio-review/SKILL.md#gate-check` |
| Scope cut at a gate | `cut` | `../game-studio-cut/SKILL.md#cut` |
| Hand approved stories to Superagent | — | `../game-studio-handoff/SKILL.md` |
| Studio settings and skill quality | `project-settings` | `../game-studio-settings/SKILL.md#project-settings` |
| Studio settings and skill quality | `settings` (alias of `project-settings`) | `../game-studio-settings/SKILL.md#project-settings` |
| Studio settings and skill quality | `skill-improve` | `../game-studio-settings/SKILL.md#skill-improve` |
| Studio settings and skill quality | `skill-test` | `../game-studio-settings/SKILL.md#skill-test` |
| Grow an approved Web prototype | — | `../game-studio-grow/SKILL.md` |
| Delegation surface and named pipelines | — | `../game-studio-team/SKILL.md` |
| Delegation surface and named pipelines | `team-audio` | `../game-studio-content/SKILL.md#team-audio` |
| Delegation surface and named pipelines | `team-combat` | `../game-studio-combat/SKILL.md#team-combat` |
| Delegation surface and named pipelines | `team-level` | `../game-studio-content/SKILL.md#team-level` |
| Delegation surface and named pipelines | `team-narrative` | `../game-studio-content/SKILL.md#team-narrative` |
| Delegation surface and named pipelines | `team-qa` | `../game-studio-polish/SKILL.md#team-qa` |
| Delegation surface and named pipelines | `team-ui` | `../game-studio-content/SKILL.md#team-ui` |
| Build verification and test support | `smoke-check` | `../game-studio-verify/SKILL.md#smoke-check` |
| Build verification and test support | `test-evidence-review` | `../game-studio-polish/SKILL.md#test-evidence-review` |
| Build verification and test support | `test-flakiness` | `../game-studio-polish/SKILL.md#test-flakiness` |
| Build verification and test support | `test-helpers` | `../game-studio-polish/SKILL.md#test-helpers` |
| Build verification and test support | `regression-suite` | `../game-studio-polish/SKILL.md#regression-suite` |
| Build verification and test support | `soak-test` | `../game-studio-polish/SKILL.md#soak-test` |
| Project intake and next-step selection | `start` | `../game-studio-start/SKILL.md#start` |
| Project intake and next-step selection | `next-step` | `SKILL.md#next-step` |
| Project intake and next-step selection | `help` (alias of `next-step`) | `SKILL.md#next-step` |
| Project intake and next-step selection | `project-stage-detect` | `../game-studio-production/SKILL.md#project-stage-detect` |
| Adopt an existing game project | `adopt` | `../game-studio-engine/SKILL.md#adopt` |
| Quick design decisions and design-change propagation | `quick-design` | `../game-studio-design/SKILL.md#quick-design` |
| Quick design decisions and design-change propagation | `propagate-design-change` | `../game-studio-review/SKILL.md#propagate-design-change` |
| Documentation and role onboarding | `onboard` | `../game-studio-content/SKILL.md#onboard` |
| Documentation and role onboarding | `reverse-document` | `../game-studio-review/SKILL.md#reverse-document` |
| Content gap review | `content-audit` | `../game-studio-content/SKILL.md#content-audit` |
| Production tracking and defect intake | `estimate` | `../game-studio-production/SKILL.md#estimate` |
| Production tracking and defect intake | `milestone-review` | `../game-studio-production/SKILL.md#milestone-review` |
| Production tracking and defect intake | `tech-debt` | `../game-studio-production/SKILL.md#tech-debt` |
| Production tracking and defect intake | `bug-triage` | `../game-studio-production/SKILL.md#bug-triage` |

### Post-release points

| Point | Workflow | Reference |
| --- | --- | --- |
| Post-release maintenance | `hotfix` | `../game-studio-maintain/SKILL.md#hotfix` |
| Post-release maintenance | `day-one-patch` | `../game-studio-maintain/SKILL.md#day-one-patch` |
| Post-release maintenance | `team-live-ops` | `../game-studio-maintain/SKILL.md#team-live-ops` |

Verification runs as one chain with one owner per verdict: Story acceptance (`story-done`) → QA plan and coverage (`qa-plan`) → Smoke gate (`smoke-check`) → Evidence adequacy (`test-evidence-review`) → Release readiness (`release-checklist`) → Stage gate (`gate-check`).

Authoring and review are separate: `game-studio-design` and `game-studio-content` author; `design-review`, `review-all-gdds`, `story-readiness`, `architecture-review` review.

Delegation has one surface: read `../game-studio-team/SKILL.md`; every named team pipeline is read through it.
<!-- END ROUTING TABLE -->

Cross-cutting points are available in every stage, and post-release points apply to a shipped game. The stage catalog, its required artifacts and the gate rules stay authoritative: read them with `game_studio_artifacts`.

## Web build

A Web game keeps one capability. Read `../threejs-craft/skills/threejs-game-director/SKILL.md` for the Web craft route (`threejs-game-director`): it is the studio's craft layer, not a second studio, and it maps its craft phases onto the workflows above. A new Web game starts from the packaged Three.js scaffold the craft pack ships; the studio's Web starter (`../game-studio-engine/web-starter/create-web-starter.mjs --renderer three`) copies it with the studio `project.yaml`, README and `verify-starter.mjs`, pinned three.js 0.186.1 and the scaffold's `dev`, `build`, `test` and `smoke` commands. The route also owns the evidence chain: the capture set lives in `production/qa/evidence/evidence.json`, each run writes its reports and screenshots under `production/qa/evidence/<runId>/`, and `production/qa/smoke-<date>-<runId>.md` carries the dated verdict `game-studio-verify` and the stage gate grade.

For engine-level implementation detail, read `../implementation-kit/skills/game-studio-implementation/SKILL.md` (`game-studio-implementation`): it carries the recipes and checks for the engines the studio detects (scene and node setup, input, physics, save systems, UI, shaders, multiplayer, export and shipping) and points three.js work at the craft director.

For authoring, call `game_studio_artifacts` with `view: templates`. Select the template by ID and request its heading with `section` when the tool returns an outline.

The original upstream text ships with the bundle. `game_studio_artifacts` with `view: reference` reads one indexed file: `reference: workflow:<name>` opens an upstream workflow instruction, and a path such as `.claude/rules/engine-code.md` opens a rule, role, genre or engine note. Adapt those steps to DSH tools and approval; the reference text is read-only.

Use DSH questions for decisions and Superagent tickets when the work is assigned through a Superagent project.

## help

Old upstream name of `next-step`. Keep it working as an alias that runs that workflow; it must not carry its own separate guidance.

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
