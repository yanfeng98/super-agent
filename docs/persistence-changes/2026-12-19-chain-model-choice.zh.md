---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-19-chain-model-choice

[English](2026-12-19-chain-model-choice.md) | 中文

## 概述

新增携带所选回退链标识符的 model/chain-selection Session 事件。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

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
## 兼容性

仅含普通 model/selection 事件与请求头的既有日志保持有效且不变。新读取器把 model/chain-selection 折叠为 modelSelection.pending 中的回退链选择（{ kind: 'fallback-chain', chainId }），并使其在普通请求头之间保持选中，以 lastUsed 暴露当前实际条目、以 next 暴露回退链选择。较旧读取器把未识别的必需事件类型视为不可安全跳过，在执行、修改或尾部修复前拒绝包含该事件的日志；不含此特性的日志无需重写。Session 头仍为 V4。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/core/agent/tests/model-selection.spec.ts packages/core/agent-loop/tests/fallback-chain-choice.spec.ts packages/subagent/subagent/tests/model-selection-lifecycle.spec.ts：通过。旧日志、重新加载与回退链选择断言覆盖普通与回退链选择。

<a id="dev-note"></a>
## 开发备注

无。
