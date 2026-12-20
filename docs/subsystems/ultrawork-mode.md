# Ultrawork Mode

English | [中文](ultrawork-mode.zh.md)

Ultrawork mode is an opt-in, per-agent work mode owned by [dsh-ultrawork-mode](../../packages/ultrawork/ultrawork-mode) (`ctx.ultraworkMode`, `UltraworkModeController`). While it is active, each model request carries one bundled directive; the mode grants no new authority, and commits still require the person's approval. `/ultrawork` is the human entry point and `ultrawork_done` is the agent's completion action.

Source: [`packages/ultrawork/ultrawork-mode/src/index.ts`](../../packages/ultrawork/ultrawork-mode/src/index.ts)

## Logged state and recovery

`ultrawork/mode` (`{ active: boolean }`) is a log-only, whole-value-replace [session event](session.md): durable and replayable, never in the model transcript. The `ultrawork` projection folds committed mode and the `/ultrawork` command lifecycle into `{ active, pending }`, where `pending` is a requested switch waiting for the next accepted in-step. Resume, fork and compaction restore the mode from the log. The complete event declaration is in the [persistence log event catalog](../persistence-catalog.md).

A switch commits immediately when no turn is open; during an open turn it stays pending until the next accepted in-turn `agent/pre-step`, the only append point while an agent runs. A committed user switch appends one short logged notice through an `ultrawork-mode` user message.

## The directive and the command

The canonical directive body lives in the package's `src/directive.ts` and is rendered as the `ultrawork:directive` [system-prompt section](system-prompt.md) only while the mode is active. An optional deployment `section` is appended after that body; no config leaves the body unchanged, and an invalid `section` fails at plugin load (see the [configuration catalog](../config-catalog.md#deepseek-aidsh-ultrawork-mode)). `ultrawork:status` tells the model when the directive is in force or withdrawn. While plan mode is selected or active, both `ultrawork:directive` and `ultrawork:status` are withheld so the two modes never give conflicting guidance in one request; they return when plan mode clears. Automatic continuation keeps its existing plan-mode pause. When [`ctx.commands`](commands.md) is composed, the plugin registers `/ultrawork [off|message]`: bare `/ultrawork` selects the mode or reports status, the exact argument `off` selects inactive and cancels a pending entry, and any other non-empty message selects the mode and submits the text through `agent.steer()` as the next step's ordinary logged user message. Command output stays outside model history.

## The completion action

The `ultrawork_done` model-facing action is registered once for every scope and disclosed from the first mode entry onward, then kept for the rest of the Session; a per-Agent deny restriction that is lifted at first entry keeps it out of earlier requests without churning the declared tool set on later transitions. A resumed, forked or compacted Session that already entered the mode discloses it immediately. Calling it while the mode is active selects inactive under the same step-boundary rule as `/ultrawork off` and logs `ultrawork/mode { active: false }`; the tool result carries the notice, so no user-switch message is appended. A call while the mode is inactive fails with `UltraworkModeError` `ULTRAWORK_NOT_ACTIVE` and changes no state. [`exit_plan_mode`](plan.md) and [`persistent_done`](persistent-mode.md) use the same progressive disclosure; unlike the persistent completion declaration, ultrawork completion turns the mode off.

## The service

`ctx.ultraworkMode` owns the logged mode, applies and narrates selected state at step start, and owns the two prompt sections, the `/ultrawork` command and the `ultrawork_done` action. Agent prompt assembly fails with `UltraworkModeError` `ULTRAWORK_STATE_UNAVAILABLE` while the projection reader is unavailable; callers must await plugin activation before running an agent.

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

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

Types: [Agent](core.md) · [UltraworkStatus](../../packages/ultrawork/ultrawork-mode/README.md)

Source: [`packages/ultrawork/ultrawork-mode/src/index.ts`](../../packages/ultrawork/ultrawork-mode/src/index.ts)
<!-- END GENERATED cordis-surface -->
