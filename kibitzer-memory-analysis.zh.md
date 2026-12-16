# Kibitzer 跨会话记忆与提醒：作用、工作机制与对 DSH 的借鉴

> 分析对象：<https://github.com/code-yeongyu/oh-my-openagent>（`dev` 分支，抓取快照提交 `bb2fb40fe661fb9c42f0662c69e1310c6b3ec362`；核心实现位于 `packages/memory-core/` 与 `packages/omo-senpi/src/components/memory/`，运行在 Senpi 宿主上）
> 对照实现：本仓库工作区分支 `agent/research-kibitzer-memory-541eafb55c85`，基线提交 `e8a158df62`
> 方法：直接阅读仓库源码、记忆组件说明、配置参考与相关测试，逐条给出路径与行号；未运行 oh-my-openagent 本体。

## 结论

**Kibitzer 不是一个“把旧对话塞回上下文”的插件，而是一条完整的跨会话记忆闭环中的“只读召回判断旁路”：持久化仓库负责记，后台子任务负责写，独立的常驻小模型负责在正确的时刻提醒主代理。**

它解决的不是“有没有地方存记忆”，而是三个更实际的问题：

1. **会话失忆**：新会话不知道这个项目、这个用户、上次踩过的坑，用户被迫反复解释。
2. **记忆写了却不用**：笔记保存了，但主模型在长上下文里不会主动想起；把所有笔记都塞进系统提示又会挤占上下文、制造噪声。
3. **提醒太多或提醒错地方**：只要关键词命中就注入记忆，会打断任务并制造误报；让主模型每步都自己查记忆，又增加主模型的工具调用与注意力负担。

Kibitzer 的答案是：记忆放在可审计的 git 仓库里；写入由显式记忆工具、自动 reflection、事实抽取和定期 consolidation 完成；读取交给一个与主会话并行的、**只读**的、运行在便宜模型上的 resident sidecar。它只监听主会话的裁剪后事件，只在词法检索发现“这条记忆尚未判断过、且可能影响下一步动作”时才被唤醒；唤醒后可以查工作区、翻主会话记录、搜记忆，唯一能做的动作是输出一条不超过 200 字符、带来源路径、明确声明“仅供参考”的提醒。没有候选就不唤醒模型，没有把握就保持沉默。

对 DSH 的借鉴价值，不在于照搬它庞大的记忆功能清单，而在于四点可迁移的设计：**两层记忆投影、异步主动写入、词法候选门控 + 只读小模型复核、以及模型可见即入日志的安全投递**。DSH 已有事件日志、跨会话全文检索、上下文注入、后台任务和模型工具等接缝，可以在不改 agent-loop 的前提下先做“记忆仓库 + 显式工具 + 写入提醒”，再按需要加入自动 reflection 与 Kibitzer 式召回旁路。

---

## 一、它由哪些部分组成

oh-my-openagent 把记忆做成一条“旁路”，与主代理的职责分开：

| 角色 | 谁来做 | 做什么 | 关键边界 |
| --- | --- | --- | --- |
| 记忆仓库 | git + Markdown 文件 | 跨会话保存身份、偏好、约束、项目知识、人物卡片、技能 | 只从已提交的 `HEAD` 读取；未提交工作区永不进入提示或召回 |
| 显式读写 | 主代理的 `memory` / `memory_apply_patch` 工具 | 新建、替换、插入、删除、改名、改描述 | 受 `memory-write` 跨进程锁保护，自动提交 |
| 写入提醒 | `memory.nudge` | 连续多个用户回合没有保存时，在记忆元数据里提醒主代理保存 | 默认每 10 个用户回合；靠提交尾注识别“本会话确实保存过” |
| 自动沉淀 | reflection / facts / dream 后台子任务 | 反思对话写入长期笔记、抽取事实、空闲时整合与审计 | 子代理不直接碰 git；父进程校验后提交；失败退避并可自动停泊 |
| 记忆投影 | `compileMemoryBlock` | 把 `system/` 块和外部笔记的“路径 + 描述”编译进提示 | 会话首次请求固定到一个提交；会话中途的变化只发公告，不静默改写系统提示 |
| 召回旁路 | Kibitzer sidecar | 监听事件、生成词法候选、唤醒小模型判断、输出提醒 | 每个主会话一个；只读；只能通过 `nudge` 说话；不唤醒空闲会话 |
| 手动入口 | `/search`、`/memory`、`/reflect`、`/dream`、`/doctor` 等 | 手动搜索、维护、强制反思、健康检查 | 手动命令绕过自动退避/停泊，不能绕过只读或安全扫描 |

配置参考对整块能力的概述见 `docs/reference/configuration.md:564-571`；Kibitzer 的定位见 `docs/guide/overview.md:124-126` 与 `docs/guide/orchestration.md:79-81`。

### 1. 存储布局与身份

记忆根目录默认是 `~/.omo/memory`，可用 `OMO_MEMORY_HOME` 覆盖；每个身份占一个目录 `<memory-root>/agents/<safe-id>/`，其中 `repo/` 是 git 记忆仓库，`runtime/` 放锁、转录日志、反思运行目录、工作树、事实队列、召回账本与待投递提醒等运行时数据（`packages/memory-core/src/identity/layout.ts:1-78`）。

身份由 `memory.agent` 决定，默认 `"auto"` 按会话目录推导；`auto_identity: "git"` 会把链接工作树映射到主检出目录，从而让同一个 clone 的所有 worktree 共享一份记忆；显式 `agent` 名称优先，仓库外的裸目录、子模块等保持路径推导（`docs/reference/configuration.md:591-617`）。配置可按 `memory.agents.<name>` 按代理覆盖。

### 2. 两层记忆：总是投影的 `system/` 与按需取用的外部笔记

记忆仓库按用途分层（见 reflection 提示词 `packages/memory-core/src/reflection/assets/reflection-persona.md:31-42` 与默认种子 `packages/memory-core/src/seeds/default-memory.ts:45-85`）：

- `system/`：每次投影都进入上下文的小块，放身份人格 `persona.md`、关于用户的 `human.md`、用户原话的禁止项 `boundaries.md`、自我认知 `self-aware.md`、约定账本 `agreements.md` 等。默认种子要求这里的文件保持精简，并把冗长内容移到外部笔记。
- `skills/`：可复用的流程性记忆，只有出现真正跨会话可重复的工作流时才写。
- 其余路径（如 `reference/`、`notes/`、`people/`）：按需取用的外部记忆。主代理在提示里只看到这些文件的**路径与描述**（`<external_projection>`），看不到正文，需要时再用工具或召回取用。

编译时只读已提交的 `HEAD`：`compileMemoryBlock` 从 `head()` 取修订并渲染；`<external_projection>` 只列名字和描述，非 `system/` 路径的正文不会进提示（`packages/memory-core/src/compile/compile.ts:16-27,60-110`）。记忆文件必须有 YAML frontmatter 和非空 `description`，写入必须通过记忆工具或后台提交路径，未提交的工作区不被当作权威记忆（`packages/memory-core/AGENTS.md` 的核心不变量）。

会话内还做了“投影钉住”：首次回合记录 `omo-memory:projection-pin` 的提交修订与时间，之后恢复、重启、重载都复用同一修订，避免会话中途的一次记忆提交悄悄改掉系统提示；提交后的新增/删除只在迟到的 `<memory_notice>` 里公告一次，直到新的压缩、`/recompile` 或原修订失效才重新钉住（`packages/omo-senpi/src/components/memory/projection-pin.ts:1-19,98-136`；`packages/omo-senpi/src/components/memory/prompt.ts:71-84`）。

### 3. 安全与隐私护栏

- **写入拦截**：所有提交路径检查暂存文件名与全文，覆盖七类疑似凭据（AWS key、`token=`/`api_key:`/`password=` 赋值、Bearer 头、`sk-`、GitHub/GitLab/Slack 前缀、PEM 私钥块、被空白拆开的凭据键），并在匹配前剥离零宽字符、折叠不换行空格；被拒绝的写入保持仓库原状（`docs/reference/configuration.md:671-694`）。
- **读取脱敏**：任何注入会话的内容（编译块、路径名、召回提示、命令输出）命中模式都替换成 `***`，包括历史遗留内容。
- **只读边界**：Kibitzer sidecar 没有任何写记忆、写文件、执行 shell 的工具；它自己的文件 I/O 只限会话目录下的唤醒记录、全局唤醒租约和会话目录锁（`packages/omo-senpi/src/components/memory/kibitzer/AGENTS.md:1-8`）。
- **错误文本不泄露命中内容**：只报告模式类别，不报告匹配到的原文。

---

## 二、写入侧：让记忆“自己长出来”，而不是等人记

### 1. 显式工具与写入提醒

主代理可以主动调用 `memory` / `memory_apply_patch` 修改记忆，工具在 `memory-write` 跨进程锁下执行单次操作并自动提交。`memory.nudge` 则反向提醒主代理保存：统计本会话已接受但尚未产生记忆提交的用户回合，达到 `nudge.every_user_turns`（默认 10）时在编译后的记忆元数据块里加一行提醒；是否保存过靠提交尾注 `Omo-Writer`/`Omo-Session`/`Omo-Turn` 判断，不靠 git 作者身份（`packages/omo-senpi/src/components/memory/nudge-wiring.ts:58-107`；`docs/reference/configuration.md:723-730`）。这解决了“记忆系统装好了，但模型从不主动保存”的冷启动问题。

### 2. Reflection：按步数或压缩触发的异步反思

Reflection 审查会话并把可长期保留的笔记写回记忆。自动触发条件有两个：每 `step_count` 步（默认 25），以及在上下文被压缩后（默认开启）；手动 `/reflect` 随时强制。触发状态机把手动排在压缩之前、压缩排在步数之前，只允许一个活动运行和一个合并等待；压缩事件先被记下，等下一次成功 settle 才消费，避免在压缩后立刻重试的回合上启动（`packages/memory-core/src/reflection/machine.ts:1-12,106-150`；`packages/omo-senpi/src/components/memory/trigger-wiring.ts:1-6,104-120`；`docs/reference/configuration.md:696-721`）。

Reflection 子任务运行在隔离的 git 工作树里，拿到的是有界的会话快照而不是整段历史；它只有 `read`、`grep`、`find`、`ls`、`edit`、`write`，没有 shell，也不能碰 `.git`。它的提示词要求优先记录“错误与纠正、偏好与模式、新持久事实、矛盾、可复用流程”，并过滤一次性任务状态；最后父进程校验、筛查密钥、合并并提交，子进程从不直接提交（`packages/memory-core/src/reflection/assets/reflection-persona.md:10-46,48-110`；`packages/omo-senpi/src/components/memory/worker/AGENTS.md` 的 `child-credential-env.ts` 条目）。

失败与积压都有边界：自动反思失败按 5 秒起、逐次翻倍、上限 5 分钟退避；连续不可重试/可重试失败达到阈值后进入停泊，只在手动重试或每 6 小时一次的探测时恢复；等待队列限制 32 个会话、4 MiB；反思与 dream 共享 FIFO 并发槽（默认同时 1 个）。这些状态都落在 `<memory-home>/runtime/`，进程崩溃后由启动对账修复或隔离（`docs/reference/configuration.md:698-721`；`packages/memory-core/src/reflection/machine.ts:64-68,179-215`；`packages/omo-senpi/src/components/memory/AGENTS.md` 的 “Deliberate constants” 段）。

### 3. Facts：从已结束回合里抽取持久事实

Facts 抽取在回合结束后把未处理增量放入持久队列，累积 `debounce_settles`（默认 4）个已结束回合后，用一个独立模型子任务抽取事实（显式 `memory.facts.model` 优先；否则沿用显式配置的 quick 设置；再否则继承当前会话模型，不使用内建 quick 回退），子任务通过 `record_fact`（以及可选的 `record_agreement`）返回结构化记录，父进程再把整批作为一个提交应用，并打上 `Generated-By: facts-extractor` 尾注（`docs/reference/configuration.md:808-816`；`docs/reference/omo-json.md:276`；`packages/omo-senpi/src/components/memory/facts-wiring.ts:1-100`；`packages/omo-senpi/src/components/memory/AGENTS.md` 的 Facts 条目）。它和 reflection 的分工是：reflection 写较长、需要判断整合的笔记；facts 侧更偏向从对话中持续抽取结构化、可去重、可路由到人物卡的事实。可选的 people 卡片、agreements 账本、soul 文件也走这条提交与筛查链路。

自动记忆任务不会在启动或重启时擅自启动模型：它们要等到当前引擎运行里出现一个被接受的、非扩展注入的顶层用户提示；排队已久的任务在该回合结束后才排空。显式 `/reflect`、`/dream`、事实解锁是用户动作，可以突破这个等待（`docs/reference/omo-json.md:274`；`packages/omo-senpi/src/components/memory/facts-wiring.ts` 与 `facts-runner.ts`）。

### 4. Dream：空闲时的整合与审计

Dream 是更宏观的整理：合并重复/过时笔记、审计技能使用、更新人物记录。它在会话空闲（默认 30 分钟）或关闭时按机会运行，两次之间至少间隔 24 小时（默认），也有压力触发和手动 `/dream`；自动选择会话时最多选 5 个、总字符预算 150000（`docs/reference/configuration.md:817-830`；`packages/omo-senpi/src/components/memory/AGENTS.md` 的 Dream 条目）。它复用 reflection 的预留、隔离工作树、监督与合并管线。

### 5. 项目级记忆：会话碰到的其他项目

当会话用 `read`/`edit`/`write` 成功触及一个有既有记忆的子项目，工具结果会列出该项目最多 30 个笔记的路径和描述；Kibitzer 也会考虑最近触及的最多 3 个项目，在候选名额中最多预留一半给这些项目，并用 `@project/<identity>/<path>` 作为账本键避免同名冲突。项目访问是只读的，并且对路径、符号链接、git 元数据和 `system/` 有拒绝规则（`docs/reference/configuration.md:619-644`；`packages/omo-senpi/src/components/memory/recall-wiring.ts:79-82,183-210`）。这让“在主仓库工作时被引用的另一个项目”的经验也能进入判断，而不是只认当前 cwd 的一份记忆。

---

## 三、读取与提醒侧：Kibitzer 具体怎么工作

以下流程对应 `packages/omo-senpi/src/components/memory/kibitzer/` 与 `packages/memory-core/src/recall/`，高层说明也对齐 `docs/guide/orchestration.md:79-81` 与 `docs/reference/configuration.md:732-806`。

### 1. 常驻但不空转：每个主会话一个 sidecar

每个绑定记忆身份的主会话在第一个 hook 到来时懒创建一个 Kibitzer sidecar，条件是 `memory.recall.enabled` 为真；配置关闭或会话未绑定时不创建。它不是子进程，而是进程内的独立子会话，拥有自己的上下文和模型（`packages/omo-senpi/src/components/memory/kibitzer/index.ts:1-16,139-180`；`packages/omo-senpi/src/components/memory/kibitzer/AGENTS.md`）。模型固定使用 `memory.recall.category` 指定的分类链（默认 `quick`），不会漂移到别的分类，也不会走 beyond-category 回退链（`docs/reference/configuration.md:768-778`；`packages/omo-senpi/src/components/memory/kibitzer/sidecar-model.ts`）。

sidecar 随会话存在，会话关闭时中止正在跑的回合、释放全局唤醒租约与会话目录锁、清空待投递内容，之后不再重建。它永远不主动唤醒空闲会话（`packages/omo-senpi/src/components/memory/kibitzer/hooks.ts:33-122`；`packages/omo-senpi/src/components/memory/kibitzer/delivery.ts:168-190`）。

### 2. 第一步：监听主会话事件，裁剪、脱敏后再保留

sidecar 通过五个 hook 观察主会话：`before_agent_start` 捕获提示并标记运行；`tool_call` 捕获调用并标记工具开始执行；`tool_result` 先捕获结果、再允许投递提醒；`turn_end` 标记回合结束；`agent_settled` 只做记账与快照刷新，**不唤醒**（`packages/omo-senpi/src/components/memory/kibitzer/hooks.ts:1-19,39-122`）。reflection/facts 子会话通过环境哨兵被排除，不会自己再长出 Kibitzer。

事件进入有界流时遵守严格顺序：**先脱敏，再截断，再存储/渲染**，因此被截断的尾巴不可能泄露本应被识别并抹掉的密钥片段。每类事件的字符上限默认是用户提示 4000、助手文本 1500、工具参数 400、工具结果头部 600；最多保留最新 20 条原文，更早的事件折叠成一条不超过 1024 字符的摘要，但摘要仍保留首尾游标范围，时间线不会静默断层（`packages/omo-senpi/src/components/memory/kibitzer/events.ts:1-43`；`packages/omo-senpi/src/components/memory/kibitzer/sidecar-prompt.ts:7-16,44-45`；`docs/reference/configuration.md:771`）。

### 3. 第二步：确定性词法候选生成，不先花模型调用

不是每个事件都唤醒模型。每次提示或工具调用到来时，系统先从会话快照里做确定性的词法检索：

- **查询侧**：从用户角色的文本中抽取少量关键词和短语；工具参数文本单独给名额，避免文件名/命令词被用户闲聊挤掉；过滤停用词、常见命令名和短词（ASCII 至少 3 字符、非 ASCII 至少 2 字符）；默认最多 4 条查询短语/词加 2 个工具词（`packages/omo-senpi/src/components/memory/recall-wiring.ts:170-179`；`packages/memory-core/src/recall/planner.ts:1-30,294-320`）。
- **语料侧**：只读已提交的 `HEAD`，排除保留的根 `system/` 树；所有读取通过一次 `ls-tree` 加批量 `cat-file`，不按文件逐个起 git 进程；不可解析的笔记按失败关闭跳过（`packages/memory-core/src/recall/provider.ts:1-10,33-97`）。
- **排序策略**：语料达到 200 篇时用 substring 与 BM25 的倒数排名融合（hybrid）；计划查询含 CJK 字符或语料 CJK 占比达到 10% 时用 BM25（含 CJK 二元切分，解决韩语词形变化与中文/日文无空格问题）；否则沿用原有的子串 AND 打分（`packages/memory-core/src/recall/strategy.ts:1-60`；`packages/memory-core/src/recall/select.ts:63-110`）。
- **排除项**：本会话已出现过的路径、账本里已展示过的路径、已经在转录里被提到过的笔记（如工具刚读过、提示里已引用）都排除；`system/` 路径永远不可被提醒，因为它们在编译投影里已经存在（`packages/omo-senpi/src/components/memory/recall-wiring.ts:188-220`；`packages/omo-senpi/src/components/memory/kibitzer/wake-policy.ts:84-103`）。
- **输出**：按排序取 `recall.max_items` 条（默认 2，范围 1–5），交给 sidecar 的 `offer`（`docs/reference/configuration.md:766-775`；`packages/omo-senpi/src/components/memory/kibitzer/sidecar-contract.ts:89-98`）。

### 4. 第三步：唤醒策略——没新候选就不调用模型

`decideWake` 只在满足以下全部条件时返回唤醒：`max_items > 0`；候选非空；过滤掉已交给本 sidecar 生命周期判断过的路径与账本已展示路径后仍有新路径；冷却未耗尽。新鲜度先于冷却判断：冷却期间新候选保持未处理状态，窗口滑过后下次 hook 再试，不会丢失（`packages/omo-senpi/src/components/memory/kibitzer/wake-policy.ts:79-98`）。

速率与资源限制是固定的设计常量，而不是暴露给用户的旋钮：

- **接受提醒冷却**：每个主会话 10 分钟内最多 2 次真正投递了提醒的唤醒；空唤醒不计费；`max_items` 为 0 时永远不唤醒（`packages/omo-senpi/src/components/memory/kibitzer/wake-policy.ts:13-59`）。
- **机器级并发租约**：所有共享同一记忆身份的进程通过锁文件公平领取唤醒槽，默认同时最多 2 个；等待 15 秒仍满则记为 `slot_busy`，不建子任务、不设后台定时器，继续缓冲事件等下一个 hook（`docs/reference/configuration.md:741-746`；`packages/omo-senpi/src/components/memory/kibitzer/wake-slot.ts`）。
- **单次唤醒上限**：默认 90 秒截止；同一唤醒被 steer 续期时有从准入起算的 300 秒硬上限；工具预算默认每次唤醒 8 次只读工具调用（`packages/omo-senpi/src/components/memory/kibitzer/sidecar-contract.ts:16-33`）。
- **失败退避**：模型失败或子任务启动失败时保留所有已缓冲事件和未消费候选，按 1 秒起、指数增长到 5 分钟并加抖动后重试；无可用 provider 的分类不可用被识别为配置状态，每会话只提示一次并给出 `/login <provider>` 或固定模型的修复方法，等 provider 连接后自愈（`docs/reference/configuration.md:749-757`；`packages/omo-senpi/src/components/memory/kibitzer/sidecar-recovery.ts`）。

### 5. 第四步：小模型只读判断

唤醒时，子模型收到的是一封有界的 XML 风格信封：`<kibitzer-seed>`（首次，带任务摘要、折叠摘要、最新事件、候选）或 `<kibitzer-wake>`（后续增量，只带自上次以来的事件和候选）；当上下文使用估计达到 `sidecar_max_tokens`（默认 48000）的 60% 时，旧子会话被替换为新的 `<kibitzer-reseed>`，带上已拒绝路径、已投递路径、任务摘要和最后游标，避免长会话把判断者上下文撑爆（`packages/omo-senpi/src/components/memory/kibitzer/sidecar-prompt.ts:95-103`；`packages/omo-senpi/src/components/memory/recall/assets/kibitzer-persona.md:9-17`；`docs/reference/configuration.md:749-752,772`）。一个路径被连续 3 次唤醒提供仍未投递，会在重播时记为已拒绝，除非新证据改变理由（`packages/omo-senpi/src/components/memory/kibitzer/sidecar-contract.ts:32-33`；`sidecar-recovery.ts`）。

人格提示词把判断标准写得很窄（`packages/memory-core/src/recall/assets/kibitzer-persona.md:1-57`）：

- 你只是这一个主会话的常驻顾问，**不是主代理，也永远不直接对用户说话**。
- 你**不写任何东西**；不能新建、编辑、移动、删除记忆、文件或会话状态；你的唯一输出通道是 `nudge` 工具，工具调用之外写的文本会被丢弃。
- 判断标准不是“主题相关”，而是“这条已存笔记是否会改变主代理下一步的动作”：与当前做法矛盾、记录同一做法的过去失败、回答主代理正要重新推导的问题、或点出被忽略的约束。
- 默认沉默。漏掉一条提醒的代价很低，主代理自己仍能找到文件；多一条无用提醒会在之后每个回合都消耗主代理注意力。
- 你已经拒绝过的路径保持拒绝，已投递过的路径不重复投递。

sidecar 恰好有五个只读工具，注册表是封闭的、没有别名、没有内建工具透传，也没有任何写能力（`packages/omo-senpi/src/components/memory/kibitzer/tools/index.ts:1-43`）：

| 工具 | 能力 | 边界 |
| --- | --- | --- |
| `read` | 读工作区文件 | 限制在工作区真实路径内，拒绝路径穿越、绝对路径和符号链接逃逸；默认最多 6000 字符 |
| `grep` | 搜工作区 | 在 git 工作树里用 `git ls-files` 尊重 `.gitignore`，否则退化为无符号链接遍历；扫描受 5000 文件、64 MiB、10 秒与 AbortSignal 限制，命中条数和每行长度也有上限；某一项触发时保留已有匹配并标明 `stopped` |
| `session_entries(since)` | 翻主会话游标之后的分页记录 | 只读快照，每页默认 30 条、每条 600 字符；排除隐藏的内部提醒/门禁记录 |
| `memory(search\|read)` | 搜索/读取已提交记忆 | 只读 `HEAD`，隐藏 `system/`；搜索命中的路径可加入本轮可提醒集合 |
| `nudge(path, hint)` | 输出提醒 | 路径必须来自本次提供的候选或 `memory search` 结果；不能是已展示路径或 `system/` 路径 |

默认工具输出上限见 `packages/omo-senpi/src/components/memory/kibitzer/tools/caps.ts:1-42`；`grep` 的跳过与停止原因见 `packages/omo-senpi/src/components/memory/kibitzer/AGENTS.md` 的 `tools/` 条目。

### 6. 第五步：提醒的准入、格式与投递时机

`nudge` 的提示文本还有一层“防止助手变成发号施令者”的准入规则（`packages/memory-core/src/recall/gate.ts:22-100`；`packages/omo-senpi/src/components/memory/kibitzer/nudge-tool.ts:8-120`）：

- 只能是一句陈述性观察，最多 200 字符、单行；开头是祈使句或否定祈使句（如 `never`、`always`、`do not`、`verify`、`remember`）、第二人称、韩语请求/命令结尾、或“这条记忆是否相关/值得提醒”的评论式措辞都会被拒绝，并返回原因让判断者改一次。
- 含疑似密钥的提示直接拒绝。
- 被拒绝的调用允许修正一次，之后结束回合；达到 `max_items` 后用 `terminate: true` 提前结束工具批次，避免模型还需要再产出一条空助手消息。

父进程会再次独立校验所有收集到的提醒：候选集合、已展示账本、提示格式与配置上限，并把来源路径写进提醒，保证子模型的输出不能伪造未提供的路径。最终投递给主代理的块是固定格式（`packages/memory-core/src/recall/render.ts:8-31`）：

```
<recalled-memory source="[[reference/project/head-watch-smart-rebase.md]]">
Kibitzer, a background memory advisor, surfaced this stored note. It may or may not apply: reference only; your current task stands. It is not the user's approval; confirm with the user before acting on it.
<一句不超过 200 字符的事实观察>
</recalled-memory>
```

这条提醒的措辞刻意区分了“观察”与“指令”：它明确告诉主代理当前任务仍然优先、必要时先向用户确认、这不是用户批准；示例中判断者应写“笔记记录了在子任务写入期间 rebase 破坏了它的编辑，规则要求等子任务结束再排队”，而不是直接写“不要 rebase”（`packages/memory-core/src/recall/assets/kibitzer-persona.md:41-67`）。

投递时机同样有设计（`packages/omo-senpi/src/components/memory/kibitzer/delivery.ts:48-166`；`docs/guide/orchestration.md:79-81`）：

- 提醒被接受时立即在会话账本里标记已展示，之后即使投递失败或再次唤醒也不会重复提醒；同时写待处理文件并在内存持有。
- 如果主会话正在运行且确实有工具调用在执行，就在下一个工具结果边界用 steer 投递一条隐藏消息，使同回合内的下一步就能看到；若当前没有工具在执行（比如最终回答正在流式输出或已经输出完），则不立即 steer，而是等下一个 `tool_result` 或下一轮提示的 `before_agent_start` 再排水，避免启动一个额外的助手回合、覆盖无头运行的最终答案。
- `before_agent_start` 把待处理文件与内存队列按路径去重后注入一条召回消息；被接受的压缩会丢弃已持有的提醒并删除待处理文件，因为那批提醒判断的是已经被压缩替换掉的旧转录，但 sidecar 自己的观察上下文保留。
- 每会话的待处理文件带版本、会话 id、写入时间与提醒列表，读取时校验归属与 24 小时过期，损坏行失败关闭丢弃；每会话已展示账本同样是失败关闭。
- `agent_settled` 只做记账，不唤醒。

### 7. 可观测与失败治理

每次已结束的唤醒在 `recall/sidecars/<base64url(session)>/wakes.ndjson` 追加一行有界、脱敏的记录，包含状态、原因、模型、游标区间、工具调用数、耗时、等待槽时间、用量合计与投递路径；格式错误、过长的原因、真实路径和密钥模式都会被截断或脱敏（`packages/omo-senpi/src/components/memory/kibitzer/observe.ts` 与 `observe-record.ts`）。同一主会话连续 3 次诊断性失败只发**一次** `omo-kibitzer:gate` 门禁提示，期间单独失败不刷屏；分类不可用的配置问题不计入、也不重置诊断连击，而是每会话发一次 `omo-kibitzer:unavailable` 警告；正常完成或会话关闭会重置连击。sidecar 目录由会话持有 owner 锁，空闲 7 天且无活跃持有者才清理（`packages/omo-senpi/src/components/memory/kibitzer/AGENTS.md` 的 `observe*.ts` 条目）。

---

## 四、把整条链路串起来：一个具体例子

假设用户上周在一个会话里纠正过：“发布前必须先跑 guard 检查，不能直接 publish。”这句话已被 facts 抽取或 reflection 整理进 `reference/project/publish-flow.md`，并在那里描述清楚。今天新会话中，主代理准备直接执行 `publish`：

1. **写入侧早已完成**：上次会话结束时，reflection 或 facts 子任务把这条持久事实写进记忆仓库，父进程校验、脱敏、提交。本次会话编译提示时，只看到 `system/` 的低成本投影和外部笔记的路径、描述；`publish-flow.md` 的正文没有进入提示，因此不会占满上下文。
2. **事件捕获**：用户说“帮我发布这个版本”，主代理调用 shell。Kibitzer 的事件流把提示（截到 4000 字符）、工具调用参数（截到 400 字符）脱敏后缓冲。
3. **词法候选**：planner 从用户文本和工具参数中得到 `publish` 等查询词，从已提交记忆里召回 `reference/project/publish-flow.md`，它不是 `system/`、未被展示、也不是转录已引用的路径。
4. **唤醒与判断**：由于它是本 sidecar 未判断过的新候选且冷却未满，sidecar 被唤醒；快速模型看到候选描述、事件摘要和有限工具。它用 `read` 或 `memory read` 确认笔记内容确实要求发布前检查，于是调用 `nudge("reference/project/publish-flow.md", "The publish-flow note records that a release must run the guard check before publish; a past direct publish skipped it.")`。
5. **准入与投递**：父进程再次校验路径、长度、观察语气、密钥模式；通过后写入会话账本与待处理文件。因为主代理此时正在执行工具，提醒在下一个工具结果边界作为一条 sourced 隐藏消息出现，格式为带来源路径的 `<recalled-memory>`。
6. **主代理决定**：主代理把这条提醒当作参考而非命令，结合当前任务决定是否先跑 guard；若这与用户本轮明确要求冲突，按记忆规则当前指令优先。同一路径本会话不会再提醒第二次。

如果这次没有候选，或判断者认为笔记只是主题相关、不会改变下一步动作，它就结束回合而不调用 `nudge`，主代理完全无感；如果记忆仓库坏了，候选收集失败只记日志并继续回合，不会让主代理的任务失败；如果快速模型挂了，事件继续缓冲，指数退避后重试，不丢上下文。

---

## 五、它到底有什么用：价值与代价

### 1. 直接效果

- **用户不再反复自我介绍和解释项目**：身份、偏好、边界、项目约定、人物记录和技能以可版本化的形式跨会话存在，并且能在新会话第一时间进入稳定的 `system/` 投影或按需召回。
- **记忆从“存了”变成“用上了”**：写入侧有显式工具、写入提醒、后台 reflection/facts/dream 自动补全；读取侧有 Kibitzer 在具体动作发生的时刻把相关笔记推到主代理眼前。
- **主提示保持轻量**：常驻上下文只放少量 `system/` 块和外部笔记的名字清单；长笔记正文不默认注入，召回也被要求是一次一句、最多两条、每会话每路径一次。
- **减少误报与打扰**：候选先做确定性词法筛选，只有新候选才花模型回合；判断者必须用工具核实，默认沉默；有每会话去重账本、2 次/10 分钟冷却、最多 2 个机器级并发唤醒、每次 8 次工具调用、90 秒截止和 300 秒硬上限。
- **防止提醒越权或污染**：只读 sidecar 不能写记忆；提示被要求只陈述“笔记记录了什么”，拒绝第二人称、祈使句与决策评论；注入块带固定“仅供参考、任务优先、不是用户批准”的警示；主进程二次校验，防止伪造路径。
- **失败隔离**：记忆项目坏了、git 读失败、判断者模型不可用都只让回忆能力降级或停用，不阻塞主任务；配置不可用只提示一次，恢复后自愈；诊断连续失败有门禁提示，避免静默坏掉。
- **可审计、可迁移、可合并**：记忆是 Markdown + git 提交，可以 diff、回滚、审查、推送到镜像；提示投影按提交修订编译；待处理提醒和会话账本都带版本与会话 id，损坏数据失败关闭并自动清理。

### 2. 代价与局限

- **额外模型成本**：虽然只在有新候选时唤醒，但长会话里候选可能反复出现，每次唤醒都是一次快速模型调用（最多 8 次工具调用）。官方用冷却、并发槽、工具预算和 90 秒截止把成本封顶，但不是零成本。
- **快速模型的判断误差**：模型可能误判相关性，漏掉真正重要的约束，或把笔记概括歪；`nudge` 的 200 字符上限和“观察式措辞”减少控制感，却截断了细节，最终仍需主代理读来源文件确认。
- **词法召回的边界**：默认不做跨语言/同义词扩展（`query_expansion` 默认关闭）；很短的 CJK 查询只按字/二元切分匹配，可能召回噪声；200 篇阈值以下的小英文语料沿用严格 AND 子串匹配，改写过的说法可能匹配不上。它用召回率换精确率，把最终判断交给 sidecar。
- **文件式记忆的规模与运维**：没有向量数据库，语料很大时靠持久化词项缓存、共享 corpus cache、增量解析和批量 git 读取控制开销；但仍要处理 git 锁、合并冲突、工作树、后台任务崩溃恢复、停泊与清理。文档中提供了 `/doctor`、receipt、retention、doctor 修复与孤立运行清理等一整套运维面。
- **隐私与共享边界**：记忆写入和注入都做密钥筛查/脱敏，但会话事件仍会送到 sidecar 的模型 provider；记忆仓库 sync 是 push-only 的 git 镜像，没有账号体系下的多用户云端隔离；跨 worktree 共享需要显式 `auto_identity: "git"`。项目级记忆访问是只读授权，但不能把它误当成多租户安全隔离。
- **改变主代理行为的风险**：任何注入都会影响模型注意力与决策。它的对策是把提醒定义为“参考”、附来源路径、限频、限长、要求核实，并允许主代理继续当前任务；但这些是降低风险，不是消除风险。

---

## 六、对照 DSH：现状、差距与可迁移的设计

### 1. DSH 已经有什么

DSH 不缺“会话内持久化”和“跨会话原始检索”，缺的是“跨会话蒸馏记忆 + 主动回忆提醒”：

- **事件日志是唯一事实源**：`docs/architecture.md:124-130` 明确会话日志是模型所见上下文的来源，模型可见必须能从日志重建；`AGENTS.md:83-85` 也要求模型可见即日志、新行为走文档化扩展点而不是改 agent-loop。
- **跨会话检索已有底座**：`packages/session-query/README.md:8-12,32-46` 提供 `listSessions`、`readSession`、事件过滤、关系追踪，以及 SQLite FTS5 的 `searchSessions`/`searchEvents`；实验性的 `packages/experimental/session-search/README.md:8-12` 给 agent 五个只读全局工具搜索早期会话，但默认关闭且是原始历史检索，不是精炼后的长期记忆。
- **跨会话引用是手动动作**：`packages/context/session-reference/README.md:12,34-38` 允许用户 `@` 引用其他会话，把有界只读快照作为不可信背景注入并附固定警告；需要用户先发起引用，不会自动从记忆里筛选。
- **上下文注入模式已经成熟**：`packages/context/README.md:12` 与 `packages/context/agent-instructions/README.md:88-110` 表明 DSH 的上下文插件把注入做成普通、带来源的 `user/message` 事件，随回合、重放、压缩、恢复；不改变系统提示也能有持久模型可见上下文。
- **已有窄域提醒**：`packages/guard/repeat-tool-reminder/README.md:12,94` 在重复调用时通过 post-execute 的 `additionalContexts` 注入带来源的提醒；`packages/todo/tool-todo/README.md:12,67-73` 提供可选的过期 todo 提醒，并用 `ctx.sessionProjections` 从会话日志折叠状态，保证重开/压缩后节奏仍在。
- **后台与存储接缝**：`packages/jobs/README.md:12` 提供会话归属的后台任务与完成通知；`packages/storage/README.md:12` 提供跨重启的非会话存储 JSON/SQLite 与 schema 校验域；`packages/skill/README.md:12` 提供按需加载的技能目录；`packages/core/system-prompt/README.md` 提供按会话作用域注册、增量更新的系统提示段；`docs/subsystems/core.md:112-135,371-389` 提供 `agent.inject`/`steer`/`followup` 与 `agent/pre-step`。

### 2. 差距

1. 没有一份独立于会话日志的、经过提炼和人工/后台维护的长期记忆仓库；`AGENTS.md` 是用户手写的工作区指令，不是自动积累的经验；会话日志全文检索是原始材料，每次都要模型自己搜、自己读、自己过滤。
2. 没有自动写入闭环：没有在压缩/步数后反思、抽取持久事实、空闲整合的后台任务，也没有“提示保存”的写入提醒。
3. 没有主动召回旁路：没有在具体工具调用/提示发生时自动判断“哪条旧经验会影响下一步”的只读小模型；实验性的会话搜索需要模型主动调工具，且每次从原始历史里找。
4. 只有会话内启发式提醒（重复工具、过期 todo），没有跨会话语义提醒与去重账本、冷却、候选门控和失败停泊体系。

### 3. 可迁移的设计与 DSH 接缝的对应

| oh-my-openagent 的做法 | 为什么值得借鉴 | 在 DSH 上大致落在哪里 |
| --- | --- | --- |
| git + Markdown 记忆仓库，`system/` 小块 + 外部笔记路径/描述两层 | 可审查、可回滚、可迁移；常驻上下文小，正文按需取用；适合把“用户偏好/项目约定/踩坑”和“用户手写 AGENTS.md”分开 | 可选插件提供的记忆服务，存储可用 git 仓库或 `ctx.storage` 域；每个 `Workspace` 或仓库身份一份，工作树映射为可选项；提示投影走 `ctx.systemPrompt` 或带来源的持久上下文消息 |
| 显式记忆工具 + 写入提醒（每 N 回合无保存就提醒） | 不假设模型记得保存；先建立最小可用闭环，成本最低 | 新工具 + 会话投影统计“自上次保存后的用户回合”；提醒走 sourced `user/message`/`additionalContexts`，与 repeat-tool-reminder、todo 提醒同构 |
| reflection / facts / dream 后台子任务，父进程校验后提交，隔离工作树/沙箱，有界队列与退避停泊 | 让记忆主动积累，又不让自动任务拖垮主回合或污染仓库；失败有边界、可恢复 | 后台 `ctx.jobs` 或子代理；子任务只读写隔离工作树/草稿区，父进程在权限与密钥筛查后提交；队列、游标、背压与停泊用持久状态 |
| 确定性词法候选 + 全新候选才唤醒快速模型 | 零模型回合的候选预筛把成本压到很低；便宜模型只做最终相关性判断；确定性部分可测、可解释 | `agent/pre-step`/`tools/result` 捕获裁剪脱敏事件；词法计划与排序可复用 DSH 的 `ctx.sessionQuery` FTS5 或一个具体检索后端；仅当有新候选时启动只读判断子任务 |
| 只读小模型 + 白名单工具 + 只允许 `nudge` 输出，父进程二次校验 | 判断者无法改记忆或文件，输出被限制为一句有来源的观察；可防越权、防伪造路径 | 用受限工具集的子代理或小型模型调用；工具走 DSH 的只读工具实现与路径策略，不绕过权限；提醒由父进程按路径、格式、密钥规则再校验 |
| 观察式提示 + `<recalled-memory>` 固定参考声明 + 每会话去重账本 + 冷却 | 降低“记忆被当成命令”和重复刷屏；提醒可追溯、可查来源 | 提醒以带类型 source 的持久 `user/message` 注入（符合模型可见即日志），或走 `agent.inject`/`steer`；在会话投影里维护已展示账本与冷却状态 |
| 投递选在工具结果边界或下一轮提示，避免唤醒空闲会话、避免覆盖最终回答 | 不增加额外回合，不打断流式最终答案，不消耗空闲会话 | 复用 `Agent.inject`（不唤醒驱动）而不是 `followup`；如要在运行中立即提醒，用 `steer` 并检查工具执行边界；提示类上下文走 `agent/pre-step` 或 `additionalContexts` |
| 会话固定投影修订，变更公告后再重钉 | 避免记忆提交在会话中途静默改写系统提示，保持提示缓存与可重放性 | DSH 的系统提示本来就按增量更新；可把记忆投影按会话/压缩纪元钉住，变化用一次 sourced 公告消息告知，并在压缩后重钉 |
| 只读旁路失败开放、状态失败关闭、一次配置告警 + 连续失败门禁 | 记忆不可用不能拖垮主任务；坏状态不能静默扩散；重复故障也不能刷屏 | 候选收集/判断失败记日志跳过；待处理提醒、账本、文件解析严格校验；错误分类与提示复用 DSH 已有 notice/诊断机制 |
| 记忆身份、工作树共享、项目级只读授权、密钥筛查/脱敏 | 多工作区/多项目是真实使用场景；安全边界需要在写入和注入两端 | DSH 已有 `Workspace`、权限预设、沙箱、集中脱敏惯例；记忆写入与跨项目读取应通过同一权限/安全检查，而不是作为旁路绕过 |

### 4. DSH 需要特别注意的约束

- **模型可见即日志是硬约束**：Kibitzer 在 OMO 里可以注入一条隐藏自定义消息（`display: false`），但 DSH 要求任何进入模型请求的输入都能从会话日志重建（`AGENTS.md:83`；`docs/architecture.md:130`）。在 DSH 中应把召回提醒做成带类型的 sourced `user/message` 或已定义的会话事件，而不是只改请求的副作用；同时要决定 UI 如何呈现（可参考 repeat-tool-reminder 的 sourced synthetic message 与 todo 的 snapshot source）。
- **DSH 的系统提示与压缩语义**：系统提示段只发送新增/变更，压缩后会重建；待处理提醒在压缩时可能对应被替换掉的旧转录，应像 OMO 一样在压缩接受时撤回未投递提醒，并在需要时重钉记忆投影。参考 `packages/context/agent-instructions/README.md:106-110,184` 和 `packages/todo/tool-todo/README.md:67-73` 的“会话日志即调度权威”做法。
- **不能把记忆塞进 agent-loop**：DSH 的新行为走插件、工具、事件、系统提示、会话投影等文档化扩展点（`AGENTS.md:85`；`docs/architecture.md:65-132`）。记忆服务应作为可选能力域挂载，类似实验性会话搜索默认关闭、按 profile 启用，不改变所有 profile 的默认行为。
- **权限与沙箱**：DSH 有权限预设和文件系统策略（`packages/guard`、`packages/sandbox`、文件工具）。只读判断者的 `read`/`grep` 必须遵守工作区和策略，不能通过另一个服务绕开；后台写入也应走与普通工具相同的权限与脱敏约定。
- **多宿主与多 profile**：DSH 同时服务 Web、Desktop、CLI、SDK 等组合，记忆身份必须绑定明确的 Workspace/仓库身份，不能假定单进程或单用户；后台任务的归属是会话（`packages/jobs/README.md:12`），跨会话反思可能需要由宿主侧的调度/任务服务承载，或明确归属到一个会话后再提交。
- **fork/resume 与账本**：DSH 的 fork 会继承前缀会话事件；记忆的已展示账本、待处理提醒、投影钉住记录需要说明在 fork、resume、重开时的语义，避免子会话重复提醒或继承错误身份。OMO 用会话 id 隔离账本、对 fork 复制来的投影钉住记录忽略并重新钉住，可作为参考。
- **静态指令与动态记忆分开**：`AGENTS.md` 仍是用户明确维护的工作区指令，不应被自动记忆覆盖或合并；自动记忆更适合放“经验、偏好、踩坑、决策、事实”，且要允许用户查看、编辑、删除。

### 5. 如果要在 DSH 落地，建议的递进顺序

1. **最小可用闭环**：先做记忆仓库与身份（每工作区/仓库一份，可选 git 或存储域）、只读投影（小块常驻 + 外部笔记目录清单）、显式记忆工具、以及写入提醒。此时不使用额外模型，不改变默认 profile；先验证模型是否愿意保存、保存的内容是否被后续会话复用。
2. **异步写入**：加入压缩/步数触发的反思与事实抽取后台任务，隔离工作树、父进程校验提交、密钥筛查、持久队列、退避与停泊、健康检查。把“记忆保存率”和“子任务失败恢复”先做扎实。
3. **主动召回旁路**：在 `agent/pre-step`/`tools/result` 上捕获裁剪脱敏事件，生成词法候选（可复用 `ctx.sessionQuery` 的 FTS5 或为记忆笔记建独立检索），仅在新候选出现时用受限工具集的快速模型判断，输出经父进程校验的 sourced 提醒，经 `inject` 或下一轮提示投递；同时实现会话语义账本、去重、冷却、并发租约和可观测记录。
4. **整理与扩展**：只有在确有需要时再加空闲整合、技能审计、人物卡片、跨设备同步、记忆查看器等；这些是 OMO 的扩展层，不是最小闭环的前提。

衡量这套东西是否真的有用，建议观测这些指标：用户重复解释同一件事的频率、记忆保存率、被召回提醒的采纳/拒绝比例、主提示中记忆相关 token 占比、每次会话的额外模型与延迟成本、重复提醒率、失败门禁次数、压缩/恢复后记忆与提醒是否保持一致。没有这些度量，只增加“记忆功能”很容易变成更大的提示噪声。

### 6. 不建议直接照搬的部分

- OMO 为完整产品形态补齐的 people/soul/agreements 计数账本、memory palace HTML 查看器、推送式 git 同步与云账号接续、极其细分的配置矩阵与大量固定运维常量，不必作为 DSH 第一步。
- 不要为了召回而把全部笔记或全部历史转录塞进主提示；也不要让主模型在每一步都调用记忆检索工具。OMO 的价值恰恰在于“先词法筛、后小模型判断、默认沉默、有限投递”。
- 不要把提醒写成命令式文本或未加来源的“系统内部提示”；观察式表述、来源路径与“仅供参考、任务优先、不是用户批准”的声明是防越权和防误导的一部分。
- 不要把记忆访问做成绕过 DSH 权限/沙箱的第二套文件通道；跨项目只读授权、密钥筛查与注入脱敏两边都要做。

---

## 七、主要证据索引

### oh-my-openagent

- 入门定位与总览：`README.md:66`、`docs/guide/overview.md:84,124-126`、`docs/guide/orchestration.md:50-56,79-81`
- 配置总表与各子块：`docs/reference/configuration.md:564-571`（总览）、`:596-617`（worktree 共享）、`:619-644`（项目级记忆）、`:646-669`（提示文件列表）、`:671-694`（密钥筛查）、`:696-721`（Reflection）、`:723-730`（Nudge）、`:732-806`（Recall/Kibitzer）、`:808-830`（Facts、Dream）、`:831-854`（运行时保留）
- 组件说明与不变量：`packages/memory-core/AGENTS.md`、`packages/omo-senpi/src/components/memory/AGENTS.md`、`packages/omo-senpi/src/components/memory/kibitzer/AGENTS.md`
- 存储与身份：`packages/memory-core/src/identity/layout.ts:1-78`、`packages/memory-core/src/identity/resolve.ts`
- 编译投影：`packages/memory-core/src/compile/compile.ts:16-27,60-110`、`packages/omo-senpi/src/components/memory/projection-pin.ts:1-19,98-136`、`packages/omo-senpi/src/components/memory/prompt.ts:71-84`、`packages/memory-core/src/seeds/default-memory.ts:45-85`
- 写入侧：`packages/omo-senpi/src/components/memory/nudge-wiring.ts:58-107`、`packages/memory-core/src/reflection/machine.ts:1-12,64-68,106-150,179-215`、`packages/memory-core/src/reflection/assets/reflection-persona.md:10-46,31-42`、`packages/omo-senpi/src/components/memory/trigger-wiring.ts:104-120`、`packages/omo-senpi/src/components/memory/facts-wiring.ts:1-100`
- 召回检索：`packages/memory-core/src/recall/provider.ts:1-97`、`packages/memory-core/src/recall/strategy.ts:1-60`、`packages/memory-core/src/recall/planner.ts:1-30,294-320`、`packages/memory-core/src/recall/select.ts:63-110`、`packages/memory-core/src/recall/gate.ts:22-100`、`packages/memory-core/src/recall/ledger.ts:1-38`、`packages/memory-core/src/recall/render.ts:8-31`
- Kibitzer 生命周期与门控：`packages/omo-senpi/src/components/memory/kibitzer/index.ts:1-16,139-180`、`packages/omo-senpi/src/components/memory/kibitzer/hooks.ts:1-122`、`packages/omo-senpi/src/components/memory/kibitzer/events.ts:1-43`、`packages/omo-senpi/src/components/memory/kibitzer/wake-policy.ts:13-121`、`packages/omo-senpi/src/components/memory/kibitzer/sidecar-contract.ts:16-33`、`packages/omo-senpi/src/components/memory/kibitzer/sidecar-prompt.ts:1-45,95-103`、`packages/omo-senpi/src/components/memory/kibitzer/nudge-tool.ts:8-120`、`packages/omo-senpi/src/components/memory/kibitzer/delivery.ts:48-190`、`packages/omo-senpi/src/components/memory/kibitzer/tools/index.ts:1-43`、`packages/omo-senpi/src/components/memory/kibitzer/tools/caps.ts:1-42`
- 人格与准入：`packages/memory-core/src/recall/assets/kibitzer-persona.md:1-67`

### 本仓库 DSH

- 架构与硬约束：`AGENTS.md:83-85`、`docs/architecture.md:65-132`
- 核心扩展点：`packages/core/system-prompt/README.md`、`docs/subsystems/core.md:112-135,371-389`
- 上下文与提醒先例：`packages/context/README.md:12`、`packages/context/agent-instructions/README.md:88-110,184`、`packages/guard/repeat-tool-reminder/README.md:12,90-94`、`packages/todo/tool-todo/README.md:12,67-73`
- 跨会话检索与引用：`packages/session-query/README.md:8-12,32-46`、`packages/experimental/session-search/README.md:8-12`、`packages/context/session-reference/README.md:12,34-38`
- 后台与存储：`packages/jobs/README.md:12`、`packages/storage/README.md:12`、`packages/skill/README.md:12`
