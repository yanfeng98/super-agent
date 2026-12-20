# 深度工作模式

[English](ultrawork-mode.md) | 中文

深度工作模式是由 [dsh-ultrawork-mode](../../packages/ultrawork/ultrawork-mode) 提供的按 agent 可选工作模式（`ctx.ultraworkMode`、`UltraworkModeController`）。模式激活时，每个模型请求都携带一段捆绑指令；该模式不授予新权限，提交仍需本人批准。`/ultrawork` 是人工入口，`ultrawork_done` 是 agent 的完成操作。

源码：[`packages/ultrawork/ultrawork-mode/src/index.ts`](../../packages/ultrawork/ultrawork-mode/src/index.ts)

## 已记录状态与恢复

`ultrawork/mode`（`{ active: boolean }`）是仅日志的全值替换[会话事件](session.zh.md)：持久、可重放，不进入模型对话。在 `[ultrawork]` 投影中，已记录模式与 `/ultrawork` 命令生命周期被折叠为 `{ active, pending }`，其中 `pending` 表示等待下一个被接受步骤的切换。恢复、分叉与压缩都从日志还原模式。完整事件声明见[持久化日志事件目录](../persistence-catalog.zh.md)。

没有开启回合时切换立即写入日志；回合进行中时保持待生效，直到下一个被接受的回合内 `agent/pre-step` —— agent 运行时唯一的追加点。用户选择的提交会通过 `ultrawork-mode` 用户消息追加一条简短提示。

## 指令与命令

规范指令正文位于包的 `src/directive.ts`，仅在模式激活时渲染为 `ultrawork:directive` [系统提示段落](system-prompt.zh.md)。可选的部署 `section` 会追加在该正文之后；无配置时正文保持不变，无效的 `section` 会在插件加载时失败（见[配置目录](../config-catalog.zh.md#deepseek-aidsh-ultrawork-mode)）。`ultrawork:status` 告诉模型指令何时生效或撤销。计划模式被选择或激活时，`ultrawork:directive` 与 `ultrawork:status` 都不渲染，避免同一请求中两种模式给出冲突指导；退出计划模式后恢复显示。自动续跑继续沿用既有的计划模式暂停。当 [`ctx.commands`](commands.zh.md) 被组合时，插件注册 `/ultrawork [off|message]`：不带参数选择激活或报告状态，精确参数 `off` 选择关闭并取消待生效进入，其他非空消息选择激活并通过 `agent.steer()` 将文本作为下一步的普通日志用户消息提交。命令输出不进入模型历史。

## 完成操作

面向模型的 `ultrawork_done` 操作在每个作用域注册一次，从首次进入模式起披露，并在会话余下时间保留；首次进入时解除的按 Agent 拒绝限制让它在更早的请求中不出现，而之后的切换不会造成工具声明变动。已经进入模式的恢复、分叉或压缩会话会立即披露该操作。模式激活时调用会按与 `/ultrawork off` 相同的步骤边界规则选择关闭，并记录 `ultrawork/mode { active: false }`；工具结果自带叙述，因此不追加用户切换消息。模式未激活时调用以 `UltraworkModeError` `ULTRAWORK_NOT_ACTIVE` 失败且不改变状态。[`exit_plan_mode`](plan.zh.md) 与 [`persistent_done`](persistent-mode.zh.md) 使用相同的渐进式披露；与持久续跑的完成声明不同，ultrawork 完成会关闭模式。

## 服务

`ctx.ultraworkMode` 拥有已记录模式，在步骤开始时应用并叙述所选状态，并拥有两个提示段落、`/ultrawork` 命令与 `ultrawork_done` 操作。读取器不可用时，提示组装以 `UltraworkModeError` `ULTRAWORK_STATE_UNAVAILABLE` 失败；调用方必须在运行 agent 前等待插件激活。

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.zh.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxultraworkmode--ultraworkmodecontroller"></a>

### `ctx.ultraworkMode` — `UltraworkModeController`

`ctx.ultraworkMode`: owns logged ultrawork state, applies and narrates the selected state at step start, and owns the `ultrawork:directive` section and the `/ultrawork` command. Agent prompt assembly fails while the projection reader is not ready; callers must await plugin activation before running an agent. It also owns the `ultrawork_done` completion action.

```ts cordis-catalog
/**
 * Read the logged ultrawork state and any selected state awaiting the next
 * accepted in-turn pre-step.
 *
 * @param agent The agent to read.
 * @returns Current visible state plus a pending flag when a switch awaits.
 */
get(agent: Agent): { active: boolean; pending?: boolean }

/**
 * Read the status the bare `/ultrawork` command reports.
 *
 * @param agent The agent to read.
 * @returns The visible mode and whether a switch is pending.
 */
status(agent: Agent): UltraworkStatus

/**
 * Select whether ultrawork mode should be active. Between turns the method
 * appends the change immediately because no in-turn pre-step will run until
 * another prompt starts a turn. During an open turn the selection remains
 * pending until the next accepted in-turn pre-step. Repeated selection of
 * the current or already-pending state is a no-op.
 *
 * @param agent The agent to switch.
 * @param active Whether ultrawork mode should be active.
 * @returns what happened: `committed`, `queued`, `cancelled`, or `noop`.
 */
set(agent: Agent, active: boolean): 'committed' | 'queued' | 'cancelled' | 'noop'
```

Types: [Agent](core.zh.md) · [UltraworkStatus](../../packages/ultrawork/ultrawork-mode/README.zh.md)

Source: [`packages/ultrawork/ultrawork-mode/src/index.ts`](../../packages/ultrawork/ultrawork-mode/src/index.ts)
<!-- END GENERATED cordis-surface -->
