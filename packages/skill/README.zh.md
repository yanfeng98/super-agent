---
description: "skill（技能）组地图：由提供方发现并经会话目录与 skill 工具加载的可复用 agent（智能体）指令，供浏览本组的用户与维护者阅读。"
kind: "package-group"
---

# skill/ — skill 能力家族

[English](README.md) | 中文

## 概述

skill 家族让 agent 和用户仅在需要时发现并加载可复用的任务指令。使用 `skill/` 把多个提供方的目录合并到同一名称下；需要从项目、自定义或用户目录发现 skill 时选择 `skill-filesystem`，需要 Word、PowerPoint 和 Excel 工作流时选择 `skill-office`。内置的 `skill-engineering` 提供工程工作流技能，`skill-superagent` 提供 Superagent 交接技能；`skill-rust-anything` 与 `skill-fast-anything` 分别提供各自的移植技能。需要让模型获得排序且持久的会话目录、通过 `skill` 工具加载完整指令，或接受 `/name` 直接调用时，请添加 `tool-skill`。不同来源生成相同的模型可见格式，启用模型访问前必须配置至少一个来源。

## 目录

- [包](#packages)
- [相关文档](#related-documentation)
- [开发备注](#dev-note)

-----

<a id="packages"></a>
## 包

| 包 | 职责 | ctx 键 |
|---|---|---|
| [`skill/`](skill/README.zh.md) | 合并任意提供方的 skill 目录、并按名称解析出胜出 skill 的注册表 | `ctx.skills` |
| [`skill-filesystem/`](skill-filesystem/README.zh.md) | 从项目、自定义与用户目录发现 skill，并监视其变更 | 注册到 `ctx.skills` |
| [`skill-engineering/`](skill-engineering/README.zh.md) | 附带内置的工程工作流技能：拷问、spec 与工单、TDD、代码评审与领域建模 | 注册到 `ctx.skills` |
| [`skill-superagent/`](skill-superagent/README.zh.md) | 提供内置的 `eng-to-superagent` 技能：把已确认的 spec 与工单整理成 Superagent 交接清单 | 注册到 `ctx.skills` |
| [`skill-office/`](skill-office/README.zh.md) | 随包提供 Word、PowerPoint 和 Excel 工作流及文件结构检查 | 注册到 `ctx.skills` |
| [`skill-rust-anything/`](skill-rust-anything/README.zh.md) | 提供内置的 `dsh-rust-anything` 技能：把代码验证性地按单元迁移到 Rust | 注册到 `ctx.skills` |
| [`skill-fast-anything/`](skill-fast-anything/README.zh.md) | 提供内置的 `dsh-fast-anything` 技能：把应用的热点函数移植到 Rust 并验证 | 注册到 `ctx.skills` |
| [`skill-craft-anything/`](skill-craft-anything/README.zh.md) | 提供内置的 `dsh-craft-anything` 技能：对已发布软件做证据优先的调查 | 注册到 `ctx.skills` |
| [`skill-rea/`](skill-rea/README.zh.md) | 提供内置的 `dsh-rea` 技能：面向二进制、应用与运行时行为的证据优先逆向工程流程 | 注册到 `ctx.skills` |
| [`skill-game-studio/`](skill-game-studio/README.zh.md) | 按需开启的游戏创作、专业角色委派与试玩工作流，并公开一个随包实现配方条目（76 个引擎、学科、类型与发行主题） | 注册到 `ctx.skills` |
| [`skill-threejs/`](skill-threejs/README.zh.md) | 提供内置的 three.js 能力：在场景、程序化世界与技法之间路由的路由条目、随包场景库中每个场景各自的条目，以及 `dsh-img2threejs` 重建条目 | 注册到 `ctx.skills` |
| [`tool-skill/`](tool-skill/README.zh.md) | 发布会话 skill 目录与面向模型的 `skill` 加载工具 | 注册到 `ctx.tools` |
| [`tool-workspace-dependencies/`](tool-workspace-dependencies/README.zh.md) | 为 Desktop 与 SDK 载体报告内置 Office 解释器路径和版本 | 注册到 `ctx.tools` |

-----

<a id="related-documentation"></a>
## 相关文档

先从子系统参考了解共享词汇，再阅读 Agent Note 了解设计依据。

- [skill 子系统参考](../../docs/subsystems/skills.zh.md)——注册表、提供方约定、本地发现优先级，以及目录与工具。
- [skill 调用策略 参考](skill/README.zh.md)——模型与用户调用控制。

-----

实验性可选能力见 [`skill-badge`](../experimental/skill-badge/README.zh.md)。

<a id="dev-note"></a>
## 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
