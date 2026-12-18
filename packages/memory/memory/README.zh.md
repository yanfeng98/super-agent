---
description: "按工作区保存的用户私有 Markdown 与 Git 记忆仓库：身份解析、已提交笔记操作、凭据筛查、锁串行化与投影编译。"
kind: "package-reference"
---

# @deepseek-ai/dsh-memory

[English](README.md) | 中文

## 概述

`dsh-memory` 提供 Host 侧工作区记忆服务。在 Git 内，每个身份是主检出/公共仓库根目录，使链接的 worktree 共享一份记忆；在 Git 之外，它是规范化工作目录。每个身份在可配置记忆根目录下拥有惰性的用户私有 Markdown 与 Git 仓库，运行时锁位于其旁；只有已提交的 `HEAD` 是权威记忆。服务校验笔记路径、frontmatter 描述与已识别凭据，跨进程串行化提交，并渲染有界遮蔽基线与更新投影。它还提供供 Web 记忆页面使用的类型化 `memory` Remote 命名空间。它本身不注册提示词、工具或模型调用。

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

在需要使用工作区记忆的 profile 中，把服务与会话集成一起挂载。默认 profile 不会挂载它。服务依赖 `subprocess` 接缝来执行 Git 操作。

```yaml
- id: memory
  name: '@deepseek-ai/dsh-memory'
  config:
    memoryRoot: !!js dshPath('data', 'memory')
    runtimeRoot: !!js dshPath('state', 'memory')
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `memoryRoot` | `$DSH_HOME/data/memory` | 存放每个工作区身份仓库的根目录 |
| `runtimeRoot` | `$DSH_HOME/state/memory` | 存放位于仓库旁的运行时状态（`gitconfig`、写锁、临时索引）的根目录 |
| `maxNoteBytes` | `32768` | 单条笔记的最大 UTF-8 字节数；至少为 256 |
| `systemBudgetChars` | `8000` | 一次基线投影中 `system/` 笔记标题与正文的字符预算；至少为 128 |
| `externalBudgetChars` | `4000` | 一次基线投影中外部笔记路径/描述条目的字符预算；至少为 128 |
| `updateBudgetChars` | `6000` | 一次合并更新投影中变更条目的字符预算；至少为 128 |
| `lockTimeoutMs` | `10000` | 等待每仓库跨进程写锁的最长毫秒数 |
| `gitTimeoutMs` | `15000` | 单条 Git 命令终止前的最长毫秒数 |
| `memoryModel` | 继承 | 专用 `provider`、`model` 与可选 `reasoningEffort`；未设置时继承触发会话模型 |
| `writeNudgeTurns` | `10` | 会话无记忆提交达到该已接受顶层用户回合数后写入提醒 |
| `reflectionSteps` | `25` | 自动反思触发之间的已完成助手步数 |
| `dreamIdleMs` | `1800000` | 顶层会话 settle 后自动梦境整理前的空闲毫秒数 |
| `dreamMinIntervalMs` | `86400000` | 每个工作区两次自动梦境整理之间的最小间隔毫秒数 |
| `reflectionSnapshotChars` | `24000` | 单次反思会话快照的字符预算 |
| `reflectionMaxSteps` | `8` | 单次反思尝试的最大模型/工具循环步数 |
| `reflectionMaxToolCalls` | `32` | 单次反思尝试的最大草稿工具调用数 |
| `reflectionTimeoutMs` | `120000` | 单次反思尝试的端到端期限 |
| `factsDebounceTurns` | `4` | 事实抽取前累计的已结束顶层回合数；待处理窗口最多保留最近这么多个回合 |
| `factsSnapshotChars` | `24000` | 发送给事实抽取的已结束回合增量累计字符预算 |
| `factsMaxSteps` | `8` | 单次事实抽取尝试的最大模型/工具循环步数 |
| `factsMaxToolCalls` | `32` | 单次事实抽取尝试的最大草稿工具调用数 |
| `factsTimeoutMs` | `120000` | 单次事实抽取尝试的端到端期限 |
| `workerMaxTokens` | `2048` | 记忆 worker 单次模型请求的输出 token 上限 |
| `backoffBaseMs` | `1000` | 自动记忆任务失败后的首次重试延迟 |
| `backoffMaxMs` | `300000` | 自动记忆任务失败后的最大重试延迟 |
| `maxAttempts` | `5` | 任务停泊等待手动重试前的失败尝试次数 |
| `maxQueuedPerSession` | `1` | 每个顶层会话及任务类别的最大排队自动记忆任务数 |
| `maxQueuedTotal` | `16` | 每个工作区身份的最大排队自动记忆任务数 |
| `maxActiveWriters` | `1` | 每个工作区身份的最大并发记忆 worker 数 |
| `recallMaxCandidates` | `2` | 单次唤醒最多提供的召回候选数（0 禁用召回唤醒） |
| `recallWakesPerWindow` | `2` | 单个冷却窗口内每会话允许的已投递召回唤醒数 |
| `recallCooldownMs` | `600000` | 召回投递冷却窗口毫秒数 |
| `recallWakeConcurrency` | `2` | 每个工作区身份的机器级并发召回唤醒租约数 |
| `recallSlotWaitMs` | `15000` | 等待召回唤醒租约的最长毫秒数 |
| `recallWakeDeadlineMs` | `90000` | 单次召回唤醒的端到端期限 |
| `recallWakeHardCapMs` | `300000` | 自召回唤醒准入起算的硬上限 |
| `recallMaxToolCalls` | `8` | 单次召回唤醒的只读工具调用预算 |
| `recallContextBudgetTokens` | `48000` | 单个召回旁路的估算 token 上下文预算 |
| `recallReseedFraction` | `0.6` | 触发 reseed 的旁路预算比例 |
| `recallUserPromptChars` | `4000` | 捕获用户提示的每条事件字符上限 |
| `recallAssistantTextChars` | `1500` | 捕获助手文本的每条事件字符上限 |
| `recallToolArgsChars` | `400` | 捕获工具参数的每条事件字符上限 |
| `recallToolResultChars` | `600` | 捕获工具结果的每条事件字符上限 |
| `recallRetainedEvents` | `20` | 折叠进摘要前保留的近期召回事件数 |
| `recallSummaryChars` | `1024` | 折叠召回事件摘要的字符上限 |
| `recallBackoffBaseMs` | `1000` | 召回唤醒重试退避基数 |
| `recallBackoffMaxMs` | `300000` | 召回唤醒重试退避上限 |
| `recallMaxUserTerms` | `4` | 单次召回词法查询的最大用户文本词数 |
| `recallMaxToolTerms` | `2` | 单次召回词法查询的最大工具参数词数 |

无效配置在插件加载时以 `MEMORY_INVALID_CONFIG` 或 Schemastery 校验错误失败。定时器类字段最大接受 2,147,483,647 毫秒，即 Node 定时器范围。生成的[配置目录](../../../docs/config-catalog.zh.md#deepseek-aidsh-memory)是字段的穷尽式参考。

### 身份与存储

会话的工作目录解析为一个身份。在 Git 检出内，身份是主检出/公共仓库根目录，因此链接的 worktree 共享主检出的仓库；在 Git 之外，它是解析符号链接后的规范化工作目录。不需要 Workspace 记录。记忆仓库目录为 `memoryRoot/<hash>`，运行时状态为 `runtimeRoot/<hash>`；两者都要到首次写入时才创建。对尚无仓库的身份执行读取或投影会得到空记忆。

已提交的 `HEAD` 是唯一的权威记忆。仓库是普通 Git 仓库，文件会物化在工作树中，因此人可以查看或编辑；未提交的编辑只有提交后才生效。服务写入会在每仓库文件锁下构造 blob、临时索引、树与提交对象，然后原子更新 `HEAD` 并同步已变更的工作树路径。每次提交记录 `Memory-Writer-Kind`、可选的 `Memory-Session-Id`、可选的 `Memory-Turn-Id` 与 `Memory-Committed-At-Ms` trailer。

### 笔记、提交与失败

笔记路径是规范化的仓库相对 `.md` 路径；绝对路径、路径穿越、反斜杠、控制字符、`.git` 段、指令文件名（`AGENTS.md`、`CLAUDE.md`）、符号链接以及逃逸出仓库的路径都会以 `MEMORY_INVALID_PATH` 拒绝。笔记以 YAML frontmatter 开头，必须携带非空字符串 `description`；损坏的 YAML、缺少分隔符或空白描述会以 `MEMORY_INVALID_NOTE` 失败。过大的笔记以 `MEMORY_NOTE_TOO_LARGE` 失败。`system/` 下的笔记会连同正文投影；其他笔记都是外部笔记，只投影路径与描述。

已识别的凭据模式（私钥、Bearer token、带前缀密钥、JWT token、高熵裸密钥、赋值与空白混淆形式，在去除零宽字符并规范化不换行字符之后识别）在笔记路径与正文上会以 `MEMORY_CREDENTIAL_REJECTED` 拒绝；错误只报告模式类别，绝不回显匹配文本。已经存储在已提交内容中的材料，在面向模型的列表、搜索摘录、读取与投影中以 `***` 遮蔽。

`commit()` 以可选 `expectedRevision` 原子接受已校验的写入与删除。不匹配会在应用任何修改前以携带 `currentRevision` 与 `expectedRevision` 的 `MEMORY_CONFLICT` 失败，因此失败请求不会留下部分提交。跨进程锁串行化并发写入者；锁等待耗尽以 `MEMORY_LOCK_TIMEOUT` 失败。

服务还暴露供跨项目召回使用的只读身份作用域操作。`resolveTouchedProject()` 把被触及的本地文件路径映射到包含它的项目身份，但仅当该身份已有记忆仓库时返回：Git 内使用 worktree 共享的主检出/公共根目录，Git 外使用向上最近的已有仓库规范化父目录，且绝不创建仓库。`snapshotByIdentity()`、`searchByIdentity()` 与 `readByIdentity()` 以相同的笔记路径校验与凭据遮蔽读取此前解析过的已知身份的已提交 `HEAD`，绝不初始化或写入仓库；未知身份 id 以 `MEMORY_IDENTITY_UNAVAILABLE` 失败。

### 面向用户的 Remote 操作

`MemoryService` 继承 Typert Remote 服务，并为 Web 记忆页面及 CLI 命令对等能力提供八个 `memory/*` 端点。`workspaceSnapshot` 读取已提交的身份路径、`HEAD` 修订、不包含正文的笔记摘要、带专用/继承来源与可用性的生效后台模型状态、持久自动化任务、任意待处理一次性会话提示以及可见的持久状态降级；`workspaceRead` 返回供编辑器使用的单条笔记完整存储文本；`workspaceWrite` 与 `workspaceDelete` 以 `user` 写入者类型提交用户编辑与删除，并要求编辑器传入 `expectedRevision`；`workspaceReflect` 为该工作区的活跃或已存储顶层会话排队手动反思；`workspaceDream` 为该工作区排队手动梦境整理；`workspaceRetry` 重试停泊或退避中的任务；`workspaceAcknowledgeNotice` 清除待处理的一次性提示。`HEAD` 已移动时以携带当前与预期修订的 `memory/conflict` 失败；校验失败映射为类型化 `memory/*` 失败（`memory/workspace-unavailable`、`memory/invalid-path`、`memory/invalid-note`、`memory/invalid-request`、`memory/note-too-large`、`memory/credential-rejected`、`memory/note-not-found`、`memory/conflict`、`memory/lock-timeout`、`memory/automation-unavailable`、`memory/session-unavailable`、`memory/job-not-found`、`memory/job-not-retryable`、`memory/queue-full`、`memory/model-unavailable` 或 `memory/failed`）。凭据失败只包含模式类别，错误消息经过凭据遮蔽，失败请求绝不产生部分提交。客户端安全的请求、结果与失败详情类型位于 [`src/types.ts`](src/types.ts)，并通过 `./client` 入口重导出。

### 投影编译

`compileProjection()` 将会话钉住的修订与已提交 `HEAD` 比较。没有 pin 时，如果已提交记忆包含笔记，生成初始基线；有 pin 时，`HEAD` 匹配则不返回消息，`HEAD` 移动后生成一条合并更新，列出 `system/` 笔记的净变更以及新增/更新/删除的外部条目；当钉住的修订或身份不再可用且已提交记忆仍包含笔记时，生成带重置提示的新基线。`forceBaseline` 在接受的压缩后请求新基线。预算超限会说明哪些笔记被截断或省略，而不是静默丢弃。`dsh-memory-session` 中的会话集成决定何时注入这些消息。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

本节说明仓库与投影结构；可观察行为与失败代码见[使用本包](#use-this-package)。

### 设计

- **已提交对象原子性。** 校验在加锁前完成。锁内，blob 与隔离的临时索引构造新树与提交对象；`git update-ref HEAD` 是唯一的原子发布点。工作树文件在发布后同步，因此校验失败、冲突或 Git 命令失败不会改动 `HEAD`，也不会留下被拒修改的工作树内容。
- **共享身份。** Git 发现读取 `--show-toplevel` 与 `--git-common-dir`；名为 `.git` 的公共目录标识主检出，使链接的 worktree 映射到同一仓库，而子模块与非 Git 目录保留各自路径身份。
- **渲染前遮蔽。** 投影渲染在描述、路径与正文中遮蔽凭据并转义功能自有标签；原始存储笔记通过 `snapshot()` 保留给未来面向用户的编辑器，而面向模型的接口返回已遮蔽值。
- **单一服务所有者。** 身份缓存、Git 执行、笔记解析、凭据筛查、锁串行化与投影渲染都位于本包，使后续命令、Web UI、自动写入与召回消费者共享一份权威实现。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | `MemoryService`、公共笔记操作、投影规划与入口导出 |
| [`src/repository.ts`](src/repository.ts) | 身份解析、Git 管线、锁、提交与快照 |
| [`src/git.ts`](src/git.ts) | 带输出与超时界限的子进程 Git 执行器 |
| [`src/config.ts`](src/config.ts) | Schemastery 配置、默认值与校验 |
| [`src/note.ts`](src/note.ts) | 路径规则、frontmatter 解析与笔记类型 |
| [`src/credentials.ts`](src/credentials.ts) | 凭据类别、筛查与 `***` 遮蔽 |
| [`src/projection.ts`](src/projection.ts) | 有界基线与更新文本渲染 |
| [`src/error.ts`](src/error.ts) | `MemoryError` 与稳定失败代码 |
| [`src/types.ts`](src/types.ts) | 客户端安全的 Remote 请求/结果类型与 Remote 失败详情声明 |
| [`src/automation-contract.ts`](src/automation-contract.ts) | 挂接到服务的可选自动化接口与触发通知 |
| [`src/client.ts`](src/client.ts) | `src/types.ts` 的客户端命名空间类型重导出 |

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [记忆会话集成](../memory-session/README.zh.md) — 消费本服务的 `memory` 工具、`/memory` 命令、写入提醒、settle 触发与 pre-step 投影注入。
- [记忆自动化](../memory-automation/README.zh.md) — 持久反思任务、只读召回旁路、隔离草稿 worker、父进程校验与校验后自动提交。
- [Web 记忆页面](../../client/ui-memory/README.zh.md) — 调用 `memory` Remote 命名空间的侧栏页面与上下文块。
- [记忆组映射](../README.zh.md) — 组内包及其组合方式。

-----

<a id="model-experience"></a>
## 模型体验

### 已提交记忆基线

#### 模型看到什么

会话集成把渲染后的 `<memory-context>` 基线作为带来源的 user 角色消息注入。它包含修订与参考上下文框架、`systemBudgetChars` 内的 `system/` 笔记正文、`externalBudgetChars` 内的外部笔记路径与描述条目，以及预算超限时的省略或截断提示。

#### Token 影响

每个钉住基线一条保留消息；system 正文最多占用 system 预算加有界提示，外部条目最多占用 external 预算加有界提示。

#### KV 缓存影响

仅追加：基线消息跟在已有对话前缀之后，直到压缩将其遮蔽，后续提交不会改写已有条目。

### 已提交记忆更新

#### 模型看到什么

`HEAD` 移动后，会话集成为一个步骤注入渲染后的 `<memory-update>` 消息。它列出从钉住修订到当前 `HEAD` 的 `system/` 笔记内容变化，以及新增、更新或删除的外部条目；钉住修订不可用时附带重置基线提示。

#### Token 影响

提交后每个步骤最多一条有界更新；变更正文受 `updateBudgetChars` 及有界省略或截断提示限制。

#### KV 缓存影响

仅追加：更新跟在可复用前缀之后，不会改写更早的钉住基线。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **不含自动写入或召回执行** — 反思、事实抽取与梦境整理任务、只读召回旁路、草稿 worker 与校验后自动提交位于独立的 `dsh-memory-automation` 包；本包只服务它们的仓库、配置、状态与投影操作。
- **仅本地执行主机** — 记忆仓库位于本地 DSH 用户目录；远程执行主机的文件系统工具不会访问本服务。
- **不合并历史** — 并发写入者通过锁串行化，乐观冲突会拒绝而不是合并分歧草稿。
- **快照读取随笔记数量增长** — 列表或投影会从 Git 对象读取每条已提交笔记，不使用持久缓存。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
