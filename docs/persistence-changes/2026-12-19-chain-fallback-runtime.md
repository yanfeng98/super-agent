---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-19-chain-fallback-runtime

English | [中文](2026-12-19-chain-fallback-runtime.zh.md)

## Summary

Adds the model/fallback-switch Session event, the attribution-only model-fallback message source kind, and an optional maxRetries field on always-mode llm/retry records.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-19-chain-fallback-runtime
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-12-18-tool-recovery-source"
    after: "fd2c052c765b985472cca59832a70950030b0cc9fb566278a63e3a10c59401d5"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-12-18-tool-recovery-source"
    after: "66c288d22ece15230a52792bfadd18b678f0f65fe52785dfe545ed98bb292e27"
    decision: same-version
  - root: "event:llm/retry"
    previous: "2026-12-14-persistent-mode"
    after: "99da0983f03216b21b76aba875d5b9de5814b9114ceffac59c10a65a430c5a57"
    decision: same-version
  - root: "event:model/fallback-switch"
    previous: null
    after: "714ba3f44092650a3420f24496fe6cde96949dd66fff5b35fc07b6cc4b4bd0f1"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-12-18-tool-recovery-source"
    after: "0d233078335a05f0318d853e463786e6cfca088a3c51b13a7198012c2210703e"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-12-18-tool-recovery-source"
    after: "e1c204361b6e158e5da77ab3ed5986bd279b350c7e01329f12b9fdd095fc048e"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Existing logs remain valid and unchanged. New readers fold model/fallback-switch into the modelSelection projection as the active fallback entry and latest switch facts, expose the model-fallback notice source as ordinary logged user context, and accept both maxRetries-bearing and legacy llm/retry records. Older V4 readers preserve unknown attribution-only message source kinds and their context, but refuse the unrecognized required model/fallback-switch event before execution, mutation, or tail repair; feature-free logs need no rewrite. The Session header remains V4.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/core/agent/tests/model-selection.spec.ts packages/core/agent-loop/tests/fallback-chain-runtime.spec.ts packages/core/agent-loop/tests/fallback-chain-choice.spec.ts packages/llm/llm-retry/tests/retry.spec.ts packages/compaction/compaction-basic/tests/compaction-basic.spec.ts: passed. pnpm run verify-persistence-changes: recorded and verified.

<a id="dev-note"></a>
## Dev Note

None.
