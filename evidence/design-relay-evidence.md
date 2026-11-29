# Design session Q&A evidence (slice 2)

Run from the ticket branch in an isolated DSH Web instance: a temporary `DSH_HOME` inside the checkout workspace, the
local Source on with the operator allowed, and a throwaway git repository as the ticket repository. The model was the
deployment's `opencode-go` / `deepseek-v4.1-flash`. No Feishu account, no live Superagent state and no private content
were involved.

## The design session

- Design Ticket `T-0001`, id `0249c4116d1da3b297b09aa446375a68`, title `把离线搜索做成可用`, opened by typing
  `设计：把离线搜索做成可用` in the orchestration Session.
- Design session: `worker-0249c4116d1da3b297b09aa446375a68`.
- Session log: `<temp home>/sessions/--tmp-drelay-work-work-design-0249c4116d1d--/worker-0249c4116d1da3b297b09aa446375a68/session.v4.jsonl.zstd`.
  The same file held every round before and after the restart.
- The design session read the Ticket and its Thread, wrote `docs/design/offline-search.md` in its own worktree, and
  committed it as design work. It did not touch product code.

## Rounds

| Round | Asked (UTC) | Question (abridged) | Answer (UTC) |
| --- | --- | --- | --- |
| 1 | 12:14:05 | Which product entry is the offline search, what is broken, and in which scenario? | 12:14:22 `只覆盖本地 Markdown 文档，先不做 PDF 和网页。` |
| 2 | 12:15:06 | Desktop, CLI or local page; existing or not; recommended minimal loop | 12:15:19 `索引在后台增量更新，也允许用户手动重建。` |
| 3 | 12:15:58 | Which entry, what result, what click; how many documents | 12:16:06 `第一版只做命令行查询，不做界面；范围按第一轮说的只到 Markdown。` |
| 4 | 12:16:31 | Which incremental mode (A/B/C) and where the root comes from | after restart, 12:17:34 `按推荐选 A：每次查询前先增量同步索引，无常驻进程。搜索根目录用命令参数指定，默认当前目录。` |
| 5 | 12:18:04 | Corpus size, Chinese matching, recommended match rules | left open, then abandoned |

The forwarded answers are in the design session itself, in order, each as a `dsh-superagent` user message naming the
local trigger: `8114f799…`, `3adfaa40…`, `79049bde…`, `7ccc9a99…`. Question 4 quotes `后台增量更新` and `命令行` from
answers 2 and 3, and question 5 continues from answer 4, so the interview kept its context.

## Interruption

The instance was stopped at about 12:16:40 UTC, after question 4 was posted and before it was answered. It was started
again with the same state directory. On restart:

- The Ticket still reported `design.phase = awaiting-answer` with question 4 unchanged.
- The person answered in the orchestration Session at 12:17:34; the orchestrator called `orchestrator_answer` and the
  answer became a follow-up in the same `worker-0249…` Session.
- The recovered Session read its own transcript, updated `docs/design/offline-search.md` with the confirmed decisions,
  and asked question 5 at 12:18:04.

## Abandon

`POST tickets/<id>/stop` at 12:18:05 UTC (reason `方向不对，先停`) ended the Ticket as `stopped` and recorded
`design.abandoned` with the reason. Afterward:

- `design.phase = abandoned`, `attention` was absent.
- The last `worker_attention` relay in the orchestration Session is from 12:18:03.962 UTC, before the stop; no question
  arrived after it.
- The design Session's last report was question 5; it could make no further report for the ended Ticket.

## Panel before/after

The panel change is the design-session prompt: two new built-in parts and a third Full prompt target. Both captures use
the same isolated layout, viewport 1440×900, default theme and the same page.

| Scenario | Before (the ticket base build) | After (ticket branch build) |
| --- | --- | --- |
| Settings → Prompts → Edit, built-in parts | `evidence/before-design-prompts-parts.png`: no Design session role or Design session work | `evidence/after-design-prompts-parts.png`: both parts listed |
| Settings → Prompts → Full prompt | `evidence/before-design-prompts-full.png`: targets `Main Session`, `Executor Session` | `evidence/after-design-prompts-full.png`: targets plus `Design session (Executor)`; `evidence/after-design-prompts-design.png` shows its assembled role |

## Runtime screenshots

- `evidence/after-design-qa-main-round1.png`, `-round2.png`, `-round3.png`: the orchestration Session after each answer.
- `evidence/after-design-qa-main.png`: the three rounds before the restart.
- `evidence/after-design-qa-resumed.png`: the answer forwarded after the restart.
- `evidence/after-design-qa-abandoned.png`: the orchestration Session after the stop.
- `evidence/after-design-qa-ticket.png`: the abandoned design Ticket page with the `Design` mark, its replies (the
  structured questions), and the abandonment.

## Reproduce

1. Build the package: `pnpm --filter dsh-superagent run build`.
2. Create a throwaway repository and work root; seed a temporary home:
   `pnpm exec tsx evidence/seed-design-relay.ts <dshHome> <repo> <workRoot>`.
3. Start the Web instance from the checkout with that `DSH_HOME`, an `OPENCODE_GO_API_KEY` in its environment and the
   deployment's model overlay; not under the live home.
4. Run `node evidence/design-relay-qa.mjs "<url>?token=..." a evidence /tmp/design-relay.json`, restart the instance,
   then the same command with `b`.
5. Capture the panel comparison with `node evidence/capture-design-prompts.mjs ...` against the base and branch builds.

The scripts carry no credential; they take the URL and state path as arguments. The temporary home, repository and
session logs were removed after the captures above.
