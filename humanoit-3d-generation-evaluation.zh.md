# 借鉴 Humanoit 提升 AI 生成 3D 模型能力：对本仓库现有游戏/3D 技能的评估

> 评估对象：<https://github.com/azakhary/humanoit>（`main` 分支，2026-12-22 快照；前序工单已做项目分析与通用工程机制评估）。
> 承接：工单 `e4dc5ba7849ff67faa0d4bc106935e91`（项目分析）、`f226c588ca599923218c4459d1c3c0f3`（可借鉴机制）。本评估只聚焦一个问题：**利用本仓库已有的游戏/3D 技能，能否借鉴 Humanoit 的做法，让我们的 AI 生成高质量的 3D 模型。**
> 结论先行：**可以借鉴，而且对角色类模型价值很大；但应借鉴其“参数化可编辑基模 + 测量拟合 + 多视图评审 + 分层服装/头发契约”的做法，不应复制其代码、资产或求解器，也不应把 Humanoit 编辑器直接当成本仓库的内置生成器。**

## 0. 一句话结论与取舍

Humanoit 对“3D 生成质量”的贡献主要不是某个生成算法，而是把角色制作拆成了可编辑参数、可测量对比、可分开验收的部件链：可变形人体/脸部参数控制、参考图多视角对齐与拟合、可编辑发束、二维纸样到缝合与布料烘焙，再用独立评审和版本化证据约束每个部件。本仓库的 `dsh-img2threejs` 已经在“分阶段、确定性门禁、证据、修正上限、多角度、GLB 编码重建、绑定门禁”上很强；`threejs-3d-generator` 补了托管生成和绑定动画守卫；`threejs-image-generator` 能生成参考图。真正的缺口集中在：**角色基模仍是基础几何体拼装而非连续参数化模板、单视图参考默认、头发编译器缺失、服装/布料没有生成与检查链、生成型网格与程序化重建两条路线没有明确分工与来源记录。**

| 类别 | 采纳什么 | 不采纳什么 |
|---|---|---|
| 立即借鉴（低风险，改技能与脚本契约） | 多视图转身图（turnaround）作参考并逐部件匹配对比；带物理单位/上下限/锁定的命名控制量与 ± 探针拟合；REWORK/UNVERIFIED/PASS 评审语义与独立评审；生成网格先作测量参考而非默认交付 |
| 改造后采纳（补本仓库角色能力） | 自行编写、代码生成的参数化人形/脸部模板与关键点拟合；`hairProfile` 到组件的编译器与可编辑发束层；服装纸样/缝合/间隙/穿透检查链（先纯代码，后可选布料求解） |
| 明确不采纳 | 复制 Humanoit 源码或资产；使用其受限角色模型、SAFE-Hair 权重、GPL 布料求解器；把 Humanoit 的向导状态机搬进技能（与 DSH 的 Superagent/Game Studio 职责冲突）；把 Humanoit 作为内置在线编辑器依赖 |

## 1. 本仓库现有的 3D 生成能力与真实缺口

### 1.1 `dsh-img2threejs`：目前最完整的程序化重建路线

它是内置技能，把参考图重建为纯代码的 Three.js `Group` 工厂，带 `generic`、`character`、`animated-character` profile，分阶段从 intake、spec、build、review 到 rig 与导出（`packages/skill/skill-threejs/assets/dsh-img2threejs/SKILL.md:43-66`、`:67-82`、`:125-312`）。其强项是确定性脚本负责验收、agent 视觉只负责判断：状态文件驱动检查清单、严格 spec 校验、手性检查、发际暴露硬门禁、多角度/自相交/附件锚点、有界自修正、GLB 参考集成（横截面放样、SDF + Surface Nets、单元格邻接重建、约 9.1 字节/顶点的 TS 编码、过程化骨骼）以及角色绑定/动画门禁（`docs/ARCHITECTURE.md:65-96`、`integrations/glb_character_pipeline/PIPELINE.md:61-162`、`:175-195`、`:283-309`、`plugin-home/plugins/character/SKILL.md:31-52`）。

但它的角色能力与“高质量 3D 模型”之间有四道具体缺口：

1. **角色模板是基础体组件树，不是连续可变形参数化人体/脸部模板。** `forge/stage2_spec/new_sculpt_spec.py:396` 的 `make_character_component_tree` 生成头部、颈、躯干、四肢、面部特征和配件等基础几何组件；`humanoid_proportions.py:57-86` 的基准表只有一个完整的 8 头身表，胸宽、肩线、腰线、手长、大腿长、脚长仍标为无来源（`UNSOURCED_LANDMARKS`）。`grimoire/character/likeness_maximization.md:13-17` 与 `docs/UPGRADE_PLAN.md:198-200` 早已写明“拟合参数化模板 + 关键点重投影 + 投影贴图”的路线，P6 计划在 1.3.0 落地（`docs/UPGRADE_PLAN.md:285`），但当前代码中没有该模板。纯基础体拼装难以稳定达到肖像相似度和自然的人体曲面。
2. **头发子系统有 schema，但没有编译器。** `docs/HAIR_PIPELINE.md:99-101` 与 `:166` 明确写着没有 `hairProfile` 到 `componentTree` 的编译器，发束参数与门禁阈值也未校准（`:158-163`）；默认表示层是 `shell` 而非发束，且门禁测量的是 spec 推导点，不是运行时实际生成的几何（`:166-170`）。
3. **服装只有评审目标与材质边界，没有生成链。** 角色 spec 只为 `outfit-and-palette` 定义特征评审目标（`forge/stage2_spec/new_sculpt_spec.py:867-882`），材质校验能拦截开口衣物的单面渲染问题和边界定义（`forge/stage2_spec/validate_sculpt_spec.py:1545-1547`），但没有纸样、缝合、合身、间隙或姿态检查；实际衣服仍是基础体/面板。
4. **参考输入默认单视图，且已有拟合工具未接到命名控制量。** `SKILL.md:117-124` 要求一张参考图和用途即可启动；虽然渲染侧已有转台、多角度、特征侧影与 GLB 六通道对比门禁（`SKILL.md:243-255`、`:281-312`、`grimoire/readiness/standard_character_pipeline.md:89-129`），但参考侧没有把多视图转身图作为标准输入；`forge/stage4_review/fit_params.py:2-23` 提供了有界的确定性坐标下降拟合（最多 15 维），却还没有面向解剖/几何的命名控制量、物理单位、锁与探针协议。

### 1.2 `threejs-3d-generator` 与 `threejs-image-generator`：生成型资产与前置图像

`packages/skill/skill-game-studio/assets/threejs-craft/skills/threejs-3d-generator/SKILL.md:10` 通过 Tripo OpenAPI v3 做文生/图生 3D、重贴图、简化、转格式、绑定与动画重定向；它已有较好的付费调用守卫（checkpoint、`probe`、有界读重试、不自动重试付费提交、不确定扣费时先查历史，`:76-103`）和绑定/动画硬停止规则（`:106-125`）。`threejs-image-generator/SKILL.md:3` 用 Gemini 图像 API 生成概念图、贴图和“图生 3D 输入”，并支持 3:4 全身 T-pose 角色表等比例（`:43-53`）。

问题不在生成能力本身，而在两条路线没有接上：Tripo 产物是高保真但无部件语义、无 pivots/sockets、绑定质量需额外验证的静态网格；`dsh-img2threejs` 的 GLB 路线则明确把外部 GLB 当“测量目标，不是要交付的资产”（`integrations/glb_character_pipeline/PIPELINE.md:22-29`）。目前没有把“生成概念/转身图 → 生成或本地重建 GLB → 探针准入 → 作为测量参考 → 代码重建/绑定/评审”连成一条默认流程，也没有对进入仓库或游戏包的生成/导入网格记录来源与许可清单。

### 1.3 Game Studio 与 Superagent：阶段门禁已有，3D 资产评审语义可加强

Game Studio 负责项目阶段、设计文档、QA 证据与发布决定（`packages/skill/skill-game-studio/README.md:13-58`），`game_studio_artifacts` 是只读证据扫描工具（`packages/skill/skill-game-studio/src/artifact-tool.ts:34-39`）；Superagent 侧有独立评审和阶段批准机制。与 Humanoit 相比，缺的不是“再加一套工作流”，而是把 3D 部件的**按件、按可见特征、绑定到当前修订/截图的 REWORK / UNVERIFIED / PASS 结论**，以及“用户接受未完成草稿时例外随成品保留”的语义接入这些已有机制。

## 2. Humanoit 里真正与 3D 生成质量相关的做法

### 2.1 多视图参考与逐分支匹配对比

Humanoit 的 New Human 向导先让用户批准 master 图，再让预览视图集在第十张不同视图时进入评审并批准，覆盖素体前/侧/后、穿衣前/侧/后、头部正/侧、头发等；之后每个分支只拿已批准视图做对比，而不是拿原始照片直接当唯一验收目标（`skills/humanoit-wizard/SKILL.md:101-163`）。每个分支用匹配视角并排对比，头部用正面/侧面，头发用对应视图，服装用穿衣视图，评审时还保留一个未暴露的视角检查（`skills/humanoit-fitting/SKILL.md`“Start with the evidence”）。这解决了单图重建最常见的错误：正面看起来合理，转头、背面、侧面或隐藏表面全错。

### 2.2 参数化可编辑基模 + 物理单位的控制拟合

Humanoit 的人体不是一次性手捏网格，而是带命名控制量的可编辑参数化基模：比例、局部轮廓、肩背、手、脚、面部精度点等都有单位、范围和锁定；拟合时先测正面/侧面/斜向，读取正面与侧面的毫米级间隙、前后方向误差和隐藏表面探针，再对每个候选做 ± 探针并比较受保护邻域是否退化（`skills/humanoit-body/SKILL.md:46-54`、`skills/humanoit-tripo/SKILL.md:22-49`、`mcp/SKILL.md:67-73`）。它的测量输出（如 `chestLeadMm`、`sideChest`、`gap` 与 `reverseGaps`、`pinRmsMm`）和“一次改一个控制、整批 `expected` 乐观并发、失败整批拒绝”的编辑方式，让参数拟合可复现、可回滚（`mcp/SKILL.md:67-73`；单写者保存规划见 `skills/humanoit-wizard/SKILL.md:54-62`）。这不要求它交付一个问题网格，而是交付“可继续编辑的控制状态”。

### 2.3 头发：可编辑发束设计与几何先行门禁

Humanoit 头发按发束/发组工作：根点绑定在头皮表面，支持分区、刘海、流向、卷曲、长度、发色和分区染色；可以按参考图提出参数化剪裁或参考发型并检查引导线；发束根点位置、与头皮/衣领的接触、绝对头皮覆盖在渲染前检查（`skills/humanoit-wizard/SKILL.md:231-241`、`mcp/SKILL.md:53-58`）。其可取的是**先锁拓扑与轮廓、再做材质**，以及可编辑发组这一表示层，而不是其 SAFE-Hair 照片生发模型（受非商业研究许可限制）。

### 2.4 服装：纸样 → 缝合 → 烘焙垂坠 → 应变/接触/动态检查

Humanoit 把服装分成可贴合网格（跨关节的 `projectGarment`）、需要纸样缝合的悬垂布料、鞋类以及只跟随单个关节的刚性 `projectProp`；纸样有边、缝份、省道、抽褶/褶裥、点钉、松量与 `meshBudget`；生成后会检查缝长比、孤立片、断缝、与身体贴合（应变/接触图）、层间穿插、`baseCoverage` 覆盖，以及降低手臂后的动态采样（`skills/humanoit-clothing/SKILL.md` 的 “Choose how the piece moves”“Work a gathered wrap dress”“Sewn clothing in motion”）。这直接对准本仓库角色目前最弱的部分：衣服只是几何壳，容易穿模、漂浮或缺少结构。

### 2.5 生成模型只当测量参考，交付物仍是可编辑模型

Humanoit 的 Tripo 扫描是可选、需授权和计费门控的；扫描能力用于补足单视图看不见的深度/轮廓，在检查点云范围、方向、姿态、可疑部位后作为可编辑拟合的参考，源图片仍用于外观判断（`skills/humanoit-tripo/SKILL.md:10-49`）。这与本仓库 `dsh-img2threejs` 的 GLB 路线设计高度一致，也说明“神经生成 + 程序化/参数化重建”可以互补，而不是二选一。

### 2.6 评审语义：按部件、绑定修订、独立评审、例外保留

Humanoit 对每个部件要求显式的 `REWORK`（有可见差异）、`UNVERIFIED`（证据缺失）或 `PASS`（当前版本检查无可见差异）；PASS 要由 maker、独立 critic、lead 三个不同角色按顺序记录，critic 先于 maker 笔记看原始目标；修正后旧证据作废；只有用户可以“按当前样式接受”未完成草稿，且该例外与未完成检查要一路带到最终成品，保存成功只证明持久化（`skills/humanoit-wizard/SKILL.md:349-376`、`mcp/SKILL.md:46-51`）。这比“截图看起来还行”或“测试都过了”更严格，可直接迁移为 3D 资产的评审记录格式。

### 2.7 许可与资产治理

Humanoit 明确把受限角色模型、绑定数据、贴图、SAFE-Hair 模型、NeDO 布料求解器（GPL-3.0-or-later）和未清权贴图排除在仓库、构建与安装器之外；MIT 只覆盖其原创代码、文档与三张 Soft Porcelain 贴图（`LICENSES.md`）。这一点对我们同样关键：生成和导入的网格、贴图、骨骼如果进入游戏包，必须留下来源与许可记录。

### 2.8 它不是什么

Humanoit 是一个以桌面浏览器编辑器为中心的交互式角色工作台（需 Character 包才能完整编辑，部分求解器走本地 Companion），其 AI 能力主要是通过本机 MCP 驱动编辑器，而不是 CLI/API 的一键文本到 3D 服务（`README.md`、`docs/browser-and-mcp.md:1-70`）。其 30 万行左右纯 JS 代码、单维护者、极早发布阶段、缺少类型检查/lint 的问题在前序项目分析中已记录；因此它适合作为“设计做法与验收标准”的参照，不适合作为可以直接嵌入本仓库的依赖或代码来源。

## 3. 取舍清单

| 做法 | 判断 | 本仓库落点 |
|---|---|---|
| 多视图转身图 + 匹配视角逐分支对比 | 借鉴，优先 | `dsh-img2threejs` 的 reference intake、`threejs-image-generator`、Game Studio 资产流程 |
| 命名控制量、物理单位、锁定、± 探针、受保护邻域 | 借鉴，优先 | 扩展现有 `fit_params.py`、`extract_landmarks.py`、`solve_camera_pose.py`、人物模板 spec |
| 代码生成的参数化人体/脸部模板与关键点拟合 | 改造后采纳（本项目自研） | 落地 `likeness_maximization.md` 与 `UPGRADE_PLAN.md` P6，补上基础体模板的表示力缺口 |
| 把生成网格当测量参考而非默认交付 | 借鉴，优先 | 接通 Tripo/本地生成 → `probe_glb.py` → GLB 路线；`generativeAssist` 明确标记 |
| 头发可编辑发组 + 几何先行门禁 | 改造后采纳 | 实现缺失的 `hairProfile` 编译器、发束层和构建期 `standProud`/覆盖率检查 |
| 服装纸样/缝合/合身/层间检查 | 改造后采纳，分阶段 | 在角色 spec 中新增独立服装模块与间隙/穿透/姿态检查；先纯代码，再评估可选求解器 |
| 按部件 REWORK/UNVERIFIED/PASS、独立评审、例外保留 | 借鉴并接入现有机制 | `dsh-img2threejs` review 记录与 `game_studio_artifacts`/Superagent 评审，不新建工作流 |
| Humanoit 编辑器/MCP/向导状态机 | 不采纳为内置依赖 | 仅当产品明确要做交互式雕刻编辑器时再单独立项 |
| Humanoit 代码、角色包、SAFE-Hair 权重、NeDO 求解器、第三方面料/贴图 | 不采纳 | 许可限制与维护成本；参数化基础资产必须自行代码生成或使用明确许可的资产 |
| 把 Humanoit 向导的并行角色/审批编排复制进技能 | 不采纳 | 与 DSH Superagent/Team/Game Studio 已有职责冲突 |

## 4. 分阶段落地方案

### P0：先用现有技能把参考、拟合与评审做对（低成本）

1. **先有转身图，再做角色重建。** 对角色和复杂道具，要求先得到并批准 front/side/back（及必要的头部/手部细节）参考图；可由用户提供，或调用现有 `threejs-image-generator` 生成转身图，经用户确认后写入 `reference-set.json`（`grimoire/readiness/standard_character_pipeline.md` 已定义该产物与六个全身视角、两个头部控制视角）。推断视角与缺失区域必须标 `inferred` 与置信度；对比时使用相同视角、机位、姿态和尺寸的成对图。没有第二视角时按现有诚实规则标为“合理性检查”，不能当作测量证据。
2. **把拟合变成有名字、有单位、有锁的闭环。** 在角色 spec 中定义少量高价值控制量（身高/头身比、肩宽、胸背厚度、腰臀比、腿长、脸宽、鼻长等），每个带毫米或百分比单位、上下限、默认值和锁；用 `extract_landmarks.py` 的 2D 关键点和 `solve_camera_pose.py` 的参考相机做重投影误差与正面/侧面轮廓间隙评估；对每个控制先做小步 ± 探针、比较受保护邻域，保留能改善主指标且不破坏邻域的参数，并记录修改前后数值。`fit_params.py` 已提供有界坐标下降的骨架，可直接接入带名称的参数向量与判定函数；这同时是 `likeness_maximization.md:13-17` 已写入但未实现的“参数化模板拟合”第一步。
3. **明确生成与程序化的分工。** 需要可编辑、有部件语义、可绑定动画的输出时，保持纯代码重建；Tripo/本地图像转 3D 产物优先作为深度/轮廓测量参考，经 `forge/stage1_intake/probe_glb.py` 准入后走 GLB 路线（`integrations/glb_character_pipeline/PIPELINE.md:31-43`）；若直接把生成网格作为成品交付，必须标记为生成型来源（`meshSource: generative`），并附生成方式、服务商/模型与许可记录，不能冒充程序化 `THREE.Group`。继续遵守 `threejs-3d-generator` 的付费守卫：不自动重试付费提交、不确定扣费先查任务历史、所有任务 ID 与产物落 checkpoint。
4. **统一评审结论。** 在 `dsh-img2threejs` 的评审记录和 Game Studio/Superagent 复核中使用 `REWORK`（可见差异）/`UNVERIFIED`（缺视角、缺截图、缺独立评审）/`PASS`（当前版本按范围检查无可见差异），并把证据绑定到渲染或模型的当前版本/哈希；关键角色资产安排独立评审先看目标再读制作者说明；用户接受的草稿例外显式携带到成品，不把“接受草稿”记成质量 PASS。现有 `dsh-img2threejs` 已有 review history 与门禁，不需要另建一套流程。

### P1：补齐角色质量的核心表示层（主要增量）

5. **实现代码生成的人形/脸参数化基模。** 在 `dsh-img2threejs` 角色 profile 中加入自研的连续网格模板：头身比参数化的身体、可变形脸部（至少支持脸宽、下颌、鼻、眼位、嘴线等关键控制）、统一拓扑与 4 影响绑定权重、面部 morph targets 基础；控制 schema 与现有 `anatomy` 块、关键点、姿态数据对齐；模板由代码生成或由本项目自有数据生成，不能直接搬运 SMPL-X/FLAME 权重数据（它们有非商业研究许可）。这一步落地的是既有计划，不是新方向。
6. **把头发 schema 变成可执行生成器。** 实现 `hairProfile` → `componentTree` 编译器；先把发根 `(u,v)` 绑定、头皮覆盖硬门禁、`standProud` 间隙推进放到 Python 构建期（确保门禁与最终几何一致）；再增加可编辑发组层（分区/刘海/流向/长度/卷曲）与用多部件 GLB 标定的发束阈值。可用多视图转身图给出正面/侧面/背面发型目标，不再默认只做一个椭球发壳。
7. **加入服装作为独立语义模块。** 定义服装控制与检查链：衣身/袖/领等面板或基础片、缝线/松量/褶裥参数、与身体的合身间隙、自相交/穿透、层间遮挡与底衣覆盖、姿态变化抽样；区分跨关节贴合件与刚性配件。第一阶段只做纯代码面板/参数化片和几何检查，不引入 GPL 布料求解器或受限面料包；当纯代码面板无法满足悬垂目标时，再把本地布料求解作为可选的、明确标注的外部适配器评估。

### P2：按产品或使用场景决定

8. **本地/托管神经 3D 提供方的统一适配。** 如果 Tripo 之外的本地模型（如 TripoSR/Hunyuan3D/TRELLIS）有稳定收益，按现有 GLB 路线接入：声明硬件要求、许可、输入参数与输出来源；生成结果只作为候选基线或明确标记的成品；不在默认技能里静默下载模型或资产。
9. **交互式编辑器/MCP 桥。** 只有当产品明确需要“人机同屏雕刻”时才立项评估；届时可参考 Humanoit 的会话授权、一次性配对、撤销批处理与单写者保存，但那属于 DSH 插件与产品功能设计，不属于现有游戏技能的文本改动。
10. **布料求解器与高级姿态/接触。** 与服装 P1 的几何检查解耦，单独评估求解器许可（NeDO 为 GPL-3.0-or-later）、平台可用性与离线部署成本。

## 5. 风险、边界与不可越过的事项

- **质量上限要诚实。** 单张图无法给出 100% 相似度，背面、遮挡区域、真实皮肤/发丝微结构不可观测（`grimoire/character/likeness_maximization.md:54-58`）。多视图、参数化拟合和投影贴图能显著改善可见区域与结构一致性，但不能替代缺失观察；生成模型也不能被默认当作“真实还原”。
- **不要把“有门禁/测试”说成“美术质量”。** 本仓库的强项是确定性能查的几何与证据链；视觉判断仍需要 agent/人看图。Humanoit 的 PASS 也明确建立在查看当前版本匹配截图和独立评审之上，而不是指标全绿。
- **许可风险。** Humanoit 的角色模型/绑定/贴图受 Unreal 发布者条款约束，SAFE-Hair 仅限内部非商业研究，NeDO 布料求解为 GPL-3.0-or-later，部分贴图/面料包权利待审（`LICENSES.md`）；模块化借鉴时必须逐项区分“可复用的想法”与“不可再分发的数据/代码”。我们自研的参数化基模也必须避免引入带相同限制的模板权重。
- **范围与成本风险。** 生成型服务涉及费用与数据外发；保持现有 `probe`/checkpoint/不自动重试规则和明确的用户授权。P1 的服装/头发/参数化模板会扩大 `dsh-img2threejs` 的代码面，建议按模块逐个落地并各自补测试与证据，不要一次把 Humanoit 式的完整工作台搬进来。
- **本评估的验证范围。** 本工单只做评估与文档，不改代码；已核对本仓库相关技能与脚本源码、Humanoit 公开技能/文档/许可与目录树，未运行生成型提供方调用，也未运行 Humanoit 本体的完整环境。引用行号以 2026-12-22 快照为准，外部项目后续变动需重新核对。

## 6. 结论

对“让我们的 AI 也能生成很好的 3D 模型”这个问题，答案是**分场景的“能，但有限度”**：

- 对**通用道具、建筑、硬表面物件**：现有 `dsh-img2threejs` + `threejs-3d-generator` 已覆盖程序化与生成两条路线；Humanoit 能补的主要是把多视图参考、测量拟合、按特征评审和来源/许可记录接进现有流程，而不是提供新的建模算法。
- 对**角色与服装/头发**：这是 Humanoit 的真正强项，也是本仓库相对薄弱的部分。优先把 Humanoit 的“参数化可控基模 + 测量拟合 + 多视图对比 + 独立评审”与“头发/服装作为可编辑部件”的做法，按本仓库已有 `img2threejs` 的分阶段门禁架构自行实现，能实质提升角色模型的解剖一致性、相似度、服装贴合和可验证性。直接搬其代码或资产既受许可限制，也不符合本仓库的纯代码重建与可维护性约定。
