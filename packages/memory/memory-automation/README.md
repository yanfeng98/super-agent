---
description: "Durable automatic workspace memory jobs: reflection, settled-turn facts extraction, and dream consolidation with isolated draft workers, parent validation, automatic commits, and backoff/parking."
kind: "package-reference"
---

# @deepseek-ai/dsh-memory-automation

English | [中文](README.zh.md)

## Summary

`dsh-memory-automation` runs automatic workspace memory reflection, settled-turn facts extraction, and dream consolidation as durable internal jobs instead of Agent sessions. It captures the effective model and bounded session snapshot, turn deltas, or committed notes, lets an internal worker edit only an isolated Markdown draft through closed tools, then validates and auto-commits accepted changes with writer and session metadata. Failures back off, park visibly, and retry with preserved input. The runtime attaches to `ctx.memory` for page and command status.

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

Mount the runtime beside the memory service and session integration in a profile that should run automatic reflection, facts extraction, and dream consolidation. Configuration lives on `@deepseek-ai/dsh-memory`; invalid values fail that plugin at load.

```yaml
- id: memory
  name: '@deepseek-ai/dsh-memory'
  config:
    memoryModel:
      provider: deepseek
      model: deepseek-chat
    reflectionSteps: 25
    dreamIdleMs: 1800000
    dreamMinIntervalMs: 86400000
    factsDebounceTurns: 4
    backoffBaseMs: 1000
    backoffMaxMs: 300000
    maxAttempts: 5
- id: memory-session
  name: '@deepseek-ai/dsh-memory-session'
- id: memory-automation
  name: '@deepseek-ai/dsh-memory-automation'
```

The memory service owns the validated fields and defaults: `memoryModel` (dedicated provider, model, and optional reasoning effort; unset inherits the triggering session model), `reflectionSteps` (25), `dreamIdleMs` (1800000), `dreamMinIntervalMs` (86400000), `reflectionSnapshotChars` (24000), `reflectionMaxSteps` (8), `reflectionMaxToolCalls` (32), `reflectionTimeoutMs` (120000), `factsDebounceTurns` (4), `factsSnapshotChars` (24000), `factsMaxSteps` (8), `factsMaxToolCalls` (32), `factsTimeoutMs` (120000), `workerMaxTokens` (2048), `backoffBaseMs` (1000), `backoffMaxMs` (300000), `maxAttempts` (5), `maxQueuedPerSession` (1), `maxQueuedTotal` (16), and `maxActiveWriters` (1). The complete field reference is the generated [configuration catalog](../../../docs/config-catalog.md#deepseek-aidsh-memory).

### Triggers and scheduler

The session integration notifies the runtime when a top-level session accepts a user prompt, accepts a compaction, reaches a turn settle, stays idle for `dreamIdleMs`, or closes. Compaction and step-count reflection triggers are evaluated at settle with priority manual > compaction > step count. At most one reflection job is active (`running` or `backoff`) and at most one coalesced job is queued per top-level session; later triggers upgrade the waiting trigger and snapshot instead of creating extra jobs. Durable state is stored as `automation.json` under the identity runtime directory, alongside bounded completed-job history.

Each settled top-level turn appends a bounded, credential-masked turn delta to the durable `pendingFacts` window for its session. The window keeps at most `factsDebounceTurns` most recent turns and fits `factsSnapshotChars`; duplicate turn ids are ignored. Reaching the debounce count enqueues one `facts` job with trigger `turns`, coalescing into an existing queued facts job for the same session or leaving the deltas pending while the per-session or total queue limit is reached. Subagent, side, and rewind sessions never record deltas or enqueue facts jobs. Queued or backed-off jobs and pending facts wait after host startup until the workspace observes an accepted top-level user prompt or an explicit manual trigger or retry. Manual requests through `/memory reflect` or `memory.workspaceReflect` set the workspace gate for that explicit action. Running a job increments its attempt count and captures the base committed revision before materializing the draft.

Dream consolidation triggers on the configured idle delay, on top-level session close, or manually through `/memory dream`, `memory.requestDream`, or `workspaceDream`. Automatic idle and close triggers wait for the workspace prompt gate, skip empty memory, coalesce with an active or queued dream, and enqueue at most once per workspace within `dreamMinIntervalMs`; manual dream requests bypass the automatic minimum interval. A dream job is workspace-wide (`kind: 'dream'`, triggers `idle`, `close`, or `manual`) and stores the latest dream trigger timestamp in durable state. Manual reflection accepts a live top-level session or an older stored top-level session of the same workspace through the session query or session data service, using the same bounded, credential-masked snapshot and capturing its recorded model selection; missing, subagent, other-workspace, or unreadable sessions fail with `MEMORY_SESSION_UNAVAILABLE`.

### Isolated draft and parent commit

Each attempt materializes committed notes at its base revision into `runtimePath/drafts/<jobId>`. The internal model worker runs a bounded tool loop over the closed draft tool set (`memory_draft_list`, `memory_draft_read`, `memory_draft_write`, `memory_draft_delete`) and calls the LLM service directly with purpose `memory-reflection` for reflection, `memory-facts` for facts extraction, or `memory-dream` for dream consolidation; it is never an Agent session and exposes no shell, filesystem, or repository operation. Draft reads mask recognized credentials before model output. The facts worker reads the existing draft notes and merges atomic durable facts into them, updating existing notes instead of creating duplicates; the dream worker inspects all draft notes to merge duplicates, update stale or contradicted notes, delete obsolete notes, and audit reusable-procedure notes while keeping `system/` notes short; all workers' edited notes are compared against the base snapshot so unchanged or duplicate content produces no mutation or commit.

When the worker finishes without tool calls, the parent scans the draft fail-closed for symlinks, non-regular files, unsafe or non-note paths, and oversized files. It compares draft notes with the committed snapshot to build one atomic `MemoryChange[]` batch and commits it through `MemoryService.commit` with `Memory-Writer-Kind: reflection`, `facts`, or `dream`, the originating session id, and the turn id when applicable. Draft writes and the parent commit both reject malformed notes and recognized credentials; a conflict against the base revision or any validation failure is recorded as a visible job failure and never leaves a partial commit.

### Backoff, parking, retry, and notices

Failed attempts preserve the captured session snapshot and job identity. The next retry waits `backoffBaseMs * 2^(attempt-1)` plus deterministic bounded jitter, clamped to `backoffMaxMs`, until `maxAttempts` is reached; the job then parks with its error visible. Manual retry resets attempts, recaptures the effective model when available, clears the error, and requeues the job with the same input. Corrupt durable state is quarantined as `automation.corrupt-<time>.json`, discarded instead of guessed at, and reported as visible degradation.

The first job attempt using an inherited session model records one pending `inherited-cost` notice per session in durable runtime state. The memory page and `/memory status` surface effective model source and availability; the notice is user-visible and never enters model context. Unavailable providers or models mark model status degraded and fail jobs visibly so configured provider changes recover subsequent work or retries.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The runtime resolves an identity runtime record per workspace, serializes state mutations with an in-memory promise lock, writes atomically through a temporary file, and schedules at most `maxActiveWriters` workers with per-job timeout and disposal abort controllers. The scheduler admits one active job per session and starts queued jobs only when the prompt gate is open. Worker request assembly uses `dsh-llm` stream chunks and `BlockAssembler` directly.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | `MemoryAutomation`, identity runtimes, durable queue, triggers, scheduler, worker commit path, backoff/parking, and memory service attachment |
| [`src/state.ts`](src/state.ts) | Fail-closed state validation, atomic persistence, and corrupt-state quarantine |
| [`src/draft.ts`](src/draft.ts) | Draft materialization, draft scan, and closed draft tool execution |
| [`src/worker.ts`](src/worker.ts) | Internal reflection, facts extraction, and dream consolidation model loops, system prompts, and bounded tool dispatch |
| [`src/types.ts`](src/types.ts) | Persisted job, notice, state, model, and worker limit types |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Memory service](../memory/README.md) — shared configuration, repository validation, commit serialization, and the typed Remote endpoints.
- [Memory session integration](../memory-session/README.md) — the `memory` tool, write nudge, projection messages, settle notifications, and `/memory` command.
- [Web memory page](../../client/ui-memory/README.md) — model status, notice, reflection and dream triggers, older-session selection, job status, and retry controls.
- [Memory subsystem](../../../docs/subsystems/memory.md) — service boundaries, projections, and automation ownership.

-----

<a id="model-experience"></a>
## Model Experience

### Internal reflection worker request

#### What the model sees

The worker receives a fixed system prompt describing the note format, durable-knowledge scope, and closed draft tool set, followed by one user message containing the trigger and the bounded credential-masked session snapshot framed in `<session-snapshot>`. Each request declares the four draft tools `memory_draft_list`, `memory_draft_read`, `memory_draft_write`, and `memory_draft_delete` with their JSON schemas. Between requests, the worker receives its own assistant tool calls and canonical JSON draft-tool results, including credential-masked note reads.

#### Token effect

One bounded system prompt and the configured `reflectionSnapshotChars` session snapshot are sent per reflection attempt, plus model/tool-loop messages capped by `reflectionMaxSteps`, `reflectionMaxToolCalls`, and `workerMaxTokens` per request.

#### KV Cache effect

Reflection requests are fresh internal calls with no conversation prefix reuse; each attempt starts a new message sequence, and later tool-loop steps append to that attempt only.

### Automatic reflection commit

#### What the model sees

Committed reflection changes reach later session requests only through the ordinary workspace memory baseline or update projection, rendered by `dsh-memory-session` as reference context. The internal worker conversation and draft operations never enter any Agent session log or main model history.

#### Token effect

Zero direct tokens in main sessions beyond the existing memory projection budget; a later update projects the resulting committed change at most once per step.

#### KV Cache effect

Append-only through the existing memory projection/update messages; reflection itself does not rewrite a session's request prefix.

### Internal facts extraction worker request

#### What the model sees

The worker receives a fixed system prompt describing atomic durable fact extraction, deduplication into existing notes, the note format, and the closed draft tool set, followed by one user message containing the trigger and the bounded credential-masked settled-turn deltas framed in `<turn-deltas>`. Each request declares the four draft tools `memory_draft_list`, `memory_draft_read`, `memory_draft_write`, and `memory_draft_delete` with their JSON schemas. Between requests, the worker receives its own assistant tool calls and canonical JSON draft-tool results, including credential-masked note reads.

#### Token effect

One bounded system prompt and up to `factsSnapshotChars` accumulated turn deltas are sent per facts extraction attempt, plus model/tool-loop messages capped by `factsMaxSteps`, `factsMaxToolCalls`, and `workerMaxTokens` per request.

#### KV Cache effect

Facts extraction requests are fresh internal calls with no conversation prefix reuse; each attempt starts a new message sequence, and later tool-loop steps append to that attempt only.

### Automatic facts extraction commit

#### What the model sees

Committed facts extraction changes reach later session requests only through the ordinary workspace memory baseline or update projection, rendered by `dsh-memory-session` as reference context. The internal worker conversation and draft operations never enter any Agent session log or main model history.

#### Token effect

Zero direct tokens in main sessions beyond the existing memory projection budget; a later update projects the resulting committed change at most once per step.

#### KV Cache effect

Append-only through the existing memory projection/update messages; facts extraction itself does not rewrite a session's request prefix.

### Internal dream consolidation worker request

#### What the model sees

The dream worker receives a fixed system prompt describing duplicate/stale note consolidation, reusable-procedure auditing, note format, and the closed draft tool set, followed by one user message with the dream trigger and committed note count. Each request declares the four draft tools `memory_draft_list`, `memory_draft_read`, `memory_draft_write`, and `memory_draft_delete` with their JSON schemas. Between requests, the worker receives its own assistant tool calls and canonical JSON draft-tool results, including credential-masked note reads.

#### Token effect

One bounded system prompt and a short trigger/note-count message are sent per dream attempt, plus the notes the worker reads through draft tools and model/tool-loop messages capped by `reflectionMaxSteps`, `reflectionMaxToolCalls`, and `workerMaxTokens` per request.

#### KV Cache effect

Dream requests are fresh internal calls with no conversation prefix reuse; each attempt starts a new message sequence, and later tool-loop steps append to that attempt only.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Recall remains external** — the recall sidecar is a separate consumer that builds on this runtime and memory service.
- **Bounded pending facts window** — when automatic writers or queue limits are busy, the durable pending-facts window keeps only the most recent `factsDebounceTurns` turns within `factsSnapshotChars`; older pending deltas are replaced by newer settled turns.
- **Stored-session reflection needs a session reader** — older stored session reflection requires a mounted `sessionQuery` or `sessionData` reader with stored session data; an unavailable or unreadable session fails explicitly as `MEMORY_SESSION_UNAVAILABLE`.
- **Single-process scheduler state** — durable state is checked atomically and commits serialize through the memory service lock, but concurrent host processes sharing one runtime directory do not coordinate the scheduler file.
- **Plain tool-loop worker** — the internal worker is bounded by configured steps, tool calls, output tokens, and attempt deadlines rather than a separate sandboxed process.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
