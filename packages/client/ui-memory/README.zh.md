---
description: "当前工作区的 Web 记忆侧栏页面，以及记忆基线、更新、写入提醒与召回提醒上下文的专用 Chat 渲染。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-memory

[English](README.md) | 中文

## 概述

`dsh-client-ui-memory` 为当前工作区的已提交记忆仓库增加可选的 **记忆** 侧栏入口与根作用域主面板：列出与搜索笔记、打开带校验的 Markdown 编辑器，并以乐观修订检查作为用户提交保存或删除。页面显示生效后台模型、专用或继承来源、可用性、一次性记忆提示（继承成本、召回配置或召回门禁），以及支持当前或较旧工作区会话手动反思、梦境整理与重试的持久任务控件。专用 Chat 块渲染记忆基线/更新上下文与写入提醒，以及带来源笔记与仅供参考声明的记忆召回提醒。所有可见文案均已本地化。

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

将浏览器插件与记忆 Host 栈及 Web 客户端外壳一起挂载。随附的 `web-app` bundle 以四条禁用行携带整套功能——`memory`、`memory-session`、`memory-automation` 与 `ui-memory`——因此默认不改变 profile 行为。打开**设置 → 集成能力**并开启**跨会话记忆**，保存即启用这四行并加入「记忆」面板，无需改 profile 或手写 JSONC。没有 Web 应用的 profile 仍可在 profile patch 中添加这些行或覆盖为 `disabled: false`：

```yaml
- id: memory
  name: '@deepseek-ai/dsh-memory'
  disabled: false
- id: memory-session
  name: '@deepseek-ai/dsh-memory-session'
  disabled: false
- id: memory-automation
  name: '@deepseek-ai/dsh-memory-automation'
  disabled: false
- id: ui-memory
  name: '@deepseek-ai/dsh-client-ui-memory'
  disabled: false
```

页面只作用于当前主视图 Session 所在的工作区；当没有主视图 Session 指向工作区时，回退到第一个已注册工作区；没有可用工作区时显示明确的空状态，而不是跨工作区列表。它只通过 `dsh-api-remotes` 挂载的类型化 `memory` Remote 命名空间与 Host 通信，本身不暴露任何文件系统访问。

### 管理笔记

列表把已提交笔记分成 **系统笔记**（`system/`）与 **其他笔记** 两组，搜索匹配路径与描述。选中笔记后，编辑器显示完整存储的 Markdown 文本及其加载时的修订。**保存** 将编辑器修订作为 `expectedRevision` 发送并以用户变更提交；`HEAD` 移动会产生带当前修订的冲突提示并保留草稿，**加载最新版本** 会重新加载笔记与快照。校验失败——frontmatter 格式错误、不安全路径、过大笔记或已识别凭据模式——会显示本地化指引，且不回显凭据文本。**删除** 先请求确认，使用同样的乐观检查提交，并在冲突时不删除笔记。删除成功后清除选择，列表从已提交 `HEAD` 刷新。

### 模型状态、提示与自动化

页面头部区域以 `provider/model` 显示生效后台模型，标记为 **专用** 或 **继承**，继承时显示成本说明，provider 或模型不可用时显示可见降级原因。运行时为当前会话发出待处理的一次性记忆提示（继承成本、召回配置或召回门禁）时，页面显示带 **忽略** 操作的提示横幅并通过记忆 Remote 确认；该提示绝不进入模型上下文。**反思与任务** 区域可刷新快照、选择当前顶层会话或同工作区较旧顶层会话作为反思目标、为该目标触发 **立即反思**、为工作区触发 **立即整理**、列出持久反思、事实抽取与梦境任务及其本地化状态、类别、触发（包括 **已结束回合**、**空闲** 与会话关闭）、尝试次数、完成结果与失败文本，并为停泊或退避中的任务提供 **重试**。会话不可用（包括较旧会话缺失或不可用）、队列已满、模型不可用、找不到任务与缺少运行时等失败会映射为本地化指引。

### 记忆上下文块

记忆投影与更新消息在 Chat 中渲染为独立的可折叠卡片，而不是普通用户气泡或通用上下文行。头部携带本地化的 **工作区记忆** 或 **记忆更新** 标签、**参考资料** 标记、可选的 **重置基线** 徽章，以及包含规范身份与钉住修订（更新为 `from → to`）的来源行。写入提醒渲染为独立的 **记忆写入提醒** 卡片，显示累计用户回合数与来源身份。记忆召回提醒渲染为独立的 **记忆提醒** 卡片，显示来源笔记路径（`来源笔记：…`）、来源身份以及一条可见的仅供参考声明（说明该提醒不代表用户批准），且不显示 **参考资料** 标记。模型可见文本在展开区中保持可见，显示时带有界截断提示，折叠时标签与来源仍然可见。其他消息来源回落到既有上下文注入行。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

`apply` 在 `memory` 键注册主面板、对应的 `sidebar.panellist` 条目、用于 `conversation.chat.context` 的 Chat 链条目以及本包语言字典。页面从根 `useSessions` 与 `useWorkspaces` hook 推导当前工作区，注入包装生成 `ctx.remote.memory` 方法的回调，并把快照、笔记、草稿、忙碌状态、反馈与删除确认状态保存在按工作区身份作 key 的本地工作区视图中。AbortController 会在工作区、选择或重载变化时取消过期的快照与笔记读取。

上下文链条目选择 `kind: 'memory'` 且 `phase: 'baseline' | 'update' | 'nudge' | 'reminder'` 的持久来源，将解码后的身份、修订、回合数或来源笔记路径作为 `matched` 返回；组件结合本包语言座位渲染共享内容 owner props。每个网络失败都会归一为失败代码与不透明详情，再为已知 `memory/*` 代码映射为本地化文案。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/client/index.ts`](src/client/index.ts) | 插件入口：字典、面板、侧栏与上下文链注册 |
| [`src/client/MemoryPage.tsx`](src/client/MemoryPage.tsx) | 工作区作用域、列表/搜索、编辑器、冲突处理、删除确认、模型状态、提示、反思目标选择、反思与梦境触发、任务重试 |
| [`src/client/MemoryContextBlock.tsx`](src/client/MemoryContextBlock.tsx) | 记忆来源解码与可折叠上下文卡片 |
| [`src/client/api.ts`](src/client/api.ts) | 注入调用结果类型与失败字段读取 |
| [`src/client/locales.ts`](src/client/locales.ts) | 全部可见文案的本地化字典 |
| [`src/client/MemoryIcon.tsx`](src/client/MemoryIcon.tsx) | 侧栏面板图标 |

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [记忆服务](../../memory/memory/README.zh.md)——本页面背后的已提交 HEAD 仓库操作与 `memory` Remote 端点。
- [记忆会话集成](../../memory/memory-session/README.zh.md)——本页面管理的 `memory` 工具、`/memory` 命令与投影消息。
- [客户端包映射](../README.zh.md)——相邻的浏览器 UI 包。

-----

<a id="model-experience"></a>
## 模型体验

无，本浏览器包只调用 Host 记忆服务并渲染已记录的记忆投影消息，不贡献模型输入。

#### KV 缓存影响

无；页面不影响模型请求或预览前缀。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **仅限当前工作区**——不提供跨工作区记忆总览，也不能编辑其他项目的仓库。
- **仅处理已有已提交笔记**——页面查看、编辑与删除已提交笔记；空状态不提供新建笔记路径。
- **没有召回控件**——本页面触发反思与梦境整理并重试任意自动任务；召回控件属于后续自动化界面。
- **较旧会话反思依赖 Host 可用性**——选择器列出当前工作区中较旧的顶层工作区会话；若所选会话在 Host 上已不可用或不可读，反思会以明确的本地化会话不可用错误失败。
- **无实时推送刷新**——快照会在页面操作、显式刷新任务、重试、冲突重载与工作区变化后刷新；其他客户端的提交或后台任务状态变化要到下一次刷新或重载才出现。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
