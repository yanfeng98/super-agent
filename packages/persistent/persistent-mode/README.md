---
description: "Persistent continuation mode for Web sessions: the logged opt-in mode, its bounded run, the deployment policy and budget context, the /persistent command, and the bounded wait and completion actions."
kind: "package-reference"
---

# @deepseek-ai/dsh-persistent-mode

English | [中文](README.zh.md)

## Summary

Persistent continuation mode keeps a Web session working on authorized follow-ups after an answer. `/persistent` enables it with an optional next message, `/persistent off` disables it, and the command reports status when already on. While active, each model request carries a deployment policy, a status line and the run budget, and the model paces itself with `persistent_wait` and declares completion with `persistent_done`. The logged mode survives resume and fork; each run is process-local and bounded by a renewable budget and an optional continuation cap, and grants no new permissions. A continuation driver is composed separately.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mount the package in a Web host composition and provide the deployment policy text; `/persistent` then works in every composed session, and the mode's policy, status and budget contexts accompany model requests. Choose it when an agent's authorized work often continues after its answer — a background job, CI run, deployment, pull request or external service still needs checking, or a reported result still needs verification.

### When to choose it

Choose persistent mode when the agent should continue directly supporting the work it just finished without the person sending repeated check messages, and a long-running run with a renewable deadline matches the work. Do not use it as a permission or scheduling mechanism: it changes no sandbox, approval, tool-access or workspace rule, and it starts no work by itself when a session opens.

### Minimal configuration

The policy text is the only required configuration; defaults are a twenty-four-hour budget renewed every twelve hours, no continuation cap and a twelve-hour single wait.

```yaml
- id: persistent-mode
  name: '@deepseek-ai/dsh-persistent-mode'
  config:
    section: |
      You are continuing work in persistent mode. Work only on follow-ups
      that directly support the work you just completed ...
```

| Field | Default | Meaning |
|---|---|---|
| `section` | required | Policy rendered as the `persistent:policy` section while the mode is active |
| `budgetSeconds` | `86400` | Wall-clock budget of one run, a positive safe integer |
| `refreshIntervalSeconds` | `43200` | Deadline renewal interval; non-negative safe integer; zero or at least `budgetSeconds` keeps the deadline fixed |
| `maxContinuations` | none | Automatic continuations allowed in one run, a positive safe integer; omit for no cap |
| `maxWaitSeconds` | `43200` | Largest accepted `persistent_wait` interval, a positive safe integer |

The generated [configuration catalog](../../../docs/config-catalog.md#deepseek-aidsh-persistent-mode) is the exhaustive source for every accepted field and its JSDoc.

<a id="the-command"></a>
### The command

`/persistent` enables the mode; when it is already on, the command reports the mode, whether a run is live, its remaining minutes, the used continuations with any configured cap, and why automatic continuation is paused or ended. `/persistent off` disables the mode and ends and disarms the run without touching a running turn; Stop remains the way to cancel that turn. `/persistent <message>` enables the mode and submits the message, with admitted attachments in selection order, as the next request. Command output stays outside model history.

### The run

A run starts when a human message is admitted under the active mode, or when the mode is committed during an open human turn. A later human message resets the run's anchor, deadline, renewal anchor and continuation count. The deadline renews to now plus the budget on the first check at least `refreshIntervalSeconds` after the start or last renewal when that interval is shorter than the budget; zero or a longer interval keeps it fixed. The run ends at a fixed deadline, at a configured continuation cap, when the mode is turned off, when a turn ends cancelled or at the output-token limit or on an error, when the session is disposed, or when `persistent_done` runs. Ending the run leaves the mode on; the next human request starts a fresh run for the full budget and cap. Resume and fork restore the mode but disarm automatic continuation until the next human request; compaction keeps a live armed run.

### The actions

`persistent_wait` waits a bounded, cancellable interval; it accepts only positive whole seconds up to `maxWaitSeconds`, rejects larger or non-positive values with a typed argument error, ends early when new human input arrives, is aborted by turn cancellation, is clamped to the remaining run budget, and returns the current UTC time, whether new input interrupted the wait, the remaining budget in whole minutes, and whether the mode and run are still active. `persistent_done` ends the run without disabling the mode. Outside an active run both fail with typed codes: `PERSISTENT_NOT_ACTIVE` when the mode is off, `PERSISTENT_RUN_INACTIVE` when it is on but no run is live.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

### Design philosophy

Persistent mode is a product package: the logged mode, the process-local run, the policy and status sections, the budget context, the command and the two actions live together because they share one lifecycle. The durable stance is one log-only whole-value-replace event, `persistent/mode`, and one projection unit that folds it with the command lifecycle. Everything time-bounded — the run, deadline, continuation count and armed flag — is process-local; only the logged mode and the projection's pending selection outlive the process, and the selection is re-adopted when the session reopens. Opening a session therefore never starts work by itself.

### Durable state and step-boundary appends

The package appends `persistent/mode` immediately when no turn is open. During an open turn the switch stays pending until the next accepted in-turn `agent/pre-step`, the only append point while an agent runs; a failed append leaves the switch retryable and cannot block the turn. A selection logged by a command whose step boundary never ran is re-adopted when the session next opens, so it still commits at the next accepted in-step. A committed user switch appends one short logged notice. `/persistent off` also ends and disarms the run at once, even while its log entry still waits for the step boundary, so no continuation can race the person's stop request. The `persistent` projection folds committed mode, the selection and its paired settlement at state version 1; `pending` is true only while a selection targets a state other than the logged one.

### The run and its context

A human message admitted in a pre-step starts or resets the run, anchored at that admission; a mode committed during an open human turn anchors at the commit. Retries of the same admission reuse the anchor, so a request-recovery retry cannot extend the budget. The status section resolves the pause reason from the composed plan-mode and goal services — plan mode active, an armed goal with remaining rounds, an ended run, or a pending switch — and otherwise reports the run as armed. The budget context is a dynamic user-role context registered at `persistent:budget`; its text depends only on the run's start, deadline, total budget and renewal interval, so repeated steps render identical text and only a new run or a renewal changes it. After compaction the sections and context are re-admitted with the next request.

### The actions and their disclosure

Both actions are registered once in `ctx.tools`, so native and PTC roots see them and the boot-time tool catalog is complete. Each Agent carries a scoped `deny` restriction on the two names until its selected mode is active or its Session has entered the mode; the service lifts it on the first activation and reinstates it if a first entry is cancelled, so later transitions keep the request tool catalog stable. A call outside a run fails with a `PersistentModeError` carrying the unavailable code, and an invalid wait interval fails with `ToolArgsError` before any run read. The wait uses a timer aborted by the turn's signal or by new human input for this Agent and re-reads the run after it settles, so an interrupted wait and a deadline crossing both report current state rather than a stale remaining time.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: the service, `persistent/mode`, the pre-step append, the command and the two actions |
| [`src/config.ts`](src/config.ts) | Deployment config, defaults and load-time validation |
| [`src/projection.ts`](src/projection.ts) | The `persistent` projection unit |
| [`src/pause.ts`](src/pause.ts) | The pure pause decision over the run, plan mode and an armed goal |
| [`src/prompt.ts`](src/prompt.ts) | Policy wrapper, status line, budget context and command report |
| [`src/names.ts`](src/names.ts) | The two action names |
| [`src/types.ts`](src/types.ts) | Projection declaration, run and status vocabulary |
| [`src/error.ts`](src/error.ts) | `PersistentModeError` and its closed code union |
| [`src/client.ts`](src/client.ts) | Client-namespace re-export of the types outlet |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Persistent mode subsystem](../../../docs/subsystems/persistent-mode.md) — the mode, run, command and action semantics.
- [Persistent-mode tool catalog entries](../../../docs/tool-catalog.md#deepseek-aidsh-persistent-mode) — the exact schemas the model receives.
- [Commands subsystem](../../../docs/subsystems/commands.md) — the registry `/persistent` registers into.
- [Session projection subsystem](../../../docs/subsystems/session-projection.md) — how the `persistent` unit folds the log.

-----

<a id="model-experience"></a>
## Model Experience

### Policy and status system prompt

#### What the model sees

On the first mode entry the service introduces `persistent:policy`: a conditional introduction followed by the configured deployment section. The policy names `persistent_wait` and `persistent_done`, forbids duplicate user-visible messages, keeps unanswered questions pending, requires scope, evidence and a stopping condition per follow-up, prefers closing open loops and verifying effects, spaces bounded waits, and states that the mode grants no new permissions. It remains registered after the mode is turned off. A separate `persistent:status` states whether the mode is active or paused and names the pause reason; a completed run, plan mode, an armed goal and a pending switch each read as their own clause.

##### Configuration example

```markdown
You are continuing work in persistent mode. Work only on follow-ups that
directly support the work you just completed ...
```

#### Token effect

Before the first entry the mode contributes no text. Afterwards the policy stays in history; each run transition adds only a short status update. Compaction re-admits the retained policy and current status once.

#### KV Cache effect

Mode transitions change only the status section, which appends after the retained policy; the policy itself is stable. Provider cache reuse depends on the adapter's representation.

### Run budget runtime context

#### What the model sees

While a run is live, `persistent:budget` is admitted as a dynamic user-role context: the run's start and current deadline as UTC instants, its total budget in seconds and its renewal interval when the deadline renews. It carries no per-second countdown or changing counter, so repeated steps render identical text until a renewal changes only the deadline. The time context owns the current clock. A run end admits a cleared snapshot that supersedes the earlier budget.

#### Token effect

One short paragraph per run, re-admitted only when the run changes; the existing time context supplies the current time at no extra package cost.

#### KV Cache effect

The text is stable for the run's lifetime and appends after prior context, so repeated steps keep a reusable prefix. The next run's new anchor facts replace the context once.

### Human command

#### What the model sees

`/persistent`, `/persistent off` and `/persistent <message>` and their results stay outside model history. A non-empty suffix other than the exact `off` argument becomes one user message through `agent.steer()`: admitted image and file blocks in selection order, then the trimmed text. Bare `/persistent` with admitted attachments steers one user message containing only those blocks. Every committed user-selected mode switch adds one short logged notice through a `persistent-mode` notice source; no-op and cancelled switches add none.

#### Token effect

The optional message costs the same history tokens as submitting that content separately. Each committed switch adds a short retained notice; attachments have their normal image and file-handle cost.

#### KV Cache effect

User content and switch notices append after the existing conversation prefix. The status update replaces only the status section.

### The persistent_wait action

#### What the model sees

The [`persistent_wait` schema](../../../docs/tool-catalog.md#deepseek-aidsh-persistent-mode) takes one integer `seconds` and is disclosed from the first mode activation for the rest of the Session. A call outside a live run fails with `PERSISTENT_NOT_ACTIVE` or `PERSISTENT_RUN_INACTIVE`; a non-positive, fractional or oversized interval fails with `ToolArgsError` before the run is read. A successful call returns the current UTC time, whether new input interrupted the wait, the remaining budget in whole minutes, and whether the mode and run are still active. Human input already queued for this Agent or arriving during the wait ends it early without cancelling the turn; non-human input leaves the wait running.

#### Token effect

The schema is paid from the first activation onward, directly under a native root or as an SDK binding under a PTC root. Each result adds one short paragraph to the conversation.

#### KV Cache effect

The tool declaration is stable across mode transitions, so activating or leaving the mode does not resend the tool list. Wait results and the returned clock append normally.

### The persistent_done action

#### What the model sees

The [`persistent_done` schema](../../../docs/tool-catalog.md#deepseek-aidsh-persistent-mode) takes no arguments and shares the wait action's disclosure and unavailable codes. A successful call ends the run, reports that persistent mode stays on, and states that no further automatic continuation starts until the next human request.

#### Token effect

One schema, disclosed with `persistent_wait`, and one short result paragraph per completion.

#### KV Cache effect

The declaration is stable; the result appends after the conversation prefix.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Automatic continuation is separate** — this package records the mode and run and exposes the run snapshot, but it schedules no turn. A same-session continuation driver composed alongside it owns the delay, eligibility and message.
- **The run is process-local** — the mode survives resume and fork through the log, but the run, deadline, renewal anchor, continuation count and armed flag are lost if the process exits; a logged pending selection is re-adopted when the session reopens. A resumed or forked session starts disarmed until the next human request; compaction keeps a live armed run.
- **Unbounded by default** — the default renewal reports a rolling deadline and no continuation cap, matching persistent mode's long-run guidance; set `refreshIntervalSeconds: 0` or `maxContinuations` to restore a hard time or turn bound.
- **Pause reasons depend on neighbours** — plan-mode and goal pauses are read through the composed services; a composition without them reports only run-ended and pending-switch pauses.
- **The actions stay disclosed** — after the first activation both actions remain in the Session's tool declarations for request-cache stability, and calls after the run ends fail with a typed unavailable code rather than disappearing.
- **Web composition only** — the host service is mounted by the Web application bundle; headless, SDK, ACP and IM compositions do not mount it in this version.
- **No countdown** — the budget context and the status report carry anchor facts and sampled remaining minutes, never a live countdown.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
