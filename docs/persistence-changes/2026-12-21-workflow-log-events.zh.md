---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-21-workflow-log-events

[English](2026-12-21-workflow-log-events.md) | 中文

## 概述

为可选工作流运行新增仅日志的 workflow/run 与 workflow/node 会话事件，并确认分支基线上已有的 ultrawork 事件根。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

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
## 兼容性

两个 workflow 事件均为仅日志事件，承载完整的变更后状态，由仅主机投影折叠，从不派生模型消息。不认识必需事件类型的旧读取器会在执行前拒绝该日志，这是新增普通事件类型的同版本既定行为。ultrawork 相关事件根与来源变体在分支基线中已存在，此处一并确认且不改变其解释。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/experimental/workflow/tests --maxWorkers=2：26 个测试通过；pnpm exec tsc -b packages/experimental/workflow/tsconfig.json：无错误；pnpm run gen-persistence-catalog：已重新生成目录与已知事件类型。

<a id="dev-note"></a>
## 开发备注

无。
