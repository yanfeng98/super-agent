---
description: "Package map for the memory group: user-private per-workspace Markdown and Git memory repositories, the model-facing memory tool, and pinned committed-memory projections."
kind: "package-group"
---

# memory/ — Workspace memory repositories and session integration

English | [中文](README.zh.md)

## Summary

The `memory/` group provides an optional, user-private workspace memory capability. Each workspace identity owns a Markdown-and-Git repository under the DSH user directory; only committed `HEAD` notes are authoritative. The service package owns identity resolution, note validation, commit serialization, search, and projection compilation. The session package registers the `memory` tool and injects one pinned baseline or bounded update into top-level sessions, while subagents receive the tool only when their composition exposes it and never receive projections. The packages are mounted per profile and are not part of a default profile composition.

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
| [`memory-session/`](memory-session/README.md) | Model-facing `memory` tool and pinned baseline/update projection messages for top-level sessions | — |

-----

<a id="related-documentation"></a>
## Related documentation

- [Memory service](memory/README.md) — configuration, repository contract, note format, and projection budgets.
- [Memory session integration](memory-session/README.md) — tool operations, session projection semantics, and model experience.
- [Memory subsystem](../../docs/subsystems/memory.md) — service boundary, identity, committed notes, and projection ownership.
- [Generated configuration catalog](../../docs/config-catalog.md#deepseek-aidsh-memory) — every accepted memory service configuration field.
- [Generated tool catalog](../../docs/tool-catalog.md#deepseek-aidsh-memory-session) — the exact `memory` tool definition the model receives.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
