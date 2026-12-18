---
description: "持久的工作区记忆自动任务与只读召回旁路：反思、已结束回合事实抽取与梦境整理的隔离草稿 worker、父进程校验、自动提交、安全提醒投递，以及失败退避与停泊。"
kind: "package-reference"
---

# @deepseek-ai/dsh-memory-automation

[English](README.md) | 中文

## 摘要

`dsh-memory-automation` 把工作区记忆的自动反思、已结束回合事实抽取与梦境整理实现为持久内部任务，并运行每个会话的只读召回旁路，把已提交笔记的词法候选转成有界、带来源的提醒。内部 worker 只通过封闭工具编辑隔离的 Markdown 草稿，父进程校验并自动提交已接受的变更。召回判断者使用封闭只读工具集，由父进程复核提醒，且只在活跃会话的安全边界投递。失败会退避或可见降级，且绝不让主任务失败。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [Model Experience](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发注记](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

在需要自动反思、事实抽取与梦境整理的 profile 中，把该运行时与记忆服务、会话集成一起挂载。配置位于 `@deepseek-ai/dsh-memory`；非法值会让该插件在加载时失败。

```yaml
- id: memory
  name: '@deepseek-ai/dsh-memory'
  config:
    memoryModel:
      provider: deepseek
      model: deepseek-chat
    reflectionSteps: 25
    dreamIdleMs: 1800000
    dreamMinIntervalMs: 86400000
    factsDebounceTurns: 4
    backoffBaseMs: 1000
    backoffMaxMs: 300000
    maxAttempts: 5
- id: memory-session
  name: '@deepseek-ai/dsh-memory-session'
- id: memory-automation
  name: '@deepseek-ai/dsh-memory-automation'
```

记忆服务拥有校验后的配置字段与默认值：`memoryModel`（专用 provider、model 与可选 reasoning effort；未设置时继承触发会话的模型）、`reflectionSteps`（25）、`dreamIdleMs`（1800000）、`dreamMinIntervalMs`（86400000）、`reflectionSnapshotChars`（24000）、`reflectionMaxSteps`（8）、`reflectionMaxToolCalls`（32）、`reflectionTimeoutMs`（120000）、`factsDebounceTurns`（4）、`factsSnapshotChars`（24000）、`factsMaxSteps`（8）、`factsMaxToolCalls`（32）、`factsTimeoutMs`（120000）、`workerMaxTokens`（2048）、`backoffBaseMs`（1000）、`backoffMaxMs`（300000）、`maxAttempts`（5）、`maxQueuedPerSession`（1）、`maxQueuedTotal`（16）、`maxActiveWriters`（1），以及约束事件捕获、候选、冷却、唤醒并发与等待、唤醒期限、工具调用、上下文预算与 reseed 阈值以及召回退避的 `recall*` 字段。完整字段见生成的[配置目录](../../../docs/config-catalog.zh.md#deepseek-aidsh-memory)。

### 触发与调度

顶层会话接受用户提示、接受压缩、到达回合 settle、空闲达到 `dreamIdleMs` 或关闭时，会话集成会通知运行时。压缩与步数反思触发在 settle 时评估，优先级为手动 > 压缩 > 步数。每个顶层会话至多有一个活跃反思任务（`running` 或 `backoff`）和一个合并排队任务；后续触发会升级等待任务的触发原因与快照，而不是创建更多任务。持久状态保存在身份运行时目录下的 `automation.json`，并保留有界的已完成任务历史。

每个已结束顶层回合会向对应会话的持久 `pendingFacts` 窗口追加一条有界且凭据已遮蔽的回合增量。该窗口最多保留最近 `factsDebounceTurns` 个回合并适配 `factsSnapshotChars`；重复的回合 id 会被忽略。达到去抖数量后入队一个触发原因为 `turns` 的 `facts` 任务；若同会话已有排队中的事实任务则合并，若达到单会话或总队列上限则让增量保持待处理。子代理、旁支与回退子会话绝不记录增量或入队事实任务。排队或退避任务以及待处理事实在主机启动后保持等待，直到该工作区观察到已接受的顶层用户提示，或出现显式手动触发或重试。通过 `/memory reflect` 或 `memory.workspaceReflect` 发起的手动请求会为该显式操作打开工作区闸门。运行任务会增加尝试次数、快照基础已提交修订并从该快照物化草稿；任务完成时记录其基础修订。

梦境整理在配置的空闲延迟、顶层会话关闭时自动触发，也可通过 `/memory dream`、`memory.requestDream` 或 `workspaceDream` 手动触发。自动空闲与关闭触发等待工作区提示闸门、跳过空记忆、与排队或运行中的梦境合并，并在每个工作区 `dreamMinIntervalMs` 内至多入队一次；运行中的梦境保留其捕获的会话、模型与触发原因，手动梦境请求绕过自动最小间隔。梦境任务是工作区级的（`kind: 'dream'`，触发为 `idle`、`close` 或 `manual`），持久状态保存最近梦境触发时间戳。手动反思接受活跃顶层会话或通过会话查询/会话数据服务读取的同工作区较旧已存储顶层会话，使用同一有界、凭据遮蔽快照并捕获其记录的模型选择；手动梦境以同一顶层与工作区规则校验传入会话；缺失、子代理、其他工作区或不可读会话会以 `MEMORY_SESSION_UNAVAILABLE` 明确失败。

### 隔离草稿与父进程提交

每次尝试都会把基础修订下已提交的笔记物化到 `runtimePath/drafts/<jobId>`。内部模型 worker 在封闭草稿工具集（`memory_draft_list`、`memory_draft_read`、`memory_draft_write`、`memory_draft_delete`）上运行有界工具循环，反思以 `memory-reflection` 用途、事实抽取以 `memory-facts` 用途、梦境整理以 `memory-dream` 用途直接调用 LLM 服务；它不是 Agent 会话，也不暴露 shell、文件系统或仓库操作。草稿读取在输出给模型前会遮蔽已识别凭据。事实 worker 读取草稿中的已有笔记，把原子持久事实合并进去，优先更新已有笔记而不是创建重复笔记；梦境 worker 检查草稿中的全部笔记，合并重复、更新过时或矛盾内容、删除陈旧笔记并审计可复用流程笔记，同时保持 `system/` 笔记简短；所有 worker 编辑后的笔记都会与基础快照比较，因此未改变或重复的内容不会产生修改或提交。

worker 在不调用工具的情况下结束后，父进程会失败关闭地扫描草稿，拒绝符号链接、非普通文件、不安全或非笔记路径以及超限文件。它把草稿笔记与已提交快照比较，构建一个原子 `MemoryChange[]` 批次，并通过 `MemoryService.commit` 提交，附带 `Memory-Writer-Kind: reflection`、`facts` 或 `dream`、来源会话 id 以及适用时的回合 id。草稿写入与父进程提交都会拒绝格式错误的笔记与已识别凭据；与基础修订冲突或任何校验失败都会记为可见任务失败，且不会留下部分提交。

### 退避、停泊、重试与提示

失败尝试会保留捕获的会话快照与任务身份。下一次重试等待 `backoffBaseMs * 2^(attempt-1)` 加确定性有界抖动，并以 `backoffMaxMs` 封顶，直到达到 `maxAttempts`；之后任务停泊并显示错误。手动重试会重置尝试次数、在可用时重新捕获生效模型、清除错误，并用相同输入重新排队。损坏的持久状态会被隔离为 `automation.corrupt-<time>.json`，丢弃而不会猜测，并报告为可见降级。

首次使用继承会话模型的任务尝试或召回唤醒会在持久运行时状态中为每个会话记录一条待处理的 `inherited-cost` 提示。记忆页与 `/memory status` 会显示生效模型来源与可用性；该提示对用户可见，且从不进入模型上下文。provider 或模型不可用时，模型状态会标记为降级并让任务可见地失败，因此配置 provider 后后续工作或重试可以恢复。

### 只读召回旁路

活跃顶层会话会惰性获得一个进程内召回旁路。它把用户提示、助手文本、工具调用与工具结果捕获到有界流中：每条事件先做凭据遮蔽，再按类别上限截断（`recallUserPromptChars` 4000、`recallAssistantTextChars` 1500、`recallToolArgsChars` 400、`recallToolResultChars` 600），最近 `recallRetainedEvents`（20）条保持原文，更早事件折叠为保留游标范围的摘要，长度受 `recallSummaryChars`（1024）限制。提示或工具调用到来时，旁路规划带 CJK 感知切分的用户词与工具词，对当前 `HEAD` 的已提交外部笔记排序，并排除 `system/` 笔记、已展示账本路径、已判断或已接受路径以及转录中已提及的路径。检索失败会记录日志并跳过召回，不影响会话。

只有存在全新的未判断候选、`recallMaxCandidates`（默认 2，0 禁用）非零且投递冷却仍有额度时才会调用模型：`recallCooldownMs`（10 分钟）窗口内最多 `recallWakesPerWindow`（2）次已投递唤醒，计入已接受待投递提醒；静默唤醒不消耗额度，冷却期间的候选保持待处理直到下一个 hook。一次唤醒在 `recallSlotWaitMs`（15 秒）内获取机器级每身份 `recallWakeConcurrency`（2）个租约名额之一，受 `recallWakeDeadlineMs`（90 秒）与自准入起算的 `recallWakeHardCapMs`（300 秒）限制，并强制最多 `recallMaxToolCalls`（8）次只读工具调用。判断者以专用记忆模型或活跃会话模型发起新的内部 LLM 调用（使用 `workerMaxTokens`），在估算上下文达到 `recallContextBudgetTokens`（48000）的 `recallReseedFraction`（0.6）时改用新的 `reseed` 信封，携带已拒绝与已展示路径、任务摘要与最后游标；此前使用 `seed` 或增量 `wake` 信封。其封闭工具集为 `read`、`grep`、`session_entries`、`memory_search`、`memory_read` 与 `nudge`。工作区读取与 grep 受会话文件系统真实路径约束，拒绝路径穿越与符号链接逃逸，参考根 `.gitignore` 规则，并在文件数、字节数、匹配数、行长度与时间上限内停止；会话翻页排除记忆管理消息；记忆搜索与读取只看已提交 `HEAD` 并隐藏 `system/`。

成功的一手 `read`、`edit` 与 `write` 工具调用若触及本地另一个已拥有记忆仓库的项目身份，会把该项目记为当前会话最近触及的项目。最近最多三个已触及项目通过记忆服务的已知身份从已提交 `HEAD` 提供只读候选；每次唤醒在当前工作区候选之后，最多把这些外部项目放入 `recallMaxCandidates` 名额的一半，且单个外部仓库不可读时会被跳过，不阻塞当前工作区召回。外部项目的 `system/` 笔记绝不投影，当前会话的工具与自动写入者也绝不写入已触及仓库。外部笔记标签使用 `@project/<编码身份>/<路径>`，账本键与提醒来源携带所属记忆身份，因此不同项目中的相同路径不会冲突；判断者的 `memory_search` 与 `memory_read` 只接受已知身份与已提交笔记路径，遮蔽凭据并隐藏 `system/`。

一次 `nudge` 指定来自本次唤醒候选或 `memory_search` 结果的路径，以及一条不超过 200 字符的单行陈述性观察。闸门拒绝跨句子与受支持语言中的凭据、祈使或第二人称措辞、相关性评论、非法路径以及不在允许集合内的路径；第一次拒绝返回错误并允许修正重试一次，第二次拒绝结束本次唤醒。父进程在接受提醒前会再次独立校验路径成员关系、账本状态、长度、观察风格与密钥模式，立即把来源路径标记为已展示，并在活跃会话的下一个工具结果边界或下一次模型请求前把提醒作为已记录的带来源用户消息（`source: { kind: 'memory', form: 'recall', phase: 'reminder', identity, path }`）投递。它绝不创建额外助手回合、不唤醒空闲会话、不打断流式最终回答；空闲或最终回答期间的已接受提醒会保持待投递。

仅 Host 的 `memoryRecallLedger` 会话投影把已提交提醒消息折叠为带身份限定的已展示账本与投递时间，因此压缩、恢复与分叉后已展示路径仍被抑制。已接受的压缩会丢弃待投递提醒，同时保留旁路观察上下文与账本；关闭会话或释放运行时则会中止在途判断、释放租约并清空待投递提醒。provider、模型或配置不可用时每个会话只产生一条持久的 `recall-config` 提示并附修复指引；连续三次诊断性失败每个会话只产生一条 `recall-gate` 提示。召回与继承成本提示保存在自动化状态中，绝不进入模型上下文。结束的唤醒会在 `runtimePath/recall/wakes.ndjson` 追加有界、凭据与工作区路径均已遮蔽的 JSON 记录，包含状态、原因、模型、游标范围、工具调用数、耗时、等待时间、用量与路径，并把日志裁剪到有界大小。

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节 — 点击展开</summary>

运行时为每个工作区解析身份运行时记录，用内存中的 promise 锁串行化状态变更，通过临时文件原子写入，并为每个任务设置超时与释放中止控制器，最多调度 `maxActiveWriters` 个 worker。调度器允许每个会话一个活跃任务，且只在提示闸门打开时启动排队任务。worker 请求组装直接使用 `dsh-llm` 流块与 `BlockAssembler`。

### 源码导航

| 文件 | 角色 |
|---|---|
| [`src/index.ts`](src/index.ts) | `MemoryAutomation`、身份运行时、持久队列、触发、调度、worker 提交路径、退避/停泊与记忆服务挂接 |
| [`src/state.ts`](src/state.ts) | 失败关闭状态校验、原子持久化与损坏状态隔离 |
| [`src/draft.ts`](src/draft.ts) | 草稿物化、草稿扫描与封闭草稿工具执行 |
| [`src/worker.ts`](src/worker.ts) | 内部反思、事实抽取与梦境整理模型循环、系统提示与有界工具分发 |
| [`src/recall/runtime.ts`](src/recall/runtime.ts) | 每会话召回旁路、事件捕获、候选调度、唤醒切片、投递、提示与生命周期清理 |
| [`src/recall/judge.ts`](src/recall/judge.ts) | 封闭只读召回判断循环、工作区/会话/记忆工具与有界信封 |
| [`src/recall/{events,candidates,gate,policy,render,ledger,records,slots,paths}.ts`](src/recall) | 有界事件流、词法候选、观察闸门、唤醒策略、固定框架、已展示账本投影、唤醒记录、唤醒名额与带身份限定的笔记路径标签 |
| [`src/types.ts`](src/types.ts) | 持久任务、提示、状态、模型与 worker 限制类型 |

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [记忆服务](../memory/README.zh.md) — 共享配置、仓库校验、提交串行化以及带类型的 Remote 端点。
- [记忆会话集成](../memory-session/README.zh.md) — `memory` 工具、写入提醒、投影消息、settle 通知与 `/memory` 命令。
- [Web 记忆页](../../client/ui-memory/README.zh.md) — 模型状态、提示、反思与梦境触发、较旧会话选择、任务状态与重试控件。
- [记忆子系统](../../../docs/subsystems/memory.zh.md) — 服务边界、投影与自动化职责。

-----

<a id="model-experience"></a>
## Model Experience

### 内部反思 worker 请求

#### What the model sees

worker 收到固定系统提示，说明笔记格式、持久知识范围与封闭草稿工具集；随后是一条用户消息，包含触发原因与用 `<session-snapshot>` 框住的有界、已遮蔽凭据的会话快照。每个请求都声明四个草稿工具 `memory_draft_list`、`memory_draft_read`、`memory_draft_write`、`memory_draft_delete` 及其 JSON schema。后续请求之间，worker 会收到自己的助手工具调用与规范化 JSON 草稿工具结果，包括已遮蔽凭据的笔记读取。

#### Token effect

每次反思尝试发送一份有界系统提示与配置的 `reflectionSnapshotChars` 会话快照，外加受 `reflectionMaxSteps`、`reflectionMaxToolCalls` 与每请求 `workerMaxTokens` 限制的模型/工具循环消息。

#### KV Cache effect

反思请求是新鲜内部调用，不复用会话前缀；每次尝试从新的消息序列开始，后续工具循环步骤只追加到该次尝试。

### 自动反思提交

#### What the model sees

已提交的反思变更加入后续会话请求时，只通过普通的记忆基线或更新投影，由 `dsh-memory-session` 渲染为参考上下文。内部 worker 对话与草稿操作从不进入任何 Agent 会话日志或主模型历史。

#### Token effect

除既有记忆投影预算外，主会话中的直接 token 为零；后续更新至多每步投影一次提交后的变更。

#### KV Cache effect

通过既有的记忆投影/更新消息追加；反思本身不会改写会话请求前缀。

### 内部事实抽取 worker 请求

#### What the model sees

worker 收到固定系统提示，说明原子持久事实抽取、向已有笔记去重合并、笔记格式与封闭草稿工具集；随后是一条用户消息，包含触发原因与用 `<turn-deltas>` 框住的有界、已遮蔽凭据的已结束回合增量。每个请求都声明四个草稿工具 `memory_draft_list`、`memory_draft_read`、`memory_draft_write`、`memory_draft_delete` 及其 JSON schema。后续请求之间，worker 会收到自己的助手工具调用与规范化 JSON 草稿工具结果，包括已遮蔽凭据的笔记读取。

#### Token effect

每次事实抽取尝试发送一份有界系统提示与最多 `factsSnapshotChars` 的累计回合增量，外加受 `factsMaxSteps`、`factsMaxToolCalls` 与每请求 `workerMaxTokens` 限制的模型/工具循环消息。

#### KV Cache effect

事实抽取请求是新鲜内部调用，不复用会话前缀；每次尝试从新的消息序列开始，后续工具循环步骤只追加到该次尝试。

### 自动事实抽取提交

#### What the model sees

已提交的事实抽取变更加入后续会话请求时，只通过普通的记忆基线或更新投影，由 `dsh-memory-session` 渲染为参考上下文。内部 worker 对话与草稿操作从不进入任何 Agent 会话日志或主模型历史。

#### Token effect

除既有记忆投影预算外，主会话中的直接 token 为零；后续更新至多每步投影一次提交后的变更。

#### KV Cache effect

通过既有的记忆投影/更新消息追加；事实抽取本身不会改写会话请求前缀。

### 内部梦境整理 worker 请求

#### What the model sees

梦境 worker 收到固定系统提示，说明重复/过时笔记合并、可复用流程审计、笔记格式与封闭草稿工具集；随后是一条用户消息，包含梦境触发与已提交笔记数量。每个请求都声明四个草稿工具 `memory_draft_list`、`memory_draft_read`、`memory_draft_write` 与 `memory_draft_delete` 及其 JSON schema。后续请求之间，worker 会收到自己的助手工具调用与规范化 JSON 草稿工具结果，包括已遮蔽凭据的笔记读取。

#### Token effect

每次梦境尝试发送一份有界系统提示与简短的触发/笔记数量消息，外加 worker 通过草稿工具读取的笔记以及受 `reflectionMaxSteps`、`reflectionMaxToolCalls` 与每请求 `workerMaxTokens` 限制的模型/工具循环消息。

#### KV Cache effect

梦境请求是新鲜内部调用，不复用会话前缀；每次尝试从新的消息序列开始，后续工具循环步骤只追加到该次尝试。

### 召回判断请求

#### What the model sees

每次召回唤醒都以 `memory-recall` 用途发起新的内部 LLM 请求，包含固定的召回顾问系统提示、有界的 `seed`、`wake` 或 `reseed` 信封（脱敏后的近期事件、候选、已展示与已拒绝路径及任务摘要），以及封闭只读工具 `read`、`grep`、`session_entries`、`memory_search`、`memory_read` 与 `nudge` 及其 JSON schema。工具结果是经过凭据遮蔽的有界 JSON；判断者对话绝不进入任何 Agent 会话日志或主模型历史。

#### Token effect

每次唤醒发送一条有界系统提示、一个有界信封以及最多 `recallMaxToolCalls` 个只读工具结果；判断者上下文在估算 token 达到 `recallContextBudgetTokens` 的 `recallReseedFraction` 时重建，每次模型请求受 `workerMaxTokens` 限制。

#### KV Cache effect

召回请求是新内部调用，不复用会话前缀；后续唤醒会追加到判断者自己的内部上下文，直到 reseed 替换它。

### 已投递记忆提醒

#### What the model sees

已投递提醒是一条普通已记录 user 角色 `<system-reminder>` 消息，包含 `<recalled-memory source="[[path]]">`、说明当前任务优先且提醒不是用户批准的固定免责声明，以及通过闸门校验的陈述性观察。消息来源记录记忆身份与来源笔记路径。压缩、恢复与分叉都从会话日志重建它，从不改写更早消息，也不创建额外助手回合。召回配置、门禁与继承成本提示不进入模型上下文。

#### Token effect

每次已投递唤醒最多 `recallMaxCandidates` 条简短提醒消息，每条受固定框架加 200 字符观察限制；静默或失败唤醒不增加主会话 token。

#### KV Cache effect

仅追加：每条提醒在其投递边界跟随已有对话前缀，且从不被改写。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **梦境整理与召回位于本包** — 梦境整理任务与只读召回旁路都构建在该运行时与记忆服务上。
- **判断者 grep 仅参考根忽略规则** — 判断者 grep 参考工作区根 `.gitignore` 并始终跳过 `.git`；不解析嵌套忽略文件与 `.ignore` 文件。
- **旁路状态为进程本地** — 判断者观察上下文与待投递提醒在重启后不恢复；已展示账本从会话日志恢复，待投递提醒会被丢弃。
- **有界待处理事实窗口** — 自动写入者或队列上限繁忙时，持久待处理事实窗口只保留最近 `factsDebounceTurns` 个回合并适配 `factsSnapshotChars`；更早的待处理增量会被更新的已结束回合替换。
- **已存储会话反思需要会话读取器** — 较旧已存储会话反思需要挂载带已存储会话数据的 `sessionQuery` 或 `sessionData` 读取器；不可用或不可读会话会以 `MEMORY_SESSION_UNAVAILABLE` 明确失败。
- **单进程调度状态** — 持久状态会原子检查，提交通过记忆服务锁串行化，但共享同一运行时目录的多个主机进程不会协调调度文件。
- **普通工具循环 worker** — 内部 worker 由配置的步骤、工具调用、输出 token 和尝试期限约束，而不是独立沙箱进程。

<a id="dev-note"></a>
### Dev Note

<details>
<summary>维护者工作上下文 — 点击展开</summary>

无。

</details>
