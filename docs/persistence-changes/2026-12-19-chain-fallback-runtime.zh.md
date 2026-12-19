---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-19-chain-fallback-runtime

[English](2026-12-19-chain-fallback-runtime.md) | 中文

## 概述

新增 `model/fallback-switch` Session 事件、仅用于归属的 `model-fallback` 消息来源类型，以及 always mode `llm/retry` 记录上的可选 `maxRetries` 字段。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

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
## 兼容性

已有日志仍然有效且不变。新读取器把 `model/fallback-switch` 折叠进 `modelSelection` 投影的当前回退条目与最近切换事实，将 `model-fallback` 提示来源作为普通已记录用户上下文暴露，并同时接受带与不带 `maxRetries` 的旧 `llm/retry` 记录。较旧的 V4 读取器会保留未知的仅归属消息来源类型及其上下文，但会在执行、变更或尾部修复前拒绝未识别的必需 `model/fallback-switch` 事件；不含该功能的日志无需重写。Session 头仍为 V4。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/core/agent/tests/model-selection.spec.ts packages/core/agent-loop/tests/fallback-chain-runtime.spec.ts packages/core/agent-loop/tests/fallback-chain-choice.spec.ts packages/llm/llm-retry/tests/retry.spec.ts packages/compaction/compaction-basic/tests/compaction-basic.spec.ts：通过。pnpm run verify-persistence-changes：已记录并验证。

<a id="dev-note"></a>
## 开发备注

无。
