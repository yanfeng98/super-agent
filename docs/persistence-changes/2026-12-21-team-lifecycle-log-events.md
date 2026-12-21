---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-21-team-lifecycle-log-events

English | [中文](2026-12-21-team-lifecycle-log-events.zh.md)

## Summary

Add four log-only Team lifecycle events: team/definition, team/shutdown/request, team/shutdown/approve, and team/shutdown/reject.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-21-team-lifecycle-log-events
baseline: false
changes:
  - root: "event:team/definition"
    previous: null
    after: "7d6900d3e50b16ee24ccb5795d4a07dafa88c0726614b3738bf351c6f4e15c07"
    decision: same-version
  - root: "event:team/shutdown/approve"
    previous: null
    after: "79198deafe952bfc4b1ef624a440025512514630fc9af07ad85eb2f32a2d7275"
    decision: same-version
  - root: "event:team/shutdown/reject"
    previous: null
    after: "b625b2fb78101ae639d59673f70dcf1b8d7e527b7ed6480df5aa9ca2508e208b"
    decision: same-version
  - root: "event:team/shutdown/request"
    previous: null
    after: "d6d1c2cdd3a5f405899099fbef61c36cbf7e46876ff1ca334f5130c70988e7f6"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Existing Session logs contain none of these event types and replay unchanged. Current readers already know the four new required-on-read types through the generated event vocabulary; older readers would refuse logs that contain them, so this is a same-version addition rather than a reinterpretation of any prior payload. The Team projection folds the events into optional definition and shutdown fields; absent fields preserve historical meaning. No committed event generation is rewritten and no writer version changes.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/team/agent-team/tests/lifecycle.spec.ts packages/team/agent-team/tests/projection-events.spec.ts packages/team/agent-team/tests/team.spec.ts: 74 tests passed, including full replay and old-checkpoint suffix equivalence for the new events.

<a id="dev-note"></a>
## Dev Note

None.
