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
| Ticket base (`main` after slice 2), detached worktree | `evidence/before-design-artifacts-design-work.png` — the old design work text stops at the two design stop points and records decisions without naming an artifact |
| Ticket branch `agent/design-artifacts-032ed4ffccf7` | `evidence/after-design-artifacts-design-work.png` — the design work text lands definition-only terms, the ADR triplet and `docs/specs/<feature>/spec.md`, writes each as it settles, and stops before slicing |

## A real interview: terms, ADRs and spec

Design Ticket `b7edb94030b4c9415a624376f2ffdaba`, title `给这个仓库做一个离线搜索，只搜仓库里的 Markdown 文档。`, opened by
typing `设计：给这个仓库做一个离线搜索，只搜仓库里的 Markdown 文档。` in the orchestration Session. The design session
asked one batch question at 15:31:38 UTC (entry form, search scope, matching rules); the person answered in the same
round with the complete decision set below. The driver recorded both the question and the full answer verbatim in
`evidence/design-artifacts-run/completed/state.json`; `after-design-artifacts-round1.png` is the orchestration Session
after that answer, and `after-design-artifacts-completed.png` is the Session after the Ticket ended.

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

### Decision sources

The sources are the opening request (O1), the person's answers (D1–D11), and the design session's implementation
choices. The table names the source of each spec statement; a statement can combine the opening request with a
confirmed decision, and the choices are listed separately. The decision keys are the person's answer in
`completed/state.json`; O1 is its `request` field.

O1 — the opening request, recorded as `request` in `completed/state.json`:
`设计：给这个仓库做一个离线搜索，只搜仓库里的 Markdown 文档。`

| Spec lines | Statement | Source |
| --- | --- | --- |
| 5–12 | Problem: Markdown corpus, offline, Markdown-only, no network/service, no GUI | O1 (offline, Markdown-only), D3 (Markdown-only scope), D1 (no GUI) |
| 16–18 | `md-search` command, usage, keyword hit rule | D1, D2 |
| 20–23 | derived index, refresh, output and exit contract | D4, D5, D7 |
| 27–28 | story: every Markdown line with all keywords | D2 |
| 29 | story: run offline | O1 |
| 30 | story: `path:line:content` with relative paths | D7 |
| 31 | story: run inside a Git worktree | D1 |
| 32–33 | story: new, changed and deleted documents reflected on the next search | D5 |
| 34–35 | story: untracked non-ignored Markdown in, ignored and non-Markdown out | D3 |
| 36 | story: predictable ordering and exit codes | D7 |
| 37 | story: delete the index and still get correct hits | D4 |
| 38 | story: Chinese and English documents use the same matching rules | D10 |
| 44–46 | one Python file at the repository root, run directly, requires Python 3 and `git`, no third-party dependency | D1, D8; implementation choice: repository-root location, direct run, `git` requirement |
| 47–48 | usage, at least one keyword, missing keyword exits 2 on stderr | D1, D7 |
| 49–50 | locate the Git worktree root; refuse to run outside a worktree | D1, D7 |
| 54–56 | document scope | D3 |
| 57–59 | discovery with `git ls-files`, tracked documents stay in scope even when `.gitignore` matches | D3; implementation choice: the two `git ls-files` commands and tracked-even-if-ignored |
| 60 | a name ends in exactly `.md`; `.MD` is out | D3; implementation choice: the suffix case rule |
| 64–65 | whitespace-separated keywords, line-level AND | D2 |
| 66–67 | case-insensitive literal substring, Unicode case folding | D2; implementation choice: Unicode case folding |
| 68–69 | no regex, tokenization, stemming, fuzzy matching, word-boundary matching or ranking | D2 |
| 73–75 | SQLite file under the OS cache directory, XDG path, per-worktree hash file name | D4; implementation choice: the XDG path and hash name |
| 76–78 | derived, never committed or in the worktree, no service | D4 |
| 79–80 | index records path, modification time, size and numbered lines | D6 |
| 81–83 | refresh by modification time and size; replace new or changed, remove departed | D5 |
| 87–88 | `path:line:content`, relative path, 1-based line, trailing line ending removed | D7; implementation choice: preserving other characters |
| 89 | order by path then line | D7 |
| 90 | hits to stdout, errors to stderr, nothing else on stdout | D7 |
| 91–92 | exit 0 hit, 1 no hit, 2 any error | D7; implementation choice: the unreadable-document and index-failure examples |
| 96–97 | black-box tests in real worktrees, asserting only stdout, stderr, exit status and visible files | D9 |
| 98 | no internal functions or SQLite schema inspection | D9 |
| 99–101 | test coverage of scope, output order and exit statuses | D9 |
| 102 | delete the index and rebuild to the same hits | D9, D4 |
| 103–104 | `XDG_CACHE_HOME` test isolation; standard-library test runner | D9; implementation choice: `XDG_CACHE_HOME` isolation and the stdlib runner |
| 108 | no interactive, TUI, web or graphical interface | D1 |
| 109 | no PDF, web, source-code or non-Markdown search | D3 (PDF, web, source code), O1 (Markdown-only) |
| 110 | no network access | O1 (offline) |
| 110 | no external search services | D3 |
| 110 | no shared or committed index | D4 |
| 111 | no background daemon or service | D4 |
| 112–113 | no regex, other query syntax, tokenization, stemming, fuzzy matching, word-boundary matching or ranking | D2 |
| 114 | no search outside the worktree or across repositories | D1, D3 |
| 118–119 | modification time and size are the whole freshness rule; content hashing is excluded | D5 consequence |
| 120 | every text line is indexed, so headings, prose, lists and code blocks are searchable | D6 consequence |
| 121–122 | only Markdown is read, so the command and other files never appear in hits | O1 (Markdown-only), D3 (scope consequence) |
| 123 | Chinese has no case or word boundaries; literal matching treats it like English text | D10, D2 consequence |
| 124 | the index is local; another worktree builds its own | D4, plus the per-worktree file implementation choice |

Implementation choices the design session made inside a confirmed decision, not stated by the person:

- repository-root location, direct execution and the `git` requirement (D1, D8) — lines 44–46
- locating the worktree root from the current directory (D1) — lines 49–50
- `git ls-files` and `git ls-files --others --exclude-standard`, and keeping tracked documents when `.gitignore` matches (D3) — lines 57–59
- the exact `.md` suffix rule (D3) — line 60
- Unicode case folding (D2) — lines 66–67
- the XDG cache path and per-worktree hash file name (D4) — lines 73–75
- preserving other characters in the `content` field (D7) — lines 87–88
- the unreadable-document and index-failure examples (D7) — lines 91–92
- `XDG_CACHE_HOME` test isolation and the standard-library test runner (D9) — lines 103–104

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
  `evidence/design-artifacts-run/abandoned/`; `evidence/design-artifacts-run/after-design-artifacts-abandoned.png` shows
  the orchestration Session after the stop.

## Reproduce

1. Build the package: `pnpm --filter dsh-superagent run build` (and `pnpm run build:artifacts` from a fresh worktree).
2. Create a throwaway repository with `GLOSSARY.md`, `AGENTS.md`, `.agents/notes/README.md`,
   `docs/i18n/README.md` and one example Agent Note triplet, then seed a temporary home:
   `pnpm exec tsx evidence/seed-design-relay.ts <home> <repository> <workRoot>`.
3. Copy this installation's `profiles/web` into `<home>/profiles`, and start the isolated instance from the checkout:
   `DSH_HOME=<home> pnpm dsh web --no-open --port 0`. The model key comes from the caller's environment.
4. Run `mkdir -p evidence/design-artifacts-run/completed evidence/design-artifacts-run/abandoned` for the state paths
   below.
5. Run `node evidence/capture-design-artifacts.mjs "<url>?token=…" evidence/before-design-artifacts` against a base
   worktree and `… evidence/after-design-artifacts` against this branch. The script writes
   `evidence/before-design-artifacts-design-work.png` and `evidence/after-design-artifacts-design-work.png`.
6. Run `node evidence/design-artifacts-qa.mjs "<url>" evidence/design-artifacts-run
   evidence/design-artifacts-run/completed/state.json <workRoot>` for the completed interview. The driver sends the
   complete D1–D11 decision set to each question and records every question and answer; it writes
   `after-design-artifacts-round1.png` and `after-design-artifacts-completed.png` in
   `evidence/design-artifacts-run/`.
7. Run `node evidence/design-artifacts-abandon.mjs "<url>" evidence/design-artifacts-run
   evidence/design-artifacts-run/abandoned/state.json <workRoot>` for the abandoned interview; it writes
   `after-design-artifacts-abandoned.png` in the same directory.

The committed image names are exactly the names the scripts write. The temporary home, repository, worktrees and session
logs were removed after the captures above.
