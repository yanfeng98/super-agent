---
description: "ultrawork 组的包索引：通过 /ultrawork 进入的按 agent 深度工作模式，面向浏览该组的用户与维护者。"
kind: "package-group"
---

# ultrawork/ — 深度工作模式

[English](README.md) | 中文

## 概述

`ultrawork/` 组提供深度工作模式：通过 `/ultrawork` 进入的按 agent 可选工作模式。模式激活时，每个模型请求都携带一段捆绑指令，把先读代码、维护详细待办、使用现有委派、留存真实验证证据、提交带证据的提交提案、完成才停这六项行为绑定成一份工作契约。进入、退出与状态按 agent 记录在会话日志中，可在恢复、分叉与压缩后还原。该模式不授予新权限：沙箱、审批、工具、工作区范围与模型路由均不变，提交仍需本人批准。本组只有一个包 `ultrawork-mode`。

## 目录

- [包](#packages)
- [相关文档](#related-documentation)
- [开发备注](#dev-note)

-----

<a id="packages"></a>
## 包

一个包提供完整的深度工作模式功能。

| 包 | 职责 | ctx 键 |
|---|---|---|
| [`ultrawork-mode/`](ultrawork-mode/README.zh.md) | 提供深度工作模式：`/ultrawork` 进入、退出并报告状态，模式激活时捆绑指令随每个请求发送 | `ctx.ultraworkMode` |

-----

<a id="related-documentation"></a>
## 相关文档

先读功能规格，再读包契约。

- [深度工作模式子系统参考](../../docs/subsystems/ultrawork-mode.zh.md) — 深度工作模式的行为与命令契约。
- 深度工作模式功能规格 `docs/specs/ultrawork-mode/spec.md` — 问题、决策与验收标准。
- [深度工作模式包契约](ultrawork-mode/README.zh.md) — 命令、模型体验与限制。

<a id="dev-note"></a>
## 开发备注

<details>
<summary>面向维护者的工作背景 — 点击展开</summary>

无。

</details>
