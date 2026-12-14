# Agent Note: 移除游戏工作室的别名命令

Status: implemented

[English](2026-12-14-remove-game-studio-alias-commands.md) | 中文

## 问题

[单入口融合](../process/2026-12-13-one-model-visible-game-studio-entry.zh.md) 让二十九个非入口的游戏工作室正文保持用户可调用，以维持已发布的 `/game-studio-*` 与 `threejs-*` 命令。请求人只要新入口：这些兼容命令让每个启用的 profile 的命令菜单仍保留二十九个旧名字，也把融合已经收拢的文档面重新拆开。

## 决策

`game-studio` 成为 bundle 中唯一可调用的技能。其余二十九个正文在原有的 `disable-model-invocation: true` 旁声明 `user-invocable: false`，因此仍作为入口的随包参考注册，而命令目录与模型目录都只列出一个技能。入口、路由记录、provider、随包署名与 parity 统计不变；被选中的工作流仍从其随包 `SKILL.md` 读取。

## 备选方案

**保留兼容命令。** 融合为熟悉旧名字的人选择了它，但请求人要求单一入口，而这些别名正是让菜单保留二十九个名字的那层表面。

**注销二十九个正文。** 合并目录只会列出一个技能，但 provider 将不再校验随包正文，两个随包家族记录（`dsh-game-studio-craft` 与 `dsh-game-studio-implementation`）也会指向不再发布任何内容的 provider。只保留参考正文的注册方式同时保住了两者。

**把所有流程内联进入口正文。** 一个常载正文会携带全部二十九个流程，而不是按需读取，这正是融合用参考读取避免的代价。

## 后果

人们失去旧命令：`/game-studio-combat` 及其同类现在只是普通文本，组合工作流都从 `/game-studio` 进入。模型仍只看到一个技能。每个流程仍只有一份随包副本，缺失或无效的正文仍会在加载时报告，随包署名仍保留在目录数据中。注册表会保留二十九个不可调用技能，这是让这些正文继续由拥有其署名与校验的 provider 持有的代价。
