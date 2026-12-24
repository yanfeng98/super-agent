---
description: "DSH game development workflows and a pinned upstream reference"
kind: "package-bundle"
---

# @deepseek-ai/dsh-skill-game-studio

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

Game Studio is an optional DSH bundle for planning, prototyping, implementing, and playtesting a game. It adds nineteen workflows, ten vendored Three.js craft skills, one entry over an Apache-2.0 implementation kit of 76 engine, discipline, genre and shipping topics, a read-only artifact tool, recovery checkpoints, and delegable roles. Superagent Tickets carry approved stories through implementation, named checks verify committed artifacts and phase evidence, and the packaged Three.js, Godot, Unity, and Unreal examples show expected evidence. The pinned upstream snapshot stays a reference for ports; migration coverage records which upstream behavior has a DSH route.

## Table of Contents

- [Summary](#summary)
- [Quick start](#quick-start)
- [Use this package](#use-this-package)
- [Web craft route](#web-craft-route)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="quick-start"></a>
## Quick start

1. Switch the bundle on: the Web or Desktop Plugins page, or `dsh plugin --profile <name> add @deepseek-ai/dsh-skill-game-studio`. It ships switched off, so a profile that never enables it behaves as before.
2. Open the game workspace and invoke `/game-studio`. The router picks the workflow for the recorded stage, and each workflow reads `game_studio_artifacts` with `view: settings` before it decides anything.
3. Inspect before deciding: `view: gate` for a stage transition, `view: stage` for the observed phase, `view: engine` and `view: coherence` for engine settings, `view: registries` and `view: design` for identifiers and section coverage, `view: qa` for story evidence, `view: rules` for the mechanically checkable rules, `view: roles` for one role's tool grant and `view: parity` for how a workflow tracks its upstream text.
4. Read the upstream text behind a step: `view: reference` with `reference: workflow:<name>`, `reference: genre:<slug>` for a genre chipset, or `reference: engine:<name>` for that engine's VERSION note and module documents. For engine-level implementation detail — scene and node setup, input, physics, saves, UI, shaders, multiplayer, export or shipping — the entry reads the packaged implementation body; its family indexes name the guide and the checker for each topic.
5. Gate a merge with the packaged checks: `check-phase.mjs --head`, `check-registries.mjs --head`, `check-coherence.mjs --head --platform <os>`, `check-assets.mjs --head`, `check-rules.mjs --head` and `inspect-project.mjs --head --require <route:step>` under `assets/`. Superagent supplies `DSH_SUPERAGENT_CHECK_BASE` and `DSH_SUPERAGENT_CHECK_HEAD`; `prepare-phase.mjs --base <sha> --to "<stage>"` previews the two stage edits and applies them only with `--apply`. Engine and document checks ship as read-only Python under `assets/game-studio-engine/checks/`, `assets/game-studio-design/checks/` and `assets/game-studio-release/checks/`: `check_godot_project.py <project>`, `check_unity_project.py <project>`, `check_unity_build_size.py <project>`, `check_docs.py <docs>`, and `check_steam_build.py <app-build.vdf>`. Exit 1 reports findings, exit 2 means it could not inspect, and a skipped run is never reported as passed.
6. Hand approved stories to Superagent from the entry's handoff point, which writes the spec and handoff manifest inside the game workspace.

<a id="use-this-package"></a>
## Use this package

Game Studio provides optional DSH workflows for game briefs, playable prototypes, attack-animation integration, and playtest evidence. Turn on Game Studio in the Web or Desktop Plugins page, open the game workspace, and invoke `/game-studio`. The studio uses the current DSH model, tools, and approval policy.

Use the entry's handoff workflow to turn approved game stories into Superagent Tickets. It prepares the spec and handoff manifest inside the selected game workspace. Superagent's existing import authorization, dependency checks, worktrees and review decide what starts and merges. The packaged Three.js combat example under the skill shows three linked Tickets and reproducible acceptance criteria.

In a recognized game workspace, DSH and Superagent Executors get a short advisory with engine markers, any recorded project stage, and gaps in the game brief or playtest evidence. The check reads the Session's current directory and does not change approvals or stage records.

Set the optional Cordis field `designReadMaxBytes` to tune the UTF-8 byte budget for default reads under `design/gdd/`. The bundle fallback is 40,000 bytes. A game's valid `features.read_guard` and `features.read_guard_kb` settings take precedence, including supported personal overrides. Read a section with an explicit line limit.

In a working directory with `project.yaml`, the asset policy validates JSON under data folders within `assets/`, `Assets/`, and `Content/` after DSH `write` or `edit`. A malformed file returns a diagnostic after the write so the Executor can repair it. `assetJsonMaxBytes` caps the reopened file at 1 MiB by default and reports when validation is skipped.

The packaged [Git asset check](assets/game-studio-verify/check-assets.mjs) can be copied to `scripts/game-studio/check-assets.mjs` in an approved game repository. Run it with `--staged` for the index or configure the Superagent Execution check `game-assets: node scripts/game-studio/check-assets.mjs --head` for the committed tree. It checks stored data assets even when they were changed by shell or patch tools. The same check reports advisory findings on system-design headings, hardcoded gameplay values and ownerless TODOs. Pass `--workflow minimal|standard|full` and `--code-root <relative-directory>` when the project's design depth or source root differs from the check's defaults. Run it from the game directory in a shared checkout.

Use `game_studio_artifacts` to scan the pinned artifact catalog from the current Session or Ticket directory. The default scan resolves the project's workflow and stage. The settings view lists where each value came from and the ignored local values. The design view resolves per-system heading requirements, and the QA view reports story evidence by type. The packaged [committed-artifact command](assets/game-studio-review/inspect-project.mjs) can enforce an explicitly approved artifact key as a named Superagent check. Copy it together with `artifact-scan.mjs` and `artifact-catalog.json`.

To resume interrupted game work, view the current worktree checkpoint with `game_studio_artifacts` and `view: resume`. DSH displays only the bounded checkpoint fields. The workspace hint and recovery view honor `features.session_state`. Use the packaged [checkpoint template](assets/game-studio-maintain/checkpoint.md) when saving progress in an approved game workspace.

The engine view inspects shared and legacy engine settings, validates paths in the active worktree, and lists the applicable OS-specific build, run, test and smoke commands and role presets. It first reports the engines the workspace root identifies — Godot, Unity, Unreal, Web, Ebitengine, Bevy, Defold, LÖVE, pygame and Roblox — with the marker it saw, the support tier (A has native commands and coherence checks; B is recorded in `project.yaml` and takes its commands from the kit) and where the version comes from, and reports a conflict instead of choosing one. It also lists supported input methods and the committed performance budgets. Select the actual Executor OS for remote sessions. Run commands through the normal DSH and Superagent authorization paths.

Use the gate view for the next phase or a named transition target. It distinguishes required missing evidence, recommendations and manual review for six transitions. A passing smoke report still needs to be matched to the current build. Record the user’s stage decision and any accepted concerns before editing project state.

Open the templates view to browse 66 design, production, QA, and release resources. Select a template by ID. For longer resources pass the heading title with `section`. Superagent design and implementation Sessions can use the same read-only view.

Open the reference view to read the pinned upstream text a workflow, role, rule, genre or engine note comes from: pass an indexed path such as `.claude/rules/engine-code.md`, or `workflow:<name>` for one upstream command instruction. Every workflow of the pinned commit resolves, so a step this bundle summarises is still readable in its original form. Long documents return their headings; pass the heading title with `section` for one part.

Check the mechanically decidable rules with `game_studio_artifacts` and `view: rules`: data asset names, bare `assert()` in tests, and unowned TODO markers. Each finding names the file, its line and the change; the report says PASS for a rule that fired nowhere, and it reads the same workspace the Session is in, skipping vendored directories.

Inspect each role's tool grant with `game_studio_artifacts` and `view: roles`, or pass `role: <id>` for one role: it shows the upstream agent's tool list, the DSH tools that grant admits, and the tools it withholds.

Check how far each workflow reflects the pinned instruction with `game_studio_artifacts` and `view: parity`: it reports the aggregate ratio, each skill, and the weakest workflows, and states that the metric is a word-overlap heuristic rather than behavioural proof.

<a id="web-craft-route"></a>
## Web craft route

A Web game is one capability. The nineteen studio workflows own the brief, stage, design documents, review, gate and release; the ten vendored craft skills are the Web craft route inside them, and `threejs-game-director` maps its craft phases onto those workflows and loads the nine specialists by phase. Both families ship from this one optional bundle and disappear when it is disabled.

A new Web game starts from the pack scaffold. Run the studio's Web starter from the game workspace, with the installed package directory in place of `<package>`:

```sh
node <package>/assets/game-studio-engine/web-starter/create-web-starter.mjs --renderer three --title "<title>" --output game
cd game && npm ci && npm run dev
```

The generated game keeps `three` 0.186.1 and `@types/three` 0.186.0 exactly with a committed `npm-shrinkwrap.json`, and declares `dev`, `build`, `test` and `smoke`. `node verify-starter.mjs --head` copies the committed game, installs the locked dependencies, builds it and runs its browser checks; a missing browser or toolchain is blocked with the install command, never skipped.

Verification evidence lands where the studio reads it. `production/qa/evidence/evidence.json` declares the capture set; each run writes its reports and screenshots under `production/qa/evidence/<runId>/`, the validator checks them, and `production/qa/smoke-<date>-<runId>.md` carries the `Verdict:` line that `game-studio-verify` and the stage gate grade. The director's `verify_evidence.py` records a named refusal when node, Python or Playwright Chromium is missing.

Generated 3D meshes carry a source record sidecar (JSON) with source, model, task ID, role and optional license metadata: a generated mesh is a `measurement-reference` for procedural reconstruction by default and a `delivered-asset` only when explicitly marked so. QA and review verify the record, and no generated mesh is presented as procedural.

Part-level review verdicts (`REWORK`, `UNVERIFIED`, `PASS`) bind to the current render/model/reference-set hash via `dsh-img2threejs` `forge/stage4_review/part_revision_review.py`; `PASS` needs maker, independent critic (target before maker notes) and lead, and changed hashes invalidate old verdicts and user exceptions. Game Studio review reads `production/qa/part-review-summary.md`, maps `REWORK` to `FAIL`, `UNVERIFIED` to `NOT ASSESSED` and an `EXCEPTION-ACCEPTED` summary to `CONCERNS` with its named `acceptedRisks`, and carries user-accepted draft exceptions into the final artifact without recording them as a quality `PASS`.

<a id="model-experience"></a>
## Model Experience

### Game development and document reads

#### What the model sees

The providers register thirty procedure bodies, and exactly one is a command and a model-visible entry: the `game-studio` entry, whose description names the seven stages. The other nineteen studio workflows, ten craft skills and one implementation entry are reference bodies: neither the model nor a person can invoke them, and the entry names the packaged body for the selected workflow, so a procedure is read as a file instead of loaded as a second skill. The bundle also adds the `game_studio_delegate` tool's 49 role choices. A delegated Session receives its selected role persona. The artifact tool returns catalog statuses and path patterns for the selected route. An oversized default read under design/gdd returns headings and a section-read instruction instead of the returned document window.

#### Token effect

Only the entry's description enters the model-visible catalog; the other twenty-nine bodies are read only as files. The role choices add tokens to an enabled Session. The implementation body's fourteen family indexes and seventy-six guides enter context only when a step reads them. Skill bodies are read on demand. Artifact file bodies stay out of the model result. Replacing a large read with headings reduces that tool result. Recognized game workspaces add a short advisory per context snapshot. The upstream archive stays outside model context until a selected file is read.

#### KV Cache effect

The fixed descriptions and role choices remain stable across requests in an enabled Session. The selected persona enters the child Session's prompt. Workspace facts can change when the Session moves or artifacts are added. Skill and read results enter conversation history when their calls complete.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **No engine installers** — the bundle installs no engine or asset tool. Workflows use the game workspace's own engine, project files, and tools, and availability depends on the enabled profile and Session.
- **Partial upstream port** — [Migration coverage](MIGRATION.md) identifies which upstream behaviors have a DSH route and which mappings remain partial. The shipped skills guide approvals and tests through the configured DSH tools.
- **Engine runs need local toolchains** — the Three.js example runs in real Chromium. A Godot, Unity, or Unreal smoke needs that engine on the Executor, and a licensed editor or host toolchain run that was not performed is recorded as unverified.
- **Reference snapshot only** — the [upstream archive](upstream/game-studios.tar.gz) is the original Git tree at the commit recorded in [upstream.json](upstream/upstream.json), with its [MIT license](upstream/LICENSE). Upstream changes arrive only when someone ports them; the snapshot is never executed in place.
- **Vendored implementation kit** — the seventy-six topics are a snapshot of `gamedev-skills/awesome-gamedev-agent-skills` at the commit in its own upstream record, under Apache-2.0. Open findings are listed in the kit's [KNOWN-ISSUES.md](assets/implementation-kit/upstream/KNOWN-ISSUES.md); the checkers under `assets/game-studio-engine/checks/`, `assets/game-studio-design/checks/` and `assets/game-studio-release/checks/` are Apache-2.0 ports of the same upstream. A checker that needs `python3` 3.10+ or an engine reports unverified rather than passed when the tool is unavailable.

-----

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

The pinned upstream commit ships as read-only reference material under `assets/upstream-tree/` and `upstream/`, indexed by the generated `assets/upstream-tree.catalog.json`; the `game_studio_artifacts` `reference` view reads it, and `MIGRATION.md` records which DSH route carries which upstream workflow. `assets/workflow-routing.json` joins every workflow to its owner body, its stage step or cross-cutting point and its packaged reference, and records the verification chain, the single delegation surface and the authoring/review split; `scripts/generate-workflow-routing.mjs` rewrites it from the workflow and stage catalogs, and a test rejects a missing, duplicated, outside-package, unknown-owner, two-owner, two-workflow or foreign-verdict entry. The Three.js craft pack ships under `assets/threejs-craft/` as a second, separately attributed vendored family: `upstream.json` records its repository, pinned commit, MIT notice, shipped tree, exclusions and re-sync steps, `scripts/generate-craft-record.mjs` rewrites that record, and the catalog and workflow-parity records list the family as vendored rather than as workflow ports. A test asserts the catalog matches the extracted tree and that every packaged workflow name is routed. The implementation kit ships under `assets/implementation-kit/` as a third separately attributed vendored family: `upstream/upstream.json` records its repository, pinned commit, Apache-2.0 license, exclusions and re-sync steps, `upstream/catalog.json` indexes the shipped guides by family, and one `SKILL.md` registers the single reference body. A test asserts the topic catalog, per-file hashes, family indexes and that exactly one reference body is registered.

Regenerate the derived catalogs with the scripts under `scripts/` (`generate-craft-record.mjs`, `generate-upstream-catalog.mjs`, `generate-artifact-catalog.mjs`, `generate-workflow-parity.mjs`, `generate-workflow-routing.mjs`, `generate-role-permissions.mjs`), then run this package's tests. Adding a workflow or role is a catalog-plus-skill change in one commit; a gap stays recorded in `MIGRATION.md` instead of being described as covered.

</details>
