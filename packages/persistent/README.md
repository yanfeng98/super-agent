---
description: "Package map for the persistent group: the persistent continuation mode that keeps a Web session working on authorized follow-ups after each answer, for users and maintainers navigating the group."
kind: "package-group"
---

# persistent/ — persistent continuation mode

English | [中文](README.zh.md)

## Summary

The `persistent/` group provides persistent continuation mode: an opt-in, session-scoped Web mode in which the agent may keep working after an answer on follow-ups that directly support the completed work, within the authority the person already granted. The mode is logged and survives resume and fork; each run is bounded by a renewable wall-clock budget and an optional continuation cap, and the model paces itself with a bounded wait action and declares completion explicitly. The group contains two packages: `persistent-mode` owns the mode and its run, and `persistent-round-driver` schedules the automatic follow-up turns; the Web application composes both.

## Table of Contents

- [Packages](#packages)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

-----

<a id="packages"></a>
## Packages

One package provides the mode, run, command and model-facing actions; the other schedules automatic continuation. The subsystem reference owns the exhaustive contracts.

| Package | Role | ctx key |
|---|---|---|
| [`persistent-mode/`](persistent-mode/README.md) | Provides persistent continuation mode: `/persistent` enters and leaves it, a bounded run carries the policy and budget, and `persistent_wait`/`persistent_done` pace and finish the work | `ctx.persistentMode` |
| [`persistent-round-driver/`](persistent-round-driver/README.md) | Schedules one attributed automatic continuation after each normal turn, with live precedence over human input, plan mode and an armed goal | none |

-----

<a id="related-documentation"></a>
## Related documentation

Start with the subsystem reference for the mode and run semantics, then read the package reference for its configuration and model experience.

- [Persistent mode subsystem reference](../../docs/subsystems/persistent-mode.md) — the log-only mode state, the process-local run and budget, the command and the two actions.
- [Persistent mode package](persistent-mode/README.md) — configuration, extension points and known limitations.
- [Persistent round driver](persistent-round-driver/README.md) — the delay, the precedence re-checks and the automatic continuation prompt.

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
