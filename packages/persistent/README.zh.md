---
description: "persistent/ 包组地图：持续续行模式，让 Web 会话在每次回答后继续处理已授权的后续工作，供使用和了解该包组的读者导航。"
kind: "package-group"
---

# persistent/ — 持续续行模式

[English](README.md) | 中文

## Summary

`persistent/` 包组提供持续续行模式：一种可选、按会话生效的 Web 模式，agent 在回答之后可以继续处理直接支撑已完成工作的后续事项，且不超出用户已经授予的权限。模式记录到日志，能跨恢复与 fork 存活；每次运行受可续期的实际时间预算与可选续行上限约束，模型用有界等待动作控制节奏，并显式声明完成。该包组包含两个包：`persistent-mode` 拥有模式与其运行，`persistent-round-driver` 调度自动后续轮次；Web 应用同时组合二者。

## Table of Contents

- [Packages](#packages)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

-----

<a id="packages"></a>
## Packages

一个包提供模式、运行、命令与面向模型的动作；另一个调度自动续行。子系（subsystem）参考拥有完整契约。

| Package | Role | ctx key |
|---|---|---|
| [`persistent-mode/`](persistent-mode/README.zh.md) | 提供持续续行模式：`/persistent` 进入与离开，有界运行携带策略与预算，`persistent_wait`/`persistent_done` 控制节奏并结束工作 | `ctx.persistentMode` |
| [`persistent-round-driver/`](persistent-round-driver/README.zh.md) | 在每个正常轮次之后调度一次带来源的自动续行，并对人类输入、计划模式与待命目标保持实时优先级 | 无 |

-----

<a id="related-documentation"></a>
## Related documentation

先读子系参考了解模式与运行语义，再读包参考了解配置与模型体验。

- [持续模式子系参考](../../docs/subsystems/persistent-mode.zh.md) —— 仅记日志的模式状态、进程内运行与预算、命令与两个动作。
- [持续模式包](persistent-mode/README.zh.md) —— 配置、扩展点与已知限制。
- [持续轮次驱动](persistent-round-driver/README.zh.md) —— 延迟、优先级复查与自动续行提示。

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
