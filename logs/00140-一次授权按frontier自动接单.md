# 00140 — 一次授权按 frontier 自动接单

- **日期**：2026-11-28
- **背景**：切片 1–3 已提供 `eng-to-superagent` 清单格式、纯解析器与导入建单（`orchestrator_handoff_import`，`depends_on` 同时作为合并门与启动门）。本切片做切片 5：人一次授权覆盖一个 feature 的全部条目，之后由系统按 frontier 串行接单（默认并行度 1）；出现需要人决策的问题、同一工单连续失败或授权被撤销时立即停止并交回人；本切片不实现自动合并，也不实现 retro 通道。
- **范围**：`apps/web/native/dsh-superagent/` 的授权/接单状态、导入与启动门、Runtime 的推进与停止、主会话工具、管理 API、核心的自动启动判断、文档、测试与开发日志。

## 1. 变更

| 位置 | 变更 |
|---|---|
| `src/app/dispatch.ts`（新） | `HandoffDispatch`：每个 feature 一条授权，记录覆盖面、授权人/时间、`parallel: 1`、`current`、已启动条目和停止原因。`grantHandoffDispatch` 由导入或显式工具调用创建/扩展授权；`authorizeHandoffDispatch` 在停止或撤销后重新授权；`revokeHandoffDispatch` 只停止接新单；`stopHandoffDispatchFor` 在结构化提问或连续失败时停止覆盖该工单的授权；`advanceHandoffDispatch` 先检查停止条件，再按 frontier 选下一个条目并记录为 `current`；`dispatchAllowsStart` 是自动启动的唯一判断；`handoffDispatchViews` 输出可查的授权范围、当前/已启动/前沿条目与停止原因。 |
| `src/kv.ts` | `KV.runtime.dispatch`：按 feature 保存授权的键值族，随现有 key-value 记录持久化，跨重启保留。 |
| `src/core/model.ts`、`src/core/tickets.ts`、`src/core/part.ts` | 导入条目新增可选 `start`：调用方可以让导入只建单、不启动首个 Assignment。`EngineOptions.startAllowed` 让自动启动（`Tickets.addInput` 对 pending Assignment 的唤醒）尊重接单授权；人的 retry、reopen、approve 不受影响。 |
| `src/app/runtime.ts`、`src/executor/dsh.ts` | 导入在同一个事务里建单并授予授权；导入后由 `advanceDispatches` 启动 frontier 的第一个条目，选择条目与入队启动在同一事务里，重启不会留下“已选但无启动”。`advanceDispatches` 在每次 pass、每次合并和显式重新授权后推进；`startWaiting` 只启动授权选中的条目；已入队但尚未执行的首次启动在撤销后不再执行，重新授权后恢复。`ticket.attention` 事件立即停止授权，并把停止原因通知主会话；连续失败由 pass 检查。新增 `handoffDispatches`、`revokeHandoffDispatch`、`authorizeHandoffDispatch`。暂停处理时同样不接新单。 |
| `src/app/passes.ts` | pass 增加 `dispatch` 钩子，排在合并队列之后，启动每个运行中授权的下一个 frontier 条目。 |
| `src/app/handoff-import.ts`、`src/app/tools/main.ts`、`src/app/http.ts`、`src/app/api.ts` | 导入结果附带 `dispatch` 视图；新增主会话工具 `orchestrator_handoff_dispatch`（status / revoke / authorize）与 `GET handoff/dispatch`、`POST handoff/dispatch`。 |
| `src/core/errors.ts`、`src/client/locales.ts` | 新增 `unknownHandoffDispatch`，并补齐切片 3 遗漏的 `handoffPath`、`handoffUnreadable` 中英文文案。 |
| 文档 | `001` 增补术语与授权状态；`002` 增补一次授权与停止/撤销语义；`003` 增补 frontier、串行、停止与可查性；`006` 增补工具、导入结果与两个管理 API；`007` 增补模块、运行时部件与测试表；README 补充授权接单。 |
| `tests/dispatch.spec.ts`（新） | 真实 `docs/specs/<feature>/superagent.yml` 文件授权后逐个启动；依赖链只在依赖合并后推进；独立条目也要等当前条目结束；结构化提问停止并交回；同一工单连续两次失败停止；撤销不打断在跑条目且之后不接新单；撤销抢在已入队启动之前时不启动、重新授权后才启动；状态包含范围/授权人/停止原因；重新授权后继续。 |
| `tests/model-surface.spec.ts` | 新增工具后主会话“提示词 + 工具定义”字符预算从 62,500 提到 63,500（新增一个约 1,000 字符的工具定义），按该测试的约定在提交说明与本日志交代原因。 |
| `tests/fixtures/panel-server.ts`、`tests/locales.spec.ts` | 假管理 API 补上三个 handoff 路由；locale 覆盖新的错误码。 |

## 2. 关键决定

- **导入即授权**：一次成功的清单导入就是该 feature 全部条目的显式授权；只有真正新建了条目（`created > 0`）才授予或扩展授权，重复导入不会悄悄重新启动已停止/撤销的授权。需要继续时由人显式调用 `orchestrator_handoff_dispatch` 的 `authorize`。
- **frontier 复用既有启动门**：条目在导入时已记录 `startAfter`（即 `depends_on`）与 `blockedBy`。接单只选择“未启动、仍开放、`startAfter` 全部已合并”的第一个条目，并把它记为 `current`；`current` 未结束前不再选下一个。这样“不合并就不推进”和“一次只起一个”都由已记录的依赖事实决定，不新增第二套依赖语义。
- **自动启动统一收口**：导入时传 `start: false` 只建单，由授权启动；`Tickets.addInput` 的自动唤醒经 `startAllowed` 判断；`startWaiting` 也跳过未选中的条目。人明确触发的 retry/reopen/approve 继续走既有路径，不被接单授权拦住。
- **停止条件保持最少且可解释**：结构化提问用 `ticket.attention` 事件立即停止；连续失败按“同一工单从最近一次授权以来连续两次 `failed` 报告”判定，由 pass 检查；撤销只改授权状态，不动任何 Assignment。停止和撤销都不会打断已在跑的工单；被停止的授权不会自动恢复，须人显式重新授权。
- **停止要交回人**：结构化提问本身已立即进入原对话；停止时另给主会话一条 notice，说明哪个条目、为什么停止、如何继续（回答/修复后重新授权）。授权范围、授权人、当前/已启动/前沿条目和停止原因同时可由工具 status 与管理 API 读取。
- **不实现自动合并、不实现 retro**：接单只负责“开始”，合并仍只由人的明确请求、standing request 或 merge queue 触发。
- **没有面板组件改动**：状态通过主会话工具与管理 API 可查，未新增按钮、页面或文案，因此不需要前后截图；验收证据是真实清单文件经导入后按 frontier 启动的测试运行。

## 3. 行为

| 场景 | 结果 |
|---|---|
| 真实清单文件（`docs/specs/checkout-redesign/superagent.yml`）导入 | 建 2 张 Ticket，授权记录 `feature`、两条目、`parallel: 1`、授权人 `operator` 与 `via: import`；只启动 `schema`，`api` 等待。 |
| 依赖链 `schema → api → ui` | `schema` 结束后，`api` 仍因 `schema` 未合并而不启动；`schema` 合并后才启动 `api`；`ui` 同理；全部条目启动后授权为 `completed`。 |
| 清单含独立条目 | 当前条目未结束时，独立条目也不启动；当前条目结束后才按 frontier 启动它。 |
| 结构化提问 | `attention` 一出现，授权立即 `stopped`，停止原因记录 `attention`、工单、问题原文并通知主会话；回答并使该工单结束、合并依赖后，剩余条目仍不启动；显式 `authorize` 后继续。 |
| 同一工单连续失败 | 第一次 `failed` 只让授权等待；人 retry 后再次 `failed`，授权 `stopped`，原因 `failed`、`2 failed reports in a row`；合并依赖后也不接新单。 |
| 撤销 | 授权 `revoked`，原因 `revoked`、`by: person`；在跑 Assignment 原样保留；该工单结束、依赖合并后不启动下一条；已选中但尚未执行的首次启动不再执行；之后 `authorize` 生成新的授权记录并继续（包括补起被撤销拦下的那次启动）。 |
| 查询 | `orchestrator_handoff_dispatch` 的 status 与 `GET handoff/dispatch` 返回 feature、状态、并行度、授权人/时间、覆盖条目、当前/前沿/已启动条目和停止原因。 |
| 暂停处理 | 授权保持，但不启动新条目；恢复后的第一个 pass 继续。 |

## 4. 校验

| 命令 | 结果 |
|---|---|
| `pnpm exec vitest run tests/dispatch.spec.ts tests/handoff-import.spec.ts tests/http.spec.ts tests/locales.spec.ts tests/class-docs.spec.ts --maxWorkers=2` | 5 个文件、45 项通过（dispatch 7 项） |
| `pnpm exec vitest run tests/runtime.spec.ts tests/chat-tools.spec.ts tests/tools.spec.ts tests/views.spec.ts --maxWorkers=2` | 4 个文件、198 项通过 |
| `pnpm exec vitest run tests/model-surface.spec.ts --maxWorkers=2` | 8 项通过（预算提高到 63,500 后） |
| `pnpm exec vitest run tests/prompts.spec.ts tests/docs.spec.ts tests/cards.spec.ts tests/panel-execution.spec.tsx tests/client.spec.tsx --maxWorkers=2` | 4 个文件、116 项通过；`tests/cards.spec.ts` 的 `masterPrompt < 1400` 为基线既有失败（`prompts/orchestrator.md` 与 HEAD 逐字节相同） |
| `pnpm --filter dsh-superagent run typecheck` | 通过 |
| `DSH_GATE_CONCURRENCY=2 pnpm run build` | 16/16 gate 通过（build:artifacts + build:check，最终代码） |
| `pnpm run lint` | 0 warning / 0 error（7,805 个文件） |
| 根 `pnpm run test:docs` | 19 项通过、2 项为基线既有失败（`verify-concrete-terms` 指向 `ui-chat` 的既有措辞，`verify-repository-references` 指向旧 log 与 `preview.zh.svg` 的 commit-hash） |
| `git diff --cached --check` | 通过 |

## 5. 已知限制与后续

- 停止（提问/连续失败）后不自动恢复，需要人显式 `authorize`；这是为了让人保留控制权，也让“停止原因”保持为最终状态而不是被后续自动推进覆盖。
- 并行度固定为 1；需求只要求默认 1，本切片没有暴露配置项。
- 被停止/撤销授权覆盖的条目保持 pending，不会因依赖合并被 `startWaiting` 顺带启动，已入队的首次启动也会被拦下；重新授权后才继续。若首次启动在 prepare 阶段失败，重试同样要求先重新授权。
- 一个条目的工单被人工 stop 后，其依赖者永远不会成为 frontier；授权保持 running 但不推进，查询会显示该状态。人可撤销或重新授权。
- 本切片没有面板组件，因此没有前后截图；面板可见改动留待需要展示授权状态时再做。
- `tests/cards.spec.ts` 的主会话提示词长度失败在基线 HEAD 已存在（切片 3 日志同样记录）；本切片未改该提示词。

## 6. 复查记录

- 提交前自审：`git diff --cached --check`；只提交本工单涉及的文件；未推送。
- 接单状态全部落在既有 SQLite 的 key-value 表，没有 schema 版本变更。
- 新增工具参数名从 `action` 改为 `operation`，避免与提示词里的 `action=send` 被 model-surface 的 schema 选项检查误判。
