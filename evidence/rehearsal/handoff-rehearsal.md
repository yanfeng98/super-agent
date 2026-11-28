# Handoff chain end-to-end rehearsal

Run at: 2026-11-28T09:17:41.029Z

Isolated repository: `/tmp/handoff-rehearsal-SSLOfL/notes`

Every Ticket this run worked had its own linked worktree in that temporary repository. The design-session artifacts, the retrospective report and manifest, and each worker's change are rehearsal-authored stand-ins for the model sessions, so the run needs no API key; the import, dependency gates, dispatch, review and merge are the production code path. Approving a review and merging are 待主会话执行 (for the main Session to carry out) in a real deployment; this rehearsal calls the main Session's own tools as the stand-in, and nothing ran in the shared checkout. The temporary repository is removed when the test ends, so re-run the test to reproduce it.

## 1. Design session: spec and handoff manifest

- The design session committed `docs/specs/notes-cli/spec.md` and `docs/specs/notes-cli/superagent.yml`.
- Spec blob: 52ec234.

```text
$ git log -1 --format='%h %s'
ba17895 design: notes cli spec and handoff manifest

$ cat docs/specs/notes-cli/spec.md
# Notes CLI

The notes tool reads a note file and prints it in one canonical order.

## Tickets

### parser

- `parseNote("title: Buy milk")` returns `{ title: "Buy milk" }`.
- Blank lines are ignored.

### formatter (depends on parser)

- `formatNote(note)` renders keys in sorted order as `key: value` lines.

### cli (depends on formatter)

- `bin/notes.js <file>` reads the file and prints its formatted note.

$ cat docs/specs/notes-cli/superagent.yml
feature: notes-cli
spec: docs/specs/notes-cli/spec.md
tickets:
  - key: parser
    title: Add the note parser
    worktree_name: notes-parser
    depends_on: []
    acceptance:
      - parseNote turns key-value lines into an object.
      - Blank lines are ignored.
  - key: formatter
    title: Add the note formatter
    worktree_name: notes-formatter
    depends_on: [parser]
    acceptance:
      - formatNote renders keys in sorted order as key-value lines.
  - key: cli
    title: Add the notes command
    worktree_name: notes-cli
    depends_on: [formatter]
    acceptance:
      - bin/notes.js reads a file and prints its formatted note.
```

## 2. Manifest parsed into the ticket plan

- The manifest parsed into three entries in dependency order; the design session authored no Ticket.

```text
parser: depends_on=[] acceptance=2
formatter: depends_on=[parser] acceptance=1
cli: depends_on=[formatter] acceptance=1
```

## 3. Import creates Tickets and one authorization

- Imported feature `notes-cli`: created 3, reused 0.

```text
parser -> ffd914e68b5812bdeacae66109ab5264 (depends_on: [])
formatter -> 8fa7069028fcc93281429cc8c96f6c40 (depends_on: [parser])
cli -> 79efaa3cd2776a183d74711f6a092f52 (depends_on: [formatter])
```

- A repeated import created nothing and reused the same three Tickets.
- The import granted one authorization: operator via import.
## 4. Dependency gate

- Import of the unknown dependency manifest was refused whole.

```text
unknown-dependency: $.tickets[1].depends_on[1] refers to "missing", which is not a ticket key in this manifest
```

- Import of the dependency cycle manifest was refused whole.

```text
dependency-cycle: $.tickets[1].depends_on creates a dependency cycle: formatter -> parser -> formatter
```

- Start gate: only `parser` began; `formatter` and `cli` wait for their blockers to merge.

```text
started: parser
frontier: (none while parser runs)
```

## 5. One authorization dispatches the frontier

- After the import, the dispatch selected `parser` and nothing else.

```text
{
  "state": "running",
  "parallel": 1,
  "current": "parser",
  "frontier": [],
  "started": [
    "parser"
  ]
}
```

## 6. Independent review of each Ticket

- Approving a review and asking for the merge are 待主会话执行 (for the main Session to carry out) in a real deployment; this rehearsal calls that main Session's own tools, in the temporary repository.
- `parser` ended with a real workspace review: head `17777b97`, 1 commit(s), 2 changed file(s).

```text
commits: 17777b9 feat(notes): parse key-value note lines
files: A src/parse.js, A test/parse.test.js
```

- Merge before review was refused:

```text
The changes have no review yet; review them and approve them before merging
```

- `parser` approved through `orchestrator_ticket_review`; the decision covers the reviewed head `17777b97`.
- `formatter` ended with a real workspace review: head `99c022bb`, 1 commit(s), 2 changed file(s).

```text
commits: 99c022b feat(notes): format a note in sorted order
files: A src/format.js, A test/format.test.js
```

- Merge before review was refused:

```text
The changes have no review yet; review them and approve them before merging
```

- Merge after a changes-requested review was refused:

```text
A review by operator requested changes: "Add a fixture first"; address them and approve the review before merging
```

- `formatter` approved through `orchestrator_ticket_review`; the decision covers the reviewed head `99c022bb`.
- `cli` ended with a real workspace review: head `0bcd36b6`, 1 commit(s), 2 changed file(s).

```text
commits: 0bcd36b feat(notes): add the notes command
files: A bin/notes.js, A test/cli.test.js
```

- Merge before review was refused:

```text
The changes have no review yet; review them and approve them before merging
```

- `cli` approved through `orchestrator_ticket_review`; the decision covers the reviewed head `0bcd36b6`.
## 7. Merge after the review; the merge advances the frontier

- Each merge below is the main Session's `orchestrator_ticket_merge`, naming the Ticket by the display number a person reads in the panel.
- `parser` merged into `main` (named T-0001) at `17777b97`: 17777b9 feat(notes): parse key-value note lines.

```text
dispatch: state=running current=formatter frontier=(none) started=parser, formatter
```

- The merge started the next frontier entry: `formatter`.
- `formatter` merged into `main` (named T-0002) at `99c022bb`: 99c022b feat(notes): format a note in sorted order.

```text
dispatch: state=running current=cli frontier=(none) started=parser, formatter, cli
```

- The merge started the next frontier entry: `cli`.
- `cli` merged into `main` (named T-0003) at `0bcd36b6`: 0bcd36b feat(notes): add the notes command.

```text
dispatch: state=completed current=(none) frontier=(none) started=parser, formatter, cli
```

- Every entry started: the dispatch completed without any merge request from it.

```text
$ git log --oneline
0bcd36b feat(notes): add the notes command
99c022b feat(notes): format a note in sorted order
17777b9 feat(notes): parse key-value note lines
ba17895 design: notes cli spec and handoff manifest
401bcbf base
```

## 8. Retrospective environment entries

- The retrospective report and its manifest below are rehearsal-authored stand-ins, like the design session's; no retrospective session ran.
- The retro manifest imported as environment Tickets marked `retro`:

```text
add-check -> ab262f016440c63547e16fa72ad949b8 (source: retro, depends_on: [])
document-check -> 3c238775fff58d3f83bd350cac28f1a7 (source: retro, depends_on: [add-check])
```

- `add-check` passed the same review gate and merged; its merge started `document-check`, whose first Assignment started but which this run did not work, review, or merge.

```text
$ git log --oneline -1
797a3fb chore(notes): add the check script
```

## Findings and fixes

- Defect the rehearsal exposed: merging by display number through the main Session returned no Ticket record. The merge tool resolved the number for the merge but looked the Ticket up by the raw argument; it now resolves the reference once, and `tests/chat-tools.spec.ts` covers the display-number merge.
- Pre-existing failure found by running the package test suite, not by the rehearsal: `tests/cards.spec.ts` was already red on `main` at the branch point `7ca148bb8d`, where `masterPrompt` was 1,566 characters against its 1,400 limit because a redundant merge rule had been added. The duplicate sentence is gone and the size test guards it; the rehearsal neither introduced nor exposed this failure.
- Recorded, not fixed: `planHandoffImport` runs its spec-existence check only when the import read a manifest file (`location.path !== undefined`), so a manifest given as text skips it even though `Runtime.importHandoff` still passes the configured repository. The gate is `location.path`, not a missing repository; `tests/retro.spec.ts` relies on it by importing `tests/fixtures/handoff/checkout.yml` as text with a spec path that does not exist. Owner: the `planHandoffImport` change in `src/app/handoff-import.ts`, reported in review ticket 51c6bd44c3157e8f0e3af436076a1dda. Deciding whether a text manifest must name an existing repository-relative spec changes the import contract, so this branch leaves it unchanged.
- The chain's own gates are green after the two fixes.
- Reproduce with `pnpm exec vitest run tests/handoff-rehearsal.spec.ts` from `apps/web/native/dsh-superagent`; set `DSH_REHEARSAL_OUT` to write this record again.
