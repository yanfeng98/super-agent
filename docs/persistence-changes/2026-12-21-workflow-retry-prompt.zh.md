---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-21-workflow-retry-prompt

[English](2026-12-21-workflow-retry-prompt.md) | 中文

## 概述

记录工作流节点状态新增的可选 `prompt` 字段，使重试时编辑的提示词可从会话日志重建，并在恢复后继续使用。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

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
## 兼容性

该字段为可选，附加在同版本的 `workflow/node` 与 `workflow/run` 载荷中。忽略未知对象字段的旧读取器保持原有解释；工作流投影在字段存在时折叠它，早期事件不受影响。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/experimental/workflow/tests --maxWorkers=2：62 项测试通过；pnpm exec tsc-compat -b packages/experimental/workflow/tsconfig.json：通过；pnpm run gen-persistence-catalog：重新生成目录与已知事件类型。

<a id="dev-note"></a>
## 开发备注

无。
