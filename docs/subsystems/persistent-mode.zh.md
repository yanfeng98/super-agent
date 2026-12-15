# 持续模式

[English](persistent-mode.md) | 中文

持续续行模式是由 [dsh-persistent-mode](../../packages/persistent/persistent-mode)（`ctx.persistentMode`，`PersistentModeController`）拥有的、可选的、按会话生效的 Web 能力。模式激活期间，每个模型请求都携带部署持有的策略、一行状态和一次有界运行的预算上下文，模型可以用 `persistent_wait` 自行控制等待节奏，或用 `persistent_done` 声明完成。`/persistent` 是人类入口。该模式不授予任何新权限：[沙箱模式](sandbox.zh.md)、审批策略、工具访问与工作区范围都保持不变。

该包拥有模式、进程内运行、命令和两个面向模型的动作。[`dsh-persistent-round-driver`](../../packages/persistent/persistent-round-driver) 读取本包发布的运行状态并调度自动后续轮次；它与本包一同组合，自身不拥有任何模式状态。

源码：[`packages/persistent/persistent-mode/src/index.ts`](../../packages/persistent/persistent-mode/src/index.ts)

## 已记录状态与恢复

`persistent/mode`（`{ active: boolean }`）是仅记日志、整值替换的[会话事件](session.zh.md)：持久且可回放，绝不进入模型 transcript（文本记录）。`persistent` 单元折叠已提交模式与 `/persistent` 命令生命周期，得到状态版本 1 的 `{ active, pending }`；`pending` 表示请求的切换正在等待下一个被接受的步骤内处理。恢复与 fork 会从日志恢复模式；日志中等待步骤边界的选择会在会话重新打开时被重新接管，因此重启、恢复、fork 或压缩不会让它悬置。运行、截止时间、续期锚点、续行计数和待命标志都只在进程内存在，绝不持久化：因此恢复或 fork 后的会话在下一个人类请求之前都处于未待命状态。活跃会话的压缩会保留模式及其存活运行，因为会话仍在同一进程中继续。完整事件声明见[持久化日志事件目录](../persistence-catalog.zh.md)。

没有打开的轮次时，模式切换立即提交；轮次打开期间则保持待生效，直到下一个被接受的轮内 `agent/pre-step`，这是 agent 运行时唯一的追加点。步骤边界从未执行的切换——在重启、恢复、fork 或压缩之后——会在会话下次打开时从投影重新接管，从而在下一个被接受的步骤内提交，而不是让客户端永远停在待生效状态。已提交的用户切换通过一条 `persistent-mode` 用户消息追加一条简短通知。每次提交和运行变化后，服务发布 `persistent/state-changed`，使续行驱动可以撤回自己的工作。

## 运行

模式激活时有人类消息被准入，或模式在打开的人类轮次中被提交时，运行开始；锚点默认为该准入或提交时刻。之后的人类消息会重置运行的锚点、截止时间、续期锚点与续行计数。运行带有实际时间预算（默认二十四小时）、绝对截止时间、可选截止时间续期间隔（默认十二小时）与可选续行上限（默认无上限）；当带有 `persistent` 来源的记录用户消息被准入时，计入一次续行。短于预算的续期间隔会在首个距运行开始或上次续期至少达到该秒数的检查里，将截止时间顺延为当前时间加预算，因此长任务可以越过原截止时间继续运行；间隔为零或不短于预算时保持截止时间固定。运行在固定截止时间、配置的上限、模式关闭、轮次因取消结束、输出 token 达到上限或出错、会话被销毁，以及 `persistent_done` 执行时结束。结束运行不会改变用户留下的模式，下一个人类请求会以完整预算与上限开始一次新运行。

## 配置

- `section`（必填）——部署持有的策略文本，在模式激活期间渲染为 `persistent:policy` 提示词段落。
- `budgetSeconds`——一次运行的实际时间预算；正安全整数，默认 86400。
- `refreshIntervalSeconds`——截止时间续期间隔秒数；非负安全整数，默认 43200；零或不短于 `budgetSeconds` 时保持截止时间固定。
- `maxContinuations`——一次运行允许的自动续行次数；正安全整数；省略则不设上限。
- `maxWaitSeconds`——`persistent_wait` 接受的最大秒数；正安全整数，默认 43200。

`section` 缺失、为空白或不是字符串，限制为零、负数或非整数，以及任何未知键，都会在插件加载时失败，而不是被忽略。生成的[配置目录](../config-catalog.zh.md#deepseek-aidsh-persistent-mode)是字段的完整参考。

## 模型可见上下文

只要模式曾进入，`persistent:policy` 段落就在一段条件性引言之后渲染部署文本；模式关闭后该段落保留这段引言（指令仅在模式激活时适用），`persistent:status` 段落报告这些指令不再适用。状态段落说明模式处于激活还是暂停，并给出暂停原因：计划模式激活、已待命的目标拥有下一次续行、当前运行已结束，或有模式切换待生效。`persistent:budget` 运行时上下文只在运行存活期间出现，携带运行开始时间、当前截止时间、总预算以及截止时间是否续期；它刻意不包含任何按秒倒计时或变化中的计数器，因此重复步骤渲染出相同文本，直到续期只改变截止时间。当前时钟由既有的时间上下文提供。压缩之后，策略、状态与预算上下文会随下一个请求重新准入。

## 命令

组合了 [`ctx.commands`](commands.zh.md) 时，插件注册 `/persistent [off|message]`。裸 `/persistent` 启用模式；模式已经激活时则报告状态：运行是否存活、剩余分钟、已用续行数与任何配置的上限，以及任何暂停原因。`/persistent off` 关闭模式、结束并解除运行的待命状态，并取消待生效的进入；它不干预正在运行的轮次，取消该轮次仍由 Stop 负责。`/persistent <message>` 启用模式，并把该消息（含按选择顺序准入的附件）通过 `agent.steer()` 作为下一个请求提交。命令输出不进入模型历史。

## 动作

`persistent_wait` 接受不超过 `maxWaitSeconds` 的正整数秒；对更大、小数或非正数值以类型化参数错误拒绝；它等待一个定时器，该 Agent 的新人类输入到达或轮次取消时会提前结束等待；等待会被裁剪到运行剩余预算，并返回当前 UTC 时间、新输入是否中断了等待、按整分钟计的剩余预算，以及模式与运行是否仍然激活。`persistent_done` 结束运行但不关闭模式，并报告在下一个人类请求之前不会再自动续行。没有存活的运行时，`persistent_wait` 与 `persistent_done` 以类型化代码失败：`PERSISTENT_NOT_ACTIVE`（模式关闭）或 `PERSISTENT_RUN_INACTIVE`（模式开启但无存活运行）。两个动作从模式首次激活起就对本次会话余下部分披露，从而保持工具目录稳定，并在原生与 PTC 根下都可用。

## 自动续行

`dsh-persistent-round-driver` 在正常轮次结束后提交一次带来源的续行。它要求 agent 空闲、模式激活、运行存活且待命并处于预算与任何配置的续行上限之内、本服务没有暂停原因（计划模式、待命目标、运行已结束或切换待生效），且没有排队的人类提示。它等待 `recheckDelayMs`（默认 2000 毫秒），重新检查全部条件，等待 agent 的 subagent 树收敛，然后排入一条带 `persistent` 来源和正数轮次的提示。提示写明轮次、剩余分钟数、截止时间与持续模式策略，并指示模型继续已完成的工作、用 `persistent_wait` 控制等待节奏，并用 `persistent_done` 结束。

只有被准入的 `persistent` 消息才消耗一次续行，因此被撤回或被拒绝的预留不计入。当用户提示加入同一批次时，驱动撤回排队的续行；若已认领的续行在准入前其运行、模式、计划模式或目标归属发生变化，则拒绝该续行并还原它挤占的消息。调度在固定截止时间、配置的上限、执行 `persistent_done`、`/persistent off`、轮次因取消/最大 token/出错结束、agent 销毁以及驱动卸载时停止；模式保持用户留下的取值。恢复、fork 与重启只恢复模式而没有运行，因此在下一个人类请求之前不会开始续行；压缩会保留存活的待命运行。它唯一的配置是 `recheckDelayMs`；Web 应用把它组合在本服务旁边。

## 服务

`ctx.persistentMode` 拥有已记录的模式状态、进程内运行、策略与状态段落、预算上下文、`/persistent` 命令与两个动作。`get(agent)` 返回 `{ active, pending? }`；`set(agent, active)` 返回 `committed`、`queued`、`cancelled` 或 `noop`；`runOf(agent)` 返回当前运行快照（包括已结束运行的最终计数）；`status(agent)` 返回命令所报告的模式、运行与暂停原因。方法签名见生成的[服务目录](#ctxpersistentmode--persistentmodecontroller)。

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.zh.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxpersistentmode--persistentmodecontroller"></a>

### `ctx.persistentMode` — `PersistentModeController`

The projection's logged value plus the live pause reasons of neighbouring modes.

```ts cordis-catalog
/**
 * Read the logged persistent state and any selected state awaiting the next
 * accepted in-turn pre-step.
 *
 * @param agent The agent to read.
 * @returns Current logged state plus a pending selection, when present.
 */
get(agent: Agent): { active: boolean; pending?: boolean }

/**
 * Select whether persistent mode should be active. Between turns the method
 * appends the change immediately because no in-turn pre-step will run until
 * another prompt starts a turn. During an open turn the selection remains
 * pending until the next accepted in-turn pre-step. Selecting the current or
 * already-pending state is a no-op.
 *
 * Switching off withdrawals automatic continuation at once, even while the
 * logged commit still waits for the step boundary, so a run cannot race a
 * human's stop request.
 *
 * @param agent The agent to switch.
 * @param active Whether persistent mode should be active.
 * @returns what happened: `committed`, `queued`, `cancelled`, or `noop`.
 */
set(agent: Agent, active: boolean): 'committed' | 'queued' | 'cancelled' | 'noop'

/**
 * Read the current process-local run, including a run that has ended.
 *
 * @param agent The agent to read.
 * @returns the run snapshot, or undefined before the first run in this process.
 */
runOf(agent: Agent): PersistentRunView | undefined

/**
 * Read the mode, its run and the current pause reason.
 *
 * @param agent The agent to read.
 * @returns the status the `/persistent` command reports.
 */
status(agent: Agent): PersistentStatusView
```

Types: [Agent](core.zh.md)

Source: [`packages/persistent/persistent-mode/src/index.ts`](../../packages/persistent/persistent-mode/src/index.ts)

<a id="persistent-events"></a>

### `persistent/*` events

<a id="persistentstate-changed--emit"></a>

#### `persistent/state-changed` — emit

Process-local persistent mode or run state changed for one session, so a continuation driver can withdraw or re-evaluate its own work.

```ts cordis-catalog
/**
 * Process-local persistent mode or run state changed for one session, so a
 * continuation driver can withdraw or re-evaluate its own work.
 * @mode emit
 * @param payload - the agent, its logged mode, and its current run snapshot.
 */
'persistent/state-changed'(payload: { agent: Agent active: boolean run: PersistentRunView | undefined }): void
```

Types: [Agent](core.zh.md)

Source: [`packages/persistent/persistent-mode/src/index.ts`](../../packages/persistent/persistent-mode/src/index.ts)
<!-- END GENERATED cordis-surface -->
