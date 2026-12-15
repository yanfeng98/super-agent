---
description: "面向 Web 会话的持续续行模式：记录到日志的可选模式、其有界运行、部署策略与预算上下文、/persistent 命令，以及有界等待与完成动作。"
kind: "package-reference"
---

# @deepseek-ai/dsh-persistent-mode

[English](README.md) | 中文

## 概述

持续续行模式让 Web 会话在回答之后继续处理已授权的后续工作。`/persistent` 启用模式并可附带下一个请求消息，`/persistent off` 关闭模式，模式已开启时该命令报告状态。模式激活期间，每个模型请求都携带部署策略、一行状态与运行预算；模型用 `persistent_wait` 控制节奏，并用 `persistent_done` 声明完成。记录到日志的模式可跨恢复与 fork 存活；每次运行只存在于进程内，受可续期预算与可选续行上限约束，且不授予任何新权限。续行驱动另行组合。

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

在 Web 宿主组合中挂载本包并提供部署策略文本；随后 `/persistent` 在每个已组合的会话中可用，模式的策略、状态与预算上下文会随模型请求发送。当 agent 的已授权工作常在回答后继续时选择它——后台任务、CI 运行、部署、拉取请求或外部服务仍待检查，或已报告的结果仍待验证。

### 何时选择

当 agent 应继续直接支撑刚完成的工作、而用户无需反复发送检查消息，并且一次带可续期截止时间的长运行符合该工作时，选择持续模式。不要把它当作权限或调度机制：它不改变沙箱、审批、工具访问或工作区规则，打开会话时也不会自行开始工作。

### 最小配置

策略文本是唯一必填配置；默认值为每十二小时续期的二十四小时预算、无续行上限与单次十二小时等待。

```yaml
- id: persistent-mode
  name: '@deepseek-ai/dsh-persistent-mode'
  config:
    section: |
      You are continuing work in persistent mode. Work only on follow-ups
      that directly support the work you just completed ...
```

| Field | Default | Meaning |
|---|---|---|
| `section` | required | 模式激活期间渲染为 `persistent:policy` 段落的策略 |
| `budgetSeconds` | `86400` | 一次运行的实际时间预算，正安全整数 |
| `refreshIntervalSeconds` | `43200` | 截止时间续期间隔；非负安全整数；零或不短于 `budgetSeconds` 时保持截止时间固定 |
| `maxContinuations` | 无 | 一次运行允许的自动续行次数，正安全整数；省略则不设上限 |
| `maxWaitSeconds` | `43200` | `persistent_wait` 接受的最大秒数，正安全整数 |

生成的[配置目录](../../../docs/config-catalog.zh.md#deepseek-aidsh-persistent-mode)列出每个接受字段及其 JSDoc 的完整来源。

<a id="the-command"></a>
### 命令

`/persistent` 启用模式；模式已开启时，命令报告模式、运行是否存活、剩余分钟、已用续行数与任何配置的上限，以及自动续行为何暂停或结束。`/persistent off` 关闭模式并结束、解除运行，但不干预正在运行的轮次；取消该轮次仍由 Stop 负责。`/persistent <message>` 启用模式，并把该消息（含按选择顺序准入的附件）作为下一个请求提交。命令输出不进入模型历史。

### 运行

模式激活时有人类消息被准入，或模式在打开的人类轮次中被提交时，运行开始。之后的人类消息会重置运行的锚点、截止时间、续期锚点与续行计数。当续期间隔短于预算时，在距开始或上次续期至少 `refreshIntervalSeconds` 的首个检查里，截止时间会顺延为当前时间加预算；零或不短于预算的间隔保持截止时间固定。运行在固定截止时间、配置的续行上限、模式关闭、轮次因取消结束或达到输出 token 上限或出错、会话被销毁，以及 `persistent_done` 执行时结束。结束运行不会关闭模式；下一个人类请求会以完整预算与上限开始一次新运行。恢复与 fork 会还原模式，但在下一个人类请求之前解除自动续行的待命状态；压缩会保留存活的待命运行。

### 动作

`persistent_wait` 等待一个有界、可取消的间隔；只接受不超过 `maxWaitSeconds` 的正整数秒，对更大或非正数值以类型化参数错误拒绝，在新的人类输入到达时提前结束，随轮次取消中止，并被裁剪到运行剩余预算；它返回当前 UTC 时间、新输入是否中断了等待、按整分钟计的剩余预算，以及模式与运行是否仍然激活。`persistent_done` 结束运行但不关闭模式。没有存活的运行时，两者以类型化代码失败：模式关闭时为 `PERSISTENT_NOT_ACTIVE`，模式开启但无存活运行时为 `PERSISTENT_RUN_INACTIVE`。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>Implementation internals — click to expand</summary>

### 设计理念

持续模式是产品包：记录的模式、进程内运行、策略与状态段落、预算上下文、命令与两个动作共享同一生命周期，因此放在一起。持久化立场是一个仅记日志、整值替换的事件 `persistent/mode`，以及一个把它与命令生命周期一起折叠的投影单元。所有与时间有关的内容——运行、截止时间、续行计数与待命标志——都只存在于进程内；只有已记录模式和投影中的待生效选择能跨进程存活，且选择会在会话重新打开时被重新接管。因此打开会话绝不会自行开始工作。

### 持久状态与步骤边界追加

没有打开的轮次时，本包立即追加 `persistent/mode`。轮次打开期间，切换保持待生效，直到下一个被接受的轮内 `agent/pre-step`；这是 agent 运行时唯一的追加点。追加失败会让切换可重试，且不能阻塞轮次。命令记录的切换若其步骤边界从未执行，会在会话下次打开时被重新接管，因此仍会在下一个被接受的步骤内提交。已提交的用户切换追加一条简短日志通知。`/persistent off` 还会立即结束并解除运行，即使其日志记录仍在等待步骤边界，从而不让任何续行抢在用户停止请求之前。`persistent` 投影在状态版本 1 折叠已提交模式、选择及其配对结算；仅当选择的目标不同于已记录状态时 `pending` 为真。

### 运行与上下文

在 pre-step 中被准入的人类消息会以该准入为锚点开始或重置运行；在打开的人类轮次中提交的模式则以提交为锚点。同一次准入的重试复用锚点，因此请求恢复重试不会延长预算。状态段落从已组合的计划模式与目标服务解析暂停原因——计划模式激活、仍有轮次的已待命目标、已结束的运行，或待生效的切换——否则报告运行已待命。预算上下文是注册为 `persistent:budget` 的动态用户角色上下文；其文本只依赖运行的开始时间、截止时间、总预算与续期间隔，因此重复步骤渲染相同文本，只有新运行或续期才会改变它。压缩之后，段落与上下文会随下一个请求重新准入。

### 动作及其披露

两个动作在 `ctx.tools` 中注册一次，因此原生与 PTC 根都能看到它们，启动时的工具目录也是完整的。每个 Agent 在已选模式激活或会话曾进入模式之前，都携带针对这两个名称的作用域 `deny` 限制；服务在首次激活时解除限制，并在首次进入被取消时恢复限制，因此后续转换保持请求工具目录稳定。运行之外的调用以 `PersistentModeError` 失败并携带不可用代码，非法等待间隔在读取运行之前以 `ToolArgsError` 失败。等待使用一个随轮次信号或该 Agent 的新人类输入中止的定时器，并在结束后重新读取运行，因此被中断的等待与跨过截止时间的等待都会报告当前状态，而不是过期的剩余时间。

### 源码地图

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：服务、`persistent/mode`、pre-step 追加、命令与两个动作 |
| [`src/config.ts`](src/config.ts) | 部署配置、默认值与加载时校验 |
| [`src/projection.ts`](src/projection.ts) | `persistent` 投影单元 |
| [`src/pause.ts`](src/pause.ts) | 针对运行、计划模式与已待命目标的纯暂停决策 |
| [`src/prompt.ts`](src/prompt.ts) | 策略包装、状态行、预算上下文与命令报告 |
| [`src/names.ts`](src/names.ts) | 两个动作的名称 |
| [`src/types.ts`](src/types.ts) | 投影声明、运行与状态词汇 |
| [`src/error.ts`](src/error.ts) | `PersistentModeError` 及其封闭代码联合 |
| [`src/client.ts`](src/client.ts) | 类型出口的客户端命名空间再导出 |

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [持续模式子系](../../../docs/subsystems/persistent-mode.zh.md) —— 模式、运行、命令与动作语义。
- [持续模式工具目录条目](../../../docs/tool-catalog.zh.md#deepseek-aidsh-persistent-mode) —— 模型收到的确切 schema。
- [命令子系](../../../docs/subsystems/commands.zh.md) —— `/persistent` 注册到的注册表。
- [会话投影子系](../../../docs/subsystems/session-projection.zh.md) —— `persistent` 单元如何折叠日志。

-----

<a id="model-experience"></a>
## 模型体验

### 策略与状态系统提示词

#### 模型看到什么

首次进入模式时，服务引入 `persistent:policy`：一段条件性引言，其后是配置的部署段落。策略点名 `persistent_wait` 与 `persistent_done`，禁止重复的用户可见消息，让未回答的问题保持待定，要求每个后续事项具备范围、证据与停止条件，优先关闭未闭环并验证效果，按比例安排有界等待，并说明该模式不授予新权限。模式关闭后该段落仍保持注册。单独的 `persistent:status` 说明模式是激活还是暂停并给出暂停原因；运行结束、计划模式、已待命目标与待生效切换各有自己的表述。

##### Configuration example

```markdown
You are continuing work in persistent mode. Work only on follow-ups that
directly support the work you just completed ...
```

#### Token 影响

首次进入之前模式不贡献文本。之后策略留在历史中；每次运行转换只追加一段简短状态更新。压缩会重新准入一次保留的策略与当前状态。

#### KV Cache 影响

模式转换只改变状态段落，它在保留的策略之后追加；策略本身稳定。提供方缓存复用取决于适配器的表示方式。

### 运行预算运行时上下文

#### 模型看到什么

运行存活期间，`persistent:budget` 作为动态用户角色上下文被准入：运行的开始与当前截止时间（UTC 时刻）、以秒计的总预算，以及截止时间续期时的续期间隔。它不含按秒倒计时或变化中的计数器，因此重复步骤渲染相同文本，直到续期只改变截止时间。当前时钟由时间上下文提供。运行结束会准入一个取代先前预算的清除快照。

#### Token 影响

每次运行一段短段落，仅在运行变化时重新准入；当前时间由既有时间上下文提供，本包不额外付费。

#### KV Cache 影响

文本在运行存活期间稳定，并在既有上下文之后追加，因此重复步骤保留可复用前缀。下一次运行的锚点事实会一次性替换该上下文。

### 人类命令

#### 模型看到什么

`/persistent`、`/persistent off` 与 `/persistent <message>` 及其结果不进入模型历史。除精确的 `off` 之外，非空后缀会通过 `agent.steer()` 成为一条用户消息：按选择顺序的图片与文件块，然后是裁剪后的文本。裸 `/persistent` 携带附件时，会 steer 一条只含这些块的用户消息。每次已提交的用户选择模式切换都会通过 `persistent-mode` 通知来源追加一条简短日志通知；空操作与被取消的切换不追加任何内容。

#### Token 影响

可选消息消耗与单独提交该内容相同的历史 token。每次已提交切换追加一条简短的保留通知；附件按其通常的图片与文件句柄成本计费。

#### KV Cache 影响

用户内容与切换通知在既有对话前缀之后追加。状态更新只替换状态段落。

### persistent_wait 动作

#### 模型看到什么

[`persistent_wait` schema](../../../docs/tool-catalog.zh.md#deepseek-aidsh-persistent-mode)接收一个整数 `seconds`，从模式首次激活起在本次会话余下部分披露。运行之外的调用以 `PERSISTENT_NOT_ACTIVE` 或 `PERSISTENT_RUN_INACTIVE` 失败；非正、小数或过大的间隔在读取运行之前以 `ToolArgsError` 失败。成功的调用返回当前 UTC 时间、新输入是否中断了等待、按整分钟计的剩余预算，以及模式与运行是否仍然激活。已经为该 Agent 排队的或等待期间到达的人类输入会提前结束等待而不取消轮次；非人类输入不会中断等待。

#### Token 影响

schema 从首次激活起计费：在原生根下直接声明，在 PTC 根下作为 SDK 绑定。每次结果向对话追加一段短段落。

#### KV Cache 影响

工具声明在模式切换间稳定，因此激活或离开模式不会重发工具列表。等待结果与返回的时钟正常追加。

### persistent_done 动作

#### 模型看到什么

[`persistent_done` schema](../../../docs/tool-catalog.zh.md#deepseek-aidsh-persistent-mode)不接受参数，与等待动作共享披露与不可用代码。成功的调用结束运行，报告持续模式保持开启，并说明在下一个人类请求之前不会再有自动续行。

#### Token 影响

一个 schema，与 `persistent_wait` 一同披露；每次完成追加一段简短结果段落。

#### KV Cache 影响

声明稳定；结果在对话前缀之后追加。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **自动续行是独立部分** —— 本包记录模式与运行并暴露运行快照，但不调度轮次。与它一起组合的同会话续行驱动拥有延迟、资格与消息。
- **运行只存在于进程内** —— 模式通过日志跨恢复与 fork 存活，但运行、截止时间、续期锚点、续行计数与待命标志会在进程退出时丢失；日志中的待生效选择会在会话重新打开时被重新接管。恢复或 fork 后的会话在下一个人类请求之前处于未待命状态；压缩会保留存活的待命运行。
- **默认不设硬上限** —— 默认续期给出滚动截止时间且没有续行上限，以匹配持久模式的长运行引导；设置 `refreshIntervalSeconds: 0` 或 `maxContinuations` 可恢复硬性时间或轮次上限。
- **暂停原因依赖邻居** —— 计划模式与目标暂停通过已组合的服务读取；没有它们的组合只报告运行结束与待生效切换两种暂停。
- **动作保持披露** —— 首次激活之后两个动作在本次会话余下部分的工具声明中保留，以保持请求缓存稳定；运行结束后的调用以类型化不可用代码失败，而不是消失。
- **仅 Web 组合** —— 宿主服务由 Web 应用 bundle 挂载；headless、SDK、ACP 与 IM 组合在本版本中不挂载它。
- **没有倒计时** —— 预算上下文与状态报告只携带锚点事实与采样的剩余分钟，绝无实时倒计时。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
