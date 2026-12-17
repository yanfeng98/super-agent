---
description: "记忆包的组映射：按工作区保存的用户私有 Markdown 与 Git 记忆仓库、面向模型的记忆工具，以及钉住的已提交记忆投影。"
kind: "package-group"
---

# memory/ — 工作区记忆仓库与会话集成

[English](README.md) | 中文

## 概述

`memory/` 组提供可选、用户私有的工作区记忆能力。每个工作区身份在 DSH 用户目录下拥有一个 Markdown 与 Git 仓库；只有已提交的 `HEAD` 笔记是权威记忆。服务包负责身份解析、笔记校验、提交串行化、搜索与投影编译。会话包注册 `memory` 工具，并向顶层会话注入一次钉住的基线或有界更新；子代理只有在组合暴露该工具时才能调用，且不会收到投影。这些包按 profile 挂载，不属于默认 profile 组合。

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
| [`memory-session/`](memory-session/README.zh.md) | 面向模型的 `memory` 工具，以及顶层会话的钉住基线/更新投影消息 | — |

-----

<a id="related-documentation"></a>
## 相关文档

- [记忆服务](memory/README.zh.md) — 配置、仓库契约、笔记格式与投影预算。
- [记忆会话集成](memory-session/README.zh.md) — 工具操作、会话投影语义与模型体验。
- [记忆子系统](../../docs/subsystems/memory.zh.md) — 服务边界、身份、已提交笔记与投影所有权。
- [生成的配置目录](../../docs/config-catalog.zh.md#deepseek-aidsh-memory) — 每个受支持的记忆服务配置字段。
- [生成的工具目录](../../docs/tool-catalog.zh.md#deepseek-aidsh-memory-session) — 模型收到的确切 `memory` 工具定义。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
