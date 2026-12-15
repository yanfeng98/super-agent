---
description: "The same-session automatic continuation driver for persistent mode, for users and maintainers choosing, composing, or debugging automatic follow-up turns."
kind: "package-reference"
---

# @deepseek-ai/dsh-persistent-round-driver

English | [中文](README.zh.md)

## Summary

`dsh-persistent-round-driver` submits the automatic follow-up turn of an active persistent run. Once a normal turn ends and every condition holds — idle agent, active mode, armed live run inside budget and any configured continuation cap, inactive plan mode, no armed goal, no queued human prompt — it waits the configured delay, re-checks, waits for the agent's subagent tree, and queues one `persistent`-sourced prompt. That prompt reaches model history as its own user message and appears in Chat as a collapsed trigger notice. Nothing is scheduled while the mode is off, and opening a session never starts work.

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

Mount `dsh-persistent-round-driver` beside `dsh-persistent-mode` when `/persistent` should keep working after an answer. The mode service owns the mode, the run, the budget, any continuation cap, the pause reasons, the policy and the two actions; this package owns only the scheduling and the race fences between an automatic continuation and the person.

### Compose it

The only configuration is the re-check delay. Omit it to use two seconds.

```yaml
- id: persistent-mode
  name: '@deepseek-ai/dsh-persistent-mode'
  config:
    section: |
      You are continuing work in persistent mode ...

- id: persistent-round-driver
  name: '@deepseek-ai/dsh-persistent-round-driver'
  config:
    recheckDelayMs: 2000
```

| Field | Default | Meaning |
|---|---|---|
| `recheckDelayMs` | `2000` | Delay between becoming eligible and submitting the continuation, in milliseconds; a positive safe integer |

A non-positive or non-integer delay and any unknown key fail at plugin load rather than being ignored. The generated [configuration catalog](../../../docs/config-catalog.md#deepseek-aidsh-persistent-round-driver) is the exhaustive field reference.

### What each continuation does

One continuation is reserved at a time. The driver counts a continuation only when its logged message is admitted, so a withdrawn or rejected reservation never consumes a continuation or advances the round number. The prompt names the positive round and any configured cap, the remaining minutes and the current deadline, and points at the persistent-mode policy; it tells the model to close open loops, verify effects, pace waits with `persistent_wait`, and declare completion with `persistent_done`. The mode's own sections continue to carry the policy, the current status and the cache-safe run budget, so the next model request sees all three.

An admitted continuation starts a new turn attributed to the `persistent` source. Chat renders it as the standard collapsed trigger notice, never as the person's own message.

### When continuation stops

Scheduling stops when the mode is off, the run has ended, a fixed deadline has passed, a configured continuation cap is reached, `persistent_done` ran, `/persistent off` was used, a turn ended cancelled, at the output-token limit or on an agent error, when the agent is disposed, and when the plugin unloads. The mode keeps the value the person left; the next human request starts a fresh run with the full budget and cap settings. The driver also stops itself after an internal failure and stays quiet until the next human request starts a new run.

Precedence is live and re-read after the delay: human input is queued ahead of automatic work and a queued continuation is withdrawn when the person's prompt joins the batch; pending or active plan mode pauses continuation, and leaving plan mode resumes it; an armed goal with remaining rounds owns the next continuation, and clearing or disarming it sets automatic continuation free again. A reservation made stale by any of these changes is rejected before its step enters, and the other claimed messages it displaced are restored.

### After resume, fork, or unload

The mode is durable; the run is not. Resume, fork and restart therefore restore the mode with no run and no armed continuation, and this driver starts nothing until a human request opens a new run. Compaction of an active session keeps the live armed run. Mounting the driver over an existing agent never adopts a continuation from an earlier producer instance.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains how the driver schedules without races; observable behavior is covered in [Use this package](#use-this-package).

### Design

- **One serialized driver per agent.** Status, inbox, session and mode notifications coalesce onto one agent-local task, so one agent never runs two scheduling passes.
- **Reservation, delay, re-check, admission.** The driver reserves the round after the delay and after the subagent tree settles, queues one prompt with a `persistent` source, and rejects it before its step enters if the mode, run, plan mode, goal ownership or competing input changed. Only an entered `user/message` consumes the continuation.
- **Shared race fence.** Attempt identity, claim tracking, stale rejection and displaced-message restoration come from the shared `ContinuationFence` in `dsh-agent`; this package supplies only its persistent source vocabulary and eligibility policy.
- **Fail closed.** A driver failure sets a local stop flag and logs a warning; nothing is queued until the next human request starts a run. Teardown aborts the delay, withdraws a queued prompt, cancels an in-flight continuation turn, and awaits the driver task.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: eligibility, serialized scheduling, race fences, teardown |
| [`src/config.ts`](src/config.ts) | Deployment config, default and load-time validation |
| [`src/prompt.ts`](src/prompt.ts) | The `persistent_round` continuation prompt |

### The continuation prompt

One text block names the round and any configured cap, remaining minutes and deadline, then the working instructions. The budget, status and policy sections themselves belong to `dsh-persistent-mode` and are not repeated here.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Persistent-mode service](../persistent-mode/README.md) — the logged mode, the process-local run, the policy and the two actions this driver schedules around.
- [Persistent mode subsystem](../../../docs/subsystems/persistent-mode.md) — the mode, run, actions and recovery contracts.
- [Goal-round driver](../../goal/goal-round-driver/README.md) — the sibling same-session continuation driver whose precedence this driver yields to.

-----

<a id="model-experience"></a>
## Model Experience

### Automatic continuation prompt

#### What the model sees

Each admitted continuation is one retained user-role `<persistent_round>` block. It names `Continuation: <round>/<cap>`, or `Continuation: <round>` when no cap is configured, and the remaining minutes with the absolute UTC deadline, then directs the model to continue the completed work under the persistent-mode policy, avoid repetition and invented work, pace waits with `persistent_wait`, and finish with `persistent_done`. The policy, status and budget context from `dsh-persistent-mode` remain in the same request.

#### Token effect

One short instruction block per admitted continuation, appended to the existing conversation; later requests resend retained continuations until compaction shadows them. No fresh agent or copied prefix is created.

#### KV Cache effect

Append-only within an epoch: each continuation extends the conversation after its reusable prefix. Compaction may replace the derived-history suffix and move the reusable boundary.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define when the driver is a poor fit or needs care. They are current package constraints, not a task backlog.

- **Guidance, not enforcement** — the persistent policy is prompt text; the existing sandbox, approval and tool-access controls remain the only enforcement of follow-up scope.
- **No automatic restart after an abnormal turn** — a cancelled, max-token or errored turn ends the run; continuing requires the person's next request.
- **Process-local scheduling** — the delay, the serialized state and the armed flag do not survive a restart; only the mode does.
- **Accepted-queue unload race** — a continuation already accepted by the agent inbox can begin before plugin unload finishes; teardown then cancels it. No later continuation starts.
- **Same-session only** — the driver never forks a session or starts an independent agent, and subagent sessions do not inherit the mode.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

This Dev Note is working context for maintainers; it is explicitly non-authoritative. The recorded-session snapshot, SDK expected outputs, the bilingual spec counterpart and the Web user guide are handled by the follow-up documentation ticket.

</details>
