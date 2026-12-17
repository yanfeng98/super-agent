---
description: "Model-facing workspace memory tool and pinned committed-memory baseline and update projections for top-level sessions."
kind: "package-reference"
---

# @deepseek-ai/dsh-memory-session

English | [中文](README.zh.md)

## Summary

`dsh-memory-session` connects the `dsh-memory` service to agent sessions. It registers one `memory` tool offering list, search, read, write, and delete over committed workspace memory, registers `/memory` inspection commands when a command registry is composed, and injects one pinned baseline or one bounded coalesced update into top-level user sessions. Subagent, side, and rewind child sessions receive no projection but can call the tool when their composition exposes it. Projection messages are durable sourced `user/message` entries; no new session event kind or agent-loop change is introduced.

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

Mount `dsh-memory` and then `dsh-memory-session` in a profile that should expose workspace memory. The service configuration owns repository roots, note limits, projection budgets, and timeouts; this package adds no own configuration.

```yaml
- id: memory
  name: '@deepseek-ai/dsh-memory'
- id: memory-session
  name: '@deepseek-ai/dsh-memory-session'
```

The plugin requires `agents`, `memory`, `sessionProjections`, `tools`, and `workingDirectory`. Its tool registration belongs to the mounting composition: a subagent sees `memory` only when its composition inherits or includes that registration, and a restriction such as `tools.restrict({ deny: ['memory'] })` hides it. When a commands service is active, the plugin also registers `/memory` through optional injection; compositions without a command registry still load the tool and projection.

### The `memory` tool

`memory` performs one operation per call over the current workspace identity derived from the session's working directory. It never grants arbitrary filesystem access; it reads only committed `HEAD` through the memory service.

| Operation | Required fields | Behavior |
|---|---|---|
| `list` | `operation` | Returns committed `revision` and sorted masked note paths and descriptions |
| `search` | `operation`, `query` | Returns committed `revision` and matches where all query terms occur in path, description, or body |
| `read` | `operation`, `path` | Reads one committed note and returns its masked description and full note content |
| `write` | `operation`, `path`, `content` | Validates a complete Markdown note with frontmatter, commits immediately, and returns the new `revision` and `created` or `updated` |
| `delete` | `operation`, `path` | Deletes one committed note and returns the new `revision` and `deleted` |

Every result is canonical JSON carrying `operation`; write and delete commits record writer kind `tool`, the originating session id, and the open turn number. Validation and credential failures raise `MemoryError` codes such as `MEMORY_INVALID_PATH`, `MEMORY_INVALID_NOTE`, `MEMORY_CREDENTIAL_REJECTED`, `MEMORY_NOTE_NOT_FOUND`, `MEMORY_CONFLICT`, and `MEMORY_LOCK_TIMEOUT`; credential errors name only pattern categories.

### The `/memory` command

`/memory` inspects the current workspace memory repository without consuming a model step. It is available only in top-level sessions; a subagent receives an error rather than running it. The command takes one subcommand and rejects extra arguments with a usage message:

| Input | Behavior |
|---|---|
| `/memory status` (or bare `/memory`) | Prints the memory identity, repository path, committed revision, note counts by namespace, and the command usage line |
| `/memory list` | Lists committed note paths and masked descriptions, or reports that no notes are committed |
| `/memory search <query>` | Prints committed matches with masked excerpts; a missing query is an error |
| `/memory open` | Prints the memory repository and runtime-state paths without creating a repository |

Expected `MemoryError` failures become actionable command error text with a next step and credential-masked diagnostics; credential rejections name only their pattern categories, and lock, identity, note-format, path, and size failures state the recovery action. A cancelled command returns a cancellation error, and unknown subcommands or extra arguments show the usage line. The command records only its normal `command/run` and `command/done` lifecycle events; its output is direct UI text and never enters model context.

### Projection messages

At an eligible pre-step of a top-level session, the plugin reads the host-only memory pin projection and asks the memory service to compile a projection. A session with no committed memory receives no baseline. A new session with committed memory receives one baseline pinned to the identity and revision; existing pinned revisions are never silently rewritten. When `HEAD` moves, the next request receives at most one bounded update from the pinned revision to current `HEAD`, coalescing intermediate commits. A missing pinned revision or changed identity produces a fresh baseline with a reset notice, and an accepted compaction (`compaction/end` without `error`) produces a fresh baseline at current `HEAD`; a failed compaction does not. Resume and fork reuse the recorded pin while its revision exists.

Projection messages are placed after the claimed user input of the step and before runtime-context additions. Their source is `{ kind: 'memory', form: 'recall', phase: 'baseline' | 'update', identity, revision }`, with `fromRevision` on updates, plus `reset` and `reason` on baselines. Note names and bodies are credential-masked and cannot close the feature-owned `<memory-context>`, `<memory-update>`, or `<system-reminder>` frames. Memory failures are logged as warnings and skipped rather than failing the main task.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains the projection and tool wiring; observable behavior is covered in [Use this package](#use-this-package).

### Design

- **Host-only pin projection.** `memoryContext` folds committed events synchronously: the latest baseline or update memory source records identity, revision, and pin sequence, and an accepted `compaction/end` records its sequence. `needsFreshBaseline()` is true when a compaction followed the latest pin; resume and fork reconstruct the same state from the inherited log through the session-projection contract.
- **Pre-step injection.** The listener delegates through `next()`, skips rejected or empty first-entry steps and non-top-level sessions, compiles the plan, and splices one sourced message after the last claimed user message while preserving `startsRequestSeries` and downstream context.
- **Existing durable channel.** Projection messages are ordinary `user/message` events with a declared source kind; they require no new session event and remain reconstructable for replay, resume, and audit.
- **Tool over service.** The tool only translates model arguments and session cwd/turn identity into memory service operations, and returns the service's canonical JSON result.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry, top-level eligibility, pre-step listener |
| [`src/tool.ts`](src/tool.ts) | `memory` tool definition, argument checks, and output projection |
| [`src/command.ts`](src/command.ts) | `/memory` command parser, status/list/search/open handlers, and actionable failures |
| [`src/context-projection.ts`](src/context-projection.ts) | Host-only `memoryContext` projection and pin helpers |
| [`src/source.ts`](src/source.ts) | Durable `memory` message-source types and message construction |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Memory service](../memory/README.md) — identity, repository, note, credential, and budget contracts behind the tool, command, and projection.
- [Web memory page](../../client/ui-memory/README.md) — the sidebar page and dedicated memory context block.
- [Memory group map](../README.md) — the group packages and how they compose.
- [Generated tool catalog](../../../docs/tool-catalog.md#deepseek-aidsh-memory-session) — the exact `memory` tool schema sent to the model.

-----

<a id="model-experience"></a>
## Model Experience

### `memory` tool definitions

#### What the model sees

The model receives the `memory` tool definition generated from [`src/tool.ts`](src/tool.ts), with operations `list`, `search`, `read`, `write`, and `delete` and parameters `operation`, `path`, `query`, and `content`. The generated [tool catalog](../../../docs/tool-catalog.md#deepseek-aidsh-memory-session) records the exact description and parameter schemas. Results are canonical JSON strings carrying `operation`, revision, and operation-specific fields.

#### Token effect

The tool definition adds its fixed schema once to every model request of a composition that exposes the tool; each result token cost follows the requested note or search excerpt.

#### KV Cache effect

Append-only for results; the fixed tool definition stays stable in the request prefix until the composition changes.

### Committed memory projection messages

#### What the model sees

Top-level sessions receive one sourced user-role `<system-reminder>` message containing `<memory-context>` for a pinned baseline or `<memory-update>` for a coalesced update. It includes reference-context framing, system-note content within `systemBudgetChars`, external paths and descriptions within `externalBudgetChars`, and omission or truncation notices. External bodies are excluded.

#### Token effect

Zero tokens when memory is empty or a previously pinned extended history still matches committed memory; otherwise at most one bounded baseline or update per eligible step.

#### KV Cache effect

Append-only: a baseline stays pinned, each later update follows the reusable prefix without rewriting the baseline, and compaction triggers a fresh baseline for the compacted history.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Inspection command only** — `/memory` reports status, notes, search, and locations; reflection, dream, and retry subcommands belong to the automation runtime. The write nudge, recall sidecar, and automatic writers are follow-up consumers of this package and `dsh-memory`.
- **No idle refresh** — committed memory changes are projected only at the next top-level pre-step; an idle session wakes for no memory message.
- **No recall injection** — this package does not run a model judge or deliver proactive reminders.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
