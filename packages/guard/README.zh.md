---
description: "循环卫生 guard 家族的包映射：建议性重复工具提醒、单次工具调用超时策略与失败恢复提示，供选择或组合 guard 的用户与维护者阅读。"
kind: "package-group"
---

# guard/：循环卫生 guard 家族

[English](README.md) | 中文

## 概述

`guard/` 组通过监视常见失败模式来保持 agent loop（智能体循环）高效。`repeat-tool-reminder` 让模型摆脱重复相同工具调用的循环，`timeout-policy` 在声明的工具截止时间触发时返回清晰超时错误，`tool-recovery` 在参数格式错误、无效编辑、过期哈希锚点或补丁被拒后追加简洁的纠正上下文。三者都在 `dsh` 基础组合包中默认启用；组合可以调优或移除它们。

## 目录

- [包](#packages)
- [相关文档](#related-documentation)
- [开发备注](#dev-note)

-----

<a id="packages"></a>
## 包

三个小插件覆盖这些模式；下文每个 README 都说明何时保留、调优或移除它。

| 包 | 提供什么 |
|---|---|
| [`repeat-tool-reminder/`](repeat-tool-reminder/README.zh.md) | 在模型重复完全相同的工具调用时提醒它，使其改变方法或结束任务 |
| [`timeout-policy/`](timeout-policy/README.zh.md) | 为声明了限时的工具调用设置超时，让模型得到清晰错误而不是无限等待 |
| [`recovery/`](recovery/README.zh.md) | 在参数格式错误、无效编辑、过期哈希锚点或补丁被拒后追加已记录的纠正上下文 |

-----

<a id="related-documentation"></a>
## 相关文档

先从工具子系统参考了解工具调用流水线，再看重复提醒的配置与策略背后的超时库。

- [工具子系统参考](../../docs/subsystems/tools.zh.md)——各 guard 依赖的工具调用流水线与决策。
- [生成配置目录](../../docs/config-catalog.zh.md#deepseek-aidsh-repeat-tool-reminder)——重复调用提醒的每个受支持字段。
- [dsh-timeout](../util/timeout/README.zh.md)——共享的超时库，以及 `timeout-policy` 所执行的时序／终止拆分。

<a id="dev-note"></a>
## 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
