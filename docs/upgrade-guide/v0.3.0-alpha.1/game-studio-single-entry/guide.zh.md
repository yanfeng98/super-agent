---
kind: upgrade-guide
description: "`@deepseek-ai/dsh-skill-game-studio` 不再发布二十九个 `/game-studio-*` 与 `/threejs-*` 命令；`/game-studio` 是唯一的游戏工作室命令。"
---

# 游戏工作室只发布一个命令

[English](guide.md) | 中文

## 变更

启用游戏工作室 bundle 时，过去会注册三十个技能：十九个工作室工作流、十个 Three.js 手工艺技能与一个实现条目。其中只有 `game-studio` 对模型可见，其余二十九个仍可由人通过各自的 `/game-studio-*` 与 `threejs-*` 命令调用。

现在 bundle 只发布一个命令 `/game-studio`。那二十九个流程仍作为随包正文保留，入口在选中工作流时以文件方式读取它们；它们不再是可由人调用的命令，也不再是模型可加载的技能。正文、署名与 parity 统计保持不变。

受影响范围：启用 `@deepseek-ai/dsh-skill-game-studio` 的 profile，以及点名了已移除命令的人、提示词、预设或自动化。

## 迁移

1. 在提示词、预设、脚本和习惯中，把 `/game-studio-combat`、`/threejs-game-director` 等已移除命令替换为 `/game-studio`；入口会按已记录阶段路由到同一个流程。
2. 不需要修改任何 `cordis.yml` 键或配置值。挂载本 bundle 的 profile 保持原样；禁用时仍会一并移除入口与所有随包正文。
3. 在启用 bundle 的情况下启动 Session，确认命令目录与模型目录都只列出 `game-studio`。确认输入 `/game-studio-combat` 现在只作为普通文本保留。
