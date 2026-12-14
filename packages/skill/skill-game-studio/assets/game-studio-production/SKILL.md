---
name: game-studio-production
description: "Track game milestones, epics, sprint goals, and cross-system decisions in DSH."
user-invocable: false
disable-model-invocation: true
---

Turn approved design into planned, estimated, tracked work, and keep the record honest while it runs.
Every workflow writes into the selected game workspace; none rewrites an approved document silently.

## References

Another Game Studio skill named in this body is a packaged file, not a skill to load: read its `SKILL.md` and the heading this body names. Resolve a packaged reference path against this body's base directory: the catalog entry reports it when this body is loaded as a skill, and it is the directory containing this file when the body is read as a reference. Project paths under `design/`, `docs/` or `production/` resolve against the selected game workspace. Do not call the `skill` tool for another Game Studio skill. A reference that does not resolve is a missing reference: report the path and stop the workflow, and do not substitute a shorter flow or a guessed skill.

## Before any workflow

Read `game_studio_artifacts` with `view: settings` for the workflow tier, rigor and any local override,
and `view: artifacts` for what the project already has. Reuse existing identifiers, sprint numbers and
epic folders instead of inventing new ones. When a step needs a source the project does not have, say
which one is missing rather than estimating from nothing.

The pinned upstream procedure is readable with `view: reference`, `reference: workflow:<name>`; the
templates, gates and protocols it cites (for example `.claude/docs/director-gates/pr-sprint.md`,
`.claude/docs/templates/milestone-definition.md`) live under `.claude/` in that reference tree.

## project-stage-detect

Read-only diagnostic; it never writes a stage.

1. Read the project: brief or concept, GDD set, architecture, epics, sprint plan, build and QA evidence.
2. Compare what exists against each stage's requirements and report a completeness overview.
3. List the gaps that block the next stage, naming the missing artifact for each.
4. Recommend the next step, and the follow-up actions when several stages are incomplete at once.

## architecture-decision

1. Detect the mode: a new decision, a retrofit onto existing architecture, or acceptance of a proposed
   one.
2. Load engine context first — the engine, version and constraints decide what an acceptable decision
   is.
3. Take the next ADR number from `docs/architecture/` and never renumber an existing ADR.
4. Work the decision with the person: the forces, at least two options, the trade-off, and the
   consequence. Do not draft an ADR before the decision is agreed.
5. Write `docs/architecture/adr-NNNN-<slug>.md` with status, context, decision, consequences and the
   alternatives rejected, then link it from `docs/architecture/architecture.md`.

## architecture-review

Load the architecture, every GDD, the ADRs and the traceability registry, then:

1. Extract the technical requirements each GDD states.
2. Build the traceability matrix: requirement, governing ADR, implementing system.
3. Detect conflicts between ADRs.
4. Cross-check the declared engine and version against the decisions.
5. Report coverage gaps, then write `docs/architecture/requirements-traceability.md`.
6. Hand off the findings that need a decision as ADR candidates, not as edits to the architecture.

A requirement with no ADR is a finding; an ADR with no requirement is a finding; say which is which.

## create-epics

1. Fix the scope and tier: which systems of the approved design this batch covers.
2. Load the brief, systems index, architecture and requirement registry.
3. Define one epic at a time and get it approved before the next: the player-visible outcome, the
   governing ADRs, the systems it touches, its stories and its acceptance evidence.
4. Review the set with the producer lens: sequencing, dependency order and whether the batch is
   shippable in slices.
5. Write each approved epic under `production/epics/<system>/`.

Read the pinned engine reference for the engine in scope (`engine:<name>`, which opens its VERSION.md)
and the module note the decision depends on (`engine:<name>/<path>`) before deciding; name the file you read,
and say when the engine has no reference for the point at issue.

## estimate

Estimate one named task, not a whole milestone. Read the task, scan the affected code and assets, and
name the complexity factors (unknowns, integration points, content volume, engine constraints). Give a
range with the assumptions behind it, the parts that are guesses, and what would reduce the
uncertainty. Never present a single number as certainty.

## sprint-plan

1. Gather context: the current sprint's status, the backlog in priority order, team capacity and any
   recorded risk.
2. Choose a sprint goal that is one player-visible outcome, then list its prerequisites.
3. Fill capacity with stories that serve the goal, keeping the plan inside measured capacity.
4. Run the producer gate `pr-sprint` and record its verdict.
5. Write `production/sprints/sprint-NNN.md` and update `production/sprint-status.yaml`.

## sprint-status

Find the active sprint, compute the days remaining, scan each story's state, and assess the burndown
against the plan. Report the goal's health, the stories at risk with their blockers, and the escalation
when a story cannot land in the sprint. Status reports facts and risks; they do not reassign work
without a person's decision.

## milestone-review

1. Parse the milestone under review.
2. Load the milestone data: its definition, epics, stories and their recorded evidence.
3. Scan the build's health: build and tests, performance against budget, open defects, code health.
4. Generate the review with overview, feature completeness, quality metrics, code health, risk
   assessment, velocity analysis, scope recommendations, a go/no-go assessment and action items.
5. Add the producer risk assessment for the decisions that need a person.
6. Save the review beside the milestone record and report the next step.

## retrospective

1. Check whether a retrospective already exists for this sprint or milestone, and continue it instead
   of starting a second.
2. Load the plan, the actuals, the bug record and the status history.
3. Analyse completion and trends: what finished, what slipped, what recurred.
4. Write the retrospective: outcomes, what worked, what did not, and a few actions with owners and
   acceptance.
5. Save it beside the sprint record.

## scope-check

Find the original plan for the feature or sprint, read the current state, and compare: added, removed,
expanded and silently dropped scope. Give a verdict — on scope, over scope, or diverged — with the
evidence for each difference, then the next step. Do not re-plan inside the check; the verdict is the
deliverable.

## bug-report

Four modes, one per run:

- `description` — capture a bug from a report: summary, classification (severity, type, system),
  environment, reproduction steps, expected versus actual, technical context and evidence.
- `analyze` — take an existing report and produce the same fields from the evidence it points at.
- `verify` — re-run the reproduction on the current build and record whether the bug still reproduces.
- `close` — record the resolution, the fixing change and the regression evidence.

Then save the report under `production/qa/bugs/` with the next identifier, and name the next step: triage,
fix, or a regression test.

If the reproduction cannot be stated, say so and mark the report incomplete instead of inventing steps.

## bug-triage

1. Parse the scope: the sprint, milestone or backlog window to triage.
2. Load the bug backlog and each report's classification.
3. Re-classify against the project's severity rules and note every disagreement with the reporter.
4. Trend analysis: clustered systems, regressions, repeat offenders, and bugs that returned after a fix.
5. Generate the triage report with a triage summary, P1 bugs to fix this sprint, P2 bugs to fix soon,
   P3/P4 backlog or won't-fix, systemic issues flagged, the trend analysis and recommended actions.
6. Write it under `production/qa/` and gate the merge on the P1 list.

## tech-debt

1. Parse the subcommand: `scan`, `add`, `prioritize` or `report`.
2. `scan` — find debt in the code and records: duplicated systems, dead configuration, deferred work.
3. `add` — record one item with its location, the reason it was deferred and what it will cost later.
4. `prioritize` — rank the register by risk and payoff, and name the items that block the current stage.
5. `report` — summarise the register for review, with the items that changed.
6. Next steps: the items worth paying down now, and the owners.

The register is `docs/tech-debt-register.md`; never mark an item resolved without the change that
resolved it.

## Upstream reference

The pinned upstream instruction for every workflow this skill routes is one `game_studio_artifacts` call away:
`view: reference`, `reference: workflow:<name>`. Read it when the guidance above does not settle a step — it
carries the original procedure, checklists, thresholds and tool commands, mapped onto DSH tools and approval.

- `architecture-decision` → `workflow:architecture-decision`
- `architecture-review` → `workflow:architecture-review`
- `bug-report` → `workflow:bug-report`
- `bug-triage` → `workflow:bug-triage`
- `create-epics` → `workflow:create-epics`
- `estimate` → `workflow:estimate`
- `milestone-review` → `workflow:milestone-review`
- `project-stage-detect` → `workflow:project-stage-detect`
- `retrospective` → `workflow:retrospective`
- `scope-check` → `workflow:scope-check`
- `sprint-plan` → `workflow:sprint-plan`
- `sprint-status` → `workflow:sprint-status`
- `tech-debt` → `workflow:tech-debt`
