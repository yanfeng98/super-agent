---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-14-persistent-mode

[English](2026-12-14-persistent-mode.md) | 中文

## 概述

为持久续跑模式新增只存在于日志的 `persistent/mode` 事件以及 `persistent` 与 `persistent-mode` 消息来源，并记录无上限的连接重试和标题请求消息变体。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-12-14-persistent-mode
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-25-latest-reminder-source"
    after: "56af5d096fb9188bdbf692ee74ea3f213c7f5e24a52f8054c09b417a5d5424f6"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-25-latest-reminder-source"
    after: "dfe772c7d36cb1491212354251dac00e223f71c8510bd0e466016ccc9f500b57"
    decision: same-version
  - root: "event:llm/retry"
    previous: "2026-09-14-image-offload"
    after: "8dcdad8d762425088c611d90ff44df706e58b107083b0394fc4cb3b25b524cba"
    decision: same-version
  - root: "event:persistent/mode"
    previous: null
    after: "ab4b74904ddb274b60426929eded0b8659171eb36e58a2bb3630e4a67f83f0e9"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-25-latest-reminder-source"
    after: "f915e42878427dbaef0c0980f89f65ca8122459d1adc36551e78380fb04c784b"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-25-latest-reminder-source"
    after: "b83bf765f0efd741a5c080bfbae5cceeb1981f6f0b1c7ee3bba1a6db5f8ced97"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

没有 `persistent/mode` 的日志表示模式关闭，因此已有日志保持原义；早于该事件的构建会拒绝携带它的日志，而不是部分解释其必需按读取声明的类型。`persistent` 与 `persistent-mode` 是 `user/message`、`developer/message` 与收件箱插入上的新判别式：早于该模式的构建会拒绝此类日志，而既有来源保持原义。只有 `persistent` 来源携带正数轮次，自动续跑归属于它而不是人。`llm/retry` 在连接链无上限时可以省略 `maxRetries`；该重试记录只用于诊断，没有任何对话状态从该上限派生，因此看到旧可选字段的较旧读取器保持原有行为。`session/title-llm-request.messages[]` 在一个只存在于日志、从不作为对话状态回放的预分发记录中新增了一个消息变体。保持会话格式版本是安全的，因为每个新判别式都会强制拒绝，且没有既有判别式改变含义；不添加迁移或降级支持。

<a id="verification"></a>
## 验证

pnpm exec vitest run --maxWorkers=2 packages/persistent/persistent-mode packages/persistent/persistent-round-driver：135 个测试通过；DSH_SNAPSHOT=replay pnpm exec vitest run --config vitest.snapshot.config.ts snapshots/sdk/sdk.snapshot.ts -t persistent-continuation：1 个测试通过，覆盖策略、预算上下文、等待与完成操作以及一次自动续跑；记录后运行 pnpm run verify-persistence-changes，并用 pnpm run doc-sync 运行完整文档门禁。

<a id="dev-note"></a>
## 开发备注

无。
