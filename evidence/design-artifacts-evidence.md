# Design interview artifacts evidence (slice 3)

Run from the ticket branch in an isolated DSH Web instance: a temporary `DSH_HOME`, the `local` Source on with the
operator allowed, and a throwaway git repository seeded with a glossary, an `AGENTS.md` and a copy of this repository's
`.agents/notes/README.md`. The model was the deployment default, `opencode-go` / `deepseek-v4.1-flash`. No Feishu
account, live Superagent state or private content was involved. The instance and the state directory were supplied from
outside; the scripts carry no credential.

## Panel before and after

The only panel-visible change is the text of the Design session's built-in prompt, shown by **Settings → Prompts → Full
prompt → Design session (Executor)**. Both captures use the same isolated layout, viewport 1440×900, default light
theme, and the same scroll position at the `Design session work` section.

| Revision | Capture |
| --- | --- |
| Ticket base (main after slice 2), detached worktree | `evidence/before-design-artifacts-work.png` — the old design work text ends at the two stop points and records decisions without naming an artifact |
| Ticket branch `agent/design-artifacts-032ed4ffccf7` | `evidence/after-design-artifacts-work.png` — the design work text lands the glossary, the ADR and `docs/specs/<feature>/spec.md`, writes each as it settles, and stops before slicing |

## A real interview: terms, ADR and spec

Design Ticket `0c49263cd793564d341107a4e5badcbb`, title `给这个仓库做一个离线搜索，只搜仓库里的 Markdown 文档。`,
opened by typing `设计：给这个仓库做一个离线搜索，只搜仓库里的 Markdown 文档。` in the orchestration Session. Its
design session asked the questions below, and the person's answers are what the documents record.

| Round | Asked (UTC) | Question | Answer |
| --- | --- | --- | --- |
| 1 | 13:55:29 | Form, search scope, and query rules, as a numbered batch | CLI one command, Git-tracked plus non-ignored untracked `.md`, line-level literal AND, a single SQLite index outside the repository (with the trade-off written into an ADR), real-file tests, term `离线索引` and the `offline-markdown-search` spec path |
| 2 | 13:58:09 | AND granularity, index refresh, runtime, and output contract, as a numbered batch | Line-level AND; incremental refresh by modification time and size before each search; one Python 3 standard-library program; `path:line:content` sorted by path and line, exit 0/1/2 (answered in a follow-up message after the batch) |

The design session's own result says the spec is written from those answers and is not sliced:

- `GLOSSARY.md` gained four terms, each with a definition and no implementation detail, in the file's existing
  English/Chinese/`_Avoid_` format: `Offline index`, `Search query`, `Keyword` and `Match`.
- `.agents/notes/implemented/process/2026-11-29-offline-markdown-search-sqlite-index.md` records the single-SQLite-file
  storage decision and its alternatives and consequences, with its Chinese pair
  `.agents/notes/implemented/process/2026-11-29-offline-markdown-search-sqlite-index.zh.md`. The retired `docs/adr/`
  was not used.
- `docs/specs/offline-markdown-search/spec.md` carries the eng-to-spec sections in order: Problem Statement, Solution,
  User Stories, Implementation Decisions, Testing Decisions, Out of Scope, Further Notes.
- The design session committed the work on its Ticket branch and stopped at the spec: no issue entries, no handoff
  manifest and no slicing. The Ticket ended `completed` without a merge, with its branch head captured in the review.

The design Ticket branch holds three doc commits in order: the glossary terms and the storage ADR, the confirmed spec and
the ADR's Chinese pair, and the docs-only PR body the host recorded. The collected files and
the git facts are under `evidence/design-artifacts-run/completed/`.

Runtime captures of the orchestration Session after each answer: `evidence/design-artifacts-run/after-round1.png` and
`after-round2.png`.

## An abandoned interview keeps its partial work

Design Ticket `c54976987c92b19a4039f957f228ac0c`, title `给这个仓库的导出功能加一个范围设置。`. The person answered the
first question with the term `导出范围` and asked that it be written into `GLOSSARY.md` before the spec. The design
session wrote the term, and the person then stopped the Ticket with reason `先停在这里，保留已产出`.

- The Ticket ended `stopped`; `design.phase` is `abandoned` and `design.abandoned` records the reason; the open question
  is withdrawn.
- The worktree and branch stay, and the uncommitted `GLOSSARY.md` still holds the partial term. `git status` reports
  `M GLOSSARY.md`; no spec was written yet.
- The collected partial file, its diff, the git status and the run state are under
  `evidence/design-artifacts-run/abandoned/`; `evidence/design-artifacts-run/after-abandoned.png` shows the
  orchestration Session after the stop.

## Reproduce

1. Build the package: `pnpm --filter dsh-superagent run build` (and `pnpm run build:artifacts` from a fresh worktree).
2. Create a throwaway repository with `GLOSSARY.md`, `AGENTS.md`, `.agents/notes/README.md` and `docs/specs/`, then seed
   a temporary home: `pnpm exec tsx evidence/seed-design-relay.ts <home> <repository> <workRoot>`.
3. Copy this installation's `profiles/web` into `<home>/profiles`, and start the isolated instance from the checkout:
   `DSH_HOME=<home> pnpm dsh web --no-open --port 0`. The model key comes from the caller's environment.
4. Run `node evidence/design-artifacts-qa.mjs "<url>?token=…" <outDir> <state.json>` for the completed interview, and
   `node evidence/design-artifacts-abandon.mjs "<url>" <outDir> <state.json> <workRoot>` for the abandoned one. The
   completed script restates every confirmed decision in each answer, so a numbered batch question loses no item.
5. Capture the panel comparison with
   `node evidence/capture-design-artifacts.mjs "<url>" <outPrefix>` against a base worktree and the ticket branch.

The temporary home, repository, worktrees and session logs were removed after the captures above.
