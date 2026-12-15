# Persistent Mode

English | [中文](persistent-mode.zh.md)

Persistent continuation mode is an opt-in, session-scoped Web capability owned by [dsh-persistent-mode](../../packages/persistent/persistent-mode) (`ctx.persistentMode`, `PersistentModeController`). While the mode is active, each model request carries a deployment-owned policy, a status line and a bounded run's budget context, and the model may pace itself with `persistent_wait` or declare completion with `persistent_done`. `/persistent` is the human entry point. The mode grants no new authority: [sandbox mode](sandbox.md), approval policy, tool access and workspace scope are unchanged.

This package owns the mode, the process-local run, the command and the two model-facing actions. [`dsh-persistent-round-driver`](../../packages/persistent/persistent-round-driver) reads the run state this package publishes and schedules the automatic follow-up turns; it is composed beside this package and owns no mode state itself.

Source: [`packages/persistent/persistent-mode/src/index.ts`](../../packages/persistent/persistent-mode/src/index.ts)

## Logged state and recovery

`persistent/mode` (`{ active: boolean }`) is a log-only, whole-value-replace [session event](session.md): durable and replayable, never in the model transcript. The `persistent` projection folds committed mode and the `/persistent` command lifecycle into `{ active, pending }` at state version 1, where `pending` is a requested switch waiting for the next accepted in-step. Resume and fork restore the mode from the log; a selection still waiting for its step boundary is re-adopted when the session next opens, so a restart, resume, fork or compaction does not leave it pending. The run, its deadline, its renewal anchor, its continuation count and its armed flag are process-local and never durable: a resumed or forked session therefore starts disarmed until the next human request. Compaction of an active session keeps the mode and its live run, because the session continues in the same process. The complete event declaration is in the [persistence log event catalog](../persistence-catalog.md).

A mode switch commits immediately when no turn is open; during an open turn it stays pending until the next accepted in-turn `agent/pre-step`, the only append point while an agent runs. A switch whose step boundary never ran — after a restart, resume, fork or compaction — is re-adopted from the projection when the session next opens, so it commits at the next accepted in-step instead of leaving the client pending indefinitely. A committed user switch appends one short logged notice through a `persistent-mode` user message. The service publishes `persistent/state-changed` after each commit and run change so a continuation driver can withdraw its own work.

## The run

A run starts when a human message is admitted under an active mode, or when the mode is committed during an open human turn; its anchor defaults to that admission or commit time. A later human message resets the run's anchor, deadline, renewal anchor and continuation count. The run carries a wall-clock budget (twenty-four hours by default), an absolute deadline, an optional deadline renewal interval (twelve hours by default) and an optional continuation cap (none by default); a continuation is counted when its logged `persistent` user message is admitted. A renewal interval shorter than the budget rolls the deadline forward to now plus the budget on the first check at least that many seconds after the run started or last renewed, so a long-running task can continue past its original deadline; an interval of zero or one at least as long as the budget keeps the deadline fixed. The run ends at a fixed deadline, at a configured cap, when the mode is turned off, when a turn ends cancelled, at the output-token limit or on an error, when the session is disposed, or when `persistent_done` runs. Ending the run leaves the mode as the person left it, and the next human request starts a fresh run with the full budget and cap.

## Configuration

- `section` (required) — the deployment-owned policy text rendered as the `persistent:policy` prompt section while the mode is active.
- `budgetSeconds` — wall-clock budget of one run; a positive safe integer, default 86400.
- `refreshIntervalSeconds` — deadline renewal interval in seconds; a non-negative safe integer, default 43200; zero or a value at least `budgetSeconds` keeps the deadline fixed.
- `maxContinuations` — automatic continuations allowed in one run; a positive safe integer; omit for no cap.
- `maxWaitSeconds` — largest accepted `persistent_wait` interval; a positive safe integer, default 43200.

A missing, blank or non-string section, a non-positive or non-integer limit, and any unknown key fail at plugin load rather than being ignored. The generated [configuration catalog](../config-catalog.md#deepseek-aidsh-persistent-mode) is the exhaustive field reference.

## Model-visible context

While the mode has been entered, the `persistent:policy` section renders the deployment section behind a conditional introduction; after the mode is turned off the section keeps that introduction (the instructions apply only while the mode is active) and the `persistent:status` section reports that the instructions no longer apply. The status section states whether the mode is active or paused and names the pause reason: plan mode is active, an armed goal owns the next continuation, the current run has ended, or a mode switch is pending. The `persistent:budget` runtime context appears only during a live run and carries the run start, the current deadline, the total budget and whether the deadline renews; it deliberately omits any per-second countdown or changing counter, so repeated steps render identical text until a renewal changes only the deadline. The existing time context supplies the current clock. After compaction the policy, status and budget context are re-admitted with the next request.

## The command

When [`ctx.commands`](commands.md) is composed, the plugin registers `/persistent [off|message]`. Bare `/persistent` enables the mode, or reports its status when the mode is already active: whether a run is live, the remaining minutes, the used continuations with any configured cap, and any pause reason. `/persistent off` disables the mode, ends and disarms the run, and cancels a pending entry; it leaves a running turn alone, with Stop remaining the way to cancel it. `/persistent <message>` enables the mode and submits the message, with admitted attachments in selection order, through `agent.steer()` as the next request. Command output stays outside model history.

## The actions

`persistent_wait` accepts a positive whole number of seconds no greater than `maxWaitSeconds`, rejects larger, fractional or non-positive values with a typed argument error, waits on a timer ending early when new human input arrives for that Agent or turn cancellation aborts it, clamps the wait to the remaining run budget, and returns the current UTC time, whether new input interrupted the wait, the remaining budget in whole minutes, and whether the mode and run are still active. `persistent_done` ends the run without disabling the mode and reports that no further automatic continuation starts until the next human request. Outside an active run, `persistent_wait` and `persistent_done` fail with the typed codes `PERSISTENT_NOT_ACTIVE` (mode off) or `PERSISTENT_RUN_INACTIVE` (mode on, no live run). Both actions are disclosed from the first mode activation for the rest of the session, keeping the tool catalog stable, and are available under native and PTC roots.

## Automatic continuation

`dsh-persistent-round-driver` submits one attributed continuation after a normal turn ends. It requires an idle agent, an active mode, a live armed run inside its budget and any configured continuation cap, no pause reason from this service (plan mode, an armed goal, an ended run or a pending switch), and no queued human prompt. It waits `recheckDelayMs` (2000 by default), re-checks every condition, waits for the agent's subagent tree to settle, then queues a prompt with a `persistent` source and a positive round number. The prompt names the round, the remaining minutes, the deadline and the persistent-mode policy, and instructs the model to continue the completed work, pace waits with `persistent_wait`, and finish with `persistent_done`.

Only an admitted `persistent` message consumes a continuation, so a withdrawn or rejected reservation does not count. The driver withdraws a queued continuation when a person's prompt joins the batch, and rejects a claimed one whose run, mode, plan-mode or goal authority changed before admission, restoring the messages it displaced. Scheduling stops at a fixed deadline, at a configured cap, after `persistent_done`, after `/persistent off`, after a cancelled, max-token or errored turn, on agent disposal and on driver unload; the mode stays as the person left it. Resume, fork and restart restore the mode with no run, so no continuation starts until the next human request; compaction keeps a live armed run. Its only configuration is `recheckDelayMs`; the composed Web application mounts it beside this service.

## The service

`ctx.persistentMode` owns logged mode state, the process-local run, the policy/status sections, the budget context, the `/persistent` command and the two actions. `get(agent)` returns `{ active, pending? }`; `set(agent, active)` returns `committed`, `queued`, `cancelled` or `noop`; `runOf(agent)` returns the current run snapshot (including a finished run's final counters); `status(agent)` returns the mode, run and pause reason the command reports. Method signatures are in the generated [service catalog](#ctxpersistentmode--persistentmodecontroller).

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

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

Types: [Agent](core.md)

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

Types: [Agent](core.md)

Source: [`packages/persistent/persistent-mode/src/index.ts`](../../packages/persistent/persistent-mode/src/index.ts)
<!-- END GENERATED cordis-surface -->
