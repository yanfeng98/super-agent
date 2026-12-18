---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-18-tool-recovery-source

[English](2026-12-18-tool-recovery-source.md) | 中文

## 概述

新增两种仅用于来源归属的用户消息来源类型：`memory`（记忆投影与召回提醒）和 `tool-recovery`（工具调用失败后已记录的纠正提示）。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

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
## 兼容性

现有日志仍然有效，因为既有来源、消息载荷与事件字段均未变化。已发布的 V4 阅读器会保留未知生产者的来源元数据与消息内容，并把未知类型渲染为不透明上下文；当前阅读器接受所有既有来源及两种新变体。两种来源都是通过普通已记录用户消息传递的建议性用户角色上下文，不是新的控制事件，因此 Session 格式版本保持不变。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/guard/recovery/tests/tool-recovery.spec.ts：8 个测试通过。pnpm run verify-persistence-changes：已记录并校验。

<a id="dev-note"></a>
## 开发备注

无。
