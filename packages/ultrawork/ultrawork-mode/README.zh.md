---
description: "面向通过 /ultrawork 进入、退出与观察按 agent 深度工作模式的用户与维护者，介绍捆绑指令与命令契约。"
kind: "package-reference"
---

# @deepseek-ai/dsh-ultrawork-mode

[English](README.md) | 中文

## 概述

深度工作模式是通过 `/ultrawork` 进入的按 agent 可选工作模式。模式激活时，每个模型请求都携带一段捆绑指令，把先读代码、维护详细待办、使用现有委派、留存真实验证证据、提交带证据的提交提案、完成才停这六项行为绑定成一份工作契约。用 `/ultrawork off` 或 agent 的 `ultrawork_done` 操作退出，用不带参数的 `/ultrawork` 报告状态。进入、退出与状态按 agent 记录在会话日志中，可在恢复、分叉与压缩后还原。该模式不授予新权限：沙箱、审批、工具、工作区范围与模型路由均不变，提交仍需本人批准。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延后工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

输入 `/ultrawork` 进入深度工作模式，或输入 `/ultrawork <消息>` 附带一条指令进入 —— 该消息会成为你在该指令下发出的下一个请求。输入 `/ultrawork off` 退出，该命令也会取消尚未生效的进入。不带参数的 `/ultrawork` 报告模式是否激活、是否有切换待生效。该命令在支持斜杠命令的场景（例如 Web 客户端）中可用。

### 何时选择

面对困难任务、希望用一条命令确立工作契约而非每条提示都重述时，选择深度工作模式。它不限制 agent：所有工具仍可调用，需要强制约束时请另行配置沙箱与审批。简单请求无需额外指令时不必使用。

### 可选配置

深度工作模式无需配置即可工作。若要在捆绑指令之后追加站点专属策略，只需设置一个 `section` 值；缺失、空白、非字符串或未知键会在加载时失败。

```yaml
- name: '@deepseek-ai/dsh-ultrawork-mode'
  config:
    section: |
      Always cite the source of a changed behavior.
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `section` | 无 | 模式激活时追加在捆绑指令之后的文本 |

生成的[配置目录](../../../docs/config-catalog.zh.md#deepseek-aidsh-ultrawork-mode)是每个可接受字段及其 JSDoc 的完整来源。

### 观察模式状态

界面可以读取已记录的状态，以及你所请求的变更是否仍在等待下一个被接受的步骤。状态在重启后保留，在所有标签页中一致。命令输出会展示给你，但不会作为用户消息提交给模型。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节 — 点击展开</summary>

### 设计哲学

深度工作模式是产品包，不是能力接缝：没有可替换的后端，因此状态、指令、命令与提示段落都放在一起。持久化方式是单条仅日志的全值替换事件，而非实时镜像，因此恢复、分叉与压缩都通过折叠日志还原。指令是软层 —— 包注册提示段落，通过文本约束而非过滤能力。

### 持久化状态与步骤边界追加

本包持久化一条仅日志的全值事件 `ultrawork/mode`，最后记录的值即为状态。没有开启回合时变更立即写入日志；回合进行中时变更保持待生效，直到下一个被接受的回合内预步骤 —— agent 运行时唯一的追加点 —— 追加失败不会阻塞回合。`set`/`get` 服务方法及其返回状态见 [`src/index.ts`](src/index.ts)，并通过激活时获取的 `ultrawork` 投影句柄读取。

### `/ultrawork` 命令

命令子服务仅在命令服务被组合时激活。不带参数的 `/ultrawork` 选择激活或报告状态，精确参数 `off` 选择关闭且不产生模型输入，其他非空参数选择激活并通过 `agent.steer()` 将修剪后的文本作为下一步的普通日志用户消息提交。命令输出不进入模型历史。具体分支处理见 [`src/index.ts`](src/index.ts)。

### 完成操作

`ultrawork_done` 从首次进入模式起披露，并在会话余下时间保留在工具目录中，之后的模式切换不会再增加或移除工具声明。模式激活时调用会按与 `/ultrawork off` 相同的步骤边界规则选择关闭，并记录 `ultrawork/mode { active: false }`；工具结果本身叙述这次退出，因此不追加用户切换提示。模式未激活时调用会以 `UltraworkModeError` `ULTRAWORK_NOT_ACTIVE` 失败且不改变状态。稳定的面向模型名称存放于 [`src/names.ts`](src/names.ts)。

### 捆绑指令

规范指令正文唯一存放于 [`src/directive.ts`](src/directive.ts)，仅在模式激活且计划模式未选择时注册为 `ultrawork:directive` 段落。`ultrawork:status` 告诉模型指令何时生效或已撤销，在计划模式下同样不渲染。退出会撤销指令：当前组装不再贡献指令正文，下一个请求会记录此前指令不再适用。

### 会话投影单元

本包需要 `ctx.sessionProjections`，并在激活时等待 `ultrawork` 单元注册。提示段落在该等待之前注册。读取器不可用时，提示组装以 `UltraworkModeError` `ULTRAWORK_STATE_UNAVAILABLE` 失败，因此恢复的模式不会在没有指令的情况下运行。调用方必须在运行 agent 前等待插件激活。该单元把已记录的 `/ultrawork` 命令运行转换为候选目标，在 `ultrawork/mode` 上提交已记录状态，并为 `view` 派生 `{ active, pending }`。该键从 [`src/types.ts`](src/types.ts) 合并进 `SessionProjectionMap`。

### 源码索引

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：配置校验、`ctx.ultraworkMode` 服务、提示段落、`/ultrawork` 命令与 `ultrawork_done` 操作 |
| [`src/names.ts`](src/names.ts) | 稳定的面向模型完成操作名称 |
| [`src/directive.ts`](src/directive.ts) | 唯一的规范捆绑指令正文 |
| [`src/types.ts`](src/types.ts) | `ultrawork` 投影键声明与线值 |
| [`src/projection.ts`](src/projection.ts) | 折叠命令生命周期与模式事件的投影单元 |
| [`src/prompt.ts`](src/prompt.ts) | 状态段落与命令报告文本 |
| [`src/error.ts`](src/error.ts) | `UltraworkModeError` 及其封闭码集合 |
| [`src/client.ts`](src/client.ts) | 类型出口的客户端命名空间重导出 |

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- 深度工作模式功能规格 `docs/specs/ultrawork-mode/spec.md` — 决策与验收标准。
- [ultrawork/ 包索引](../README.zh.md) — 该组及其唯一包。

-----

<a id="model-experience"></a>
## 模型体验

### 深度工作指令系统提示

#### 模型看到的内容

模式激活时贡献 `ultrawork:directive`，包含六项行为的规范正文与提交授权限制；若已配置部署策略，其文本会追加在规范正文之后。独立的 `ultrawork:status` 说明模式是激活还是关闭。计划模式会抑制这两个段落，使该请求中只有计划指导这一种工作模式指导。退出会撤销指令：当前组装不贡献指令正文，下一个请求记录此前指令不再适用。

##### 捆绑指令

```markdown
Ultrawork mode is active. The following working rules apply until the task is genuinely done.

1. Read the codebase before editing. Inspect the relevant source, tests and documentation first so changes fit the existing design.
2. Keep detailed todos. Track multi-step work with todo_write and update the list as steps complete.
3. Delegate independent work. Use the existing in-process subagent tool or the superagent Ticket handoff for parallel tracks. Leave delegation categories, presets, and the child's model, tools and permissions unchanged.
4. Prove every step on the real surface. Run the relevant commands and verify the affected behavior or UI, then capture that evidence. A green test suite alone does not count as done.
5. Prepare each verified increment as a commit proposal carrying its evidence for the person's approval. Do not commit on your own.
6. Keep working until the task is genuinely done. A plausible partial result is not an ending; continue through verification and approved increments.

Ultrawork mode grants no new authority. Sandbox mode, approval policy, tool access, workspace scope and model routing stay unchanged. Every commit still requires the person's explicit approval.
```

#### Token 影响

首次进入前不贡献文本。激活时每个请求出现一份指令正文；切换只增加简短状态更新。

#### KV Cache 影响

模式切换追加状态而不改变此前的指令前缀。提供者的缓存复用取决于适配器实现。

### 人工命令

#### 模型看到的内容

`/ultrawork`、`/ultrawork off` 及其结果不进入模型历史。除精确参数 `off` 外的非空后缀会在模式选中后通过 `agent.steer()` 成为一条用户消息。每次提交的用户选择都会增加一条已记录的用户切换提示；无操作选择与取消的待生效切换不增加。

#### Token 影响

可选消息消耗的对话 token 与单独提交该内容相同。每次提交的切换增加一条简短提示。

#### KV Cache 影响

用户内容与切换提示追加在既有对话前缀之后。模式切换追加系统状态更新，不重写已保留的指令前缀。

### 完成操作

#### 模型看到的内容

从首次进入起，`ultrawork_done` 在会话余下时间保留于工具声明中，包括模式关闭之后。成功调用会关闭模式：回合进行中时变更在下一个被接受的回合内步骤追加，工具结果本身报告这次退出。模式未激活时调用返回带类型错误 `ULTRAWORK_NOT_ACTIVE`，且不改变模式。

#### Token 影响

工具声明在首次进入时添加一次且永不撤回；之后的模式切换只增加简短状态更新。

#### KV Cache 影响

工具声明一旦披露便留在请求前缀中，因此退出模式不会使其失效。

## 已知限制与延后工作

<a id="known-limitations-and-deferred-work"></a>

这些限制说明深度工作模式需要额外注意的场景，是当前包约束，不是路线图。

- **引导而非强制** — 深度工作模式仅通过文本约束；需要强制约束时请另行配置沙箱与审批。
- **待生效选择是进程局部的** — 回合最后一个被接受的预步骤之后做出的选择，若进程在下一个被接受的回合内预步骤前退出，则会丢失；界面必须重新应用。
- **新 agent 初始未激活** — 新生成的 agent 不继承该模式；分叉出的会话从继承的日志中恢复。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>面向维护者的工作背景 — 点击展开</summary>

无。

</details>
