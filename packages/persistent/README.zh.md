---
description: "persistent/ 包组地图：持续续行模式，让 Web 会话在每次回答后继续处理已授权的后续工作，供使用和了解该包组的读者导航。"
kind: "package-group"
---

# persistent/ — 持续续行模式

[English](README.md) | 中文

## Summary

`persistent/` 包组提供持续续行模式：一种可选、按会话生效的 Web 模式，agent 在回答之后可以继续处理直接支撑已完成工作的后续事项，且不超出用户已经授予的权限。模式记录到日志，能跨恢复与 fork 存活；每次运行受实际时间预算与续行上限约束，模型用有界等待动作控制节奏，并显式声明完成。该包组包含一个包 `persistent-mode`；负责调度自动轮次的同会话续行驱动另行组合。

## Table of Contents

- [Packages](#packages)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

-----

<a id="packages"></a>
## Packages

一个包提供模式、运行、命令与面向模型的动作；子系（subsystem）参考拥有完整契约。

| Package | Role | ctx key |
|---|---|---|
| [`persistent-mode/`](persistent-mode/README.zh.md) | 提供持续续行模式：`/persistent` 进入与离开，有界运行携带策略与预算，`persistent_wait`/`persistent_done` 控制节奏并结束工作 | `ctx.persistentMode` |

-----

<a id="related-documentation"></a>
## Related documentation

先读子系参考了解模式与运行语义，再读包参考了解配置与模型体验。

- [持续模式子系参考](../../docs/subsystems/persistent-mode.zh.md) —— 仅记日志的模式状态、进程内运行与预算、命令与两个动作。
- [持续模式包](persistent-mode/README.zh.md) —— 配置、扩展点与已知限制。

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
