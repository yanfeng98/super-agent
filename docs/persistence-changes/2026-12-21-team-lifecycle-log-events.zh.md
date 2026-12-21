---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-21-team-lifecycle-log-events

[English](2026-12-21-team-lifecycle-log-events.md) | 中文

## 概述

新增四个仅日志的 Team 生命周期事件：team/definition、team/shutdown/request、team/shutdown/approve 与 team/shutdown/reject。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-12-21-team-lifecycle-log-events
baseline: false
changes:
  - root: "event:team/definition"
    previous: null
    after: "7d6900d3e50b16ee24ccb5795d4a07dafa88c0726614b3738bf351c6f4e15c07"
    decision: same-version
  - root: "event:team/shutdown/approve"
    previous: null
    after: "79198deafe952bfc4b1ef624a440025512514630fc9af07ad85eb2f32a2d7275"
    decision: same-version
  - root: "event:team/shutdown/reject"
    previous: null
    after: "b625b2fb78101ae639d59673f70dcf1b8d7e527b7ed6480df5aa9ca2508e208b"
    decision: same-version
  - root: "event:team/shutdown/request"
    previous: null
    after: "d6d1c2cdd3a5f405899099fbef61c36cbf7e46876ff1ca334f5130c70988e7f6"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

已有 Session 日志不含这些事件类型，回放行为不变。生成的事件词汇表已让当前 reader 认识这四个新增的必需读取类型；更早的 reader 会拒绝含这些事件的日志，因此这是同版本新增，而非改写任何既有载荷的含义。Team 投影把这些事件折叠进可选的 definition 与 shutdown 字段，字段缺失时保留历史含义。不重写任何已提交事件代次，也不更改写入版本。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/team/agent-team/tests/lifecycle.spec.ts packages/team/agent-team/tests/projection-events.spec.ts packages/team/agent-team/tests/team.spec.ts：74 个测试通过，包括新事件的完整回放与旧检查点后缀等价性。

<a id="dev-note"></a>
## 开发备注

无。
