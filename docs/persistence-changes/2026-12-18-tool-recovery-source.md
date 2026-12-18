---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-18-tool-recovery-source

English | [中文](2026-12-18-tool-recovery-source.zh.md)

## Summary

Adds two attribution-only user-message source kinds, `memory` (memory projections and recall reminders) and `tool-recovery` (logged corrective context after failed tool calls).

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-18-tool-recovery-source
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-12-14-persistent-mode"
    after: "25a8c6e50f9685d5544e569bc713b5f9bf5048656f630a4f9c647adf70240539"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-12-14-persistent-mode"
    after: "9a155b177e0c8580425c36568ccdfb8624361e590c2bf434f3940c181232e6b9"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-12-14-persistent-mode"
    after: "2ffd7aa674875cbae6be68763db1d598e3fe17faf87ddcab1d64c33caee6d028"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-12-14-persistent-mode"
    after: "553ec09b1fde3e0e9f46afd557313a911411cef6fe20a2ca1b77b9d3db67f6dc"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Existing logs remain valid because no existing source, message payload, or event field changes. Released V4 readers preserve unknown producer source metadata and message content and render unknown kinds as opaque context; current readers accept every existing source and both new variants. Both kinds are advisory user-role context delivered through ordinary logged user messages, not new control events, so the Session format version remains unchanged.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/guard/recovery/tests/tool-recovery.spec.ts: 8 tests passed. pnpm run verify-persistence-changes: recorded and verified.

<a id="dev-note"></a>
## Dev Note

None.
