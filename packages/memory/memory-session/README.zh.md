---
description: "面向模型的工作区记忆工具，以及顶层会话的钉住已提交记忆基线与更新投影。"
kind: "package-reference"
---

# @deepseek-ai/dsh-memory-session

[English](README.md) | 中文

## 概述

`dsh-memory-session` 把 `dsh-memory` 接入 agent 会话。它注册 `memory` 工具以及 `/memory` 的检查、反思、梦境、任务与重试命令；向顶层会话注入钉住的基线/更新投影与按节奏触发的写入提醒；并报告已接受提示、settle 边界、空闲时段与会话关闭，以便反思、事实抽取与梦境任务运行。子代理、旁支与回退子会话不收到投影或自动记忆行为，但在组合暴露时可调用工具。所有消息都是持久带来源的 `user/message` 条目，不引入新会话事件类型或 agent-loop 改动。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

在需要暴露工作区记忆的 profile 中先挂载 `dsh-memory`，再挂载 `dsh-memory-session`。仓库根目录、笔记限制、投影预算与超时由服务配置拥有；本包没有自己的配置。

```yaml
- id: memory
  name: '@deepseek-ai/dsh-memory'
- id: memory-session
  name: '@deepseek-ai/dsh-memory-session'
```

插件依赖 `agents`、`memory`、`sessionProjections`、`tools` 与 `workingDirectory`。它的工具注册属于挂载它的组合：子代理只有在组合继承或包含该注册时才会看到 `memory`，`tools.restrict({ deny: ['memory'] })` 这样的限制会隐藏它。当 commands 服务处于活动状态时，插件还通过可选注入注册 `/memory`；没有命令注册表的组合仍可加载工具、投影、写入提醒与 settle 通知。自动反思任务需要挂接到记忆服务的独立 `dsh-memory-automation` 运行时。

### `memory` 工具

`memory` 每次调用对当前工作区身份执行一个操作，身份由会话工作目录推导。它从不授予任意文件系统访问；只通过记忆服务读取已提交 `HEAD`。

| 操作 | 必填字段 | 行为 |
|---|---|---|
| `list` | `operation` | 返回已提交 `revision` 以及按路径排序的已遮蔽笔记路径与描述 |
| `search` | `operation`、`query` | 返回已提交 `revision` 与匹配项，要求所有查询词出现在路径、描述或正文中 |
| `read` | `operation`、`path` | 读取一条已提交笔记，返回已遮蔽的描述与完整笔记内容 |
| `write` | `operation`、`path`、`content` | 校验带 frontmatter 的完整 Markdown 笔记，立即提交并返回新 `revision` 与 `created` 或 `updated` |
| `delete` | `operation`、`path` | 删除一条已提交笔记，返回新 `revision` 与 `deleted` |

每个结果都是携带 `operation` 的规范 JSON；写入与删除提交记录写入者类别 `tool`、来源会话 id 与打开的回合号。校验与凭据失败会抛出 `MEMORY_INVALID_PATH`、`MEMORY_INVALID_NOTE`、`MEMORY_CREDENTIAL_REJECTED`、`MEMORY_NOTE_NOT_FOUND`、`MEMORY_CONFLICT` 与 `MEMORY_LOCK_TIMEOUT` 等 `MemoryError` 代码；凭据错误只报告模式类别。

### `/memory` 命令

`/memory` 检查当前工作区记忆仓库，不消耗模型步骤。它只在顶层会话中可用；子代理执行时会收到错误而不是运行命令。命令接受一个子命令，并对多余参数返回用法提示：

| 输入 | 行为 |
|---|---|
| `/memory status`（或不带参数的 `/memory`） | 输出记忆身份、仓库路径、已提交修订、按命名空间统计的笔记数量、生效后台模型来源与可用性、适用时的继承成本提示、可见降级状态、持久任务摘要以及命令用法行 |
| `/memory list` | 列出已提交笔记路径与已遮蔽描述，或说明尚无已提交笔记 |
| `/memory search <query>` | 输出带已遮蔽摘录的已提交匹配项；缺少查询词会报错 |
| `/memory open` | 输出记忆仓库与运行时状态路径，但不创建仓库 |
| `/memory reflect [sessionId]` | 不经过模型回合，使用同一有界快照为当前顶层会话或该工作区指定的可用顶层会话（活跃或已存储）排队手动反思 |
| `/memory dream` | 排队手动工作区梦境整理并报告其任务状态 |
| `/memory retry [jobId]` | 重试指定或最近一个停泊/退避中的记忆任务 |
| `/memory jobs` | 列出持久反思、事实抽取与梦境任务状态、触发、尝试次数、来源与可见失败 |

预期的 `MemoryError` 失败会转为带下一步操作建议且经过凭据遮蔽的可操作命令错误文本；凭据拒绝只报告模式类别，锁、身份、笔记格式、路径与大小失败都会说明恢复操作。被取消的命令返回取消错误，未知子命令或多余参数会显示用法行。命令只记录正常的 `command/run` 与 `command/done` 生命周期事件；其输出是直接 UI 文本，绝不进入模型上下文。

### 投影消息

在顶层会话的合格 pre-step 中，插件读取仅 Host 的记忆 pin 投影，并让记忆服务编译投影。没有已提交记忆的会话不会收到基线。有新提交记忆的新会话收到一次钉住身份与修订的基线；已有钉住修订绝不会被静默改写。`HEAD` 移动后，下一次请求最多收到一条从钉住修订到当前 `HEAD` 的有界更新，中间多次提交会合并。钉住修订缺失或身份变化会在已提交记忆仍包含笔记时生成带重置提示的新基线，接受的压缩（不带 `error` 的 `compaction/end`）会在当前 `HEAD` 生成新基线；失败的压缩不会。恢复与分叉在其修订仍存在时复用记录的 pin。

投影消息位于该步骤已认领的用户输入之后、运行时上下文追加之前。其来源为 `{ kind: 'memory', form: 'recall', phase: 'baseline' | 'update', identity, revision }`，更新还带 `fromRevision`，基线还带 `reset` 与 `reason`。笔记名称与正文经过凭据遮蔽，不能关闭功能自有的 `<memory-context>`、`<memory-update>` 或 `<system-reminder>` 框架。记忆失败会记录警告并跳过，不会令主任务失败。

### 写入提醒与反思触发

当 `memory` 工具在 agent 的工具注册表中可见时，pre-step 还会统计自最近一次归属本会话的记忆提交（`Memory-Session-Id` trailer，包括由该会话触发的后台写入者）与最近一次已投递提醒二者较晚之后，已接受的顶层用户提示数。达到 `writeNudgeTurns`（默认 10）时，追加一条带来源的简短建议消息 `<memory-write-reminder>`，来源为 `{ kind: 'memory', form: 'notice', phase: 'nudge', summary, identity, turns }`。提醒不发起模型调用，投递后重置节奏；工具不可见时跳过。

来源类别为 `user` 的顶层 `user/message` 会通知记忆服务该工作区已接受提示，从而释放启动后等待的自动任务并取消待处理的空闲梦境计时器。已接受的 `compaction/end` 事件通知压缩反思触发，`turn/end` settle 事件通知步数反思触发、记录已结束回合增量供事实抽取并调度配置的空闲梦境检查。顶层 agent 或会话关闭会通知关闭梦境触发；`turn/start` 与用户提示会取消待处理的空闲检查。自动化运行时持久累积增量，去抖至 `factsDebounceTurns`（默认 4）后运行一次事实抽取任务，并评估反思优先级、合并等待任务，且不会收到子代理、旁支或回退子会话的通知。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

本节说明投影与工具接线；可观察行为见[使用本包](#use-this-package)。

### 设计

- **仅 Host 的 pin 投影。** `memoryContext` 同步折叠已提交事件：最近的基线或更新记忆来源记录身份、修订与 pin 序号，接受的 `compaction/end` 记录其序号。压缩发生在最近 pin 之后时 `needsFreshBaseline()` 为真；恢复与分叉通过会话投影契约从继承日志重建同一状态。
- **Pre-step 注入。** 监听器通过 `next()` 委托下游，跳过被拒绝或首条为空的步骤以及非顶层会话，编译计划，并在最后一条已认领用户消息之后插入一条带来源的消息，同时保留 `startsRequestSeries` 与下游上下文。
- **复用既有持久通道。** 投影消息是声明了来源类别的普通 `user/message` 事件；无需新会话事件，回溯、恢复与审计都能重建。
- **工具封装服务。** 工具只把模型参数与会话 cwd/回合身份转换为记忆服务操作，并返回服务的规范 JSON 结果。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口、顶层资格判断、pre-step 投影/提醒监听器与 settle 触发钩子 |
| [`src/tool.ts`](src/tool.ts) | `memory` 工具定义、参数检查与输出投影 |
| [`src/command.ts`](src/command.ts) | `/memory` 命令解析、status/list/search/open/reflect/retry/jobs 处理、模型/任务状态行与可操作失败 |
| [`src/context-projection.ts`](src/context-projection.ts) | 仅 Host 的 `memoryContext` 投影与 pin 辅助 |
| [`src/source.ts`](src/source.ts) | 持久的 `memory` 投影、写入提醒与召回提醒消息来源类型以及投影/提醒消息构造 |

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [记忆服务](../memory/README.zh.md) — 工具、命令与投影背后的身份、仓库、笔记、凭据与预算契约。
- [Web 记忆页面](../../client/ui-memory/README.zh.md) — 侧栏页面与专用记忆上下文块。
- [记忆组映射](../README.zh.md) — 组内包及其组合方式。
- [生成的工具目录](../../../docs/tool-catalog.zh.md#deepseek-aidsh-memory-session) — 发给模型的确切 `memory` 工具 schema。

-----

<a id="model-experience"></a>
## 模型体验

### `memory` 工具定义

#### 模型看到什么

模型收到由 [`src/tool.ts`](src/tool.ts) 生成的 `memory` 工具定义，操作包括 `list`、`search`、`read`、`write` 与 `delete`，参数为 `operation`、`path`、`query` 与 `content`。生成的[工具目录](../../../docs/tool-catalog.zh.md#deepseek-aidsh-memory-session)记录确切的描述与参数 schema。结果是携带 `operation`、修订与各操作字段的规范 JSON 字符串。

#### Token 影响

暴露该工具的组合在每次模型请求中增加一次固定的工具定义 schema；每条结果的 token 成本取决于请求的笔记或搜索摘录长度。

#### KV 缓存影响

结果仅追加；固定的工具定义在请求前缀中保持稳定，直到组合变化。

### 已提交记忆投影消息

#### 模型看到什么

顶层会话收到一条带来源的 user 角色 `<system-reminder>` 消息，包含用于钉住基线的 `<memory-context>` 或用于合并更新的 `<memory-update>`。它包含参考上下文框架、`systemBudgetChars` 内的 system 笔记内容、`externalBudgetChars` 内的外部路径与描述，以及省略或截断提示。外部正文不包含在内。

#### Token 影响

记忆为空或先前钉住的扩展历史仍匹配已提交记忆时为零 token；否则每个合格步骤最多一条有界基线或更新。

#### KV 缓存影响

仅追加：基线保持钉住，后续更新跟在可复用前缀之后而不改写基线，压缩会为压缩后的历史触发新基线。

### 记忆写入提醒

#### 模型看到什么

当 `memory` 工具可见时，顶层会话在配置数量的已接受用户回合没有归属本会话的记忆提交或已投递提醒后，最多收到一条带来源的 user 角色 `<system-reminder>`，其中包含 `<memory-write-reminder>`。消息说明回合数，并要求模型用记忆工具保存持久经验，同时拒绝凭据与临时状态。来源为 `notice` 形态、阶段 `nudge`，不携带修订。

#### Token 影响

低于阈值或工具隐藏时为零 token；否则每个节奏窗口向历史加入一条简短的固定提醒正文（受模板与回合数约束）。

#### KV 缓存影响

仅追加：提醒跟在既有前缀之后，绝不改写更早消息，且只在投递或归属记忆提交后重置。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **自动化位于本包旁**——`/memory reflect`、`/memory dream`、`/memory retry`、`/memory jobs`、事实抽取、空闲/关闭梦境触发与只读召回旁路由 `dsh-memory-automation` 委托或运行；写入提醒由本包拥有，本包还声明持久提醒消息来源。
- **已存储较旧会话需要会话读取器**——为非活跃已存储顶层会话执行 `/memory reflect <sessionId>` 需要挂载会话查询或会话数据读取器；会话不可用时会返回明确错误。
- **不进行空闲刷新** — 已提交记忆变化只会在下一个顶层 pre-step 投影；空闲会话不会因记忆消息而被唤醒。
- **召回投递独立实现** — 本包声明持久提醒消息来源，`dsh-memory-automation` 运行只读判断者并在安全边界投递已接受提醒。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
