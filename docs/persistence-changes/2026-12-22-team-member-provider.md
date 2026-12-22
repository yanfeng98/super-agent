---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-22-team-member-provider

English | [中文](2026-12-22-team-member-provider.zh.md)

## Summary

Add the optional `provider` field to `TeamMemberSpec`, which the `team/definition` event persists for named team member seeds.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-22-team-member-provider
baseline: false
changes:
  - root: "event:team/definition"
    previous: "2026-12-21-team-lifecycle-log-events"
    after: "b787033e17bcf5982865019cbc414eb93970fb80863b0cf4e112e1ee3993a735"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Existing logs have no `provider` field and keep the previous member shape; current readers treat it as optional, so same-version replay is unchanged. A seed that declares both `provider` and `model` passes them to the subagent tool together.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/team/agent-team/tests/definitions.spec.ts packages/team/agent-team/tests/lifecycle.spec.ts packages/team/agent-team/tests/projection-events.spec.ts: 54 tests passed, including strict definition parsing and replay.

<a id="dev-note"></a>
## Dev Note

None.
