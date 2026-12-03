# 00149 — 合并后自动清理 worktree 与分支

- **日期**：2026-12-03
- **背景**：请求人问「为什么工单合并后没有自动清理 worktree 和分支」，并要求合并（含自动合并与合并队列）完成后自动移除该工单的 worktree 与本地分支，而不是每次手动提清理请求。
- **范围**：`apps/web/native/dsh-superagent`（`src/app/runtime.ts`、`src/app/review.ts`、`src/app/tools/main.ts`、`src/app/http.ts`、`src/app/api.ts`、`src/app/views/tickets.ts`、`src/core/model.ts`、`src/client/ticket.tsx`、`src/client/locales.ts`、`docs/`、`tests/`、`NATIVE.md`）。

## 1. 现状与原因

清理早已实现（`Runtime.cleanupTicket` → `discardWorkspace`），但合并路径从未默认调用它：

- `Runtime.mergeTicket(id, strategy, { cleanup })` 只在 `options.cleanup` 为真时清理。
- 面板 **Merge** 按钮（`POST tickets/:id/merge`）只发 `{ push }`，不带 `cleanup`。
- `orchestrator_ticket_merge`、`orchestrator_merge_queue`、`orchestrator_ticket_automerge` 的 `cleanup` 都是 `z.boolean().optional()`，模型不显式传就一律不清理。
- 合并队列与常驻合并请求把 `entry.cleanup`/`request.cleanup` 原样透传，同样默认 `undefined`。
- 设计工单的产物合并（`mergeDesignArtifacts`）也从不清理。

所以「合并后没有自动清理」是**默认值选择**而非缺陷：00065/00066 的日志记录了当年「默认不清理，因为清理后工单页的 View diff 就读不到了」的判断。这条理由现在不再成立——合并记录本身带有仓库路径与本次合并的提交区间，可以据此读回 diff（见第 2 节）。

## 2. 改动

| 位置 | 内容 |
|---|---|
| `Runtime.mergeTicket` / `mergeOnce` | 合并成功后默认调用 `cleanupAfterMerge`；`cleanup: false` 是显式保留。返回值新增 `kept`（保留原因）。 |
| `Runtime.cleanupAfterMerge`（新） | 清理前的保护：`uncommittedPaths` 列出 worktree 里未提交/未跟踪文件时**保留并说明原因**；`cleanupTicket` 若被 git 拒绝也保留并记录，合并本身不因清理失败而报错。 |
| `Runtime.mergeDesignArtifacts` | 设计产物合并后同样清理该工单 checkout。 |
| `Runtime.drainQueuedMerge` / `attemptAutoMerge` | 队列条目与常驻请求只在 `cleanup === false` 时保留，其余默认清理。 |
| `Runtime.ticketDiff` | checkout 已被移除时，用合并记录的 `root` 与 `base..head` 区间从仓库读同一份 diff；面板 **View diff** 与 `ticket/<id>/diff` 资源照旧可用，并在该区块注明改动来自仓库。丢弃（discard）的工单仍读不到。 |
| `review.ts` | `workspaceDiff` 增加可选 `head`；新增 `uncommittedPaths`。 |
| 面板 | 合并区新增 **保留工作区 / Keep the worktree** 勾选，`POST tickets/:id/merge` body 的 `keep` 为保留请求；合并记录带 `kept` 时页面显示原因。 |
| 主会话工具 | `orchestrator_ticket_merge`、`orchestrator_merge_queue`、`orchestrator_ticket_automerge` 的 `cleanup` 改为 `z.boolean().default(true)`，描述同步。 |
| 模型面预算 | 合并工具描述与 schema 变长，orchestrator 预算 63,500 → 64,000。 |

## 3. 判断

- 被合并的提交已在目标分支，删除 checkout 与分支不会丢代码；保留它们是**显式选择**（面板勾选或 `cleanup: false`）。
- 清理是合并的收尾而非合并本身：worktree 里还有未提交内容、或 git 拒绝删除时，默认保留并把原因写进合并记录与通知，不去推翻已经落地的合并。
- 保留 View diff 是这次能改默认值的前提，所以 `ticketDiff` 一并改成可从仓库读回；否则默认清理会削掉评审后的复查能力。被丢弃（discard）的工单仍然读不到 diff，那是既定行为。
- 设计工单的产物合并走同一条收尾路径，避免设计工单长期堆积 checkout。

## 4. 校验

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-superagent exec vitest run` | 85 个文件、1560 项（更新后全量复跑，见提交前输出） |
| `pnpm --filter dsh-superagent run typecheck` | 通过 |
| `pnpm run build:artifacts` | 15 项 gate 全部通过（含 Superagent plugin） |
| `tests/merge.spec.ts` | 默认清理、显式保留、未提交保护、git 拒绝、push 组合 |
| `tests/review.spec.ts` | 真实 git：未提交文件被点名保留、清理后从仓库读回同一份 diff |
| `tests/panel-execution.spec.tsx` | 合并默认发 `keep: false`，勾选后发 `keep: true` |

## 5. 界面前后对比

- 改动前：合并区只有「合并方式」「合并后推送」与 **Merge**；合并完成后工单页仍显示 **Clean up worktree**，需要人再点一次。
- 改动后：合并区多一个 **保留工作区** 勾选（默认不勾，即默认清理）；合并后 checkout 与分支消失，工单页显示已清理提示，**View diff** 仍能从仓库读出同一批改动，**Clean up worktree** 只在仍保留工作区时出现。

真实应用截图（两个隔离 `dsh web` 实例，同一工单、同一视口与主题）见
[`evidence/auto-cleanup/README.md`](../evidence/auto-cleanup/README.md) 与 PR 正文。
