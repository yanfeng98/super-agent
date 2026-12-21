---
description: "逐项核实 oh-my-openagent 团队模式在 DSH 的对应能力，判定“已有能力、无需重复集成”是否属实并列出缺口。"
kind: "analysis"
---

# oh-my-openagent 团队模式在 DSH 的能力核实

## 结论

“团队模式 DSH 已有团队/工作流对应能力、无需重复集成”**部分属实，但作为特性等价判断不成立**。

- 在**核心原语层面**属实：DSH 已有共享任务板（含 DAG 依赖、CAS 所有权、写域提示）、以子代理为成员、消息与收件箱、Web 任务面板、基于会话日志的持久化与重放；并且 oh-my-openagent 的 `mass ulw` 工作流已由 `@deepseek-ai/dsh-workflow` 实现。协调与工作流的基本能力确实存在。
- 在**团队模式特性等价层面**不成立：oh-my-openagent 的 Team Mode 是一套带命名团队定义、12 个专用工具、显式生命周期/关闭握手、可配置边界、按成员 worktree、tmux 可视化和诊断的特性。DSH 的 Agent Teams 只覆盖其中一部分，且刻意不包含若干项。若目标是“不再集成 oh-my-openagent 团队模式即可获得同等能力”，结论为否，存在下列具体缺口。

## 对照范围与方法

- oh-my-openagent 侧一手来源：本地 git 克隆 `.../-github.com-code-yeongyu-oh-my-openagent-6dccb97cbec57f5e`，提交 `72ffec44f422d846720a672c3e9d9fc50096e6c4`；权威文档 `docs/guide/team-mode.md`、`packages/prompts-core/prompts/mode/team.md`、`packages/team-core/src/config.ts`、`packages/omo-config-core/src/schema/team.ts`、`packages/skills-loader-core/src/features/builtin-skills/skills/team-mode.ts`、`packages/omo-opencode/src/features/team-mode/AGENTS.md`。
- DSH 侧一手来源：实现检出 `/home/luyanfeng/luyanfeng/super-agent` 的 `docs/subsystems/agent-team.md`、`packages/team/agent-team/README.md`、`packages/team/tool-agent-team/README.md`、`docs/config-catalog.md`、`docs/specs/workflow-orchestration/spec.md`、`packages/experimental/workflow/README.md` 及对应源码与测试。
- 仅核实“是否已有对应能力”，不提出实现方案。

## 逐项对照

| # | oh-my-openagent Team Mode 能力 | DSH 对应能力 | 判定 |
|---|---|---|---|
| 1 | 默认关闭、JSONC `team_mode.enabled` 开启并重启后注册 12 个 `team_*` 工具（`docs/guide/team-mode.md:7,17-30`） | 根 Session 默认关闭；模型菜单“使用智能体团队”/`defaultEnabled` 配置/SDK patch 开启；`team/mode` 记录选择（`packages/team/agent-team/README.md:28-30`；`docs/subsystems/agent-team.md:80`） | 有 |
| 2 | 11 个可配置字段与边界：成员数、并行数、墙钟、每成员回合数、消息/未读字节、轮询间隔、base_dir（`docs/guide/team-mode.md:34-48`；`packages/team-core/src/config.ts:3-15`） | 仅 `defaultEnabled`（默认 false）与 `maxTasks`（默认 256）；`maxMembers`/`maxMessageBytes`/`disposalTimeoutMs` 等旧键在加载时被拒绝（`docs/config-catalog.md:177-194`；`packages/team/agent-team/README.md:59`） | **缺口** |
| 3 | 命名团队定义：`~/.omo/teams/{name}/config.json` 与项目级同名定义，项目优先；lead 为当前会话（`docs/guide/team-mode.md:50-68`） | 无命名团队定义；团队等同当前根会话的子代理树，成员由 `subagent`/`subagent_fork` 现场创建（`packages/team/agent-team/README.md:61-65,120-126`） | **缺口** |
| 4 | 成员种类：`category` 工作线程（按类别模型/技能配置，prompt 必填）与 `subagent_type`/`agent`（用户自定义 agent）（`docs/guide/team-mode.md:70-73`） | `subagent`（全新）与 `subagent_fork`（继承已完成回合）；DSH 有九种仅提示词的委派类别，但不与团队成员定义绑定（`packages/team/agent-team/README.md:63`；`docs/specs/subagent-delegation-categories/spec.md:9`） | 部分/不同 |
| 5 | 成员准入规则：可解析类别与自定义 agent 可用；只读 curated agent 与 ulw reviewer trio 在解析期被拒（`docs/guide/team-mode.md:75-80`） | 任务负责人必须是根或可达的持续子代理；历史 roster 不授权；无团队定义层的准入名单（`docs/subsystems/agent-team.md:9,24,117`） | 不同 |
| 6 | 生命周期五步：`team_create` → 委派 → 认领 → 关闭请求/批准/拒绝 → `team_delete`；关闭契约要求所有任务终态后由 lead 在同一回合关闭（`docs/guide/team-mode.md:82-88`；`packages/prompts-core/prompts/mode/team.md:2`） | 无显式创建/删除/关闭握手；团队生命周期即会话树生命周期；没有关闭契约或 lead 关闭责任（`packages/team/agent-team/README.md:12,38`） | **缺口** |
| 7 | 12 个工具：`team_create`、`team_delete`、`team_shutdown_request`、`team_approve_shutdown`、`team_reject_shutdown`、`team_send_message`、`team_task_create/list/update/get`、`team_status`、`team_list`（`docs/guide/team-mode.md:90-101`） | Team 仅新增 4 个任务工具 `team_task_create/list/get/update`；成员创建/发现/消息/中断由 `subagent`、`subagent_fork`、`list_agents`、`send_message`、`interrupt_agent`、`wait_agent` 承担；无 create/delete/shutdown/status/list（`packages/team/tool-agent-team/README.md:12,49-59,55`） | **缺口** |
| 8 | 共享任务列表与认领、原子文件锁、任务归属（`docs/guide/team-mode.md:99,86`） | 任务板为完整版本快照，`blockedBy` 构成 DAG，`revision` 做 CAS，`writeScopes` 为提示性重叠警告；动作含 claim/release/edit/set_dependencies/complete/reopen/reassign/delete（`docs/subsystems/agent-team.md:54-74`；`packages/team/agent-team/README.md:71-77`） | 有（更强） |
| 9 | 点对点邮箱，lead 专用广播（`*`），fire-and-forget（`docs/guide/team-mode.md:98,124`） | `send_message` 单目标（按名称或 Session id），无广播工具；消息由子代理运行时投递；任务变更不进入收件箱、不结束 `wait_agent`（`packages/team/agent-team/README.md:67-69`；`docs/tool-catalog.md:2800-2807`） | 部分 |
| 10 | 边界：8 成员/4 并行、32KB 消息、256KB 未读、1 万消息、120 分钟、500 回合/成员（`docs/guide/team-mode.md:103-107`） | 无成员数/并行数/墙钟/回合数/消息大小上限；仅 `maxTasks` 与子代理运行时自身的容量（`packages/team/agent-team/README.md:56`；`docs/config-catalog.md:186-192`） | **缺口** |
| 11 | 可选按成员 worktree：成员条目加 `worktreePath`，`team_delete` 清理（`docs/guide/team-mode.md:109-111`） | Team 明确单进程、共享同一 checkout，不提供 worktree/远程成员/合并/文件锁；worktree 隔离是未定方向（`packages/team/agent-team/README.md:38,195,214`） | **缺口**（服务存在但未接入 Team） |
| 12 | 可选 tmux 可视化：成员独立 pane 运行完整 TUI，失败隔离（`docs/guide/team-mode.md:113-119`） | 无 tmux；提供 Web 只读任务面板（`packages/client/ui-agent-team/README.md:12,28`） | 不同/缺口 |
| 13 | 独立运行时目录 `~/.omo/runtime/{teamRunId}/`，原子逐消息文件、投递预留、崩溃回收（10 分钟 TTL）（`docs/guide/team-mode.md:132-147`） | 基于会话日志的 `team/mode`、`team/task` 事件与 `agentTeam` 投影，支持恢复/分叉/压缩重放；历史 `team/message/queued` 记录永不投递（`docs/subsystems/agent-team.md:26-52,115-117`；`packages/team/agent-team/README.md:130,202`） | 模型不同（DSH 更统一） |
| 14 | `bunx oh-my-openagent doctor` 的 `team-mode` 检查（`docs/guide/team-mode.md:128-130`） | 未在 Team 包中发现对应诊断命令或检查 | **缺口** |
| 15 | team-mode 提示词/skill：要求用 `team_*` 而非 `delegate_task`，并在任务终态后执行关闭序列（`packages/prompts-core/prompts/mode/team.md:2`；`packages/skills-loader-core/.../team-mode.ts:92-123`） | `team:policy` 系统提示段落，规定共享目录、写域提示、认领/完成流程与 root 需等待关键成员；无关闭序列或 `delegate_task` 替代禁令（`packages/team/tool-agent-team/README.md:117-141`） | 部分 |
| 16 | mass ulw：依赖有序 DAG 波次、类别路由、retry/send/amend 恢复、真实验证、日志复用（`docs/specs/workflow-orchestration/spec.md:5`） | `@deepseek-ai/dsh-workflow` 已实现：动作判别工具、`workflow/run`/`workflow/node` 日志事件与投影、写节点独立 worktree、并发上限、retry/send/amend、verify 真实验证、人工提交门（`packages/experimental/workflow/README.md:8-45`；`docs/persistence-changes/2026-12-21-workflow-log-events.md:12`） | 有 |

## 缺口清单

1. **无命名团队定义与作用域**：不能使用配置文件声明团队、成员、类别/prompt 与用户/项目作用域；团队只是当前会话的子代理树。
2. **无团队生命周期工具与关闭握手**：缺少 `team_create`、`team_delete`、`team_shutdown_request`、`team_approve_shutdown`、`team_reject_shutdown`、`team_status`、`team_list`；没有“所有任务终态后由 lead 关闭团队”的契约。
3. **无团队级可配置边界**：只有 `defaultEnabled` 与 `maxTasks`，没有成员数、并行数、墙钟、每成员回合数、消息/未读字节、轮询间隔、base_dir。
4. **无按成员 worktree 接入**：DSH 有 worktree 服务，但 Team 明确共享单一 checkout；worktree 隔离仍是未定方向。
5. **无 lead 广播**：`send_message` 仅单目标，没有 `*` 广播。
6. **无 tmux 可视化**：没有成员 pane 与实时 TUI 观察；仅有 Web 只读任务面板。
7. **无团队诊断**：没有 `doctor` 的 team-mode 检查或等价启动诊断。
8. **提示词/skill 不含关闭契约**：`team:policy` 只协调任务与写域，不包含团队关闭责任或“不得用 delegate_task 替代”的指令。
9. **邮箱语义不同**：上游有逐消息原子文件、投递预留与崩溃回收；DSH 用会话日志与子代理运行时收件箱，历史排队的团队消息不投递。若需要逐消息投递审计/回收语义，这是缺口。

## DSH 已有而上游团队模式没有或更弱的部分

- 任务板带 DAG 依赖、CAS 修订与写域重叠警告；上游团队模式的共享任务列表更简单，其 DAG 由独立的 mass ulw 承载。
- 严格的所有权模型：每次变更都传精确的实时 `Agent`，只有 lead 能重分配；typed 错误覆盖过期修订、未就绪任务、依赖环等。
- 基于会话日志的持久化，恢复/分叉/压缩后从日志还原，不引入第二套存储引擎。
- 根会话只能由自己切换模式，后代共享；任务变更不打断等待或唤醒空闲成员，避免隐式启动。

## 最终判定

该说法应改写为：**DSH 已有团队协调与工作流编排的核心能力，覆盖 oh-my-openagent 团队模式的多数底层原语；但 DSH 的 Agent Teams 不是其特性等价实现，仍有命名团队定义、生命周期/关闭握手、可配置边界、worktree 接入、广播、诊断与提示词契约等缺口。** 因此“无需重复集成”只在“不需要从头搭建协调原语”的意义上成立；在“已具备 oh-my-openagent 团队模式同等能力”的意义上不成立。
