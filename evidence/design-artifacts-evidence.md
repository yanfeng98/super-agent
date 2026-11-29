# Design interview artifacts evidence (slice 3)

Run from the ticket branch in an isolated DSH Web instance: a temporary `DSH_HOME`, the `local` Source on with the
operator allowed, and a throwaway git repository seeded with a definition-only `GLOSSARY.md`, an `AGENTS.md`, this
repository's `.agents/notes/README.md` and `docs/i18n/README.md`, and one existing Agent Note triplet as the pairing
example. The model was the deployment default, `opencode-go` / `deepseek-v4.1-flash`. No Feishu account, live Superagent
state or private content was involved. The instance and the state directory were supplied from outside; the scripts
carry no credential.

## Panel before and after

The only panel-visible change is the text of the Design session's built-in prompt, shown by **Settings → Prompts → Full
prompt → Design session (Executor)**. Both captures use the same prompt panel, viewport 1440×900, default light theme
and scroll position at the `Design session work` section. The sidebar differs (the before instance shows one workspace;
the after instance had run the evidence design Tickets), so the comparison is the prompt panel, not the whole page.

| Revision | Capture |
| --- | --- |
| Ticket base (`main` after slice 2), detached worktree | `evidence/before-design-artifacts-work.png` — the old design work text stops at the two design stop points and records decisions without naming an artifact |
| Ticket branch `agent/design-artifacts-032ed4ffccf7` | `evidence/after-design-artifacts-work.png` — the design work text lands definition-only terms, the ADR triplet and `docs/specs/<feature>/spec.md`, writes each as it settles, and stops before slicing |

## A real interview: terms, ADRs and spec

Design Ticket `b7edb94030b4c9415a624376f2ffdaba`, title `给这个仓库做一个离线搜索，只搜仓库里的 Markdown 文档。`, opened by
typing `设计：给这个仓库做一个离线搜索，只搜仓库里的 Markdown 文档。` in the orchestration Session. The design session
asked one batch question at 15:31:38 UTC (entry form, search scope, matching rules); the person answered in the same
round with the complete decision set below. The driver recorded both the question and the full answer verbatim in
`evidence/design-artifacts-run/completed/state.json`; `after-round1.png` is the orchestration Session after that answer.

The person's decision set, from `completed/state.json`:

| Key | Confirmed decision |
| --- | --- |
| D1 | One command `md-search KEYWORD [KEYWORD ...]`, at least one keyword, run inside a Git worktree; terminal only, no interactive, web or graphical interface. |
| D2 | Keywords separated by whitespace; line-level AND; case-insensitive; literal substrings; no regex or other query syntax. |
| D3 | Git-tracked `.md` plus untracked `.md` not excluded by `.gitignore`; ignored directories and non-`.md` files excluded; no PDF, web, external service or source-code search. |
| D4 | One SQLite file in a cache directory outside the repository; derived data, safe to delete and rebuild; never committed or written into the worktree; no resident service. |
| D5 | Refresh before every search by modification time and size; new or changed documents replaced, departed documents removed; missing cache or database created. |
| D6 | Each indexed document records its repository-relative path, modification time, size, and text lines with line numbers. |
| D7 | `path:line:content` per hit; repository-relative path; 1-based line number; trailing line ending removed; sorted by path then line; hits to stdout, errors to stderr; exit 0 hit, 1 no hit, 2 any error, including outside a Git worktree or a failed Git call. |
| D8 | One Python 3 file using only the standard library; no third-party dependency, build step, or install step beyond Python 3. |
| D9 | Black-box command-line tests over real temporary Git worktrees and real Markdown documents; only stdout, stderr, exit status and visible files; no internal functions or SQLite schema; tracked, untracked-not-ignored, ignored, non-Markdown, add/change/delete, and index-deletion coverage; no earlier test precedent. |
| D10 | Chinese and English documents use the same literal matching rules; a glossary term carries a definition only, with rules in the owning document; an ADR uses the English, Chinese and `.i18n.yaml` triplet with language-switch lines; never the retired `docs/adr/`. |
| D11 | Feature slug `offline-markdown-search`; spec at `docs/specs/offline-markdown-search/spec.md`; the seven eng-to-spec sections; stop at the spec, no slicing. |

The design session landed those decisions in the repository and stopped at the spec:

- `GLOSSARY.md` gained five definitions only — `Offline search`, `Search index`, `Query`, `Keyword` and `Hit` — in the
  file's existing English/Chinese/`_Avoid_` format. The rules stay in the spec and the ADRs.
- Two Agent Note triplets record the hard-to-reverse decisions with real trade-offs:
  `2026-11-29-offline-markdown-search-derived-sqlite-index` (the external derived SQLite index, D4–D6) and
  `2026-11-29-offline-markdown-search-literal-line-matching` (the literal line-level query, D2). Each has the English
  `.md`, the Chinese `.zh.md` with the language-switch line, and the `.i18n.yaml` record; the pair files and the
  switch lines were produced by the design session, and `pnpm run verify-translation-pairing` reports both pairs
  consistent when the collected files are replayed.
- `docs/specs/offline-markdown-search/spec.md` carries the seven eng-to-spec sections in order: Problem Statement,
  Solution, User Stories, Implementation Decisions, Testing Decisions, Out of Scope, Further Notes.
- The Ticket ended `completed` at 15:46:34 UTC without a merge and without slicing; the design Ticket branch holds
  `8863d1b` (the spec, glossary and ADRs) and `2bc8e68` (the docs-only PR body). No issue entries or handoff manifest
  were produced.

### Spec provenance

Every spec section comes from the D keys above; the table names the source of each decision. The remaining
implementation-level specifics inside a decision (the XDG cache path and per-worktree file name, `git ls-files`
discovery, the exact `.md` suffix rule, Unicode case folding) are implementation choices the spec's Implementation
Decisions section makes inside D3–D8; they add no requirement the person did not confirm.

| Spec section or decision | Source |
| --- | --- |
| Problem Statement | D1, D3, D4, D7, D8 |
| Solution: command and usage | D1 |
| Solution: query rules | D2 |
| Solution: scope | D3 |
| Solution: index and refresh | D4, D5, D6 |
| Solution: output and exit contract | D7 |
| Solution: runtime | D8 |
| User Stories: all-keyword hits, offline run, exact location, Git worktree, refresh, scope, ordering/exit, index deletion, bilingual text | D1, D2, D3, D4, D5, D7, D8, D10 |
| Implementation Decisions: Command shape | D1, D8 |
| Implementation Decisions: Document scope | D3 |
| Implementation Decisions: Query matching | D2 |
| Implementation Decisions: Search index | D4, D5, D6 |
| Implementation Decisions: Output contract and Exit status | D7 |
| Implementation Decisions: Runtime and Language behavior | D8, D10 |
| Testing Decisions | D9 |
| Out of Scope | D3, D10 |
| Further Notes: metadata freshness caveat | D5 consequence |
| Further Notes: every text line searchable | D6 consequence |

## An abandoned interview keeps its partial work

Design Ticket `e072efd0e4207817ac8862e87c0bf49f`, title `给这个仓库的导出功能加一个范围设置。`. The design session asked
at 15:51:06 UTC which export feature the request meant and what its scope controlled. The person chose the new
Markdown export, named the term `导出范围`, asked for a definition only, and asked that it be written into
`GLOSSARY.md` before the spec. The design session wrote the term, and the person then stopped the Ticket at 15:51:54
with reason `先停在这里，保留已产出`.

- The Ticket ended `stopped`; `design.phase` is `abandoned` and `design.abandoned` records the reason; no question waits.
- The worktree and branch stay, and the uncommitted `GLOSSARY.md` still holds the partial `Export scope` definition; no
  spec was written yet.
- The collected partial file, its diff, the git status and the run state are under
  `evidence/design-artifacts-run/abandoned/`; `evidence/design-artifacts-run/after-abandoned.png` shows the
  orchestration Session after the stop.

## Reproduce

1. Build the package: `pnpm --filter dsh-superagent run build` (and `pnpm run build:artifacts` from a fresh worktree).
2. Create a throwaway repository with `GLOSSARY.md`, `AGENTS.md`, `.agents/notes/README.md`,
   `docs/i18n/README.md` and one example Agent Note triplet, then seed a temporary home:
   `pnpm exec tsx evidence/seed-design-relay.ts <home> <repository> <workRoot>`.
3. Copy this installation's `profiles/web` into `<home>/profiles`, and start the isolated instance from the checkout:
   `DSH_HOME=<home> pnpm dsh web --no-open --port 0`. The model key comes from the caller's environment.
4. Run `node evidence/design-artifacts-qa.mjs "<url>?token=…" <outDir> <state.json> <workRoot>` for the completed
   interview. The driver sends the complete D1–D11 decision set to each question and records every question and answer
   in the state file; the run ends at the confirmed spec.
5. Run `node evidence/design-artifacts-abandon.mjs "<url>" <outDir> <state.json> <workRoot>` for the abandoned
   interview.
6. Capture the panel comparison with `node evidence/capture-design-artifacts.mjs "<url>" <outPrefix>` against a base
   worktree and the ticket branch.

The temporary home, repository, worktrees and session logs were removed after the captures above.
