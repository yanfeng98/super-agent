---
description: "持续模式的同会话自动续行驱动：面向选择、组合或排查自动后续轮次的用户与维护者。"
kind: "package-reference"
---

# @deepseek-ai/dsh-persistent-round-driver

[English](README.md) | 中文

## 概述

`dsh-persistent-round-driver` 提交持续运行中的自动后续轮次。正常轮次结束且全部条件成立时——agent 空闲、模式激活、运行存活待命且处于预算与任何配置的续行上限之内、计划模式未激活、没有待命目标、也没有排队的人类提示——驱动等待配置的延迟，重新检查，等待 agent 的 subagent 树收敛，然后排入一条 `persistent` 来源的提示。该提示以自己的用户消息进入模型历史，并在 Chat 中以折叠触发通知呈现。模式关闭时不调度任何工作，打开会话也绝不自行开始工作。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

当 `/persistent` 应在回答之后继续工作时，把 `dsh-persistent-round-driver` 与 `dsh-persistent-mode` 一起挂载。模式服务拥有模式、运行、预算、任何续行上限、暂停原因、策略和两个动作；本包只拥有调度，以及自动续行与用户之间的竞态栅栏。

### 组合方式

唯一的配置是重新检查延迟；省略时使用两秒。

```yaml
- id: persistent-mode
  name: '@deepseek-ai/dsh-persistent-mode'
  config:
    section: |
      You are continuing work in persistent mode ...

- id: persistent-round-driver
  name: '@deepseek-ai/dsh-persistent-round-driver'
  config:
    recheckDelayMs: 2000
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `recheckDelayMs` | `2000` | 从满足条件到提交续行之间的延迟，单位毫秒；必须为正安全整数 |

非正或非整数的延迟，以及任何未知键，都会在插件加载时失败，而不是被忽略。生成的[配置目录](../../../docs/config-catalog.zh.md#deepseek-aidsh-persistent-round-driver)是字段的完整参考。

### 每次续行做什么

同一时刻只预留一次续行。只有当其已记录消息被准入时，驱动才计入一次续行，因此被撤回或被拒绝的预留既不消耗续行，也不推进轮次编号。提示写明正数轮次与任何配置的上限、剩余分钟数和当前截止时间，并指向持续模式策略；它要求模型收束未完结事项、验证效果、用 `persistent_wait` 控制等待节奏，并在没有授权工作可做时用 `persistent_done` 声明完成。模式自身的段落继续携带策略、当前状态与缓存安全的运行预算，因此下一次模型请求会看到这三者。

被准入的续行会开始一个归属于 `persistent` 来源的新轮次。Chat 将其呈现为标准折叠触发通知，绝不会呈现为用户自己的消息。

### 续行何时停止

以下情况都会停止调度：模式关闭、运行已结束、固定截止时间已过、达到配置的续行上限、执行过 `persistent_done`、使用过 `/persistent off`、轮次因取消结束、输出 token 达到上限或 agent 出错、agent 被销毁，以及插件卸载。模式保持用户留下的取值；下一个人类请求会以完整预算与上限设置开始一次新运行。内部故障后驱动也会自行停止，并保持安静，直到下一个人类请求开始新运行。

优先级是实时的，并在延迟之后重新读取：人类输入排在自动工作之前，当用户提示加入同一批次时，排队的续行会被撤回；待生效或已激活的计划模式暂停续行，离开计划模式后恢复；仍有轮次的待命目标拥有下一次续行，清除或解除待命后自动续行重新放开。因上述任一变化而过期的预留会在其步骤进入之前被拒绝，它挤占的其他已认领消息会被还原。

### 恢复、fork 或卸载之后

模式是持久的；运行不是。因此恢复、fork 与重启只恢复模式，没有运行，也没有待命续行；在人类请求开启新运行之前，本驱动不会启动任何工作。活跃会话的压缩会保留存活的待命运行。在已有 agent 之上挂载本驱动，也绝不会接管此前生产者实例留下的续行。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节——点击展开</summary>

本节说明驱动如何在无竞态的情况下调度；可观察行为见[使用本包](#use-this-package)。

### 设计

- **每个 agent 一个串行驱动。** 状态、收件箱、会话和模式通知合并到同一个 agent 本地任务，因此一个 agent 不会同时运行两次调度过程。
- **预留、延迟、复查、准入。** 驱动在延迟之后、subagent 树收敛之后预留轮次，排入一条带 `persistent` 来源的提示；如果模式、运行、计划模式、目标归属或竞争输入发生变化，就在步骤进入之前拒绝该提示。只有进入历史的 `user/message` 才消耗一次续行。
- **共享竞态栅栏。** 尝试身份、认领跟踪、过期拒绝和被挤占消息的还原都来自 `dsh-agent` 中的共享 `ContinuationFence`；本包只提供自己的 persistent 来源词汇与资格策略。
- **失败即关闭。** 驱动故障会设置本地停止标志并记录警告；在下一个人类请求开始运行之前不再排入任何工作。拆卸时中止延迟、撤回排队提示、取消进行中的续行轮次，并等待驱动任务收敛。

### 源码映射

| 文件 | 作用 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：资格判定、串行调度、竞态栅栏、拆卸 |
| [`src/config.ts`](src/config.ts) | 部署配置、默认值与加载期校验 |
| [`src/prompt.ts`](src/prompt.ts) | `persistent_round` 续行提示 |

### 续行提示

一个文本块写明轮次与任何配置的上限、剩余分钟数与截止时间，然后是工作要求。预算、状态与策略段落本身属于 `dsh-persistent-mode`，这里不重复。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [持续模式服务](../persistent-mode/README.zh.md)——本驱动围绕调度的已记录模式、进程内运行、策略与两个动作。
- [持续模式子系统](../../../docs/subsystems/persistent-mode.zh.md)——模式、运行、动作与恢复契约。
- [目标轮次驱动](../../goal/goal-round-driver/README.zh.md)——同会话续行驱动的兄弟实现，本驱动在优先级上让位于它。

-----

<a id="model-experience"></a>
## 模型体验

### 自动续行提示

#### 模型看到什么

每次被准入的续行都是一个保留的用户角色 `<persistent_round>` 块。它写明 `Continuation: <round>/<cap>`（未配置上限时为 `Continuation: <round>`）以及带绝对 UTC 截止时间的剩余分钟数，然后指示模型在持续模式策略下继续已完成的工作、避免重复与臆造工作、用 `persistent_wait` 控制等待节奏，并用 `persistent_done` 结束。`dsh-persistent-mode` 提供的策略、状态和预算上下文仍在同一请求中。

#### Token 影响

每次被准入的续行追加一个简短指令块；之后的请求会重发保留的续行，直到压缩遮蔽它们。不会创建新 agent，也不会复制前缀。

#### KV Cache 影响

在一个 epoch 内只追加：每次续行都在可复用前缀之后扩展对话。压缩可能替换派生历史的尾部并移动可复用边界。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

这些限制说明驱动何时不适合或需要特别留意。它们是当前包约束，而不是任务清单。

- **引导而非强制**——持续策略是提示文本；后续工作的范围仍只由既有的沙箱、审批与工具访问控制强制。
- **异常轮次后不会自动重启**——被取消、达到 token 上限或出错的轮次会结束运行；继续工作需要用户的下一个请求。
- **调度只在进程内**——延迟、串行状态与待命标志都不跨重启存活；只有模式会。
- **已接收队列的卸载竞态**——已被 agent 收件箱接收的续行可能在插件卸载完成前开始；拆卸会取消它，之后不会再开始续行。
- **仅限同一会话**——驱动绝不 fork 会话或启动独立 agent，subagent 会话也不继承该模式。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

本开发备注是维护者的工作上下文，明确不具备权威性。记录会话快照、SDK 期望输出、双语 spec 对照与 Web 用户指南由后续文档工单负责。

</details>
