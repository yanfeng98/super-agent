# 将 img2threejs 重建技能随包为 DSH 内置技能

[English](spec.md) | 中文

## 问题陈述

目前 img2threejs 重建需要先单独检出上游 `img2threejs/img2threejs` 仓库才能运行。agent 会话必须被告知该检出的位置，用户必须克隆并保持更新，每个想使用该技能的宿主都要由上游 `npx img2threejs install` 启动器链接到同一目录，而该启动器会写入本项目之外的宿主技能目录。于是没有检出的会话无法使用该能力，结果绑定到碰巧被链接的那份副本，本仓库也没有记录 agent 实际遵循了哪份上游文本。本项目已经将自己的技能作为工作区包由 Web bundle 挂载，因此外部检出是可避免的运维依赖，而不是设计要求。

提出该需求的人说得很直接：把那个项目并入本项目，让它像原生技能一样工作，不再需要克隆。

## 方案

将上游技能文本、其确定性 Python 工具链与参考库作为一个内置技能随包发布，并由 Web bundle 像现有随包技能一样挂载。任何 Web profile 中的会话都会看到一个 `dsh-img2threejs` 条目，加载后交付路由文本加基础目录，因此无需克隆、链接或安装步骤即可访问重建脚本与参考材料。

随包技能包含上游基础管线、仓库内的 `character` profile，以及两份固定伴随快照：在 `plugin-home/` 下注册 `animated-character` 的 `plugin-character` 域，以及 `integrations/glb_character_pipeline/` GLB 参考路线。`forge/` 保持纯 Python 3.10+ 标准库；GLB 集成的 `numpy` 与 `Pillow` 由用户侧提供，安装到工作区本地 venv，缺包是以退出码 2 的具名拒绝，而不是跳过阶段。随包 home 在 `plugin-home/expected-domains.json` 中声明它必须提供的域，因此 registry、期望的插件行或 `domain.json` 缺失时，受影响的非 `generic` profile 会得到点名缺失文件的 registry 失败，而不是静默变短的 profile 列表；`generic` 仍可用。仍位于其他仓库的域插件——CS2 武器域与私有 environment 插件——继续通过上游 `img2` harness 按需外置安装；点名未安装的 profile 会显式失败，而不会静默降级到 `generic`。不随包图片转 GLB 提供方：GLB 参考来自本地工具或用户自有资产，本 spec 最初视为外置的托管服务提供方已被移除。首个工单之后的范围变化记录在[随 img2threejs 技能并入 character 插件](../../../.agents/notes/implemented/process/2026-12-05-bundle-the-character-plugin-with-the-img2threejs-skill.zh.md)、[随 img2threejs 技能并入 image-to-GLB 与 GLB 角色集成](../../../.agents/notes/implemented/process/2026-12-05-bundle-image-to-glb-and-the-glb-character-pipeline-with-the-img2threejs-skill.zh.md)与[从 img2threejs 技能移除托管 image-to-GLB 插件](../../../.agents/notes/implemented/process/2026-12-05-remove-the-hosted-image-to-glb-plugin-from-the-img2threejs-skill.zh.md)。

重建仍在用户工作区中运行：技能目录是只读资源材料，脚本通过加载后技能基础目录下的绝对路径调用，所有状态与产物（`.img2threejs/state.json`、spec、渲染、评审历史）写入当前工作区。

## 用户故事

1. 作为想要从参考图得到 Three.js 模型的 DSH 用户，我希望 `dsh-img2threejs` 技能出现在会话技能目录里，这样无需克隆任何东西就能开始重建。
2. 作为 DSH 用户，我希望从编辑器的 `/` 菜单加载该技能，这样在我描述图片之前完整的分阶段工作流就已进入上下文。
3. 作为 DSH 用户，我希望加载后的技能报告自己的基础目录，这样模型无需猜测就能用绝对路径调用重建脚本。
4. 作为 DSH 用户，我希望路由文本在一个始终加载的文件里给出操作顺序和每条硬规则，这样运行会遵循上游管线而不是即兴发挥。
5. 作为 DSH 用户，我希望 `forge/` 脚本能在纯 Python 3.10+ 解释器上运行且无需 pip 安装，这样全新机器不需要准备 Python 环境。
6. 作为 DSH 用户，我希望脚本与规则引用的 `grimoire/` 和 `docs/` 参考材料都在，这样运行到某个门禁时能读到它的契约。
7. 作为重建物体的 DSH 用户，我希望 `generic` profile 无需安装其他东西即可使用，这样最常见的场景不需要额外配置。
8. 作为重建角色的 DSH 用户，我希望内置的 `character` profile（契约阅读加关键点提取）无需安装其他东西即可使用，这样即使没有插件，角色入场也受到门禁约束。
9. 作为想要已绑定且可动画角色的 DSH 用户，我希望 `animated-character` 及其九个 Stage R 绑定步骤与 G1-G12 门禁无需安装任何东西即可使用，这样动画就绪的输出不依赖机器级插件安装。
10. 作为处理武器皮肤的 DSH 用户，我希望 CS2 域仍然是外置插件，这样本仓库不接管该域的契约与参考材料。
11. 作为持有 GLB 的 DSH 用户，我希望随包的 GLB 参考路线（probe、共享渲染 profile、六通道比对）能从技能目录运行，这样本地工具的输出无需克隆或托管服务即可入场。
12. 作为 DSH 用户，我希望状态、spec、渲染与评审历史写入我的工作区而不是技能目录，这样随包技能保持不可变，我的工作在我项目所在处可版本化。
13. 作为 DSH 维护者，我希望缺失或损坏的随包技能文件只报告一次并从目录中省略，这样一个坏文件不会拖垮整个目录。
14. 作为 DSH 维护者，我希望技能声明其上游项目，这样 `/` 菜单会把它与本公司自研技能区分分组。
15. 作为 DSH 维护者，我希望记录该文本复制自哪个上游提交，这样后来的读者能知道自己在遵循哪份快照。
16. 作为 DSH 维护者，我希望仓库自己的门禁（工作区约束、文档图、链接检查）已覆盖新包，这样发布它不需要逐次例外。
17. 作为 DSH 维护者，我希望排除仅上游使用的发布工具、安装器启动器与赞助商图，这样包中只包含能力，不包含与本仓库发布或安装叙事相矛盾的内容。
18. 作为 DSH 维护者，我希望包自己的测试检查随包技能文本、其注册、随包插件 home 与 GLB 路线，这样损坏的副本在 Web bundle 发布前就失败。
19. 作为没有技能目录的 profile 中的 DSH 用户，我希望挂载行保持空闲而不是报错，这样最小组合仍能启动。
20. 作为 DSH 用户，我希望技能描述能正确路由模型（图片转 3D、程序化 Three.js、雕塑 spec、分阶段代码生成），这样普通任务无需点名也能找到它。
21. 作为 DSH 用户，我希望上游安装器把该技能链接进 `~/.claude/skills` 或 `~/.codex/skills` 的说明被替换为加载后基础目录的契约，这样遵循该文本不会与本项目的技能加载冲突。

## 实现决定

在 skill 包族中新增一个工作区包 `@deepseek-ai/dsh-skill-img2threejs`，遵循 rust-anything、fast-anything、craft-anything 与 rea 提供方已经使用的随包提供方模式：声明身份、技能目录名与 frontmatter 解析器，并把发现、失败报告与候选项投影委托给技能注册包的共享 `bundled-provider` 子路径。

随包技能目录是包 `assets/` 下的 `dsh-img2threejs`，因此目录名等于严格解析器要求的 frontmatter `name`。目录条目因此读作 `dsh-img2threejs`，与本仓库给内置技能加前缀的约定一致；上游正文中指向 `img2threejs` 的内部引用保持不变。

资源树在技能目录根下携带路由 `SKILL.md`、运行时树 `forge/`、`grimoire/` 与 `docs/`、随包插件 home `plugin-home/` 以及 GLB 参考集成 `integrations/glb_character_pipeline/`。运行时树是输入，不是本仓库的文档：`forge/` 脚本相对技能根解析 `grimoire/` 与 `docs/` 路径，域 registry 读取 `plugin-home/plugins.json` 并以 `plugin-home/expected-domains.json` 校验它，一份词汇集合与一份材质注册表按数据处理。因此 `docs/` 随技能目录而非作为仓库文档发布，整棵资源树通过其他上游派生技能资源已在用的同一排除机制，排除在本仓库的文档配对与散文门禁之外。

仅上游使用的树不随包：`npx` 安装器启动器、GitHub workflow 与发布脚本、README、changelog 与 roadmap、赞助商图、showcase 的 `runtime/scripts` 辅助脚本，以及除 `glb_character_pipeline/` 外的每个 `integrations/` 环境。包 README 取代它们作为维护者入口，并在其中记录各快照的上游提交与本地改法。

上游技能文本只在检出假设或某棵被排除树被写死的地方改写：教导把本仓库作为符号链接检出装进宿主技能目录的一节，替换为加载后基础目录契约（以 `<基础目录>/forge/...` 调用，把状态与产物写入当前工作区）；测试命令一节替换为随包路径；点名被 gitignore 的 showcase `runtime/scripts/` 辅助脚本的步骤，改为说明由宿主浏览器工具产出同样的 JSON。不改变任何规则、门禁阈值、schema 或管线顺序。

该包作为 Web bundle 宿主 patch 中的一行挂载在其他随包技能旁，因此每个 Web profile 的 `/` 菜单都会提供它；它不涉及工具，因为该能力是技能文本加解释器，而不是模型工具。没有技能注册表的组合会让该行保持空闲，因为提供方通过延迟注入注册。

上游提交记录与许可证声明随资源发布；包在构建入口旁发布其 assets 目录，并登记在声明发布 `assets/` 的工作区约束清单中。

随包在 `forge/tests` 内的测试套件缩减为只覆盖随包路径的测试：触及技能根之外（相邻 `integrations/` 环境、发布元数据脚本、showcase checkout）的上游测试，要么作为路径契约检查移入包自己的测试套件，要么删除并在包 README 中记录原因。套件自己的最低收集数随缩减后的集合调整，而不是任其失败。

## 测试决定

这里好的测试检查可观察契约，而不是上游实现：目录恰好列出一个 `dsh-img2threejs` 条目，携带上游描述与上游归属；加载它返回随包路由正文，且加载后的基础目录可解析；某个随包 `forge/` 脚本确实运行并拒绝无效输入；缺失或格式错误的随包技能文件只报告一次、从完整目录中省略，且加载时移除该条目。

本仓库的先例：rust-anything、rea 与 craft-anything 提供方套件从仓库自己的 loader 配置驱动真实的 Cordis 组合，断言目录条目、加载后的正文与缺失文件失败路径。新包遵循该形状，并额外增加一个端到端检查：以绝对路径在临时工作区中执行随包技能根下的脚本。

Python 侧：随包 `forge/tests` 套件在纯 `python3`（仅标准库）上运行，是管线确定性门禁的权威。它不属于仓库的 Node 测试运行；包 README 给出命令与缩减套件的边界。一个路径契约测试断言技能文本或脚本引用的每个 `grimoire/` 与 `docs/` 路径都解析到随包技能根内，因此部分复制会在包自己的套件中失败，而不是在用户运行时失败。随包新增测试还覆盖插件 home（`test_packaged_plugin.py`：`animated-character` 在未安装插件时注册，九个绑定步骤解析到 `plugin-home/` 下，已安装的重复副本不贡献内容，G1-G12 在插件夹具上通过，且运行后技能树不变）与 GLB 路线（`test_packaged_glb_route.py`：probe → 共享渲染 profile → 六通道比对，以及用户侧依赖拒绝）。`test_domain_registry.py` 另检查随包 registry 或期望的 `domain.json` 缺失时按路径报错而不是丢掉 profile，且 `generic` 仍能运行；`test_packaged_plugin.py` 保持 expected-domains 清单与随包 registry 列出相同的域。最低收集数为 1454，运行器报告 `Ran 1417 tests`、`OK (skipped=63)`；37 个用例属于被 `setUpClass` 跳过整个类的测试类。

Web bundle 的随包技能测试在其期望行列表中增加新挂载，因此丢掉该行的 preset 会在那里失败。

## 范围外

CS2 武器皮肤域与私有 environment 域仍然外置、不在范围内：它们只能通过上游 `img2` harness 安装。不新增工具面——该能力是说明文本加 Python 解释器，因此没有新模型工具、没有 MCP 服务器、没有设置项。没有 GUI 界面、没有插件清单图稿，也不本地化上游技能正文：目录条目为英文，与其他上游派生的随包技能一致。

同样不在范围内：自动跟踪上游发布；快照固定并手工重新同步。上游 showcase 画廊、其演示源码与浏览器采集脚本不随包，因此需要 showcase checkout 的视觉门禁仍以其上游消息跳过，被 gitignore 的 showcase `runtime/scripts/` 辅助脚本也不会被当作可运行步骤引用。不随包图片转 GLB 提供方，也不调用托管服务；GLB 参考来自本地工具或用户。替换管线自己的门禁、阈值或 schema 不属于本工作——打包不得改变重建行为。

## 补充说明

值得记录为 ADR 的决定是范围边界：本仓库先以固定快照接管基础管线，随后为 character 域（随包 `plugin-character`）与 GLB 参考路线（随包 `integrations/glb_character_pipeline/`）收窄该边界，同时拒绝接管 CS2 与 environment 域。托管的图片转 GLB 提供方曾随包，后因其唯一在线路径调用本部署无法使用的服务而被移除。取舍是显式的——无需配置即可使用的随包静态重建与绑定能力，对比为其余域增加精确度的已安装 harness。该边界难以逆转（日后再接管插件意味着拥有其契约与参考材料），这就是每次变化都带有自己 Agent Note 的原因。

第二个值得记录的决定是为什么资源树是技能目录而不是仓库文档：`forge/` 以相对路径读取其参考库，因此副本必须保持为可被指向的一个目录，仓库文档门禁被挡在它之外，而不是重塑这些材料。

worker 需要的两个事实：上游许可证为 Apache-2.0，其声明必须随资源发布；随包集合中缺失的 profile 对外置域是已记录的配置缺口，但对 `animated-character` 是打包缺陷，因为其声明随 `plugin-home/` 发布。
