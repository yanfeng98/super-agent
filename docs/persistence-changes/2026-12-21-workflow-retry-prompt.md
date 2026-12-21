---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-21-workflow-retry-prompt

English | [中文](2026-12-21-workflow-retry-prompt.zh.md)

## Summary

Record the optional `prompt` field on workflow node state, added so a retry-edited prompt is reconstructable from the session log and survives resume.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-21-workflow-retry-prompt
baseline: false
changes:
  - root: "event:workflow/node"
    previous: "2026-12-21-workflow-log-events"
    after: "c76934a76a776474773c99c8640d3f498533ceba92764a0cba2615c50272ef87"
    decision: same-version
  - root: "event:workflow/run"
    previous: "2026-12-21-workflow-log-events"
    after: "1c478e5b56d0fa315d2c7fc2c767138ae36563a3dd829f38e9474fc49c075844"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

The field is optional and appended to the same-version `workflow/node` and `workflow/run` payloads. Older readers that ignore unknown object fields keep the prior interpretation; the workflow projection folds the field when present and leaves earlier events unchanged.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/experimental/workflow/tests --maxWorkers=2: 62 tests passed; pnpm exec tsc-compat -b packages/experimental/workflow/tsconfig.json: clean; pnpm run gen-persistence-catalog: regenerated catalogs and known event types.

<a id="dev-note"></a>
## Dev Note

None.
