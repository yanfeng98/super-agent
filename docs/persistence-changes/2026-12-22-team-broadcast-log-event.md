---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-22-team-broadcast-log-event

English | [中文](2026-12-22-team-broadcast-log-event.zh.md)

## Summary

Add one log-only Team event, team/broadcast, recording a Lead's one-to-many message with its identity, sender, live targets, and text.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-22-team-broadcast-log-event
baseline: false
changes:
  - root: "event:team/broadcast"
    previous: null
    after: "6fb1ac406616ee2cc1cb5fae2331cfb6775adaee8066dba455a9da9ea0c421f0"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Existing Session logs contain no team/broadcast events and replay unchanged. Current readers recognize the new required-on-read type through the generated event vocabulary; older readers would refuse logs carrying it, so this is a same-version addition rather than a reinterpretation of an earlier payload. The Team projection ignores the event, so replayed state is unchanged and no committed event generation is rewritten.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/team/tool-agent-team/tests/tool-team.spec.ts (51 tests) and pnpm exec vitest run packages/team/agent-team/tests/lifecycle.spec.ts packages/team/agent-team/tests/projection-events.spec.ts packages/team/agent-team/tests/team.spec.ts (74 tests): 125 tests passed, covering lead-only denial, exclusion of the sender, fire-and-forget delivery, log-event recording, and unchanged replay.

<a id="dev-note"></a>
## Dev Note

None.
