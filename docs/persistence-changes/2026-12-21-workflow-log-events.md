---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-21-workflow-log-events

English | [中文](2026-12-21-workflow-log-events.zh.md)

## Summary

Add log-only workflow/run and workflow/node session events for opt-in workflow runs, and acknowledge the ultrawork event roots already present on this branch base.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-21-workflow-log-events
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-12-19-chain-fallback-runtime"
    after: "0425f8e2e9d05628bebacb898cfecf2bc39d803e1604c3eb739309649fbd1842"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-12-19-chain-fallback-runtime"
    after: "33223de3b5537df2d165f05c2e1b2900a242c61a481e2ac201cbb2e0f5ceda16"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-12-19-chain-fallback-runtime"
    after: "8322788d99fe6eeb606b2ad6ecb8c10f8d17ac0750b9ae9f78ba0156b9932c17"
    decision: same-version
  - root: "event:ultrawork/mode"
    previous: null
    after: "876f0255badd0dffbfb2c4a5b18aab71612e64906385888587a7f4ab46bd3906"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-12-19-chain-fallback-runtime"
    after: "80d3046184a9dfc44db3341170cf4a25ee23e0cd10b9357cba610a5a263a7b44"
    decision: same-version
  - root: "event:workflow/node"
    previous: null
    after: "5f6bdd26b2df91701f404be8933409b0e006a1a2216b07b01b56d3dba4dce120"
    decision: same-version
  - root: "event:workflow/run"
    previous: null
    after: "862ff85ef4e9ec849ce69e71885c925e9dfdca8580c5340705ba725e93dd87d3"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Both workflow event types are log-only, carry complete post-change state, and are folded by a host-only projection; they never derive a model message. Older readers that do not know a required event refuse it before execution, which is the documented same-version behavior for a new ordinary event type. The ultrawork roots and source variants were already present in the branch base and are acknowledged here without changing their interpretation.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/experimental/workflow/tests --maxWorkers=2: 26 tests passed; pnpm exec tsc -b packages/experimental/workflow/tsconfig.json: clean; pnpm run gen-persistence-catalog: regenerated catalogs and known event types.

<a id="dev-note"></a>
## Dev Note

None.
