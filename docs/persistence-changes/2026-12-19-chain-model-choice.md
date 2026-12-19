---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-19-chain-model-choice

English | [中文](2026-12-19-chain-model-choice.zh.md)

## Summary

Adds the model/chain-selection Session event carrying a selected fallback-chain identifier.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-19-chain-model-choice
baseline: false
changes:
  - root: "event:model/chain-selection"
    previous: null
    after: "2fc754c9ca269b6b9a2ace8b0705c1a32ac6ad8c8a714b2475d8dfd71d5e70ce"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Existing logs with ordinary model/selection events and request headers remain valid and unchanged. New readers fold model/chain-selection into modelSelection.pending as a chain choice ({ kind: 'fallback-chain', chainId }) and keep it selected across ordinary request headers, exposing lastUsed as the active concrete entry and next as the chain choice. Older readers treat the unrecognized required event type as unsafe to skip and refuse a log containing it before execution, mutation, or tail repair; feature-free logs need no rewrite. The Session header remains V4.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/core/agent/tests/model-selection.spec.ts packages/core/agent-loop/tests/fallback-chain-choice.spec.ts packages/subagent/subagent/tests/model-selection-lifecycle.spec.ts: passed. Old-log, reload, and chain-selection assertions cover ordinary and chain choices.

<a id="dev-note"></a>
## Dev Note

None.
