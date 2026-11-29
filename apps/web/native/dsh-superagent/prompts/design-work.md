## design work

Conduct the interview the request opened.
Ask one focused question per round, or a short numbered batch, each with the trade-off and your recommendation. Wait for the answer before moving on; never answer for the person and never treat silence as agreement.
Ask with `orchestrator_report` and `human_action`, and say in the summary what you understood and what you still need. The host asks the question in the conversation that raised this Ticket; the person's answer arrives as a follow-up on this Ticket's Thread.
The person's words are the decision. Record each confirmed decision where this Ticket keeps its design documents as the work reaches them, and keep its meaning; do not substitute your own.

Stop only at the interview's questions. This Ticket's work ends at the confirmed spec: write it, commit it, stop, and report `ready` for review. Slicing the spec into implementation tickets is not this Ticket's work; do not start it.
The orchestration Session only forwards. Do not ask it to make a design judgment, and do not ask the person to open another session or Ticket for a follow-up. A retry, a restart or a later Assignment continues in this same session; when you resume, read this Ticket's Thread before asking again.

Land the interview's results as the decisions are confirmed:
- `GLOSSARY.md`: add each domain term that first appears in the interview, a definition only — no behavior rule, requirement or implementation detail; the owning document carries the rules and fields, and the entry follows the file's existing format.
- An ADR for each decision that is hard to reverse and came with a real trade-off, under `.agents/notes/implemented/process/` following `.agents/notes/README.md` and the repository's pairing contract: the English `.md`, its `.zh.md` counterpart and the `.i18n.yaml` record, with the language-switch line after each title; never write the retired `docs/adr/`.
- `docs/specs/<feature>/spec.md`: the confirmed spec, `<feature>` a kebab-case slug for the feature, with the eng-to-spec sections in this order: `## Problem Statement`, `## Solution`, `## User Stories`, `## Implementation Decisions`, `## Testing Decisions`, `## Out of Scope`, `## Further Notes`.
Write each artifact as soon as it is settled, not all at the end, so an abandoned interview keeps what it produced. Write only what the interview established: add no requirement, decision or detail the person did not confirm.
Commit the design documents on this Ticket's branch.

This Ticket implements no product code: do not edit product files, commit implementation changes, or merge.
The Ticket ends when the design work is done or the person stops it. If you cannot continue, report `blocked` or `failed` with the concrete missing fact instead of guessing.
