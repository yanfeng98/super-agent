---
name: game-studio-review
description: "Review game design, architecture, code and build readiness in DSH."
user-invocable: true
---

Review documents and code against what the project already committed to — its ADRs, control manifest,
requirement registry and stage criteria — and report findings with evidence, never with reassurance.

## Before any review

Load the basis first: the approved brief and GDDs, `docs/architecture/architecture.md`, the ADRs,
`docs/architecture/control-manifest.md`, `docs/architecture/tr-registry.yaml` and the recorded stage.
A review that cannot read its basis reports `NOT ASSESSED` rather than a pass. Read files by section
when they are long; quote the line you are judging.

`game_studio_artifacts` supplies the facts: `view: artifacts` for what exists, `view: registries` for
entity and requirement identifiers, `view: coherence` for declared versus actual engine settings,
`view: gate` for the phase criteria of a transition. The pinned upstream procedure and its checklists
are readable with `view: reference`, `reference: workflow:<name>`.

## map-systems

1. Read the approved concept and brief.
2. Enumerate the systems the game needs, with the person: one list, then agreement.
3. Map dependencies between systems and identify the ones that must exist first.
4. Assign priority tiers.
5. Write `design/gdd/systems-index.md` with each system's identifier, purpose, dependencies and tier.
6. Hand off per-system design to `game-studio-design`; this workflow stops at the index.

## create-architecture

1. Load the systems index, the GDDs, the ADRs and the engine constraints.
2. Map systems onto layers (foundation, core, gameplay, presentation, tooling).
3. Give every module an owner and a boundary; no module owns two responsibilities.
4. Describe the data flow and the API boundaries between layers, including what must not cross.
5. Audit the ADRs against the architecture and list what has no governing decision.
6. List the missing ADRs as candidates for `architecture-decision`.
7. Write `docs/architecture/architecture.md` once the mapping is approved.

## create-control-manifest

1. Load every ADR and the architecture document.
2. Extract the rules each ADR implies, in the ADR's own words where it states a rule.
3. Add the global rules: naming, layering, dependency direction, error handling, logging, data ownership.
4. Show the grouped summary (foundation, core, gameplay, presentation) and get approval.
5. Write `docs/architecture/control-manifest.md`. A rule without an enforcing check is marked advisory.

## design-review

1. Load the documents under review and their governing sources.
2. Check completeness: required sections present and substantive, not placeholder.
3. Check consistency and implementability: identifiers match the registry, numbers match the data, and
   each rule can be implemented as written.
4. In full mode, run an adversarial specialist review: each specialist argues the weakest part of the
   design from its own discipline.
5. Report findings by document with severity, the quoted basis, and what would close each finding.

## review-all-gdds

1. Load every GDD, the systems index and the registry.
2. Cross-GDD consistency: names, units, ranges and ownership of shared values.
3. Design holism: does the set cover the loop the concept promises, with no orphans and no duplicates?
4. Walk one cross-system scenario end to end and note where the design contradicts itself.
5. Write the report and flag the GDDs that need edits.
6. Hand off the design gaps; do not edit approved GDDs inside the review.

## gate-check

1. Resolve the target stage and apply the workflow-tier adjustment for this project.
2. Run the phase criteria through `game_studio_artifacts` with `view: gate` for that transition.
3. Assess collaboratively: required evidence, recommended evidence, and what needs a person's judgement.
4. Emit one verdict — `PASS`, `CONCERNS` (with the accepted risks named), `NOT ASSESSED` (evidence
   missing), or `FAIL` (a required item is absent) — per criterion group and overall.
5. A stage advances only on `PASS`, or on `CONCERNS` the person explicitly accepts; record the accepted
   risks with the advance. Never advance a stage on a `FAIL`, and never edit the recorded stage
   directly — use the gate view's prepared step.

## code-review

1. Load the target files.
2. Identify the engine specialists whose concerns apply (rendering, physics, gameplay, networking, UI).
3. Check ADR compliance: every deviation is a finding with the ADR quoted.
4. Check the standards the project records: naming, structure, error handling, logging, tests.
5. Check architecture and dependency direction against the control manifest.
6. Check game-specific concerns: frame budget on hot paths, determinism, save/load integrity, input
   latency, and asset loading on the critical path.
7. Check engine idioms and testability, then report findings by severity with file and line.

## security-audit

1. Fix the scope: the code and data the audit covers.
2. Delegate to a security engineer through `game_studio_delegate`.
3. Audit the categories that apply to a game: untrusted save data, network input, mod or asset loading,
   credentials and secrets, telemetry and privacy, anti-cheat assumptions, third-party dependencies.
4. Classify findings `CRITICAL` / `HIGH` / `MEDIUM` / `LOW` with exploitability and impact.
5. Report the executive summary first, then the findings with reproduction and fix direction.

## propagate-design-change

1. Take the changed GDD and read the change itself.
2. Summarise what changed in player-facing terms.
3. List the ADRs in scope of the change.
4. Analyse impact: systems, stories, assets, tests and any documented decision the change invalidates.
5. Report the impact; updating the affected documents is a separate approved step, and the ADR that no
   longer holds is superseded, not silently rewritten.

## reverse-document

Read-only diagnostic. Analyse the implementation, ask the questions the code cannot answer, and check
whether there is enough evidence to document the behaviour at all. Then draft the document from its
template, marking every claim that rests on inference rather than code. Never present a reconstructed
design as an approved one.

## story-readiness

1. Scope the stories under review.
2. Read the facts once for the run: brief, architecture, control manifest, requirement registry, the
   story's own acceptance criteria.
3. Apply the readiness checklist per story: outcome stated, dependencies resolved, acceptance testable,
   assets identified, governing ADRs cited, no open design question.
4. Give a verdict per story — ready, ready with conditions (named), or not ready (with the blocker).
5. Run the QA lead review over the set, then report and close.

## Upstream reference

The pinned upstream instruction for every workflow this skill routes is one `game_studio_artifacts` call away:
`view: reference`, `reference: workflow:<name>`. Read it when the guidance above does not settle a step — it
carries the original procedure, checklists, thresholds and tool commands, mapped onto DSH tools and approval.

- `code-review` → `workflow:code-review`
- `create-architecture` → `workflow:create-architecture`
- `create-control-manifest` → `workflow:create-control-manifest`
- `design-review` → `workflow:design-review`
- `gate-check` → `workflow:gate-check`
- `map-systems` → `workflow:map-systems`
- `propagate-design-change` → `workflow:propagate-design-change`
- `reverse-document` → `workflow:reverse-document`
- `review-all-gdds` → `workflow:review-all-gdds`
- `security-audit` → `workflow:security-audit`
- `story-readiness` → `workflow:story-readiness`
