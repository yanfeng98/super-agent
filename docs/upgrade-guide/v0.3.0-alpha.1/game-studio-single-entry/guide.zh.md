---
kind: upgrade-guide
description: "`@deepseek-ai/dsh-skill-game-studio` 现在只向模型发布 `game-studio` 技能；其余二十九个正文仍作为用户可调用的命令保留。"
---

# Game Studio 只发布一个模型可见技能

[English](guide.md) | 中文

## 变更

启用 Game Studio bundle 时，过去会注册三十个模型可调用技能：十九个工作室工作流、十个 Three.js 手工艺技能与一个实现条目。模型要依据各自的描述从中选择。现在只有 `game-studio` 入口对模型可见，其描述列出七个阶段。入口为已记录阶段选择一个工作流，并把该工作流的随包正文作为文件参考读取。

其余二十九个正文仍被注册且用户可调用。其 frontmatter 声明 `disable-model-invocation: true`，已发布的 `/game-studio-*` 与 `threejs-*` 命令仍加载与之前相同的完整流程，正文、署名与 parity 统计保持不变。禁用 bundle 时仍会一并移除入口、别名及其参考。

受影响范围：启用 `@deepseek-ai/dsh-skill-game-studio` 的 profile，以及期望模型按名称发现某个隐藏技能的提示词、预设或自动化。

## 迁移

1. 将期望模型自行加载隐藏技能（例如 `game-studio-combat`）的指令改为 `/game-studio` 或已发布的别名命令。入口会路由到同一个正文；直接使用命令仍注入该正文。
2. 不需要修改任何 `cordis.yml` 键或配置值。覆盖随包正文的 profile 必须在其 frontmatter 中保留 `disable-model-invocation: true`；移除该标志会让正文重新暴露到模型目录。
3. 在启用 bundle 的情况下启动 Session，确认可用技能列表只含 `game-studio` 这一个 Game Studio 条目，而 `/game-studio-combat` 仍加载其流程。再禁用 bundle，确认入口、所有别名及其参考均已消失。
