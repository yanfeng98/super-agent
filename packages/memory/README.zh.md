---
description: "记忆包的组映射：按工作区保存的用户私有 Markdown 与 Git 记忆仓库、面向模型的记忆工具、钉住的已提交记忆投影与只读召回旁路。"
kind: "package-group"
---

# memory/ — 工作区记忆仓库与会话集成

[English](README.md) | 中文

## 概述

`memory/` 组提供可选、用户私有的工作区记忆：在 DSH 用户目录下为每个工作区身份维护一份 Markdown 与 Git 仓库，只有已提交 `HEAD` 是权威。服务拥有身份、校验、提交、搜索、投影、配置与 `memory` Remote。会话包增加 `memory` 工具、`/memory` 命令、写入提醒、settle 钩子、投影与提醒消息来源；自动化包运行只读召回旁路以及隔离草稿反思与事实抽取 worker 及校验后自动提交；`ui-memory` 增加页面、上下文块与记忆提醒块。

## 目录

- [包](#packages)
- [相关文档](#related-documentation)
- [开发备注](#dev-note)

-----

<a id="packages"></a>
## 包

| 包 | 职责 | ctx key |
|---|---|---|
| [`memory/`](memory/README.zh.md) | 工作区身份、惰性 Markdown 与 Git 仓库、已提交笔记操作、凭据筛查与投影渲染 | `ctx.memory` |
| [`memory-session/`](memory-session/README.zh.md) | 面向模型的 `memory` 工具、`/memory` 命令、写入提醒、settle 触发，以及顶层会话的钉住基线/更新投影消息 | — |
| [`memory-automation/`](memory-automation/README.zh.md) | 持久反思与已结束回合事实抽取任务、只读召回旁路与安全提醒投递、隔离草稿 worker、父进程校验与校验后自动提交 | `ctx.memoryAutomation` |

-----

<a id="related-documentation"></a>
## 相关文档

- [记忆服务](memory/README.zh.md) — 配置、仓库契约、笔记格式与投影预算。
- [记忆会话集成](memory-session/README.zh.md) — 工具操作、写入提醒、settle 触发、命令界面与模型体验。
- [记忆自动化](memory-automation/README.zh.md) — 反思与事实抽取 worker 循环、只读召回旁路与提醒投递、草稿校验、持久队列与失败恢复。
- [记忆子系统](../../docs/subsystems/memory.zh.md) — 服务边界、身份、已提交笔记、投影所有权与 Web 页面 Remote。
- [Web 记忆页面](../client/ui-memory/README.zh.md) — 侧栏页面、编辑器、乐观冲突、记忆上下文块与记忆提醒块。
- [生成的配置目录](../../docs/config-catalog.zh.md#deepseek-aidsh-memory) — 每个受支持的记忆服务配置字段。
- [生成的工具目录](../../docs/tool-catalog.zh.md#deepseek-aidsh-memory-session) — 模型收到的确切 `memory` 工具定义。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
