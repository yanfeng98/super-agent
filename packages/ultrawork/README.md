---
description: "Package map for the ultrawork group: the opt-in per-agent thorough work mode entered with /ultrawork, for users and maintainers navigating the group."
kind: "package-group"
---

# ultrawork/ — ultrawork work mode

English | [中文](README.zh.md)

## Summary

The `ultrawork/` group provides ultrawork mode: an opt-in, per-agent work mode entered with `/ultrawork`. While it is active, each model request carries one bundled directive that binds codebase reading, detailed todos, existing delegation, real-surface evidence, evidence-carrying commit proposals and completion-only stopping into a single working contract. Entry, exit and state are logged per agent and survive resume, fork and compaction. Ultrawork mode grants no new authority: sandbox, approval, tools, workspace scope and model routing stay unchanged, and every commit still requires the person's approval. The group contains one package, `ultrawork-mode`.

## Table of Contents

- [Packages](#packages)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

-----

<a id="packages"></a>
## Packages

One package provides the whole ultrawork-mode feature.

| Package | Role | ctx key |
|---|---|---|
| [`ultrawork-mode/`](ultrawork-mode/README.md) | Provides ultrawork mode: `/ultrawork` enters, leaves and reports it, and the bundled directive accompanies each request while it is active | `ctx.ultraworkMode` |

-----

<a id="related-documentation"></a>
## Related documentation

Start with the feature spec, then read the package contract.

- [Ultrawork mode subsystem reference](../../docs/subsystems/ultrawork-mode.md) — how ultrawork mode behaves and its command contract.
- Ultrawork mode feature spec `docs/specs/ultrawork-mode/spec.md` — the problem, decisions and acceptance criteria.
- [Ultrawork mode package contract](ultrawork-mode/README.md) — the command, model experience and limitations.

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
