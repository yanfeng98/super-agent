# Fuse Game Studio's skills into one routed entry

English | [中文](spec.zh.md)

## Problem Statement

Game Studio ships as one optional bundle, but it presents itself to the model as thirty separate skills: nineteen studio workflows, ten Three.js craft skills and one implementation-kit entry. A person asking for game work gets a catalog of disciplines, not a flow. The workflows are grouped by discipline — start, design, story, content, review, production, verify, polish, release, maintain, team — while a project advances through seven stages: concept, systems design, technical setup, pre-production, production, polish and release. The model has to decide both which discipline owns the request and which stage the project is in, from short descriptions that share one 6,500-character budget.

The overlap is real. Story acceptance sits in the story workflow, QA planning and the smoke gate in verify, evidence adequacy in polish, and release checks in release; each can claim the same verdict. Delegation is spread across team, content, polish, release and maintain. The Web craft director also calls itself a route, and the studio entry calls itself the router. The model can skip the entry, load a step from the wrong stage, or start a procedure another body already owns.

The person asked for the skills to be integrated and fused into one capability, so that the agent routes correctly and the flow itself stops conflicting.

## Solution

Game Studio keeps its thirty skills registered, but only one of them is visible to the model: the `game-studio` studio entry. The entry identifies the project's recorded stage from the project facts, selects exactly one workflow, and reads that workflow's procedure from its packaged body. The other twenty-nine skills remain available to people through their published commands, but the model no longer chooses among them.

One flow owns the order. The entry carries the seven-stage sequence and the post-release maintenance steps, the single owner of each step, and the named points where cross-cutting work is invoked. Verification becomes one chain: accept the story, prove the build, audit the evidence, decide the release. Delegation has one surface: the team workflow and its named pipelines. Authoring and review stay separate: design and content author, review and readiness review. Two bodies no longer claim the same verdict.

The Web craft layer and the implementation kit become internal references of the same entry. The entry loads the craft director inside the phase that needs it, the director's specialists on demand, and the implementation kit when an engine recipe is needed. There is no second route and no second catalog entry.

People keep their commands, the bundle stays optional and off by default, and the model-visible catalog drops from thirty entries to one. Every procedure still exists exactly once.

## User Stories

1. As a game developer starting from an idea, I want one Game Studio entry to appear, so that I do not have to choose among thirty skills.
2. As a game developer starting from an idea, I want the entry to route me through brainstorming, the brief, engine setup, the art bible and the systems map in order, so that the concept phase is complete before design starts.
3. As a game developer resuming an interrupted project, I want the entry to read the saved checkpoint and the recorded stage, so that it continues rather than restarts or asks me to pick a skill.
4. As a game developer asking for a specific task, such as fixing attack timing, I want the entry to select the combat workflow inside my current stage and read its procedure, so that a targeted request does not become a menu.
5. As a game developer at a stage boundary, I want the entry to run the stage gate before advancing, so that required evidence is not skipped.
6. As a game developer closing a story, I want one chain — story acceptance, QA plan and smoke, evidence review, release check — with one owner per step, so that no two skills claim the same verdict.
7. As a game developer delegating art, audio, level, UI, QA or release work, I want the team workflow to be the single delegation surface, so that the pipelines live in one place and one writer stays per shared file.
8. As a game developer designing a system, I want the design workflow to author and the review workflow to review, so that an author does not approve its own work.
9. As a game developer making a Web game, I want the craft director to be loaded inside the phase that needs it, so that the craft layer cannot disagree with the project stage.
10. As a game developer making a Web game, I want each specialist — gameplay, graphics, VFX, UI, debugging, QA, asset generation — read only when its phase begins, so that the entry does not dump ten bodies into context.
11. As a game developer needing engine-level recipes, I want the implementation kit reachable through the same entry, so that there is no second catalog entry to discover.
12. As a person who knows the old commands, I want `/game-studio-design` and the other published commands to keep working, so that my habits do not break.
13. As a person who knows the old commands, I want those commands to be absent from the model's choices, so that the agent does not route to them by itself.
14. As a person enabling the bundle, I want exactly one Game Studio entry in the model-visible catalog, so that the routing ambiguity disappears at the source.
15. As a person disabling the bundle, I want the entry, the aliases and the references removed together, so that the profile behaves as if the bundle were never enabled.
16. As a person correcting a wrong route, I want the entry to name the workflow it selected and the procedure it is about to read, so that I can intervene before work starts.
17. As a person whose request does not belong to the recorded stage, I want the entry to report the conflict and ask, so that it does not silently run a step out of order.
18. As a person reading a hidden body directly, I want it to remain a complete procedure, so that the alias command is not a second-class path.
19. As a game developer at the end of an approved design, I want the handoff workflow invoked at the right point, so that approved stories become Superagent Tickets without a second router.
20. As a game developer cutting scope, I want the cut workflow invoked at a gate with a recorded decision, so that scope does not quietly change.
21. As a game developer maintaining a shipped game, I want changelog, patch notes, hotfix, day-one patch and live-ops steps in the same flow, so that post-release work is not orphaned.
22. As a game developer changing studio settings or improving a skill, I want those workflows reachable as studio maintenance, so that they are not mistaken for a game stage.
23. As a DSH maintainer, I want every one of the 78 workflows to appear exactly once in a routing record, so that a missing or duplicated workflow fails a test instead of shipping silently.
24. As a DSH maintainer, I want each routing record entry to name its owner skill, stage step and reference, so that the entry body and the record cannot drift apart.
25. As a DSH maintainer, I want the entry body's selection table generated from that record, so that adding a workflow is one record row plus one body.
26. As a DSH maintainer, I want the hidden aliases to keep their published names, bodies and upstream attribution, so that the workflow inventory and parity records stay truthful.
27. As a DSH maintainer, I want a missing reference path to be a named failure, so that the entry cannot fall back to a shorter, invented flow.
28. As a DSH maintainer, I want the description budget spent on one entry, so that the one description can carry the stages and the one-entry contract.
29. As a DSH maintainer, I want the routing record checked against the existing stage catalog, so that the entry never recommends a step the gate does not recognize.
30. As a DSH maintainer, I want the visibility change recorded in the package documentation and the upgrade guide, so that people can tell why thirty skills became one entry.

## Implementation Decisions

**Visibility, not deletion.** All thirty skills stay registered by the existing providers. The twenty-nine non-entry skills declare `disable-model-invocation: true` and remain user-invocable; the entry stays model-invocable and user-invocable. The registry's existing invocation filter produces the one-entry model catalog, so no new registry feature is needed.

**One copy of each procedure.** The twenty-nine skill bodies stay the canonical procedure text. The entry references them as files and does not keep duplicate reference copies. The entry's rendered content carries its base directory, and every reference is a path relative to that base, so a packaged install and a source checkout resolve alike.

**Reference resolution.** A hidden body that names another studio skill reads that skill's body instead of trying to load it. The rule is stated once in the entry and once in each hidden body, so a person who invokes an alias directly reads further references the same way. The craft director's base-directory paragraph is adapted to the directory that contains the file; the implementation kit keeps its packaged path.

**Routing record.** One packaged record joins every workflow id to its owner skill, its stage step or cross-cutting point, its reference path and its kind: stage step, cross-cutting service, or post-release step. It also lists the aliases (`help`, `settings`, `changelog`) and the workflow each resolves to. The entry's selection table is generated from this record; a generator and a test keep the two in sync.

**Stage authority.** The existing stage catalog remains authoritative for the seven phases, their step order, the required artifacts and the gates. The routing record maps a stage step to at most one owner workflow; steps satisfied by an artifact alone are not agent steps. The entry reads project settings, stage and gate facts through the artifact tool and never invents a stage.

**Selection rule.** By default the entry selects the recorded stage's next required step. A named request selects its workflow only when that workflow belongs to the current stage or is cross-cutting; otherwise the entry reports the mismatch between the request and the recorded stage and asks the person, rather than running it silently. Before reading the procedure, the entry names the selected workflow and the reference it is about to read.

**Flow ownership.** The entry's table is the only place that orders workflows. Verification chain: story acceptance, then QA plan and smoke, then evidence review, then release and stage checks; each runs at its own step and no body claims another's verdict. Delegation: the team workflow owns the delegation surface, while the named team pipelines remain detailed procedures in their discipline bodies and are read through it. Authoring and review: design and content author; design review, cross-GDD review, story readiness and architecture review review. Cross-cutting services: the stage gate at every transition, scope cut at a gate, handoff when approved stories go to Superagent, settings and skill quality for studio maintenance, and Web prototype growth after an approved prototype.

**Alias behavior.** A person invoking a published command still loads that body with its base directory; the body remains a complete procedure. The alias is not a second entry: it is the same body the entry reads.

**Description budget.** Only the entry's description enters the model-visible catalog, so it must name the stages and the one-entry contract. The twenty-nine descriptions remain valid frontmatter but no longer compete for routing.

**Attribution and records.** The studio, craft and implementation providers keep their own upstream attributions; hiding entries from the model changes no license, inventory or parity count. The generated catalog and parity records keep the workflow-to-body mapping; the routing record adds the stage and ownership view. A workflow with no body, no route or two routes fails the records check.

**Documentation and compatibility.** The package README, the migration coverage, the prior Game Studio spec's out-of-scope note and the Web craft note state the new visibility. The change gets an upgrade-guide entry because the model-visible skill catalog is an externally perceptible surface. Disabling the bundle removes the entry, the aliases and the references together, as today.

**Failure behavior.** A missing reference path is a named failure that stops the workflow. A routing record that misses a workflow, duplicates one, or points outside the package fails at generation or test time. The entry never falls back to a shorter flow or a guessed skill.

## Testing Decisions

Good tests check observable contracts at the registry, the packaged records and the entry body, not the wording of a procedure. The highest seam is a real Cordis composition loaded through the repository's own loader, which the composition suite already provides; the routing record and the packaged file tree are the second seam. The existing behavior suites — artifacts, phase state, parity, registries, checks and the craft bodies — remain the regression base.

1. Catalog visibility: a composed bundle registers thirty skills, exactly one of them is model-invocable and it is the studio entry, and the other twenty-nine are user-invocable and model-hidden.
2. Routing completeness: each of the 78 workflow ids appears once; every owner skill exists; every reference path resolves; every stage step in the existing catalog maps to at most one workflow; every alias resolves to a canonical workflow; no workflow is duplicated across kinds.
3. Entry body: it names every workflow's reference and the stage order, contains no instruction to load a hidden skill, every path it cites resolves, and its generated selection table equals the routing record's view.
4. Hidden bodies: each parses, each states the reference-resolution rule, each is user-invocable, and each is not model-invocable.
5. Invocation behavior: a user message starting with a published command injects that body, the skill tool rejects the hidden name with the model-invocation error, and the entry loads through the skill tool. This reuses the existing invocation-policy test pattern.
6. Scenario routing: a table of representative requests asserts the record's expected owner and stage — a new project routes to concept steps, a resumed project to the recorded stage's next step, a named combat request in production to the combat workflow, a request outside the stage to a reported mismatch, and approved stories to handoff. This is a contract test, not a model-behavior test.
7. Craft and implementation references: the director is reachable only through the entry, its specialist paths resolve, the implementation entry path resolves, and their attribution records are unchanged.
8. Generated records: the upstream catalog, parity record and routing record agree on every workflow id and owner, and a deliberate omission or duplicate fails the check.
9. Documentation: the README, migration coverage and upgrade guide state the one-entry visibility, matching the visibility test.

No new model-dependent snapshot is required for the structural contract. A recorded-session behavior check can be added later if the team wants one, but it is not a merge gate.

## Out of Scope

- No new or removed workflows, and no change to what a workflow produces, its checks or its verdict rules beyond naming the one owner.
- No change to the seven-stage model, gate criteria, artifact catalog, role presets or the delegation tool.
- No change to engine support, the Web starter, the craft content, the implementation kit or the separate scene capability.
- No removal of open published commands or skill directories; hidden is not deleted.
- No client UI, Plugins page, locale or artwork change. The model-visible catalog is not necessarily the GUI's plugin page; if that page lists registered skills, it stays as it is.
- No guarantee that a model always follows the entry. The change removes competing entries and records the contract; the tests cover structure, not model judgment.
- No localization of the skill bodies and no re-authoring of vendored text beyond the addressing convention.
- No new package, provider, bundle row or default-on behavior.

## Further Notes

The person's decision: one entry, the old commands preserved as model-hidden aliases, and the craft and implementation families included in the same entry.

This supersedes only the routing and visibility part of the prior Web craft spec's out-of-scope note, which said there would be no consolidation of the ten entries into one router body. The ten craft entries keep their published commands and bodies, but the model no longer sees them. The prior statement that the nineteen workflows' stage model does not change stays in force: the stage model remains the authority, and this feature adds the one-entry view over it.

Facts a worker needs. The bundle registers nineteen studio bodies, ten craft bodies and one implementation entry. The stage catalog has seven phases and a minimal path. The upstream catalog accounts for 78 workflows across the sixteen bodies that route them. The composition suite currently expects thirty registered skills, the skill-body suite expects thirty bodies, and the reference suite expects every routed workflow to have its own heading. The model-visible description budget is 6,500 characters for the whole bundle.

The entry body must stay compact: it carries the selection table and the flow rules, not the procedures. The procedures stay in the twenty-nine bodies and are read on demand. The one-entry promise costs one extra file read per selected workflow.

Known risks. A hidden body's cross-reference that is not rewritten becomes a dead load-skill instruction. A routing record that drifts from the stage catalog makes the entry recommend a step the gate does not recognize. An entry table too long to read in one pass defeats the purpose. The record generator and the tests target the first two; body size is a review criterion for the entry.

The published aliases are the compatibility surface. Removing them later would be a separate change, not part of this fusion. The craft director's base-directory adaptation is the only vendored-text change beyond the uniform reference rule, and it belongs in the craft adaptation record.

Superseded in part by [Game Studio publishes one command](../../upgrade-guide/v0.3.0-alpha.1/game-studio-single-entry/guide.md): the twenty-nine bodies are no longer user-invocable, so `/game-studio` is the bundle's only command; the entry, routing record, packaged bodies, attribution and parity accounting stay as this file describes.
