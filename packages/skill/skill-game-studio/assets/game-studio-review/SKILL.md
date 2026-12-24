---
name: game-studio-review
description: "Review game design, architecture, code and build readiness in DSH."
user-invocable: false
disable-model-invocation: true
---

Review documents and code against what the project already committed to — its ADRs, control manifest,
requirement registry and stage criteria — and report findings with evidence, never with reassurance.

## References

Another Game Studio skill named in this body is a packaged file, not a skill to load: read its `SKILL.md` and the heading this body names. Resolve a packaged reference path against this body's base directory: the catalog entry reports it when this body is loaded as a skill, and it is the directory containing this file when the body is read as a reference. Project paths under `design/`, `docs/` or `production/` resolve against the selected game workspace. Do not call the `skill` tool for another Game Studio skill. A reference that does not resolve is a missing reference: report the path and stop the workflow, and do not substitute a shorter flow or a guessed skill.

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

1. Parse the request and read the approved concept; without it, stop and ask for the concept.
2. Enumerate the systems the game needs, with the person, until the list is agreed.
3. Map dependencies between systems and identify the ones that must exist first.
4. Assign priority tiers and confirm the ordering with the person.
5. Write `design/gdd/systems-index.md` with each system's identifier, purpose, dependencies and tier.
6. Hand each system to `../game-studio-design/SKILL.md` (`game-studio-design`) for its own design session.
7. Suggest the next steps: which system to design first, and what the index still lacks.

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

Read the pinned engine reference for the engine in scope (`engine:<name>`, which opens its VERSION.md)
and the module note the decision depends on (`engine:<name>/<path>`) before deciding; name the file you read,
and say when the engine has no reference for the point at issue.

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

Read the pinned engine reference for the engine in scope (`engine:<name>`, which opens its VERSION.md)
and the module note the decision depends on (`engine:<name>/<path>`) before deciding; name the file you read,
and say when the engine has no reference for the point at issue.

## gate-check

<!-- verdict: stage-check -->

1. Resolve the target stage and the phase gate definition for that transition.
2. Apply the workflow-tier adjustment: which criteria the project's tier requires.
3. Run the gate check through `game_studio_artifacts` with `view: gate`.
4. Assess collaboratively: required evidence, recommended evidence, and what only a person can judge.
5. Emit the verdict per criterion group and overall — `PASS`, `CONCERNS` with accepted risks named,
   `NOT ASSESSED` when evidence is missing, `FAIL` when a required item is absent.
6. On `PASS`, or on `CONCERNS` the person explicitly accepts, prepare the stage update; never edit the
   recorded stage directly, and never advance on `FAIL`.
7. Close with the next step: the stage work that follows, or the gaps that block it.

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

Read the pinned engine reference for the engine in scope (`engine:<name>`, which opens its VERSION.md)
and the module note the decision depends on (`engine:<name>/<path>`) before deciding; name the file you read,
and say when the engine has no reference for the point at issue.

## propagate-design-change

1. Take the changed GDD path.
2. Establish what changed in it, quoted.
3. Write the change summary in player-facing terms.
4. List the ADRs in scope of the change.
5. Analyse impact: systems, stories, assets and tests the change touches.
6. Report the impact and get the review decision before editing anything.
7. Resolve each affected ADR: superseded, amended, or still valid, with the reason recorded.
8. Update the traceability index so the change is visible against its requirements.
9. Write the change impact document.
10. Follow up on the work the change created.

A recorded decision that no longer holds is superseded, never silently rewritten.

## reverse-document

Read-only diagnostic; it reconstructs documentation from implementation, never the reverse.

1. Parse the request and the implementation in scope.
2. Analyse the implementation: entry points, state, data formats and the behaviour the code enforces.
3. Ask the questions the code cannot answer — intent, ownership, and what is deliberately unsupported.
4. Sufficiency check: if the evidence cannot support the document, say so and stop instead of inventing.
5. Present the findings, then select the template that fits (system design, architecture, or a spec).
6. Draft the document, show it, and ask for approval.
7. Write it with metadata recording the commit it describes, and flag the follow-up work it exposed.

Every claim that rests on inference rather than code is marked as such.

## story-readiness

1. Scope the stories under review.
2. Read the facts once for the run: brief, architecture, control manifest, requirement registry, the
   story's own acceptance criteria.
3. Apply the readiness checklist per story: outcome stated, dependencies resolved, acceptance testable,
   assets identified, governing ADRs cited, no open design question.
4. Give a verdict per story — ready, ready with conditions (named), or not ready (with the blocker).
5. Run the QA lead review over the set, then report and close.

## 3D asset reference matching

1. Load the multi-view reference set (`reference-set.json`) and its approval record before reviewing a 3D character or complex prop.
2. Require an approved front/side/back turnaround (plus head/hand details when they matter) with inferred or generated views marked `inferred` and given confidence; a lone single view is a plausibility check, not measurement evidence.
3. Compare each branch — body, head, hair, outfit, accessory — against its matching approved view at the same view, camera, pose and scale, plus one unexposed-angle render for characters and complex props.
4. Report missing branches, unapproved or mismatched views, and inferred-only coverage as unverified; never accept a review that pairs different viewpoints or dimensions. Do not copy the reference sheet into the game package without source provenance records.
5. When a character's proportions were fitted from measurements, check the named-control report (`dsh-img2threejs` `forge/stage4_review/character_control_fit.py`): controls have physical units, bounds, defaults and locks, locked controls stayed fixed, and accepted ± probes have before/after values and scores without degrading a protected region. A single-view fit is a plausibility check, not measurement evidence.
6. For every generated or imported 3D mesh, rig, animation or texture entering the package, require a source provenance record and an explicit `meshSource`/`generativeAssist` marker. A generated mesh must never be reported as procedural or hand-authored; reject a package that ships a `measurement-reference` GLB or an unreported generated asset, and require a `delivered-asset` provenance record when the generated mesh is itself the deliverable. License metadata in the record is optional.
7. Check part-and-revision verdicts from `production/qa/part-review-summary.md` (exported by `dsh-img2threejs` `forge/stage4_review/part_revision_review.py status --game-studio-out` after `append_review.py` writes `partReviewSummary`) or the spec's `partReviewSummary`: every part carries `REWORK` (visible difference), `UNVERIFIED` (missing view, screenshot or independent review) or `PASS` (no visible difference on the current revision), bound to the current render/model SHA-256. A `PASS` requires maker, an independent critic who inspected the original target before maker notes, and lead in order; changed render, model or reference hashes invalidate earlier verdicts and user exceptions. The exported summary carries the bound render/model/reference-set hashes and the unfinished checks of each carried exception; pass `--render-sha256`, `--model-sha256` and `--reference-set-sha256` to `status` to detect staleness.
8. Map these verdicts onto the existing stage gate without creating a new workflow: `REWORK` is `FAIL`, `UNVERIFIED` is `NOT ASSESSED` (or `CONCERNS` when scoped and named), and `PASS` is `PASS`. An `EXCEPTION-ACCEPTED` summary (a user-accepted unfinished draft) is `CONCERNS` with the named risk: copy the explicit `userReviewExceptions` entry (part, revision, accepted non-PASS verdict, reason and unfinished checks) into the review's `acceptedRisks` using the exact concern IDs/labels the phase gate reports, and carry it into the final artifact review. Never record an accepted draft as a quality `PASS`, never advance on `FAIL`, and never speak for an unconsulted reviewer.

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
