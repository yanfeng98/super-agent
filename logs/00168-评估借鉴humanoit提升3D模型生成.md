# 00168 — 评估借鉴 Humanoit 提升 AI 生成 3D 模型能力

- **日期**：2026-12-22
- **背景**：承接工单 `e4dc5ba7849ff67faa0d4bc106935e91`（Humanoit 项目分析）与 `f226c588ca599923218c4459d1c3c0f3`（通用工程机制借鉴评估）。请求人指出当前项目已有游戏相关 skill，希望评估能否借鉴 Humanoit 的做法，让我们的 AI 也能生成高质量的 3D 模型。
- **基线**：Humanoit `main` 分支 2026-12-22 快照；本仓库 `dsh-img2threejs`（含 GLB 角色管线与角色插件）、`threejs-3d-generator`、`threejs-image-generator`、Game Studio 与 Superagent 评审机制。
- **范围**：仅产出评估文档 [`humanoit-3d-generation-evaluation.zh.md`](../humanoit-3d-generation-evaluation.zh.md) 与本日志；不改代码、不改配置、不调用付费生成服务。

## 1. 核心判断

| 问题 | 结论 |
|---|---|
| 能否借鉴 | 能，但应借鉴“参数化可控基模 + 测量拟合 + 多视图评审 + 分层头发/服装契约 + 按件证据语义”，不是搬代码或资产 |
| 最大价值场景 | 角色类 3D 模型（人体/脸/头发/服装）；通用道具/硬表面收益主要是参考、评审与来源记录 |
| 现有技能缺口 | 角色模板是基础体组件树而非连续参数化模板；头发 schema 无编译器；服装无生成/间隙/穿透检查链；参考默认单视图；`fit_params.py` 未接命名控制量；生成网格与程序化路由未接通 |
| 不应采纳 | 复制 Humanoit 源码/资产；使用受限角色模型、SAFE-Hair 权重、GPL NeDO 求解器；把向导状态机复制进技能；把编辑器作为内置依赖 |
| 最低成本起手 | 多视图转身图参考与匹配对比；带单位/锁定/± 探针的命名控制量拟合；生成网格先作测量参考并记录许可来源；接入 REWORK/UNVERIFIED/PASS 评审 |

## 2. 主要依据

- `dsh-img2threejs` 的路由、状态门禁、GLB 路线与门禁契约：`packages/skill/skill-threejs/assets/dsh-img2threejs/SKILL.md`、`docs/ARCHITECTURE.md`、`integrations/glb_character_pipeline/PIPELINE.md`、`grimoire/readiness/standard_character_pipeline.md`。
- 角色模板与计划缺口：`forge/stage2_spec/new_sculpt_spec.py:396`、`humanoid_proportions.py:57-86`、`grimoire/character/likeness_maximization.md:13-17`、`docs/UPGRADE_PLAN.md:198-200` 与 `:285`。
- 头发缺口：`docs/HAIR_PIPELINE.md:99-101`、`:158-170`。
- 拟合工具：`forge/stage4_review/fit_params.py:2-23`。
- 生成技能：`packages/skill/skill-game-studio/assets/threejs-craft/skills/threejs-3d-generator/SKILL.md`、`threejs-image-generator/SKILL.md`。
- Game Studio 证据与阶段：`packages/skill/skill-game-studio/README.md`、`src/artifact-tool.ts:34-39`。
- Humanoit 技能与许可：`skills/humanoit-body/SKILL.md`、`skills/humanoit-wizard/SKILL.md`、`skills/humanoit-fitting/SKILL.md`、`skills/humanoit-clothing/SKILL.md`、`skills/humanoit-tripo/SKILL.md`、`mcp/SKILL.md`、`docs/browser-and-mcp.md`、`LICENSES.md`。

## 3. 校验

| 项 | 结果 |
|---|---|
| `pnpm run verify-md-links` | 通过：2686 个文件，相对链接与锚点全部解析 |
| `pnpm run verify-md-wrap` | 通过：2751 个文件，无硬换行段落 |
| `pnpm run verify-repository-references` | 新文件未被点名；报告中的命中全部位于未改动文件（既有基线） |
| `pnpm run verify-concrete-terms` | 新文件未被点名；报告中的命中全部位于未改动文件（既有基线） |
| 代码/测试 | 未运行（纯评估文档，无代码改动） |
| 外部提供方实测 | 未调用（无付费生成调用） |

## 4. 已知边界

- 未运行 Humanoit 本体或完整测试环境；仅基于其公开技能、文档、许可与目录树分析。
- 未调用 Tripo/Gemini 等付费生成服务；生成路线的结论来自现有技能正文与代码契约。
- 本评估不改变 `dsh-threejs`、Game Studio 的既有职责划分；后续若实施 P0/P1，需按各自工单补测试与证据。
