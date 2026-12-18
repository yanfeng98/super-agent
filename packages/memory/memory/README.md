---
description: "User-private per-workspace Markdown-plus-Git memory repositories: identity resolution, committed note operations, credential screening, locking, and projection compilation."
kind: "package-reference"
---

# @deepseek-ai/dsh-memory

English | [中文](README.zh.md)

## Summary

`dsh-memory` provides the host-side workspace memory service. Inside Git, each identity is its main checkout/common repository root so linked worktrees share one memory; outside Git it is the canonical working directory. Each identity owns a lazy user-private Markdown-plus-Git repository under the configurable memory root, with runtime locks beside it; only committed `HEAD` is authoritative. The service validates note paths, frontmatter descriptions, and recognized credentials, serializes commits across processes, and renders bounded masked baseline and update projections. It also exposes the typed `memory` Remote namespace used by the Web memory page. It registers no prompt, tool, or model call itself.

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

Mount the service beside the session integration in a profile that should use workspace memory. No default profile mounts it. The service requires the `subprocess` seam for Git operations.

```yaml
- id: memory
  name: '@deepseek-ai/dsh-memory'
  config:
    memoryRoot: !!js dshPath('data', 'memory')
    runtimeRoot: !!js dshPath('state', 'memory')
```

| Field | Default | Meaning |
|---|---|---|
| `memoryRoot` | `$DSH_HOME/data/memory` | Root directory containing one repository per workspace identity |
| `runtimeRoot` | `$DSH_HOME/state/memory` | Root directory containing runtime state (`gitconfig`, write lock, temporary indexes) beside the repositories |
| `maxNoteBytes` | `32768` | Maximum UTF-8 byte size of one note; at least 256 |
| `systemBudgetChars` | `8000` | Character budget for `system/` note headings and bodies in one baseline projection; at least 128 |
| `externalBudgetChars` | `4000` | Character budget for external note path/description entries in one baseline projection; at least 128 |
| `updateBudgetChars` | `6000` | Character budget for change entries in one coalesced update projection; at least 128 |
| `lockTimeoutMs` | `10000` | Maximum wait for the per-repository cross-process write lock |
| `gitTimeoutMs` | `15000` | Maximum duration of one Git command before termination |
| `memoryModel` | inherited | Dedicated `provider`, `model`, and optional `reasoningEffort`; unset inherits the triggering session model |
| `writeNudgeTurns` | `10` | Accepted top-level user turns without a session memory commit before a write nudge |
| `reflectionSteps` | `25` | Completed assistant steps between automatic reflection triggers |
| `dreamIdleMs` | `1800000` | Idle milliseconds after a top-level session settles before automatic dream consolidation |
| `dreamMinIntervalMs` | `86400000` | Minimum milliseconds between automatic dream consolidation runs per workspace |
| `reflectionSnapshotChars` | `24000` | Character budget of one bounded reflection session snapshot |
| `reflectionMaxSteps` | `8` | Maximum model/tool loop steps in one reflection attempt |
| `reflectionMaxToolCalls` | `32` | Maximum draft tool calls in one reflection attempt |
| `reflectionTimeoutMs` | `120000` | End-to-end deadline for one reflection attempt |
| `factsDebounceTurns` | `4` | Settled top-level turns accumulated before facts extraction; the pending window keeps at most this many most recent turns |
| `factsSnapshotChars` | `24000` | Character budget for accumulated settled-turn deltas sent to facts extraction |
| `factsMaxSteps` | `8` | Maximum model/tool loop steps in one facts extraction attempt |
| `factsMaxToolCalls` | `32` | Maximum draft tool calls in one facts extraction attempt |
| `factsTimeoutMs` | `120000` | End-to-end deadline for one facts extraction attempt |
| `workerMaxTokens` | `2048` | Output-token cap for one memory worker model request |
| `backoffBaseMs` | `1000` | First retry delay after a failed automatic memory job |
| `backoffMaxMs` | `300000` | Maximum retry delay after a failed automatic memory job |
| `maxAttempts` | `5` | Failed attempts before a job parks for manual retry |
| `maxQueuedPerSession` | `1` | Maximum queued automatic memory jobs per top-level session and job kind |
| `maxQueuedTotal` | `16` | Maximum queued automatic memory jobs per workspace identity |
| `maxActiveWriters` | `1` | Maximum concurrently running memory workers per workspace identity |
| `recallMaxCandidates` | `2` | Maximum recall candidates offered per wake (0 disables recall wakes) |
| `recallWakesPerWindow` | `2` | Delivered recall wakes allowed per session inside one cooldown window |
| `recallCooldownMs` | `600000` | Recall delivery cooldown window in milliseconds |
| `recallWakeConcurrency` | `2` | Machine-wide concurrent recall wake leases per workspace identity |
| `recallSlotWaitMs` | `15000` | Maximum wait for a recall wake lease |
| `recallWakeDeadlineMs` | `90000` | End-to-end deadline for one recall wake |
| `recallWakeHardCapMs` | `300000` | Hard cap measured from recall wake admission |
| `recallMaxToolCalls` | `8` | Read-only tool-call budget for one recall wake |
| `recallContextBudgetTokens` | `48000` | Estimated token context budget for one recall sidecar |
| `recallReseedFraction` | `0.6` | Fraction of the sidecar budget that triggers a reseed |
| `recallUserPromptChars` | `4000` | Per-event character cap for captured user prompts |
| `recallAssistantTextChars` | `1500` | Per-event character cap for captured assistant text |
| `recallToolArgsChars` | `400` | Per-event character cap for captured tool arguments |
| `recallToolResultChars` | `600` | Per-event character cap for captured tool results |
| `recallRetainedEvents` | `20` | Retained recent recall events before older events fold into the summary |
| `recallSummaryChars` | `1024` | Character bound for the folded recall event summary |
| `recallBackoffBaseMs` | `1000` | Recall wake retry backoff base |
| `recallBackoffMaxMs` | `300000` | Recall wake retry backoff maximum |
| `recallMaxUserTerms` | `4` | Maximum user-text terms in one recall lexical query |
| `recallMaxToolTerms` | `2` | Maximum tool-argument terms in one recall lexical query |

Invalid configuration fails at plugin load with `MEMORY_INVALID_CONFIG` or the Schemastery validation error. Timer-valued fields accept at most 2,147,483,647 milliseconds, the Node timer range. The generated [configuration catalog](../../../docs/config-catalog.md#deepseek-aidsh-memory) is the exhaustive field reference.

### Identity and storage

A session's working directory resolves to one identity. Inside a Git checkout the identity is the main checkout/common repository root, so a linked worktree shares the main checkout's repository; outside Git it is the canonical working directory after resolving symlinks. No Workspace record is required. The memory repository directory is `memoryRoot/<hash>` and runtime state is `runtimeRoot/<hash>`; neither is created until the first write. Reads and projections of an identity without a repository return empty memory.

Committed `HEAD` is the only authoritative memory. The repository is a normal Git repository with files materialized in its working tree, so a person may inspect or edit them; an uncommitted edit takes effect only after it is committed. Service writes build blobs, a temporary index, a tree, and a commit object under the per-repository file lock, then update `HEAD` atomically and synchronize the changed working-tree paths. Every commit records `Memory-Writer-Kind`, optional `Memory-Session-Id`, optional `Memory-Turn-Id`, and `Memory-Committed-At-Ms` trailers.

### Notes, commits, and failures

A note path is a normalized repository-relative `.md` path; absolute paths, traversal, backslashes, control characters, `.git` segments, instruction-file names (`AGENTS.md`, `CLAUDE.md`), symlinks, and paths escaping the repository are rejected with `MEMORY_INVALID_PATH`. A note begins with YAML frontmatter carrying a non-empty string `description`; malformed YAML, missing delimiters, or a blank description fail with `MEMORY_INVALID_NOTE`. Oversized notes fail with `MEMORY_NOTE_TOO_LARGE`. Notes under `system/` are projected with their bodies; every other note is external and projected only by path and description.

Recognized credential patterns (private key, bearer token, prefixed key, JWT token, high-entropy bare key, assignment, and whitespace-obfuscated forms, after stripping zero-width and normalizing non-breaking characters) are rejected on note paths and contents with `MEMORY_CREDENTIAL_REJECTED`; the error names only the pattern categories and never echoes matched text. Already stored committed material is masked with `***` in model-bound lists, search excerpts, reads, and projections.

`commit()` accepts validated writes and deletes atomically with an optional `expectedRevision`. A mismatch fails with `MEMORY_CONFLICT` carrying `currentRevision` and `expectedRevision` before any change is applied, so a failed request never leaves a partial commit. The cross-process lock serializes concurrent writers; lock exhaustion fails with `MEMORY_LOCK_TIMEOUT`.

The service also exposes read-only identity-scoped operations used by cross-project recall. `resolveTouchedProject()` maps a touched local file path to the containing project's identity only when that identity already has a memory repository, using the Git main checkout/common root for worktrees or the nearest non-Git ancestor directory with a repository, and never creates one. `snapshotByIdentity()`, `searchByIdentity()`, and `readByIdentity()` read committed `HEAD` of previously resolved known identities with the same note-path validation and credential masking, never initializing or writing a repository; unknown identity ids fail with `MEMORY_IDENTITY_UNAVAILABLE`.

### User-facing Remote operations

`MemoryService` extends the Typert Remote service and exposes eight `memory/*` endpoints for the Web memory page and CLI command parity. `workspaceSnapshot` reads the committed identity paths, `HEAD` revision, note summaries without note bodies, effective background model status with dedicated/inherited source and availability, durable automation jobs, any pending one-time session notice, and visible durable-state degradation; `workspaceRead` returns one note's complete stored text for the editor; `workspaceWrite` and `workspaceDelete` commit user edits and deletes with writer kind `user` and require the editor's `expectedRevision`; `workspaceReflect` enqueues a manual reflection for a live or stored top-level session of the workspace; `workspaceDream` enqueues a manual dream consolidation for the workspace; `workspaceRetry` retries a parked or backed-off job; and `workspaceAcknowledgeNotice` clears a pending one-time notice. A moved `HEAD` fails as `memory/conflict` carrying the current and expected revisions, and validation failures map to typed `memory/*` failures (`memory/workspace-unavailable`, `memory/invalid-path`, `memory/invalid-note`, `memory/invalid-request`, `memory/note-too-large`, `memory/credential-rejected`, `memory/note-not-found`, `memory/conflict`, `memory/lock-timeout`, `memory/automation-unavailable`, `memory/session-unavailable`, `memory/job-not-found`, `memory/job-not-retryable`, `memory/queue-full`, `memory/model-unavailable`, or `memory/failed`). Credential failures include only pattern categories, error messages are credential-masked, and a failed request never creates a partial commit. The client-safe request, result, and failure-detail types live in [`src/types.ts`](src/types.ts) and re-export through the `./client` entry.

### Projection compilation

`compileProjection()` compares the session's pinned revision with committed `HEAD`. With no pin it emits an initial baseline when committed memory has notes; with a pin it returns no message while `HEAD` matches, emits one coalesced update listing net system-note changes and added/updated/removed external entries after `HEAD` moves, and emits a fresh baseline with a reset notice when the pinned revision or identity is no longer available and committed memory still contains notes. `forceBaseline` requests a fresh baseline after an accepted compaction. Budget overruns state which notes were truncated or omitted rather than silently dropping them. The session integration in `dsh-memory-session` decides when to inject these messages.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains the repository and projection structure; observable behavior and failure codes are covered in [Use this package](#use-this-package).

### Design

- **Committed-object atomicity.** Validation happens before the lock. Under the lock, blobs and an isolated temporary index build the new tree and commit object; `git update-ref HEAD` is the single atomic publication point. Working-tree files are synchronized after publication, so a failed validation, conflict, or Git command leaves `HEAD` and working-tree content of rejected changes untouched.
- **Shared identity.** Git discovery reads `--show-toplevel` and `--git-common-dir`; a common directory named `.git` identifies the main checkout so linked worktrees map to one repository, while submodules and non-Git directories keep their own path identity.
- **Masking before rendering.** Projection rendering masks credentials and escapes feature-owned tags in descriptions, paths, and bodies; raw stored notes remain available internally for future user-facing editors through `snapshot()`, while model-facing APIs return masked values.
- **Single service owner.** Identity caching, Git execution, note parsing, credential screening, lock serialization, and projection rendering live in this package so later commands, Web UI, automation, and recall consumers share one authoritative implementation.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | `MemoryService`, public note operations, projection planning, and entry exports |
| [`src/repository.ts`](src/repository.ts) | Identity resolution, Git plumbing, locking, commits, and snapshots |
| [`src/git.ts`](src/git.ts) | Subprocess-backed Git runner with output and timeout bounds |
| [`src/config.ts`](src/config.ts) | Schemastery configuration, defaults, and validation |
| [`src/note.ts`](src/note.ts) | Path rules, frontmatter parsing, and note types |
| [`src/credentials.ts`](src/credentials.ts) | Credential categories, screening, and `***` masking |
| [`src/projection.ts`](src/projection.ts) | Budgeted baseline and update text rendering |
| [`src/error.ts`](src/error.ts) | `MemoryError` and stable failure codes |
| [`src/types.ts`](src/types.ts) | Client-safe Remote request/result types and Remote failure detail declarations |
| [`src/automation-contract.ts`](src/automation-contract.ts) | Optional automation face attached to the service and trigger notifications |
| [`src/client.ts`](src/client.ts) | Client-namespace type re-export of `src/types.ts` |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Memory session integration](../memory-session/README.md) — the `memory` tool, `/memory` command, write nudge, settle triggers, and pre-step projection injection that consume this service.
- [Memory automation](../memory-automation/README.md) — durable reflection jobs, the read-only recall sidecar, isolated draft workers, parent validation, and validated auto-commit.
- [Web memory page](../../client/ui-memory/README.md) — the sidebar page and context block that call the `memory` Remote namespace.
- [Memory group map](../README.md) — the group packages and how they compose.

-----

<a id="model-experience"></a>
## Model Experience

### Committed memory baseline

#### What the model sees

The session integration injects the rendered `<memory-context>` baseline as a sourced user-role message. It contains the revision and reference-context framing, `system/` note bodies within `systemBudgetChars`, external note path and description entries within `externalBudgetChars`, and omission or truncation notices when a budget is exceeded.

#### Token effect

One retained message per pinned baseline; system bodies occupy at most the system budget plus bounded notices, and external entries occupy at most the external budget plus bounded notices.

#### KV Cache effect

Append-only: the baseline message follows the existing conversation prefix until compaction shadows it, and existing entries are not rewritten by later commits.

### Committed memory update

#### What the model sees

After `HEAD` moves, the session integration injects the rendered `<memory-update>` message for one step. It lists changed `system/` note content and added, updated, or removed external entries from the pinned revision to current `HEAD`, with a reset baseline notice when the pinned revision is unavailable.

#### Token effect

At most one bounded update per step after a commit; change bodies fit `updateBudgetChars` plus bounded omission or truncation notices.

#### KV Cache effect

Append-only: the update follows the reusable prefix and does not rewrite an earlier pinned baseline.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **No automatic writers or recall execution here** — the separate `dsh-memory-automation` package owns reflection, facts extraction, and dream consolidation jobs, the read-only recall sidecar, draft workers, and validated auto-commit; this package only serves their repository, configuration, status, and projection operations.
- **Local execution host only** — memory repositories live on the local DSH home; remote execution-host filesystem tools do not access this service.
- **No history merge** — concurrent writers serialize through the lock, and optimistic conflicts reject rather than merge divergent drafts.
- **Snapshot reads scale with note count** — listing or projecting reads each committed note from Git objects without a persistent cache.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
