# Keep working after an answer with persistent mode

English | [中文](persistent-mode.zh.md)

## Summary

Persistent mode lets a Web or Desktop session keep working on the follow-ups that directly support what the agent just finished, without you sending another message. Type `/persistent` to turn it on, send a request, and the agent checks the background job, CI run, deployment, pull request or verification it started, then declares completion when nothing authorized remains. The mode is a guidance and scheduling layer: it grants no new permissions, changes no sandbox or approval policy, and starts nothing when you open a session.

## Table of Contents

- [Turn the mode on and off](#turn-on)
- [What the agent does](#what-the-agent-does)
- [Read the run status](#status)
- [Limits and precedence](#limits)
- [Where the mode runs](#availability)
- [Further Exploration](#further-exploration)
- [Dev Note](#dev-note)

<a id="turn-on"></a>
## Turn the mode on and off

Type `/persistent` in the composer and send it. The mode turns on for the current session only. The next request you send starts a persistent run; the mode itself starts no work.

Three command forms exist:

- `/persistent` turns the mode on, or reports its status when the mode is already on.
- `/persistent off` turns the mode off and ends the run. A turn that is already running keeps running; use Stop to cancel that turn.
- `/persistent <message>` turns the mode on and sends the rest of the line, with any attached files or images, as the next request.

While the mode is on, a persistent chip appears in the composer beside the plan control. It shows an infinity mark and the label Persistent; its tooltip reads “Persistent mode on — click to turn off (/persistent off)”. Clicking the chip turns the mode off. A switch that the Host has not committed yet renders the same chip as busy and disabled, with the tooltip “Persistent mode changes from the next step”; it clears when the new mode arrives. If turning the mode off fails, the chip reports the failure and stays until the Host confirms the exit.

The mode belongs to the session and is saved in its conversation log. Reopening, resuming or forking the session keeps the mode but never starts automatic work by itself; compacting an active session keeps its live run and resumes automatic continuation after the compaction.

<a id="what-the-agent-does"></a>
## What the agent does

When a normal turn ends in an active run, the agent may continue on its own after a short delay. It works only on follow-ups that directly support the work you already authorized: checking a background job, CI run, deployment, pull request or external request it started, verifying that a reported change took effect, or closing another known open loop. It prefers that work over inventing unrelated tasks and does not repeat a user-visible answer it already sent.

The agent keeps an unanswered question pending while independent work continues, so a clarification request does not stall everything else. For each follow-up it identifies the scope, the expected outcome, the evidence that confirms it and a stopping condition, and it follows a long-running job, CI run, deployment, pull request or external request through to its outcome instead of treating a pending or unchanged result as completion. When it must wait for an external process, it uses the wait action instead of polling tightly or spending turns on unchanged status; a wait is bounded by the configured maximum (twelve hours by default), ends early when new input arrives, is cancelled by Stop, and is clamped to the remaining budget. When nothing authorized and useful remains, it declares completion, which ends the run without turning the mode off.

Automatic work never grants new authority. Before anything outside the work you authorized — publishing, deleting, spending, notifying someone, or widening scope or external state — the agent asks you first. Sandbox policy, approvals and tool access are exactly what they were before you turned the mode on.

Each automatic turn appears in the conversation as a collapsed trigger notice titled Persistent work continued. It is not your own message; expand the notice to read the instruction the driver sent.

<a id="status"></a>
## Read the run status

Sending `/persistent` while the mode is already on reports the current state without changing it:

```
Persistent mode: on
Run: active until 2026-12-15T10:00:00.000Z (UTC)
Time left: 719 minutes
Continuations: 1
Automatic continuation: armed
```

Before the first request the report reads Run: not started — the next request starts one. A finished run reads Run: ended (with its reason). Automatic continuation then reads paused with the reason: plan mode is active, an active goal owns the next continuation, the run ended and the next request starts a new one, or a mode switch is pending. A deployment that configures a continuation cap shows it after a slash, as in `Continuations: 1/64`.

<a id="limits"></a>
## Limits and precedence

One run carries a wall-clock budget of twenty-four hours by default whose deadline renews every twelve hours while work continues, and an optional continuation cap that is absent by default. A deployment can change the budget, the renewal interval (zero keeps the deadline fixed), the cap and the largest single wait. A continuation counts only when its message is admitted, so a withdrawn attempt consumes nothing.

A run ends at a fixed deadline, at a configured continuation cap, when you turn the mode off, when the agent declares completion, when a turn ends cancelled or at the output-token limit or on an error, and when the session is disposed. Ending a run leaves the mode on; your next request starts a fresh run with the full budget and continuation count.

Your input always wins: a message you send is admitted ahead of any automatic continuation, and the driver withdraws its own pending turn. Plan mode pauses automatic continuation until you leave it. An active goal with remaining rounds owns the next continuation, and persistent continuation resumes when that goal finishes, blocks, clears or is disarmed and budget remains. The agent waits for its own subagents to settle before an automatic turn, and subagent sessions do not inherit the mode.

A resumed or forked session starts disarmed even though the mode is still on. That is deliberate: opening a conversation never spends tokens by itself. Compaction of an active session keeps its live run and automatic continuation. Storage and session-format behavior are covered by the [persistent mode subsystem](../../subsystems/persistent-mode.md).

<a id="availability"></a>
## Where the mode runs

Persistent mode is part of the Web application, and Desktop reuses it. Headless runs, the SDK profiles, ACP and the IM integrations do not compose it, so there `/persistent` is not available and no agent continues on its own. The mode adds no asynchronous messaging tool: the agent uses the ordinary streamed and final replies, and its policy keeps one brief answer instead of repeating the same message.

<a id="further-exploration"></a>
## Further Exploration

- [Persistent mode subsystem](../../subsystems/persistent-mode.md) — the logged mode, the run, the command, the actions and the automatic continuation.
- [dsh-persistent-mode](../../../packages/persistent/persistent-mode/README.md) — the host service, its configuration and the policy text.
- [dsh-persistent-round-driver](../../../packages/persistent/persistent-round-driver/README.md) — the driver, its re-check delay and when it stops.
- [Session control](../session-control.md) — sending messages between Sessions, an unrelated but often confused capability.

<a id="dev-note"></a>
## Dev Note

None.
