# Agent Note: 务实补齐六项缺口而非追求 Team Mode 特性等价

Status: implemented

[English](2026-12-21-fill-six-gaps-pragmatically-rather-than-pursue-team-mode-feature-parity.md) | 中文

## 问题

team-mode-capability-verification.zh.md 列出 DSH Agent Teams 与 oh-my-openagent Team Mode 之间的九项能力缺口。部分是 DSH 真正的缺口，另一些是 DSH 有意的不同设计：Web 只读任务面板替代 tmux 可视化、会话日志持久化替代逐消息原子文件与崩溃回收、单进程共享 checkout 替代按成员 worktree。请求『团队模式补齐』没有说明补哪些缺口、目标是否为特性等价，因此在设计前先与请求人确认了范围与目标。

## 决策

补齐六项缺口：命名团队定义、生命周期工具与关闭握手、团队级可配置边界、lead 广播、团队诊断、提示词关闭契约。明确排除 tmux 可视化、逐消息邮箱语义与按成员 worktree 隔离；worktree 暂缓为未定方向。不新增 team_delete，也不追求与 oh-my-openagent Team Mode 特性等价。目标是保留 DSH 架构的务实补齐：一个树身份、持久会话日志、实时 Agent 权威与共享 checkout。

## 备选方案

- **追求与 oh-my-openagent Team Mode 完全特性等价。** 否决：那会重新引入 tmux pane、逐消息原子文件与崩溃回收、按成员 worktree，每一项都在替换 DSH 有意的设计选择，并与已确认的『保留 DSH 架构』目标相悖。
- **补齐全部九项缺口、不做排除。** 否决：请求人确认 tmux 与邮箱语义是 DSH 有意的差异、worktree 暂缓，强行纳入会引入不需要的表面。
- **只加工具、跳过定义与提示词层。** 否决：请求人确认命名定义、边界、诊断与提示词契约都在范围内；只做工具会让生命周期与权威协调缺乏定义。

## 后果

交付的表面补齐六项已确认缺口，同时不改变 DSH 的协调原语与持久化模型。从 oh-my-openagent Team Mode 迁移的用户不会得到 tmux pane、逐消息崩溃恢复或 worktree 隔离；这些是记录在案的差异，而非静默遗漏。未来若要求被排除的缺口，必须显式重开范围；核实文档与本决定记录说明每项排除都是有意为之。
