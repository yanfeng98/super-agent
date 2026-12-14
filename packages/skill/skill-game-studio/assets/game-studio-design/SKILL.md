---
name: game-studio-design
description: "Design a game system or a small change, section by section, with approval."
user-invocable: false
disable-model-invocation: true
---

Write the design before the implementation: a full system design for new mechanics, a quick design
spec for a small change. Both are approved section by section, and neither invents a decision the
person has not made.

## References

Another Game Studio skill named in this body is a packaged file, not a skill to load: read its `SKILL.md` and the heading this body names. Resolve a packaged reference path against this body's base directory: the catalog entry reports it when this body is loaded as a skill, and it is the directory containing this file when the body is read as a reference. Project paths under `design/`, `docs/` or `production/` resolve against the selected game workspace. Do not call the `skill` tool for another Game Studio skill. A reference that does not resolve is a missing reference: report the path and stop the workflow, and do not substitute a shorter flow or a guessed skill.

## Before any workflow

Read `game_studio_artifacts` with `view: settings` for the workflow tier and `docs.density` (terse,
balanced or thorough) and `view: design` for which sections the existing documents already cover. Read
the concept, the systems index and the governing ADRs before writing a word.

The pinned upstream procedure is readable with `view: reference`, `reference: workflow:<name>`, which
also carries the section templates.

Document structure checks ship read-only under `checks/`: `check_docs.py <docs>` reports feature-index
and folder findings, and `--strict` turns warnings into exit 1. A run that cannot inspect the folder
reports exit 2 instead of passing.

## design-system

1. Parse the request and validate the system against the systems index; a system that is not in the
   index is added there first, as a decision.
2. Gather context: concept, pillars, governing ADRs, dependent systems, entity registry.
3. Create the file skeleton from the template with its required sections.
4. Author one section per approval: overview, core loop, rules and formulas, data model, edge cases,
   tuning knobs, dependencies, acceptance. State values as ranges with the intent behind them.
5. Validate after the last section: cross-references resolve, tuning knobs are listed where the balance
   workflow will look for them, and no section contradicts another.

## quick-design

1. Classify the change: tuning, feature, content, or structural — the class decides how much design is
   needed.
2. Scan the context the change touches: the system's design, its data, its tests.
3. Draft the quick design spec: the change, the reason, the affected systems and values, the risk, the
   acceptance, and what is deliberately out of scope.
4. A structural change is escalated to `design-system`; quick-design does not carry a new system.

## Upstream reference

The pinned upstream instruction for every workflow this skill routes is one `game_studio_artifacts` call away:
`view: reference`, `reference: workflow:<name>`. Read it when the guidance above does not settle a step — it
carries the original procedure, checklists, thresholds and tool commands, mapped onto DSH tools and approval.

- `design-system` → `workflow:design-system`
- `quick-design` → `workflow:quick-design`
