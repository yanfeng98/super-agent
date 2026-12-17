---
description: "Package map for the memory group: user-private per-workspace Markdown and Git memory repositories, the model-facing memory tool, pinned committed-memory projections, and the read-only recall sidecar."
kind: "package-group"
---

# memory/ — Workspace memory repositories and session integration

English | [中文](README.zh.md)

## Summary

The `memory/` group provides optional, user-private workspace memory: one Markdown-and-Git repository per workspace identity under the DSH user directory, authoritative only at committed `HEAD`. The service owns identity, validation, commits, search, projection, configuration, and the `memory` Remote. The session package adds the `memory` tool, `/memory` commands, write nudge, settle hooks, projections, and the reminder message source; the automation package runs the read-only recall sidecar plus isolated-draft reflection and facts extraction workers with validated auto-commit; `ui-memory` adds the page, context blocks, and memory reminder blocks.

## Table of Contents

- [Packages](#packages)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

-----

<a id="packages"></a>
## Packages

| Package | Role | ctx key |
|---|---|---|
| [`memory/`](memory/README.md) | Workspace identity, lazy Markdown-plus-Git repositories, committed note operations, credential screening, and projection rendering | `ctx.memory` |
| [`memory-session/`](memory-session/README.md) | Model-facing `memory` tool, `/memory` commands, write nudge, settle triggers, and pinned baseline/update projection messages for top-level sessions | — |
| [`memory-automation/`](memory-automation/README.md) | Durable reflection and settled-turn facts extraction jobs, the read-only recall sidecar and safe reminder delivery, isolated draft workers, parent validation, and validated auto-commit | `ctx.memoryAutomation` |

-----

<a id="related-documentation"></a>
## Related documentation

- [Memory service](memory/README.md) — configuration, repository contract, note format, and projection budgets.
- [Memory session integration](memory-session/README.md) — tool operations, write nudge, settle triggers, command surface, and model experience.
- [Memory automation](memory-automation/README.md) — reflection and facts extraction worker loops, read-only recall sidecar and reminder delivery, draft validation, durable queue, and failure recovery.
- [Memory subsystem](../../docs/subsystems/memory.md) — service boundary, identity, committed notes, projection ownership, and the Web page Remote.
- [Web memory page](../client/ui-memory/README.md) — sidebar page, editor, optimistic conflicts, memory context blocks, and memory reminder blocks.
- [Generated configuration catalog](../../docs/config-catalog.md#deepseek-aidsh-memory) — every accepted memory service configuration field.
- [Generated tool catalog](../../docs/tool-catalog.md#deepseek-aidsh-memory-session) — the exact `memory` tool definition the model receives.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
