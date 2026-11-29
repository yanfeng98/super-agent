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

The sources are the opening request O1 and the person's answers D1–D11, quoted from `completed/state.json`. The spec
draws on them; only the non-obvious points carry a source note below. The implementation choices named there are the
design session's, not the person's.

**O1** — the opening request (`request` in `completed/state.json`):

`设计：给这个仓库做一个离线搜索，只搜仓库里的 Markdown 文档。`

**D1–D11** — the person's answers (`answer` in `completed/state.json`):

1) 形态：一条命令行的 `md-search KEYWORD [KEYWORD ...]`；至少一个关键词；在 Git 工作区内运行；只做终端，不做交互界面、网页或图形界面。
2) 查询：关键词按空白分隔；一行包含全部关键词才命中（行级 AND）；忽略大小写；按字面字符串匹配，不支持正则或其他查询语法。
3) 范围：搜 Git 跟踪的 `.md`，加上工作区新增但未被 `.gitignore` 忽略的 `.md`；被忽略目录不搜；非 `.md` 文件不搜；不做 PDF、网页、外部服务或源码搜索。
4) 索引存储：索引用仓库外缓存目录里的单个 SQLite 文件；索引是派生数据，删除安全，可随时重建；不提交索引，不把索引写进工作树；不做常驻服务或后台进程。
5) 索引刷新：每次搜索前按文件 mtime 和大小增量刷新；新文件或改动文件重新解析替换，删除或改名离开范围的文件从索引移除；缺少缓存目录或数据库时自动创建。
6) 索引内容：每条可搜索文档记录仓库相对路径、mtime、大小，以及带行号的文本行，保证按行输出且不必重读未变文档。
7) 输出契约：每条命中输出 `path:line:content`；路径相对仓库根目录；行号是 1-based；内容去掉行尾换行；按路径再按行号排序；命中写 stdout，错误写 stderr；有命中退出 0，无命中退出 1，任何错误退出 2（例如不在 Git 工作区内或 Git 调用失败）。
8) 运行时：单文件 Python 3，仅标准库；无第三方依赖、无构建步骤、无安装步骤（除 Python 3）。
9) 测试：在命令行边界做黑盒测试，只断言 stdout、stderr、退出码和工作树中可见的文件；不导入或调用内部函数、不检查 SQLite 表结构；用真实临时 Git 工作树和真实 Markdown 文档，覆盖 tracked、untracked 未忽略、忽略目录、非 Markdown 文件、增加/修改/删除文档；删除索引后再搜索仍正确；本仓库没有既有测试先例。
10) 文档与语言：中文和英文文档用同一套字面匹配规则；术语首次出现时只写定义，不写行为规则、要求或实现细节，规则留在 spec；ADR 用英文 `.md`、中文 `.zh.md` 和 `.i18n.yaml` 三件套，两侧标题后加语言切换行，遵循 `.agents/notes/README.md` 和配对契约；不要写已废弃的 `docs/adr/`。
11) 规格与停点：feature slug 用 `offline-markdown-search`，规格写 `docs/specs/offline-markdown-search/spec.md`；用 eng-to-spec 七段；写完规格就停下来等评审，不要切片成实现条目。

Non-obvious source notes:

- `spec:29` — "offline" is O1; "without network access or an external service" also restates D3's external-service exclusion.
- `spec:87–92` — the `path:line:content` format, ordering, stdout/stderr split and exit 0/1/2 are D7.
- `spec:44–46` — repository-root location, direct execution and the `git` requirement are implementation choices inside D1 and D8.
- `spec:57–60` — the `git ls-files` commands, keeping tracked documents when `.gitignore` matches, and the exact `.md` suffix rule are implementation choices inside D3.
- `spec:66–67` — Unicode case folding is an implementation choice inside D2.
- `spec:73–75` — the XDG cache path and per-worktree hash file name are implementation choices inside D4.
- `spec:103–104` — `XDG_CACHE_HOME` test isolation and the standard-library test runner are implementation choices inside D9.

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
