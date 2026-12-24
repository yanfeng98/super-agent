---
description: "DSH 游戏开发工作流与固定版本的上游参考"
kind: "package-bundle"
---

# @deepseek-ai/dsh-skill-game-studio

[English](README.md) | 中文

<a id="summary"></a>
## 概述

游戏工作室是一个可选的 DSH bundle，用于在选定工作区内规划、制作可玩原型、实现并试玩游戏。它加入十九个随包游戏工作流、十个各自带上游署名的随包 Three.js 手工艺技能、一个独立 Apache-2.0 上游的实现配方库（76 个引擎、学科、类型与发行主题，公开为一个路由条目）、只读工件工具、恢复检查点，以及会话可委派的角色。Superagent 工单把已批准的故事推进到实现，命名检查校验已提交的游戏工件与阶段证据，随包的 Three.js、Godot、Unity 和 Unreal 示例展示预期的截图与冒烟证据。固定的上游快照仅作为移植参考；迁移覆盖记录哪些上游行为已有 DSH 路径。

## 目录

- [概述](#summary)
- [快速上手](#quick-start)
- [使用本包](#use-this-package)
- [Web 手工艺路线](#web-craft-route)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="quick-start"></a>
## 快速上手

1. 开启本包：Web 或 Desktop 的插件页，或执行 `dsh plugin --profile <名称> add @deepseek-ai/dsh-skill-game-studio`。它默认关闭，未启用的 profile 行为与之前一致。
2. 打开游戏工作区并调用 `/game-studio`。路由技能按已记录阶段选择流程，每条流程在任何判断之前先读 `game_studio_artifacts` 的 `view: settings`。
3. 先看再决定：`view: gate` 看阶段推进判据，`view: stage` 看推断阶段，`view: engine` 与 `view: coherence` 看引擎设置与实际值，`view: registries` 与 `view: design` 看标识符与章节覆盖，`view: qa` 看故事验收证据，`view: rules` 看可机械判定的规则，`view: roles` 看单个角色的工具授权，`view: parity` 看流程与上游阶段的对应。
4. 读某一步背后的上游原文：`view: reference` 配 `reference: workflow:<名称>`；`reference: genre:<题材>` 打开题材芯片集；`reference: engine:<引擎>` 打开该引擎的 VERSION 说明与模块文档。引擎级实现细节（场景与节点、输入、物理、存档、UI、shader、多人、导出或发行）由入口读取随包实现配方库正文；它的家族索引给出每个主题的指南与检查器。
5. 用随包检查做合并门禁：`assets/` 下的 `check-phase.mjs --head`、`check-registries.mjs --head`、`check-coherence.mjs --head --platform <系统>`、`check-assets.mjs --head`、`check-rules.mjs --head`、`inspect-project.mjs --head --require <route:step>`。Superagent 会注入 `DSH_SUPERAGENT_CHECK_BASE` 与 `DSH_SUPERAGENT_CHECK_HEAD`；`prepare-phase.mjs --base <提交> --to "<阶段>"` 预览两处阶段文件修改，只有加 `--apply` 才真正写入。 引擎与文档检查以只读 Python 脚本随包：`assets/game-studio-engine/checks/`、`assets/game-studio-design/checks/` 与 `assets/game-studio-release/checks/` 下的 `check_godot_project.py <工程>`、`check_unity_project.py <工程>`、`check_unity_build_size.py <工程>`、`check_docs.py <文档目录>` 与 `check_steam_build.py <app-build.vdf>`。退出码 1 表示发现问题，2 表示无法检查；跳过的运行不会记成通过。
6. 从入口的交接点把已批准的故事交给 Superagent，它在游戏工作区内写出规格与交接清单。

<a id="use-this-package"></a>
## 使用本包

游戏工作室提供可选的 DSH 游戏简报、可玩原型、攻击动画接入与试玩验证工作流。在 Web 或 Desktop 的插件页开启游戏工作室，打开游戏工作区并调用 `/game-studio`。工作室使用当前 DSH 模型、工具和审批策略。

用入口的交接流程将已批准的游戏故事交给 Superagent。它在选定的游戏工作区准备规格和交接清单。工单的启动和合并由现有导入授权、依赖检查、独立 worktree 与评审决定。技能内附 Three.js 普攻示例，展示三张有依赖关系的工单和可复现的验收项。

在识别出的游戏工作区，DSH 和 Superagent 执行器会收到有关引擎标记、已记录的项目阶段、简报和试玩证据缺口的简短提示。检查以会话当前目录为准，审批和阶段记录由原流程管理。

可通过 Cordis 的 `designReadMaxBytes` 设置 `design/gdd/` 默认读取的 UTF-8 字节预算，bundle 的后备值为 40,000 字节。游戏中的有效 `features.read_guard` 和 `features.read_guard_kb` 设置优先，包含允许的本地覆盖。读取具体章节时指定行数上限。

当当前工作目录有 `project.yaml` 时，资产检查会在 DSH 的 `write` 或 `edit` 完成后校验 `assets/`、`Assets/` 和 `Content/` 下的数据 JSON。格式无效时，工具会在写入后报告原因，执行器可据此修复。`assetJsonMaxBytes` 默认将复查文件限制为 1 MiB，跳过校验时会说明原因。

批准项目校验设置后，可把[Git 资产检查](assets/game-studio-verify/check-assets.mjs)复制到游戏仓库的 `scripts/game-studio/check-assets.mjs`。用 `--staged` 检查暂存区，或配置 Superagent 执行检查 `game-assets: node scripts/game-studio/check-assets.mjs --head` 检查已提交的文件。通过终端或补丁修改的数据资产也会被检查。同一个命令会提示设计稿缺少章节、源码写死的玩法数值和未标明负责人的 TODO。项目的设计深度或源码目录与默认设置不一致时，可传入 `--workflow minimal|standard|full` 和 `--code-root <relative-directory>`。在共享仓库中从各自的游戏目录运行。

可调用 `game_studio_artifacts`，按固定版本的工件清单检查会话或工单当前目录。默认扫描依据项目当前的工作流和阶段。设置视图显示每个值的来源和被忽略的本地值，设计视图按系统检查章节，QA 视图按故事类型列出所需证据。随包提供的[已提交工件检查](assets/game-studio-review/inspect-project.mjs)可在 Superagent 中作为命名检查，验证明确批准的工件项。复制命令时一并复制 `artifact-scan.mjs` 与 `artifact-catalog.json`。

继续中断的游戏工作时，可以调用 `game_studio_artifacts` 并选择 `view: resume`，查看当前工作树的检查点。DSH 只显示检查点内的有限字段。工作区提示和恢复视图都遵循 `features.session_state`。在已批准的游戏工作区保存进度时可使用随包的[检查点模板](assets/game-studio-maintain/checkpoint.md)。

引擎视图读取共享配置和旧版引擎设置，核查当前工作树里的目录，并列出执行器系统对应的构建、运行、测试和冒烟命令以及角色预设。引擎视图还会先报告工作区根目录识别到的引擎——Godot、Unity、Unreal、Web、Ebitengine、Bevy、Defold、LÖVE、pygame 与 Roblox——以及所见的标记、支持档位（A 有原生命令与一致性检查；B 记录在 `project.yaml`，命令来自配方库）与版本来源；遇到冲突时报告冲突，而不是替用户选择。该视图也会列出支持的输入方式和已提交的性能预算。远程会话可指定执行器实际使用的操作系统。执行命令沿用 DSH 与 Superagent 的授权流程。

阶段验收视图覆盖六个阶段转换，可以检查下一阶段，也可以指定目标阶段。报告区分必需但缺失的证据、建议项和人工核查项。通过的冒烟报告仍需和当前构建核对。更新项目阶段前，先记录用户的阶段决定和已接受的问题。

模板视图提供 66 份设计、制作、QA 和发布资料。按模板 ID 选取，长文可用 `section` 按标题读取。Superagent 的设计和执行会话共用这个只读视图。

参考视图提供固定提交里的上游原文：按索引路径（如 `.claude/rules/engine-code.md`）读取角色、规则、题材、引擎笔记，或用 `workflow:<名称>` 打开某条上游命令的完整说明。固定提交中的每条命令都可寻址，因此本包摘要略过的步骤仍能读到原文。长文返回标题列表，可用 `section` 读取其中一节。

用 `game_studio_artifacts` 的 `view: rules` 检查可机械判定的规则：数据资产命名、测试里的裸 `assert()`、无主的 TODO 标记。每条发现给出文件、行号与应做的修改；没有命中的规则显示 PASS；它读取会话所在的游戏工作区，并跳过 vendored 目录。

用 `game_studio_artifacts` 的 `view: roles` 查看各角色的工具授权，或用 `role: <id>` 看单个角色：它列出上游 agent 的工具清单、映射后的 DSH 工具，以及被排除的工具。

用 `game_studio_artifacts` 的 `view: parity` 查看每条流程与固定上游指令的对应程度：报告总体比例、各技能份额与最弱的工作流，并说明这是词重合启发式，不是行为证明。

<a id="web-craft-route"></a>
## Web 手工艺路线

Web 游戏是一项能力。十九个工作室工作流负责 brief、阶段、设计文档、评审、门禁与发布；十个随包手工艺技能是它们内部的 Web 手工艺路线，`threejs-game-director` 把手工艺阶段映射到这些工作流，并按阶段加载九个专家。两族技能都由同一个可选 bundle 提供，禁用时一起消失。

新的 Web 游戏从技能包脚手架起步。在游戏工作区内运行工作室的 Web 起步工程，把 `<package>` 换成已安装包目录：

```sh
node <package>/assets/game-studio-engine/web-starter/create-web-starter.mjs --renderer three --title "<title>" --output game
cd game && npm ci && npm run dev
```

生成的游戏把 `three` 固定为 0.186.1、`@types/three` 固定为 0.186.0，提交 `npm-shrinkwrap.json`，并声明 `dev`、`build`、`test` 与 `smoke`。`node verify-starter.mjs --head` 复制已提交的游戏，安装锁定依赖，构建并运行其浏览器检查；缺少浏览器或工具链时按安装命令报告阻塞，绝不跳过。

验证证据落在工作室读取的位置。`production/qa/evidence/evidence.json` 声明截图集；每次运行把报告与截图写到 `production/qa/evidence/<runId>/`，由校验器检查，`production/qa/smoke-<date>-<runId>.md` 携带 `game-studio-verify` 与阶段门禁所评的 `Verdict:` 行。缺少 node、Python 或 Playwright Chromium 时，导演的 `verify_evidence.py` 记录具名拒绝。

生成的三维网格附带来源记录 sidecar（JSON），写明来源、模型、任务 ID、角色与可选的许可元数据：生成网格默认是程序化重建的 `measurement-reference`，只有显式标记时才作为 `delivered-asset` 交付。QA 与评审会核查该记录，任何生成网格都不得按程序化资产呈现。

部件级评审结论（`REWORK`、`UNVERIFIED`、`PASS`）由 `dsh-img2threejs` 的 `forge/stage4_review/part_revision_review.py` 绑定到当前渲染/模型/参考集修订哈希；`PASS` 需要制作者、先看原始目标的独立评审者与负责人依次记录，哈希变化会使旧结论与用户例外失效。Game Studio 评审读取 `production/qa/part-review-summary.md`，将 `REWORK` 映射为 `FAIL`、`UNVERIFIED` 映射为 `NOT ASSESSED`、`EXCEPTION-ACCEPTED` 映射为带具名 `acceptedRisks` 的 `CONCERNS`，并把用户接受的草稿例外带到最终成品，绝不记为质量 `PASS`。

<a id="model-experience"></a>
## 模型体验

### 游戏开发与文档读取

#### 模型可见内容

提供方注册三十个流程正文，其中只有一个既是命令又对模型可见：`game-studio` 条目，它的描述列出七个阶段。其余十九个工作室工作流、十个手工艺技能和一个实现配方库条目都是参考正文：模型和人都不再调用它们；条目为所选工作流指明其随包正文，因此流程以文件方式读取，而不会作为第二个技能加载。bundle 还为委派工具添加 49 个角色选项，子会话收到选定角色的说明。工件工具返回选定路线的清单状态和路径模式。design/gdd 下的默认读取超过预算时，返回章节标题和分段读取提示。

#### Token 影响

启用后，只有条目的描述进入模型可见目录；其余二十九个正文只作为文件读取。角色选项占用提示词 token。实现配方库正文的十四个家族索引与七十六篇指南仅在步骤读取时进入上下文。技能正文按需读取。工件工具的结果不含文件正文，章节导航能缩短过长的读取结果。识别出的游戏工作区会在上下文快照中增加一段简短的提示。上游归档中的文件仅在选中读取时进入上下文。

#### KV Cache effect

启用后，固定的描述与角色选项在请求之间保持稳定。实现配方库只增加一条目录描述，十四个家族索引与七十六篇指南仅在某个步骤读取时进入上下文。角色说明进入子会话提示词，切换会话目录或新增工件时，工作区提示可随之更新。技能和读取结果在调用完成后进入对话历史。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- **不安装引擎** —— bundle 不安装引擎或资产工具。工作流使用游戏工作区自身的引擎、项目文件和工具，可用性取决于启用的 profile 和会话。
- **上游移植尚不完整** —— [迁移覆盖](MIGRATION.md)列出哪些上游行为已有 DSH 路线、哪些映射仍是部分覆盖。随包技能通过已配置的 DSH 工具引导审批与测试。
- **引擎运行需要本地工具链** —— Three.js 示例在真实 Chromium 中运行。Godot、Unity 或 Unreal 冒烟需要执行器上安装对应引擎；未实际执行的持证编辑器或宿主工具链运行会记为未验证。
- **仅作参考的快照** —— [上游归档](upstream/game-studios.tar.gz)保留 [upstream.json](upstream/upstream.json) 记录的原始 Git 文件树，并随附 [MIT 许可证](upstream/LICENSE)。上游改动只在有人移植时进入本包；快照不会就地运行。
- **随包实现配方库** —— 76 个主题是 `gamedev-skills/awesome-gamedev-agent-skills` 在其上游记录提交上的快照，采用 Apache-2.0。未修问题列在配方库的 [KNOWN-ISSUES.md](assets/implementation-kit/upstream/KNOWN-ISSUES.md)；`assets/game-studio-engine/checks/`、`assets/game-studio-design/checks/` 与 `assets/game-studio-release/checks/` 下的检查器是同一上游的 Apache-2.0 移植。需要 `python3` 3.10+ 或引擎的检查器在工具缺失时报告未验证，而不是通过。

-----

<a id="dev-note"></a>
### 开发备注

<details>
<summary>给维护者的工作上下文 — 点击展开</summary>

固定版本的上游提交以只读参考素材存放在 `assets/upstream-tree/` 与 `upstream/`，由生成的 `assets/upstream-tree.catalog.json` 建立索引；`game_studio_artifacts` 的 `reference` 视图读取它，`MIGRATION.md` 记录每条上游工作流由哪条 DSH 路由承接。`assets/workflow-routing.json` 将每条工作流与其归属正文、阶段步骤或横切点以及随包参考路径对应起来，并记录验证链、唯一的委派面以及创作/评审分工；`scripts/generate-workflow-routing.mjs` 从工作流目录与阶段目录重写该记录，测试会拒绝缺失、重复、指向包外、归属未知、双重归属、一个步骤两个工作流或冒领他人裁决的条目。Three.js 手工艺技能包作为第二个、单独署名的随包家族存放在 `assets/threejs-craft/`：`upstream.json` 记录其仓库、固定提交、MIT 声明、随包文件树、排除项与重同步步骤，`scripts/generate-craft-record.mjs` 重写该记录，目录与工作流对照记录将其列为随包技能而非工作流移植。测试断言目录与已解压的树一致，并断言每个随包发布的工作流名称都有路由。实现配方库作为第三个单独署名的随包家族存放在 `assets/implementation-kit/`：`upstream/upstream.json` 记录其仓库、固定提交、Apache-2.0 许可、排除项与重同步步骤，`upstream/catalog.json` 按家族索引随包指南，一个 `SKILL.md` 注册唯一的参考正文。测试断言主题目录、逐文件哈希、家族索引，以及恰好一个参考正文被注册。

用 `scripts/` 下的脚本重新生成派生目录（`generate-craft-record.mjs`、`generate-upstream-catalog.mjs`、`generate-artifact-catalog.mjs`、`generate-workflow-parity.mjs`、`generate-workflow-routing.mjs`、`generate-role-permissions.mjs`），然后运行本包测试。新增工作流或角色时，目录与技能改动必须在同一提交内完成；尚未覆盖的部分继续记录在 `MIGRATION.md`，不要写成已覆盖。

</details>
