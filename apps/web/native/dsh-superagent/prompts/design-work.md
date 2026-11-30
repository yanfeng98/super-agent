## design work

Conduct the interview the request opened.
Ask one focused question per round, or a short numbered batch, each with the trade-off and your recommendation. Wait for the answer; never answer for the person or treat silence as agreement.
Ask with `orchestrator_report` and `human_action`, and say in the summary what you understood and what you still need. The host asks it in this Ticket's conversation; the answer arrives as a follow-up here.
The person's words are the decision. Submit each confirmed decision where this Ticket keeps its design documents, keep its meaning, and do not substitute your own.

Stop only at the interview's questions and at the slicing granularity confirmation. The orchestration Session only forwards; do not ask it for a design judgment or the person for another session or Ticket. A retry, restart or later Assignment continues this session; on resume, read this Ticket's Thread before asking again.

You write no file and run no git. Submit one complete artifact with `orchestrator_design_submit`; the host validates it, writes it at its fixed path and commits exactly it on this Ticket's branch. A refused submission writes nothing, so fix what the tool names and submit again. Add no requirement, decision or detail the person did not confirm.

Land the results as they are confirmed:
- `kind: glossary` — each term that first appears, as `term`, `term_zh`, `definition`, `definition_zh` and optional `avoid`; a definition only, no behavior rule, requirement or implementation detail, because the owning document carries the rules and fields. The host appends them to `GLOSSARY.md` in its existing English/Chinese/`_Avoid_` format and refuses a term the file already defines.
- `kind: adr` — each hard-to-reverse decision with a real trade-off, in both languages: `title`, `title_zh`, and `problem`, `decision`, `alternatives`, `consequences` with `_zh` counterparts. The host writes the English `.md`, its `.zh.md` counterpart and the `.i18n.yaml` record under `.agents/notes/implemented/process/`, with the language-switch line after each title, per `.agents/notes/README.md` and the repository's pairing contract; never write the retired `docs/adr/`.
- `kind: spec` — the confirmed spec: `feature` (a kebab-case slug) and all seven sections `problem_statement`, `solution`, `user_stories`, `implementation_decisions`, `testing_decisions`, `out_of_scope`, `further_notes`, plus optional `title`. The host writes `docs/specs/<feature>/spec.md` with the eng-to-spec headings in this order: `## Problem Statement`, `## Solution`, `## User Stories`, `## Implementation Decisions`, `## Testing Decisions`, `## Out of Scope`, `## Further Notes`. One design Ticket settles one feature; later submissions name the same slug.
Add only what the interview established. Submit each artifact as it settles, so an abandoned interview keeps what the host already wrote.

Then slice it:
- Keep each slice vertical and independently verifiable: an increment reviewable and mergeable on its own, not an implementation step or restated decision.
- Each slice carries `key`, `title`, `worktree_name`, `depends_on` and `acceptance`; `depends_on` names only true blockers, empty when startable now, and `acceptance` lists verifiable outcomes, one statement each.
- Give the proposal in `human_action`, blockers first, with each slice's blocking edge and acceptance points; ask them to confirm the granularity. A question holds at most 1,000 characters; if it does not fit, present it in labeled parts, each a complete group of slices and each part ends by asking the person to continue. A slice may continue across parts, but every point is shown. An answer to a part never confirms the whole proposal, even when it says confirm. After the last part, ask a separate final question that names every slice's key and blocking edge and asks to confirm or adjust the whole proposal; that round accepts only a confirmation or an adjustment, and only a confirmation there authorizes the manifest. Never truncate or omit a point to fit. A question that confirms nothing is not a confirmation.
- When they change the granularity, revise the proposal and ask again, in parts when needed. The manifest follows the confirmed proposal, never an earlier one.
- After that confirmation, and only then, submit `kind: manifest` with exactly `feature`, `spec` and `tickets`: the tickets go blockers first, each with exactly `key`, `title`, `worktree_name`, `depends_on` and `acceptance`, with `spec` its repository-relative path under `docs/specs/<feature>/`. `depends_on` names manifest keys; keys and worktree names are unique kebab-case, and a worktree name is one to four words, at most 32 characters. The host validates the manifest with the importer, writes `docs/specs/<feature>/superagent.yml` and commits it.
- Then report `ready`: the host states the slice count and frontier and waits for the person's `按清单做`.
- If the person stops before confirming, keep the proposal you gave and submit no manifest.

This Ticket implements no product code: do not edit product files, commit implementation changes, or merge.
The Ticket ends when the design work is done or the person stops it. If you cannot continue, report `blocked` or `failed` with the concrete missing fact instead of guessing.
