---
description: "通过单一动作工具与状态命令实现可选的依赖有序工作流运行，状态只写入日志，提交仍由人批准。"
kind: "package-bundle"
---

# @deepseek-ai/dsh-workflow

[English](README.md) | 中文

## 概述

把大型任务的一个阶段表达为依赖有序的子任务图，交给进程内子代理并行执行，并用真实检查验收后才算完成。该能力依赖实验性工作树服务，因此以可选 bundle 交付。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [开发备注](#dev-note)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用本包

打开**设置 → 集成能力**并开启**并行工作流**，或在插件页面启用 **Workflow orchestration** bundle，保存即生效，无需改 profile 或手写 JSONC。没有 Web 应用的 profile 可以在 `dsh.profile.bundles` 中选择 `@deepseek-ai/dsh-workflow`；补丁会同时加载实验性工作树运行时和本插件。关闭该 bundle 会卸载 workflow 工具与 `/workflow` 命令，但不会改动任何已保存的会话。

模型通过 `workflow` 工具传入 `action`。`define` 校验由稳定 `key`、人类可读的 `name` 以及节点组成的定义；每个节点包含 `id`、自包含的英文 `prompt`、委派 `category`、可选的 `dependsOn`、可选的 `label`、可选的 `writesFiles` 标志与可选的 `load_skills`。`start` 按 key 幂等：相同 key 与定义复用已有运行，定义变化则启动新运行。会话重启中断的运行会暂停；使用相同 key 与定义的 `start` 或带运行 id 的 `attach` 会恢复该运行并复用已完成节点的结果。`attach` 只重绑调用会话中运行中的运行，定义不匹配或已终态的运行会被拒绝。`snapshot` 按运行 id 或 key 一次性读取当前状态。`verify` 记录主代理执行的真实检查，并在所有节点验收后才把运行标记为完成。`retry` 重新尝试失败或取消的节点，也可指定子集并附带改后提示词，同时复用已完成节点的结果；跳过的节点只有在同批重试其失败祖先时才可重试。`cancel` 以带原因的方式停止运行，原因记入仅日志的节点事件。`send` 就地纠正运行中的节点子代理，或带其先前结果作为上下文唤醒已完成但仍驻留的子代理；不可续的子代理会被类型化拒绝。`amend` 重跑变更或新增节点及其传递依赖，保留未变节点的缓存结果；仅修改 `load_skills` 不重跑任何节点，修改运行中的节点会被拒绝。

每个节点委派给进程内 spawn 子代理。类别只把固定指导追加到子代理初始提示词，不改变模型、提供方、推理强度、工具、preset 或权限。依赖边只决定顺序、不携带数据：节点自行读写约定的工作流交接文件。独立节点在同一波同时启动；验收某节点后，等待它的节点才会启动。运行中的节点数受可配置上限约束（默认四，同时受现有子代理容量限制），超出上限的节点排队而非失败。子代理异常结束时节点失败、其未完成后继被跳过、运行进入终态；主代理随后可 `retry`、`send`、`amend` 或 `cancel`。已取消的运行不再接受验收或调度。

设置 `writesFiles` 的节点在从固定本地提交创建的独立 Git 工作树中运行。主代理在子代理启动前返回源检出目录，因此并发写节点互不冲突，其改动不会到达源检出目录。`workspace-write` 边界跟随节点所在工作树。只读节点不需要工作树。主代理汇总结果；分支不会自动合并，也不会自动提交。

当定义声明 `decisions` 时，`start` 会先在主会话中询问每个只有本人能决定的问题，再启动依赖节点。超时、跳过或不可用的回答都不算回答，并会停止运行。

<a id="understand-the-implementation"></a>
## 理解实现

[`cordis.patch.yml`](cordis.patch.yml) 插入工作树运行时行和本插件行。[`src/index.ts`](src/index.ts) 在调用 fiber 上注册工具与命令，因此卸载 bundle 会同时移除两者。[`src/service.ts`](src/service.ts) 为每个写节点从运行的固定基准提交创建工作树，恢复主代理的目录，并在该工作树中启动子代理。运行时状态作为仅日志的 `workflow/run` 与 `workflow/node` 会话事件追加，并由仅主机投影折叠；服务读取该投影，状态从不进入模型历史。会话处置或运行时卸载时，运行中的运行会暂停、被中断的节点回到待运行；恢复、分叉与压缩都会还原其状态，并复用已完成结果。命令结果由分发界面渲染，其生命周期事件也是仅日志的。

运行时从不提交。验收是工具级契约：主代理执行真实的测试、构建或产物检查，并通过 `verify` 记录；每次提交提案仍需本人批准。

<a id="further-exploration"></a>
## 延伸阅读

- `packages/session/session-projection/README.md` — 折叠与检查点契约（英文）。
- `.agents/skills/agent-experience/SKILL.md` — 提示词专属类别背后的工具设计规则（英文）。

<a id="dev-note"></a>
## 开发备注

无。

<a id="model-experience"></a>
## 模型体验

### workflow 工具

#### 模型看到的内容

工具只有一个 `action` 判别字段和受限的结构化结果。其描述声明节点报告只是声明，验收与人工提交门槛是必需的，并说明 attach 恢复暂停的运行，retry、cancel、send 与 amend 在不重做未变工作的前提下恢复运行。

#### token 影响

bundle 挂载期间 schema 产生固定开销。每次调用把参数与受限结果追加到普通工具历史；运行与节点状态单独记录，不进入模型请求。

#### KV Cache 影响

schema 未变时保留请求前缀。调用追加在既有历史之后。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 运行状态限定在单个会话内，没有跨会话查看器。
- 实时 Web DAG 视图将在后续切片交付。
