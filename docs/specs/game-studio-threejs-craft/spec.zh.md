# 将 Three.js 游戏技能包融合进 Game Studio，作为其 Web 手工艺层

[English](spec.md) | 中文

## 问题陈述

用户询问 `majidmanzarpour/threejs-game-skills` 技能包能否集成进本项目。该包是十个 three.js 游戏技能——导演、玩法系统、AAA 图形、AAA VFX、游戏 UI、调试与性能分析、QA 与发布，以及三个资产生成器——随附 Vite + TypeScript 游戏脚手架、严格 TypeScript 的 VFX 套件、Playwright 画布检查器和证据校验器。

目前该包只能通过 `npx skills add` 或针对用户 runner 的检出到达 agent。本仓库没有固定一次运行所依据的文本，用户手工安装和更新它，离线运行则完全无法依赖它。本仓库已经对场景仓库和 image-to-3D 流水线拒绝过同样的状况：两者都是随包提供方内固定、只读的快照。

本仓库也已经拥有做游戏的入口。Game Studio 是一个可选 bundle，包含十九个工作流、项目设置与阶段模型、阶段门禁、角色预设、工件与检查点工具，以及一个 three.js 支持仅为薄起步模板的 Web 引擎。该起步模板能启动游戏，却不带玩法、图形、VFX、UI、调试或浏览器证据方面的手工艺指引，因此高端的 three.js 游戏请求会回退到仓库外安装的技能包。

用户否决了两条并行路线。该包必须融合进既有的游戏制作能力：Game Studio 拥有项目层，技能包拥有 Web 手工艺层，使二者合起来强于任一方单独存在。`dsh-threejs` 是场景复用、程序化世界研究与 image-to-3D 重建，不是游戏制作，因此不是入口。融合必须解决三处冲突：技能包的导演与 Game Studio 的路由重复；技能包的技能通过 `../<skill>` 与 runner 安装根寻址同级技能；技能包面向 three.js ^0.184，而本仓库固定 three.js 0.186.1。

## 解决方案

一个可选 bundle，一项能力。启用 Game Studio 会把十个 three.js 手工艺条目加入十九个工作室工作流已在使用的同一目录，禁用它则一起移除。Game Studio 保留项目所需的内容：阶段、brief 与设计文档、制作跟踪、评审、QA 计划与阶段门禁、发布、角色委派、工件与检查点工具、引擎设置与 Web 起步工程。技能包提供 Web 构建所需的内容：作为 Web 手工艺路线的导演、按阶段加载的九个专家，以及它们使用的随包脚手架、VFX 套件、画布检查器与证据校验器。

十个条目保留技能包发布的名称，且每个条目都声明自己是 Game Studio 内部的 Web 手工艺路线，而不是第二间工作室。导演不再拥有范围或阶段；它把手工艺阶段映射到工作室的工作流，并保留质量标准、评分卡、资产获取、恢复与验证职责。

Web 游戏从技能包随附的脚手架起步，它取代薄的 three.js 起步模板。脚手架与复制出的 VFX 套件运行在本仓库固定的 three.js 0.186.1 上，声明起步工程约定要求的脚本——build、test 与 smoke——并携带已提交的依赖锁。新的起步工程通过工作室既有的验证命令完成构建、测试与冒烟。

证据落在 Game Studio 已经读取的位置。画布检查器按声明的视口与状态集截图，证据校验器检查它，运行把 manifest、报告、截图和带日期的冒烟结论留在 `production/qa/` 下，因此 `game-studio-verify` 与阶段门禁读取同一项能力的证据，而不是另一个文件夹。缺少工具链——node、python3、图像生成器用的 uv、Playwright Chromium——是带安装命令的具名拒绝，绝不是被跳过的检查。

该能力保持离线与署名：不 clone、不全局安装、任何 DSH 包都不在运行时依赖 three.js，上游仓库、固定提交与 MIT 声明随副本一起提供。bundle 仍然默认关闭，因此从未启用它的 profile 行为与之前完全一致。

## 用户故事

1. 作为制作 Web 游戏的 DSH 用户，我希望十个 three.js 手工艺技能位于 Game Studio bundle 内，以便启用一个 bundle 就得到完整的游戏能力。
2. 作为 DSH 用户，我希望工作室工作流与手工艺技能呈现为一项能力，以便我不必在两个互相竞争的游戏入口之间选择。
3. 作为 DSH 用户，我希望手工艺条目保留技能包发布的名称，以便技能包自己的路由文本与我读到的任何参考仍然能解析。
4. 作为 DSH 用户，我希望每个手工艺条目都声明自己是 Game Studio 的 Web 手工艺路线，以便知道何时加载它，而不是把它当作独立工作室。
5. 作为开始 Web 游戏的 DSH 用户，我希望原型工作流把随包 three.js 脚手架交给我，以便第一个可玩切片从证据流程预期的基线起步。
6. 作为 DSH 用户，我希望脚手架安装本仓库固定的 three.js 版本，以便我构建的内容与工作室验证过的引擎笔记一致。
7. 作为 DSH 用户，我希望脚手架声明冒烟命令，以便工作室的冒烟门禁无需手写脚本就能运行它。
8. 作为 DSH 用户，我希望画布检查器在一个浏览器中截取我声明的每个视口与状态对，以便一次运行就产出可比较的证据。
9. 作为 DSH 用户，我希望每条截图行报告 PASS/FAIL、GPU、像素指标、超预算行、错误数与文件路径，以便我从一行判断一次运行。
10. 作为 DSH 用户，我希望证据校验器检查声明的运行 ID、视口、状态、非空白截图与工件，以便覆盖范围是被证明的，而不是被声称的。
11. 作为 DSH 用户，我希望证据落在 Game Studio 已经读取的位置，以便验证工作流与阶段门禁无需特殊配置就能看到它。
12. 作为 DSH 用户，我希望冒烟结论是工作室格式的带日期报告，以便 QA 门禁能评定这次运行。
13. 作为 DSH 用户，我希望脚手架、VFX 套件与参考都处在本仓库的 three.js 版本，以便复制的代码与安装的库一致。
14. 作为 DSH 用户，我希望缺少工具链时按带安装命令的具名拒绝失败，以便停滞的运行得到诊断而不是猜测。
15. 作为生成模型、图像或音频的 DSH 用户，我希望三个资产技能保持可选并受凭据门控，以便程序化游戏不需要付费 API。
16. 作为 DSH 用户，我希望资产任务及其恢复记录在工作区，以便中断不会重复花费额度。
17. 作为 DSH 用户，我希望随包技能目录只读，以便我的状态与截图留在工作区，随包树保持完整。
18. 作为 DSH 用户，我希望新的 Web 起步工程通过一条命令链完成构建、测试与冒烟，以便第一次构建就证明自己。
19. 作为 DSH 用户，我希望工作室的引擎视图报告 Web 构建基线，以便知道项目运行的 three.js 版本。
20. 作为 DSH 用户，我希望验证工作流保留其结论规则，以便被跳过的截图不能变成通过。
21. 作为只修一个 HUD 的 DSH 用户，我希望手工艺层窄幅运行，以便小改动不会触发整轮工作室流程。
22. 作为 DSH 用户，我希望手工艺条目按描述路由，以便游戏请求不必点名就能找到导演。
23. 作为 DSH 用户，我希望上游仓库、固定提交与 MIT 声明被记录，以便知道我跟从的是哪份文本。
24. 作为 DSH 用户，我希望 bundle 默认关闭，以便从未启用它的 profile 行为与之前一致。
25. 作为 DSH 维护者，我希望技能包作为固定快照位于既有包内，以便加入它不需要新包、bundle 行或发布界面。
26. 作为 DSH 维护者，我希望为该包设置第二个提供方，以便每份署名保持真实，工作室的上游归档不会与之混在一起。
27. 作为 DSH 维护者，我希望该包的上游专属文件按记录的规则排除，以便包发布的是能力，而不是任何与构建叙事矛盾的内容。
28. 作为 DSH 维护者，我希望该包的资产树像同级上游树那样被排除在文档、prose、翻译与 lint 门禁之外，以便发布它无需逐文件例外。
29. 作为 DSH 维护者，我希望目录与 parity 记录区分随包手工艺技能与工作室上游工作流的移植，以便 parity 保持诚实。
30. 作为 DSH 维护者，我希望损坏的随包文件在加载时带着出问题的路径失败，以便不完整的副本不能作为更短的目录发布。

## 实现决策

**包与提供方。** 技能包作为第二个随包提供方加入 `@deepseek-ai/dsh-skill-game-studio`，由同一个插件注册。该提供方携带技能包自己的上游署名（`majidmanzarpour/threejs-game-skills`）与十个技能目录名；工作室既有的提供方保留自己的上游。两者共用 bundled-provider 的发现、加载与失败语义：缺失或无效的 `SKILL.md` 报告一次、从完整目录中省略，并在加载时移除其条目；没有 skill 注册表的组合让注册闲置；dispose 插件会移除全部注册。提供方名称在注册表内保持唯一。

**快照布局与记录。** 技能包逐字随附在包的 assets 根下：每个技能一个目录，各技能的 `references/`、`scripts/` 与 `assets/` 保留在其自己的目录内，因为脚手架、VFX 套件、评分卡锚点、检查器与校验器都相对其所属技能解析。随包记录说明上游仓库、随副本一起提供的 MIT 许可证文件、随包文件树、排除的上游专属路径与重同步流程。随包条目引用的每个路径都在包内解析；运行时不会抓取任何内容。

**排除的上游专属文件。** 安装器、根 `scripts/` 树（含其维护者测试）、根 `package.json` 与锁、根 `README.md` 与 `AGENTS.md`、`.gitignore`、每个技能的 `agents/openai.yaml`、CI 与发布元数据都按记录的规则排除。许可证保留。排除规则是快照记录的一部分，后续重同步会重放它，而不是重新发现。

**寻址适配。** 每个随包条目的同级技能与 `this-skill-dir` 段落改写为加载后的基目录约定：目录条目报告技能的基目录，同级技能按其发布名称解析在其旁边，正文与参考中的每个相对路径都加上该基目录前缀。Runner 安装根与该包按 runner 的发现链被移除。脚本继续相对自身解析自己的输入，因此绝对路径运行无需安装位置。

**导演降级。** 导演成为 Web 手工艺路线，而不是总的游戏入口。它声明 Game Studio 拥有范围、阶段、设计文档、评审、QA 结论与发布，而导演拥有 Web 构建如何完成。其阶段表映射到工作室工作流——设计与 brief 到 start/design，可玩循环到 prototype，图形、VFX 与 UI 到各自阶段，调试到 review/polish，发布证据到 verify/release——九个专家按阶段加载。导演保留质量标准、视觉评分卡、资产获取与恢复，以及验证职责；在 DSH 工具存在之处，委派指引保持通用，命名工作室的委派界面，而不是 runner 专属界面。

**Three.js 基线。** 游戏工作把 three.js `0.186.1` 与 `@types/three` `0.186.0` 精确固定，匹配工作室的 Web 引擎笔记与起步工程。脚手架的依赖范围变为精确 pin 并提交锁，随包文本中每处 `^0.184` 引用变为 `0.186.1`，并对照本仓库随包的 r177–r186 变更笔记重新检查 VFX 套件、脚手架 TypeScript 与参考。脚手架保留其测试钩子、带种子的 RNG、Playwright 截图与 bot 试玩模板。

**起步工程替换。** Web 起步工程的 `three` 变体变为技能包脚手架：`create-web-starter` 为该渲染器复制完整脚手架树，而不是三个模板文件；写入工作室的 `project.yaml`（Web 引擎，run/build/test/smoke 命令）、工作室 README 与 `verify-starter.mjs`；并保留已提交的 `package.json`、锁与 `src/main.ts`。脚手架获得 `smoke` 脚本与起步工程约定要求的其他 build/test 脚本。`verify-starter.mjs` 保持不变，且必须在新变体上通过。薄的 three 模板被删除，而不是保留在它旁边。

**证据约定。** 检查器的 manifest、报告与截图位于 `production/qa/evidence/` 下（`evidence.json` 加一个运行目录），每次验证通过都会在 `production/qa/smoke-<date>-<runId>.md` 写一份带日期的冒烟报告，携带运行 ID 与整次运行的 `Verdict: PASS` 行。检查器与校验器的默认值、帮助文本，以及随包路由与参考，都更新为这些路径。不写快速运行标记。Game Studio 既有的证据扫描、QA 视图与阶段门禁无需新的扫描代码即可读取这些位置；通过需要声明的截图集与校验器结果，缺少工具链是具名拒绝。

**目录与 parity 区分。** 十个手工艺条目是随包技能，不是工作室 78 条上游工作流的移植。目录、parity 记录与迁移覆盖保持工作室的移植统计不变，并把该包记录为其自己的随包家族；每个随包 `game-studio-*` 目录都能解析的既有断言仍为十九，而组合预期增长到二十九个条目。不把手工艺技能声明为工作室工作流移植。

**文档。** 包 README 说明两个提供方、条目家族、署名、起步工程约定、证据位置与已知限制。Game Studio 用户指南增加 Web 手工艺路线、起步工程与证据链。规格与其中文对侧遵循仓库的配对约定；上游技能文本保持其自身语言。

**门禁与发布。** 技能包的资产树加入既有的上游资产排除，覆盖文档、prose、翻译配对与 lint 门禁；包的 published-assets 工作区约束覆盖它；不改客户端 UI、locale 或插件清单 artwork。bundle 保持可选且默认关闭。

## 测试决策

这里的好测试检查可观察的约定，而不是技能包自身的实现：存在哪些目录条目，每个加载正文命名什么、其基目录解析到哪里，损坏副本会报告哪种失败，新的起步工程产出什么，以及 Game Studio 是否看到一次通过写下的证据。它们不断言生成游戏的渲染质量；技能包的验证组合仍是那里的权威。

按优先级从高到低的 seam。主 seam 是从本仓库自己的 loader 配置加载的真实 Cordis 组合所见的 skill 注册表：目录列出十九个工作室工作流加十个手工艺条目，每个手工艺条目携带其发布名称、可路由它的描述、技能包的上游署名与包内的基目录，加载任一手工艺条目返回其改写后的正文。失败 seam 一次破坏一个随包文件——缺失的 `SKILL.md`、与目录不一致的 frontmatter 名称、正文引用的缺失参考——每种都产生一次具名路径的失败报告，从原本完整的目录中省略，并在加载时返回空正文。

起步工程 seam 从临时工作区开始：`create-web-starter --renderer three` 产出脚手架、带 run/build/test/smoke 命令的工作室 `project.yaml`、README 与 `verify-starter.mjs`，以及已提交的锁；随后 `verify-starter` 复制已提交的树，安装锁定依赖，构建并运行项目测试。缺少浏览器或工具链时按安装命令报告阻塞，绝不报告为通过。先例：工作室的组合、技能正文与工作流端到端套件，以及重建包的随包路径与随包运行测试。

证据 seam 在临时游戏工作区上运行检查器与校验器，并断言 manifest、运行目录、截图与带日期的冒烟报告落在 `production/qa/` 下；随后工作室的工件工具与工作区上下文报告这些证据，阶段门禁评定冒烟结论。声明了但缺失、空白或记录到错误的截图会失败。pin 约定测试断言脚手架、锁与随包文本恰好携带 `0.186.1`/`0.186.0`，且不残留 `^0.184`；路径约定测试断言手工艺条目引用的每个路径都在包内解析。

## 不在范围内

不改变 `dsh-threejs` 能力：场景复用、程序化世界研究与 image-to-3D 重建及其 three.js 0.184 快照 pin 保持原样，两项能力互不交叉引用。

不新增包、bundle 行、发布界面或默认开启行为：融合后的能力位于既有的可选 Game Studio bundle 内，并随之开关。不为技能包新增 DSH 工具、客户端界面、locale 或插件清单 artwork，也没有 CI 任务运行检查器或校验器。

不重写超出已记录适配的上游技能文本：不做本地化，不把十个条目合并成一个路由正文，不用本仓库的 prose 替换技能包参考，也不移植到 TypeScript。技能包自己的维护者测试留在 Node 测试运行之外。

不运行付费提供方、不安装引擎，也不重新验证或重新评定上游的视觉评分卡、工作流评估或已记录门禁。不新增工作室角色，不改变十九个工作流的阶段模型或门禁规则，也不在固定快照及其记录的重同步流程之外自动跟踪上游仓库。

部分内容已被 Game Studio 技能融合（`docs/specs/game-studio-skill-fusion/spec.md`）取代：`game-studio` 入口现在是全部三十个 Game Studio 技能的唯一模型可见路由，因此这十个条目不再由模型单独路由。它们的正文、基目录寻址与手工艺内容保持不变，本说明记录路由与可见性的取代关系。它们的已发布命令随后被 [游戏工作室只发布一个命令](../../upgrade-guide/v0.3.0-alpha.1/game-studio-single-entry/guide.zh.md) 移除，因此 `/game-studio` 是唯一的游戏工作室命令。

## 补充说明

worker 需要的事实。上游为 `majidmanzarpour/threejs-game-skills`，提交 `def2d5b2525bde4cfc1a4f4be33049f7a09c60c9`，MIT 许可，版权 2026 Majid Manzarpour；声明必须随副本一起提供。技能包的十个目录是 `threejs-game-director`、`threejs-gameplay-systems`、`threejs-aaa-graphics-builder`、`threejs-aaa-vfx-builder`、`threejs-game-ui-designer`、`threejs-debug-profiler`、`threejs-qa-release`、`threejs-3d-generator`、`threejs-image-generator` 与 `threejs-audio-generator`；脚手架位于 `threejs-gameplay-systems/assets/threejs-vite-game/` 下，VFX 套件位于 `threejs-aaa-vfx-builder/assets/vfx-kit/` 下，检查器位于 `threejs-qa-release/scripts/` 下，校验器位于 `threejs-game-director/scripts/` 下，评分卡锚点位于 `threejs-aaa-graphics-builder/assets/scorecard-anchors/` 下。

Game Studio 的提供方只携带一个上游，因此技能包需要自己的提供方；组合套件目前预期十九个 `game-studio-*` 目录，目录列出它们，而 parity 记录统计 78 条上游工作流，且不得吸收手工艺条目。Web 起步工程目前复制三个模板文件加画布样板，并要求已提交的 `package.json`、`npm-shrinkwrap.json` 与 `src/main.ts`；`verify-starter.mjs` 在临时副本中运行 `npm ci`、`npm run build` 与 `npm test`，并接受 `DSH_GAME_STUDIO_NPM_OFFLINE=1`。薄的 three 模板已声明 `smoke`、单元与端到端测试及单文件构建；技能包脚手架声明 build、preview、Playwright 测试、`verify:visual` 与 `inspect:canvas`，随附 `package-lock.json` 而非 shrinkwrap，并需要 smoke 脚本与锁定的精确 pin。

Game Studio 的证据检测器读取 `production/qa/evidence/` 文件或运行目录以及 `production/qa/test-evidence.md`，其冒烟门禁只评定名为 `production/qa/smoke-YYYY-MM-DD*.md`、带非快速 `Verdict:` 行的文件，因此上述证据路径是约定，不是偏好。r177–r186 变更笔记记录了这里相关的发布变更，包括移除 `PCFSoftShadowMap`、弃用 `Clock`、`FileLoader.load` 不再返回内容、`Source` 变为 `TextureSource`、`Object3D.dispose` 与 `matrixWorldNeedsUpdate`；技能包已使用 `PCFShadowMap` 且不使用 `Clock`，但随包参考中每处 three.js 建议都经过重新检查，而非假设。

工具链归属留在消费方：脚手架、校验器与资产生成器用 `python3`，图像生成器的内联依赖用 `uv`，检查器与起步工程测试用 node 与 Playwright Chromium，脚手架用游戏工作区自己的 `npm install`。技能包的维护者检查——shell 语法、skill 校验与 `scripts/` 下的辅助测试——不随包，也不由本仓库运行。
