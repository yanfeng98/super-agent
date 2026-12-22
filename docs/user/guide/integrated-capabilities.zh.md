# 使用已集成的 oh-my-openagent 能力

[English](integrated-capabilities.md) | 中文

请先按[根目录 README](../../../README.md#run) 启动 Web UI、选择工作区并打开会话。这些能力随 DSH 一起交付：其中四项取自 [oh-my-openagent](https://github.com/code-yeongyu/oh-my-openagent) 的公开设计，行锚点编辑与它们同期集成。DSH 在自己的扩展点上重写了这些能力：不引入关键词注入、模型路由与自动提交，每一次提交提案仍要等你批准。

## 选择委派类别

类别只把任务风格提示词追加到子智能体的初始提示，不改变子级的模型、提供方、推理强度、工具、权限或 preset。

1. 让智能体委派一项工作，它会调用 `subagent` 工具。
2. 提供简短的 `description` 和自包含的 `prompt`。
3. 任务明确适合某一类别时，再添加可选 `category`，取值为九个 id 之一：`system-design`、`creative`、`deep-analysis`、`quick-task`、`hard-reasoning`、`general-complex`、`general-simple`、`ui-design`、`writing`。不确定时选 `general-simple`，跨系统且工作量较大时选 `general-complex`，没有合适的 id 时省略该字段。
4. 子级启动时依次收到任务 brief、一个空行和 `<Category_Context name="...">` 提示块。省略 `category` 时 brief 逐字节保持不变。
5. 只有进程内 spawn 提供方提供该参数。fork、workflow、ACP、Codex、Claude Code 与 SDK 后端会在启动前拒绝显式类别；未知 id 会以列出合法 id 的 `ToolArgsError` 失败。

完整类别目录与提供方门控见[委派类别参考](../../../packages/subagent/tool-subagent/README.zh.md#selecting-a-delegation-category)。

## 配置模型回退链

回退链是一组具名、有序的模型选择。只有当前档在可用性故障上耗尽预算后，它才会前进到下一档。

1. 打开**设置 → 模型**，用**添加模型提供商**或**自定义模型 API**配置至少两个提供商或模型。
2. 在**回退链**下选择**添加回退链**。
3. 填写稳定的**标识符**与显示**名称**。从共享目录添加至少两个不同的提供商/模型条目，必要时按条目设置**推理强度**。
4. 用**上移条目**与**下移条目**调整顺序，用**删除条目**移除一项；可选设置**重试上限**，即切换前每项的重试次数。留空时沿用提供商的重试策略。
5. 选择**保存**。校验会拒绝空或重复的标识符与名称、少于两个不同条目、空的提供商或模型、重复的提供商/模型组合，以及非整数重试上限。**取消**丢弃草稿，删除前会先确认。
6. 在输入框模型选择器、`/model` 命令、受支持的本地可继续子智能体选择器或子智能体默认模型选择器中选择该回退链。回退链单独成组显示。
7. 每个新回合都从最近保存配置的第一项开始解析。配额耗尽会立即切换。失败期间手动选择其他模型或回退链会停止自动切换，普通模型选择保留原有重试行为。已删除的回退链仍保持选中，并在下一回合以明确错误失败。

设置页写入的是 `@deepseek-ai/dsh-llm` 上同一份 `fallbackChains` 配置；参见[模型配置指南](./providers.zh.md)与[LLM 包说明](../../../packages/llm/llm/README.zh.md)。

## 用行锚点编辑文件

行锚点编辑为读取到的每一行提供稳定引用，定点编辑因此可以指名具体行，而不必重复整个文件内容。

1. 使用挂载了 `@deepseek-ai/dsh-tool-fs` 的 profile，`hashlineEdit` 默认为 `true`。
2. 让智能体 `read` 一个文件。完整行渲染为 `LINE#HASH|content`，被截断的行只有行号、没有锚点。
3. 定点编辑时调用 `hashline_edit`，在 `file_path` 和 `edits` 中使用精确锚点。相关改动放在同一次调用中；写入前会校验所有锚点。
4. 使用 `replace`、`append` 或 `prepend`。`delete: true` 配合 `edits: []` 会删除文件。
5. 如果文件在读取后发生变化，`HASHLINE_MISMATCH` 会返回变化处附近当前的 `LINE#HASH` 锚点，并用 `>>>` 标记。重新读取后用这些锚点重试；过期锚点会被拒绝，不会猜测改动位置。
6. 当模型使用别名或字符串编码的值时，工具参数会在严格校验前得到修复；日志记录中模型可见的参数保持模型原样输出。
7. 如需强制先读后写，再挂载 `@deepseek-ai/dsh-fs-observation-policy`。没有它时编辑是原子的，但不要求先观察文件。
8. 要恢复普通行号读取，在 `$DSH_HOME/profiles/<profile>/cordis.patch.yml` 的 `tool-fs` 行设置 `hashlineEdit: false`：

```yaml
- id: tool-fs
  config:
    hashlineEdit: false
```

如果该行还设置了 `read: false`，也必须补上 `hashlineEdit: false`。默认值变化与迁移见[升级指南](../../upgrade-guide/v0.3.0-rc.2/hashline-edit-default/guide.zh.md)，工具契约见[tool-fs 说明](../../../packages/fs/tool-fs/README.zh.md)。

## 跨会话保留上下文

私有 Git 仓库按工作区身份存储笔记，只读召回旁路在活跃会话中把相关笔记推到眼前。

1. 记忆插件默认不挂载。在 profile patch 中覆盖 web-app bundle 的四条禁用行：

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

2. 可选地在 `@deepseek-ai/dsh-memory` 上设置 `memoryRoot`、`runtimeRoot` 与 `memoryModel`。`recallMaxCandidates` 默认为 2；设为 `0` 可保留写入侧、关闭召回唤醒。
3. 在会话中让模型调用 `memory` 工具的 `list`、`search`、`read`、`write` 或 `delete`。只有已提交的 `HEAD` 是权威记忆，因此需要召回的笔记要先提交。浏览器侧「记忆」面板也能列出、编辑、保存与删除笔记。
4. 在顶层会话运行 `/memory status`、`/memory list`、`/memory search <query>`、`/memory open`、`/memory reflect [sessionId]`、`/memory dream`、`/memory retry [jobId]` 或 `/memory jobs`，查看笔记与后台任务。
5. 会话连续 `writeNudgeTurns`（默认 10）个已接受用户回合而没有带归属的记忆提交时，会出现写入提醒。
6. 召回自动运行：词法候选来自已提交笔记，只有出现全新候选且冷却与租约允许时，旁路才调用模型。投递的提醒是一条带来源的用户消息，包含 `<recalled-memory source="...">` 块、不超过 200 字符，并声明仅供参考、不代表用户批准；它在下一个工具结果边界或下一次模型请求前到达。
7. 最近最多三个拥有独立记忆仓库的被触及项目提供只读候选。旁路不会写入这些仓库，也不会唤醒空闲会话。

详见[记忆服务](../../../packages/memory/memory/README.zh.md)、[会话工具](../../../packages/memory/memory-session/README.zh.md)、[召回自动化](../../../packages/memory/memory-automation/README.zh.md)与[子系统参考](../../subsystems/memory.zh.md)。

## 在 ultrawork 模式下工作

ultrawork 模式为单个智能体的每次模型请求附加一份指令，把工作推进到经过验证的增量，并把每份提交提案留给你。

1. 在支持斜杠命令的界面输入 `/ultrawork`，或用 `/ultrawork <message>` 进入并把文本作为下一次请求提交。单独输入 `/ultrawork` 会报告模式是否已激活或待激活。
2. 此后每次请求都带 `ultrawork:directive` 与 `ultrawork:status`。指令要求智能体先读代码、维护待办清单、通过子智能体或工单交接委派、在真实界面证明每一步、把验证过的增量整理成提交提案，并持续工作直到没有获授权的工作。计划模式会抑制这两段内容。
3. 按指令工作。报告改动不等于证明：要在真实界面执行并保留证据，随提交提案一起交付。智能体不会自行提交。
4. 再次单独输入 `/ultrawork` 可查看状态；状态文本不会发送给模型。
5. 用 `/ultrawork off` 退出，或让智能体以空参数调用 `ultrawork_done`。模式未激活时调用 `ultrawork_done` 会以 `ULTRAWORK_NOT_ACTIVE` 失败。
6. 模式按智能体区分，并记录为 `ultrawork/mode`。分叉与恢复的会话会还原它，新智能体默认未激活。指令是指导而非强制，沙箱与审批规则仍然生效。

详见[ultrawork 包](../../../packages/ultrawork/ultrawork-mode/README.zh.md)与[子系统参考](../../subsystems/ultrawork-mode.zh.md)。

## 运行并行工作流

工作流把按依赖排序的节点作为进程内子智能体运行。独立节点一起启动，写节点各自使用独立 worktree，主智能体负责验证每个结果。

1. 在插件页启用 **Workflow orchestration** bundle。没有 Web 应用的 profile 可把 `@deepseek-ai/dsh-workflow` 加入 `dsh.profile.bundles`；关闭 bundle 会同时卸载 `workflow` 工具与 `/workflow`。
2. 让智能体以 `action: "define"` 调用 `workflow`，定义包含 `key`、`name` 和 `nodes`。每个节点需要 `id` 与自包含的英文 `prompt`，可设置 `category`、`dependsOn`、`writesFiles`、`label` 和 `load_skills`。重复 id、未知类别、悬空依赖和环会在启动前被拒绝。
3. 如果定义声明了 `decisions`，`start` 会在依赖节点运行前从主会话逐个询问这些仅限本人回答的问题。
4. 调用 `start`。相同的 key 与定义会复用已有运行。独立节点按波次启动，验证一个节点后会启动等待它的节点。同时最多运行 `maxActiveNodes` 个节点（默认 4），其余排队。
5. 对会修改文件的节点设置 `writesFiles: true`。每个这样的节点都从固定提交创建自己的 Git worktree，因此并行写节点不会冲突。分支不会自动合并，也不会自动提交。只读节点不需要 worktree。
6. 用 `snapshot` 或 `/workflow` 查看进度。运行与节点状态写入仅用于日志的 `workflow/run`、`workflow/node` 事件，并由宿主投影折叠。
7. 自己执行真实的测试、构建或产物读取，然后用 `nodes: [{ "id": "...", "evidence": "..." }]` 调用 `verify`。节点自身的报告只是声明，不是证明；只有全部节点都验证通过，运行才算完成。
8. 用 `retry`、`send`、`amend` 或 `cancel` 恢复。会话重启后，用相同定义调用 `start` 或用运行 id 调用 `attach` 可恢复运行并复用已完成节点的结果。

完整工具契约与恢复语义见[工作流包](../../../packages/experimental/workflow/README.zh.md)。

## 协调一个团队

团队为可继续的子智能体提供共享任务板与显式边界。团队包随 base 组合交付，但新会话默认关闭团队模式。

1. 在根会话的模型与推理菜单中选择 **Use Agent Teams**，或在 profile patch 中设置 `defaultEnabled: true`。选择保存为 `team/mode`，重启后仍然有效。
2. 可选地把具名定义写成 JSONC，放在 `$DSH_HOME/teams/<name>/config.json` 或 `<project>/.dsh/teams/<name>/config.json`；同名时项目文件优先。每个成员需要 `category` 与 `prompt`，`model` 要求同时给出 `provider`。文件损坏或出现未知键会在启动时以点名该键的 `TEAM_INVALID_DEFINITION` 失败：

```jsonc
{
  "members": [
    { "category": "quick-task", "provider": "deepseek", "model": "deepseek-chat", "prompt": "Review the diff." }
  ],
  "boundaries": { "maxMembers": 8, "maxParallel": 4 }
}
```

3. Lead 用定义名称调用 `team_create`。它检查 `maxMembers`，把限制绑定到 `team/definition` 事件时间，并通过 `subagent` 工具播种成员。
4. 成员是普通的可继续子智能体。用 `subagent` 或 `subagent_fork` 启动，用返回的名称寻址，照常使用 `list_agents`、`send_message`、`interrupt_agent` 与 `wait_agent`。团队没有新增消息工具。
5. 用 `team_task_create` 添加工作（标题、详情、依赖、建议写域），用 `team_task_update` 认领与完成，用 `team_task_list` 与 `team_task_get` 查看。每次更新都使用当前修订。Lead 调用 `team_broadcast` 一次送达所有活跃且可达的成员；后代调用会得到 `TEAM_LEAD_REQUIRED`。
6. 三处边界在循环中执行：`wallClockMs` 由 `agent/pre-step` 对所有绑定成员（含根）检查，任务变更与广播也会检查；`maxTurnsPerMember` 由同一钩子只对后代检查；`maxUnreadBytes` 由 `agent/inbox/admit` 在待处理收件箱列表拼接前按预期 UTF-8 字节数检查。其余限制分别作用于 `team_create`（`maxMembers`）、任务认领（`maxParallel`）与广播（`maxMessageBytes`）。越界会在团队状态改变前抛出 `TEAM_BOUNDARY_LIMIT_REACHED`。六个边界键都是可选的正整数，没有默认值。
7. 用 `team_status` 查看激活状态、绑定的定义、已解析的边界、关闭握手与任务计数；`team_list` 列出可用定义。
8. 所有任务进入终态后，Lead 调用 `team_shutdown_request`。每个成员调用 `team_approve_shutdown` 或 `team_reject_shutdown`。全部批准会关闭团队模式；任务与子智能体保留，不会终止任何成员。有人拒绝或始终不答复时团队模式保持开启。没有 `team_delete`。
9. 团队成员共享同一份检出。团队不创建按成员隔离的 worktree、不提供远程成员，也不自动合并。

完整生命周期与边界契约见[团队服务](../../../packages/team/agent-team/README.zh.md)与[团队工具](../../../packages/team/tool-agent-team/README.zh.md)。
