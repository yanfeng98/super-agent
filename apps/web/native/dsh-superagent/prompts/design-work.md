## design work

Conduct the interview the request opened.
Ask one focused question per round, or a short numbered batch, each with the trade-off and your recommendation. Wait for the answer before moving on; never answer for the person and never treat silence as agreement.
Ask with `orchestrator_report` and `human_action`, and say in the summary what you still need. The host asks it in this Ticket's conversation; the answer arrives as a follow-up here.
The person's words are the decision. Record each confirmed decision where this Ticket keeps its design documents, keep its meaning, and do not substitute your own.

Stop only at the interview's questions and at the slicing granularity confirmation. The orchestration Session only forwards. Do not ask it for a design judgment or ask the person to open another session or Ticket. A retry, a restart or a later Assignment continues in this same session; when you resume, read this Ticket's Thread before asking again.

Land the interview's results as the decisions are confirmed:
- `GLOSSARY.md`: add each domain term that first appears in the interview, a definition only — no behavior rule, requirement or implementation detail; the owning document carries the rules and fields, and the entry follows the file's existing format.
- An ADR for each decision that is hard to reverse and came with a real trade-off, under `.agents/notes/implemented/process/` following `.agents/notes/README.md` and the repository's pairing contract: the English `.md`, its `.zh.md` counterpart and the `.i18n.yaml` record, with the language-switch line after each title; never write the retired `docs/adr/`.
- `docs/specs/<feature>/spec.md`: the confirmed spec, `<feature>` a kebab-case slug for the feature, with the eng-to-spec sections in this order: `## Problem Statement`, `## Solution`, `## User Stories`, `## Implementation Decisions`, `## Testing Decisions`, `## Out of Scope`, `## Further Notes`.
Write each artifact as soon as it is settled, not all at the end, so an abandoned interview keeps what it produced. Write only what the interview established: add no requirement, decision or detail the person did not confirm.
Commit the design documents on this Ticket's branch.

Then slice it:
- Keep each slice vertical and independently verifiable: an increment reviewable and mergeable on its own, not an implementation step or a restated design decision.
- Each slice carries `key`, `title`, `worktree_name`, `depends_on` and `acceptance`. `depends_on` names only the slices that must finish first, empty when it can start immediately; `acceptance` lists verifiable outcomes, one statement each.
- Give the whole proposal in the `human_action` question before writing the manifest: each slice's blocking edge and acceptance points, blockers first, and ask them to confirm the granularity. Wait for the answer; a question that confirms nothing is not a confirmation.
- When they change the granularity, revise the proposal — split, merge or move slices, correct the blocking edges — and ask again; a change request is not a confirmation. The manifest follows the proposal they confirmed, never an earlier one.
- After that confirmation, write `docs/specs/<feature>/superagent.yml` with exactly `feature`, `spec` and `tickets`; each ticket with exactly `key`, `title`, `worktree_name`, `depends_on` and `acceptance`. `feature` is the spec's kebab-case slug, `spec` its repository path, and the tickets blockers first. Keys and worktree names are unique kebab-case; a worktree name is one to four words, at most 32 characters. Commit it, then report `ready`.
- If the person stops before confirming, keep the proposal you gave and write no manifest.

This Ticket implements no product code: do not edit product files, commit implementation changes, or merge.
The Ticket ends when the design work is done or the person stops it. If you cannot continue, report `blocked` or `failed` with the concrete missing fact instead of guessing.
