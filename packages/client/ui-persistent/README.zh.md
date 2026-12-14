---
description: "Web GUI 的持续模式状态徽章：显示持续模式已开启并可将其关闭的 composer 控件；供持续模式的用户与维护者阅读。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-persistent

[English](README.md) | 中文

## 概述

持续模式让 agent 在每次回答后继续工作，直到完成所托付的工作。通过 `/persistent` 进入，用 composer 的徽章退出。模式开启期间，徽章显示带无穷符号的持续状态按钮；宿主尚未提交的切换会让同一按钮呈现忙碌且禁用的状态，失败的退出会保留一行内联错误，直至投影落定。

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

与 `ui-conversation` 及 `dsh-persistent-mode` 一起挂载本插件；持续模式激活或切换在途时，徽章随即占据 composer 的持续座位（plan 座位之后）。经 `/persistent` 命令路径开启模式，再用徽章将其关闭。

### 徽章显示什么

模式激活期间，该座位渲染蓝色「持续」状态按钮——标签前是无穷符号——其 tooltip 与无障碍名称为「持续模式已开启 — 点击关闭（/persistent off）」，点击执行 `/persistent off`。否则座位保持为空：未组合持续模式的宿主，或模式已落定为关闭的会话，都不显示任何内容。

宿主尚未提交的切换——进入或退出——以 pending 状态渲染同一枚徽章：虚线业务描边、`aria-busy` 且禁用，tooltip 为「持续模式将在下一步切换」。只有到达的投影能清除它；徽章不显示倒计时，也不自行假定新模式。

### 失败

准入失败（`matched: false`、业务错误、传输故障）以内联错误呈现，徽章保持显示直至投影确认退出。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

徽章占据 conversation 声明的 `conversation.input.persistent` 单实例座位；node 半部是空 apply（roster 行）。读取经 standard-kit 的 `useProjection` 走通用投影对：键缺失表示能力缺席，`{ active: false, pending: false }` 表示已落定的关闭态，`pending` 覆盖两个方向的未提交切换——折叠的宿主值而非客户端乐观态。座位注入面携带一个动词 `exitPersistentMode`，经 `ctx.remote.commands.execute` 执行 `/persistent off`，并把准入失败映射为一行内联错误。自动继续在对话中的归属提示不属于本包：`ui-chat` 将其渲染为标准的折叠回合触发器，文案键为 `message.trigger.persistent`。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

当持续模式 surface 不够用时阅读以下页面。它们从徽章进入持续模式领域与 composer 外壳。

- [dsh-persistent-mode](../../persistent/persistent-mode/README.zh.md)——拥有持续模式、`/persistent` 命令、投影、policy 与 budget 上下文，以及等待与完成动作。
- [ui-conversation](../ui-conversation/README.zh.md)——声明 composer 的 `conversation.input.persistent` 座位。
- [客户端包映射](../README.zh.md)——相邻的浏览器 UI 包。

-----

<a id="model-experience"></a>
## 模型体验

间接地，通过 chip 派发的 `/persistent off` 命令行：`dsh-persistent-mode` 拥有模型可见的 policy/status/budget 上下文以及等待与完成工具。

#### KV Cache 影响

进入或离开 persistent mode 会改变 `persistent:policy`、`persistent:status` 与 `persistent:budget` 提示词条目，因此改变请求前缀；chip 本身不添加任何提示词内容。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

这些限制界定了当前持续模式徽章。它们是当前包约束，不是任务积压。

- **徽章只负责关闭模式**——进入使用共享的 `/persistent` 命令 source；未激活的会话在工具行不显示持续入口。
- **徽章属于默认 composer**——待处理的涉及整个 composer 的交互（如 plan 评审）会临时取代 InputBar 及其徽章。
- **不展示运行状态**——剩余预算、继续次数与暂停原因留在宿主域和 `/persistent` 状态输出中；徽章只报告模式本身。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
