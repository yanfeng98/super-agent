---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-22-team-broadcast-log-event

[English](2026-12-22-team-broadcast-log-event.md) | 中文

## 概述

新增一个 log-only 团队事件 team/broadcast，记录负责人一对多消息的标识、发送者、在线目标与正文。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-12-22-team-broadcast-log-event
baseline: false
changes:
  - root: "event:team/broadcast"
    previous: null
    after: "6fb1ac406616ee2cc1cb5fae2331cfb6775adaee8066dba455a9da9ea0c421f0"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

既有 Session 日志不含 team/broadcast 事件，重放保持不变。当前读者通过生成的事件词表识别这个新的 required-on-read 类型；旧读者会拒绝含该类型的日志，因此这是同版本新增，而非对既有载荷的重新解释。Team projection 忽略该事件，重放状态不变，也不改写任何已提交的世代。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/team/tool-agent-team/tests/tool-team.spec.ts（51 项）与 pnpm exec vitest run packages/team/agent-team/tests/lifecycle.spec.ts packages/team/agent-team/tests/projection-events.spec.ts packages/team/agent-team/tests/team.spec.ts（74 项）：共 125 项通过，覆盖 lead-only 拒绝、排除发送者、fire-and-forget 投递、日志事件记录与重放不变。

<a id="dev-note"></a>
## 开发备注

无。
