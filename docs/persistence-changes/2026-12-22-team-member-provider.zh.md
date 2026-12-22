---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-22-team-member-provider

[English](2026-12-22-team-member-provider.md) | 中文

## 概述

为 `TeamMemberSpec` 增加可选 `provider` 字段，`team/definition` 事件会为命名团队成员种子持久化该字段。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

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
## 兼容性

已有日志不含 `provider` 字段，仍保持原有成员形态；当前读取方将其视为可选字段，因此同版本回放不受影响。同时声明 `provider` 与 `model` 的种子会把两者一并传给 subagent 工具。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/team/agent-team/tests/definitions.spec.ts packages/team/agent-team/tests/lifecycle.spec.ts packages/team/agent-team/tests/projection-events.spec.ts：54 个测试通过，覆盖严格定义解析与回放。

<a id="dev-note"></a>
## 开发备注

无。
