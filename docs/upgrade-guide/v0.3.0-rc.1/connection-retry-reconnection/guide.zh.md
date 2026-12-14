---
kind: upgrade-guide
description: "normal 重试策略现在会无尝试上限地持续重连连接丢失失败，并默认重试 `STREAM_CLOSED`。"
---

# 连接失败改为重连，不再直接结束轮次

[English](guide.md) | 中文

## 变更

`mode: normal` 的提供方 `retryPolicy` 过去对所有符合条件的失败使用同一个有限预算。省略配置时最多重试五次、退避从 500 毫秒到 10 秒，且 `STREAM_CLOSED` 完全不会重试，因此弱网下预算可能在大约 15 秒内耗尽，并以传输错误结束轮次。

normal mode 现在拥有两个预算。临时提供方失败仍使用有限的 `maxRetries` 预算。连接丢失失败（`TRANSPORT` 与 `STREAM_CLOSED`）使用独立的 `connection` 节奏：从 5 秒开始、最高 60 秒，并持续重连直到请求成功、轮次被取消或插件被释放。`STREAM_CLOSED` 加入默认 `retryableCodes`。

受影响：任何在提供方 `retryPolicy` 中设置 `mode: normal` 并依赖 `maxRetries` 限制网络重试的 profile，以及任何期望 `STREAM_CLOSED` 失败结束轮次的自动化。

## 迁移

1. 若要为连接丢失失败保留原先的有限行为，在该提供方的 `retryPolicy` 中设置连接预算：

   ```yaml
   retryPolicy:
     mode: normal
     connection:
       unbounded: false
       maxRetries: 5
   ```

2. 若要停止重试提前结束的流，从该策略的 `retryableCodes` 中移除 `STREAM_CLOSED`。
3. 用不可达端点发起请求确认：`unbounded` 保持 `true` 时轮次停留在**等待重试模型请求**；设为 `false` 时会在 `maxRetries` 次重连后结束。
