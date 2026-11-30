# Design host-writes evidence (slice 5 redo, B plan)

Run from the ticket branch in an isolated DSH Web instance: a temporary `DSH_HOME`, the `local` Source on with the
operator allowed, and a throwaway git repository seeded with `AGENTS.md`, `GLOSSARY.md`, this repository's
`.agents/notes/README.md` and `docs/i18n/README.md`, and a `README.md`. The model was the deployment default,
`opencode-go` / `deepseek-v4.1-flash`. No Feishu account, live Superagent state or private content was involved. The
temporary home, repository, worktrees and Session logs were removed after the captures.

## Panel before and after

The panel-visible change is the text of the Design session's built-in prompt, shown by **Settings → Prompts → Full
prompt → Design session (Executor)**. Both captures use the same prompt panel, viewport 1440×900, default light theme
and the same scroll anchor (`Stop only at the interview's questions and at the slicing granularity confirmation.`).

| Revision | Capture |
| --- | --- |
| Ticket base (`main` at this branch's fork point, built from the main checkout) | `before-design-host-writes-design-work.png` — the design session "Record each confirmed decision", "Write each artifact as soon as it is settled" and "Commit the design documents on this Ticket's branch." |
| Ticket branch `agent/design-host-writes-b70751de5993` carrying this change, built native package | `after-design-host-writes-design-work.png` — "You write no file and run no git. Submit one complete artifact with `orchestrator_design_submit`; the host validates it, writes it at its fixed path and commits exactly it on this Ticket's branch." |

The design session's tool set is the other panel-visible surface through the session request, not through the prompt
panel: the before revision could write and run commands; the after revision cannot (see the tool list below).

## A real design: structured content in, host-written artifacts out

Design Ticket `360cc833be765e6ad8f01135396a73bf`, title `给这个仓库做一个离线搜索，只搜仓库里的 Markdown 文档。`, was
opened by typing `设计：给这个仓库做一个离线搜索，只搜仓库里的 Markdown 文档。` in the orchestration Session. The
design session asked one interview question, the person answered with the confirmed decisions, the session submitted
`kind: glossary`, `kind: adr` and `kind: spec`, proposed two slices, and after the person confirmed the granularity it
submitted `kind: manifest` and reported `ready`. The host validated each submission, wrote it at a fixed path and
committed exactly those files. `run-state.json` records the request, the answer, the proposal, the conclusion, the merge,
the import, the tool list and counts, and the commit log.

### The design session had no file or shell tool

The Session's first model request declared exactly these tools (from the persisted Session log):

```
glob, grep, orchestrator_ack, orchestrator_design_submit, orchestrator_read, orchestrator_report,
orchestrator_thread_follow, orchestrator_thread_unrelated, orchestrator_trigger_handback, read, read_image, skill, todo_write
```

It used only `glob` (8 calls), `read` (11), `orchestrator_read` (3), `orchestrator_report` (3) and
`orchestrator_design_submit` (6). No `write`, `edit`, `bash`, `pwsh`, shell-job or subagent tool was declared or called,
so the design session could not write a file or run git; the host's `orchestrator_design_submit` was the only path from
its content to the branch. `tests/design-handoff.spec.ts` pins the allow list, and `tests/design-artifacts.spec.ts` pins
that an incomplete submission and a path-shaped feature slug write nothing.

### The host wrote and committed every artifact

The branch's commits, all by the host identity (`dsh-superagent <dsh-superagent@localhost>`):

```
e156272 docs: add design glossary terms (Offline Markdown search, In-scope Markdown file, Match line, Search index, Index refresh)
4c37cf3 docs: record External derived SQLite index for offline Markdown search
24a7618 docs: specify offline-markdown-search
21fe7ae docs: hand off offline-markdown-search
f86bd7d docs(superagent): record the PR body for 给这个仓库做一个离线搜索，只搜仓库里的 Markdown 文档。
```

The branch holds the complete set at fixed paths:

- `docs/specs/offline-markdown-search/spec.md` with the seven eng-to-spec sections;
- `GLOSSARY.md` with five first-seen terms in its existing English/Chinese/`_Avoid_` format;
- `.agents/notes/implemented/process/2026-11-30-external-derived-sqlite-index-for-offline-markdown-search.{md,zh.md,i18n.yaml}`,
  a complete Agent Note triplet with language-switch lines and the pairing record;
- `docs/specs/offline-markdown-search/superagent.yml`, with exactly `feature`, `spec` and `tickets`, each ticket with
  exactly `key`, `title`, `worktree_name`, `depends_on` and `acceptance`, blockers first.

### One line, then only the requester's exact replies move it

The host stated the manifest's own count and frontier (`after-design-host-writes-conclusion.png`):

> 设计完成：共 2 个切片，最先能做的是 `index-and-query`；回复「合并」把设计产物并入 main，再回复「按清单做」开始。

- A decoy `那就开始吧` imported nothing (`run-state.json` `decoy`: no import, one Ticket).
- `按清单做` before the merge imported nothing and answered that `合并` comes first (`importBeforeMerge`: no import, one
  Ticket).
- The exact `合并` merged the design branch into `main` for the requester `local:operator`, fast-forward, recording the
  seven files and the head in `run-state.json` (`after-design-host-writes-merged.png`). The
  ordinary merge tool was also attempted by the main Session in the same turn; it refused with "A design Ticket merges
  only on the requester's exact 合并 reply", and the host's design merge landed.
- The exact `按清单做` then imported the landed manifest: `created: 2`, `reused: 0`, in dependency order
  `index-and-query` then `command-line`; the frontier Ticket started and `command-line` stayed behind its
  `start_after` edge (`run-state.json` `tickets`; `after-design-host-writes-imported.png`).

The ordinary handoff import also refused the design Ticket's manifest in the same run ("belongs to design Ticket"), so
only the requester's exact reply created the Tickets and recorded the import on the design Ticket.

## Tests that pin the rest of the requirements

- `tests/design-artifacts.spec.ts`: a complete spec, glossary, ADR triplet and manifest are written and committed; an
  empty spec section, a duplicate glossary term, a loose list/relative link/heading in an ADR and a bad manifest entry
  are refused before anything is written; a failed commit restores the previous files; a generated ADR sidecar equals
  the repository pairing gate's record.
- `tests/design-handoff.spec.ts`: only the whole-message `合并`/`按清单做` (optionally after mentions) are commands; a
  path-shaped feature slug cannot name a path; abandoning a design keeps the host-written glossary; a ready report
  without the host's manifest is refused; a design Ticket's ordinary merge and the ordinary import of its manifest are
  refused; only the requester moves a handoff; the import waits for the merge; the landed manifest must match the
  conclusion; and a decoy wording imports nothing.

## Reproduce

1. Build the package: `pnpm --filter dsh-superagent run build`.
2. Create a throwaway repository with `AGENTS.md`, `GLOSSARY.md` (with a `## Terms` section), `.agents/notes/README.md`,
   `docs/i18n/README.md` and a `README.md`, committed on `main`.
3. Seed an isolated home with the local Source on and the operator allowed:
   `pnpm exec tsx evidence/seed-design-relay.ts <home> <repository> <workRoot>`.
4. Copy this installation's `profiles` into `<home>/profiles`, and start from the checkout with
   `DSH_HOME=<home> OPENCODE_GO_API_KEY=… node --import tsx/esm apps/cli/src/bin.ts web --no-open --port 0`.
5. Run `node evidence/design-host-writes-qa.mjs "<url>?token=…" evidence/design-host-writes <stateFile>
   <repository> <workRoot> <home>/state/superagent/orchestrator.sqlite`; it opens the main Session explicitly, sends
   the design request (or attaches to the open design Ticket), answers the interview and the proposal, then sends the
   decoy, the early import, `合并` and `按清单做`, and writes `run-state.json` and the captures.
6. Run `node evidence/capture-design-host-writes-prompt.mjs "<url>?token=…" evidence/after-design-host-writes` against
   this branch and `evidence/before-design-host-writes` against the base build.
