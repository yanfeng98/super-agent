---
description: "内置的 three.js 能力：负责在场景、程序化世界与技法之间路由的路由条目，按清单发布、每一行各自成为目录条目的场景库，以及图片转 3D 重建条目。"
kind: "package-reference"
---

# @deepseek-ai/dsh-skill-threejs

[English](README.md) | 中文

## 概述

本提供方把内置的 three.js 能力按路线发布成多个目录条目。`dsh-threejs` 把任务路由到对应条目，并写明固定的 three.js 0.184、只读快照规则与新增场景的准入条件。随包 `scenes/manifest.json` 索引到的每个场景携带该场景仓库的归属各自成为条目，因此新增场景是一份快照目录加一行清单。`dsh-img2threejs` 保留自己的名称、上游归属与随包重建管线，因此重建与世界场景是同一能力的两条路线。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

把本提供方与技能注册表、`dsh-tool-skill` 一起挂载。路由条目以提供方名 `dsh-threejs` 注册到 bundled 技能层级（600）并声明 `shipped`，因此与 Harness 其他内置技能同组；重建条目以 `dsh-img2threejs` 注册提供方，每个场景以场景 id 为名注册提供方。

```yaml
- id: skill-threejs
  name: '@deepseek-ai/dsh-skill-threejs'
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `assetRoot` | 随包 `assets/` | 存放 `dsh-threejs` 路由目录、`dsh-img2threejs` 重建目录与 `scenes/` 场景库的绝对路径。可设为迁移后的副本，测试就是这样做的。 |

相对 `assetRoot` 会在加载时失败。要从 profile 中撤下该能力，把挂载行替换为 `disabled: true`。

### 目录内容

| 条目 | 可调用方 | 归属 |
|---|---|---|
| `dsh-threejs` | 模型与用户 | 无：本产品自有文本 |
| `dsh-img2threejs` | 模型与用户 | `img2threejs/img2threejs`，即重建项目 |
| `dsh-scene-laas` | 模型与用户 | `Braffolk/fable5-world-demo`，即 LAAS 场景仓库 |
| 之后每个清单行一个条目 | 模型与用户 | 该行声明的场景仓库 |

路由条目的描述覆盖它负责的三条路线——复用或展示场景、程序化构建世界、学习场景的绘制方法——因此普通任务无需用户点名也能找到它。重建条目保留它原先的描述，匹配图片转 3D 重建、细节准确的对象重建、雕塑规格与分阶段代码生成。场景条目的描述取自该行的 `description`，把模型引导到该场景的复用或学习。

更近一层的同名技能胜出：项目或用户技能目录替代本提供方提供目录条目与正文；在同一层内，bundled 层级排在最后。

### 场景库

`assets/scenes/manifest.json` 每个随包场景一行：

| 字段 | 必填 | 含义 |
|---|---|---|
| `id` | 是 | 场景 id：目录名、目录条目名与提供方名。kebab-case，且不得复用路由条目的名字。 |
| `description` | 是 | 引导模型找到该场景的目录描述。 |
| `upstream` | 是 | 快照所取的仓库，形如 `owner/repository`。 |
| `commit` | 是 | 快照固定的完整小写 40 位提交 SHA。 |
| `license` | 是 | 场景目录内的许可证文件，其声明随副本一同传播。 |
| `preview` | 是 | 该场景自身画面的预览图路径：场景目录内一个存在的、浏览器支持的图片文件。 |
| `entryCommand` | 是 | 把场景复制到工作区的命令；`<scene>` 代表场景加载后的基目录，由条目替换为实际路径。 |
| `installCommand` | 是 | 在工作区副本中安装工具链的命令。 |
| `showcaseCommand` | 是 | 提供展示的命令。 |
| `showcaseUrl` | 是 | 展示所用的 HTTP(S) 回环地址，条目会把它在右侧栏浏览器标签页中打开。 |
| `toolchain` | 是 | 非空的包名到版本的映射，声明使用方必须安装什么。 |
| `referenceMaterial` | 是 | 非空的场景目录内路径列表，例如参考帧与门禁截图。 |

场景 id 不得复用本包已经发布的名称，因此路由条目与重建条目始终可点名。新增场景是一份 `assets/scenes/<id>/` 目录加一行清单。场景目录、许可证文件、预览图或参考材料缺失，`commit` 不是固定 SHA，`showcaseUrl` 不是 HTTP(S) 回环地址，`id` 与另一行重复，或有目录没有对应清单行时，加载会失败并指出出错字段或目录。`preview` 为空、是绝对路径、越出场景目录、指向目录、指向缺失文件，或指向非浏览器支持的图片时同样失败，并指出该行与 `preview` 字段。清单文档或某行上出现未知字段时同样失败，因此拼写错误不会悄悄丢掉一项声明。

本提供方在目录条目旁挂载一个只读的场景库界面。Remote `sceneLibrary.list()` 无需活动 Session 即可作答，也不随工作区变化：它按清单顺序为每行返回一条记录，包含 id、描述、上游仓库、固定提交、预览图、按声明顺序排列的参考帧、按所声明目录的阶段目录分组的门禁截图，以及场景条目的四步展示链。`GET /api/scene-library/image?scene=<id>&image=<场景内相对路径>` 只提供该清单声明的图片，并带上文件的媒体类型；未知场景、未声明或越界路径、非图片与缺失文件都会被拒绝，且不会向快照写入任何内容。展示链与条目正文来自同一次渲染，因此面板与条目不会各自漂移。使用方从 `@deepseek-ai/dsh-skill-threejs/types` 导入这些记录类型。

场景条目先加载其素材页——参考帧与门禁截图，无需安装任何东西即可查看——然后给出一条编号的展示链路：把快照复制到工作区、在那里安装工具链、启动展示、在右侧栏浏览器标签页中打开其回环地址。每个工具链包都附带精确的安装命令，因此缺包是一次点名拒绝并给出修复命令，而不是被跳过的一步。场景自己的记录写明了这条链路之外、实际运行时会出现什么：没有 WebGPU 的浏览器看到的运行环境检查提示、只有软件适配器时的卡住位置，以及缺工具链时的报错。

### 可观察的成功与失败

路由条目在目录中出现一次，加载返回随包正文，基目录位于包内；重建条目以 `dsh-img2threejs` 出现一次，携带重建项目的归属，加载返回随包重建正文，其基目录是随包重建目录；每个场景行各自成为条目，加载返回写明其上游、提交、工具链、命令与参考路径的正文。这些正文引用的每个路径都能在包内解析。

与随包目录不一致的清单会在插件 apply 期间、任何注册发生之前失败，并指出出错字段或目录。路由条目与重建条目都保持共享 bundled provider 的失败语义：缺失或无效的 `SKILL.md` 会从完整目录中省略，并通过 `ctx.logger.warn` 只报告一次；加载在使目录失效后返回 `undefined`。没有技能注册表的组合会让每一行保持空闲，而不是报告待处理的依赖；释放插件会移除所有注册。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节 — 点击展开</summary>

`apply` 解析资产根目录，读取并校验场景清单，然后通过共享 bundled provider 注册路由条目与重建条目，为每个场景行注册一个提供方，并在它们身旁挂载场景库 Remote。注册顺序是路由条目、重建条目，然后才是清单行，因此各行保持作者写下的顺序。

共享 bundled-provider 源码只携带一个 `upstream` 归属，而这里的每个条目都需要自己的归属：路由条目属于本产品，`dsh-img2threejs` 属于重建项目，每个场景属于其仓库。因此路由条目与重建条目各自构建一份 source 交给共享辅助函数注册，发现、失败报告与候选投影都由它负责。场景直接对 `ctx.skills.registerProvider` 注册，只是因为它们的额外归属否则会变成第二份共享 source；它们保留同样的行为——每个条目一个提供方、`shipped`、bundled 层级、目录型资源基址，以及延迟的 `skills` 注入使该行在注册表缺失时空闲。场景行在加载时已完成校验，因此它们的发现过程不会报告失败，正文来自该行而非读取文件。

重建目录是只读资源材料：`forge/` 脚本相对技能根解析它们的 `grimoire/` 与 `docs/` 输入，每个随包入口脚本在本地导入前关闭字节码缓存，运行状态与产物留在用户工作区。`forge/tests` 内的 Python 套件仍是管线确定性门禁的权威；它不属于仓库的 Node 测试运行。

清单校验同时覆盖文档、每一行与随包目录。字段检查在读取该行时进行；目录检查在所有行解析完成后进行，因此游离目录与坏行会在同一次加载中报告。参考材料与许可证路径相对场景目录解析，越界即拒绝。预览图路径同样解析，并读取文件开头字节识别是否为浏览器支持的图片，因此清单与端点共用同一套图片判定，不会声明一个端点无法提供的图片。

| 文件 | 作用 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：资产解析、清单读取，以及路由、重建与场景的注册 |
| [`src/img2threejs.ts`](src/img2threejs.ts) | 重建条目：提供方身份、上游归属、技能目录与注册 |
| [`src/scene-manifest.ts`](src/scene-manifest.ts) | 清单文档与行校验、预览图检查，以及与随包目录的一致性检查 |
| [`src/scene-library.ts`](src/scene-library.ts) | 每行一个提供方，以及按该行一次性渲染的条目正文与四步展示链 |
| [`src/scene-images.ts`](src/scene-images.ts) | 场景库提供的位图媒体类型与共用的开头字节读取器 |
| [`src/scene-surface.ts`](src/scene-surface.ts) | 展示记录：预览图、参考帧、阶段分组与展示链 |
| [`src/scene-remote.ts`](src/scene-remote.ts) | `sceneLibrary` Remote 与它的只读图片端点 |
| [`src/types.ts`](src/types.ts) | 与客户端使用方共享的公开展示记录类型 |
| [`assets/dsh-threejs/SKILL.md`](assets/dsh-threejs/SKILL.md) | 路由正文：加载哪个条目、固定版本、展示流程与准入条件 |
| [`assets/dsh-threejs/references/threejs-api-notes.md`](assets/dsh-threejs/references/threejs-api-notes.md) | 固定 three.js 版本的已验证 API 笔记 |
| [`assets/dsh-threejs/references/techniques/`](assets/dsh-threejs/references/techniques) | 地形、侵蚀、散布、LOD 与贴片、体积光、水体 |
| [`assets/scenes/manifest.json`](assets/scenes/manifest.json) | 场景库索引，也是声明场景的唯一位置 |
| [`assets/scenes/dsh-scene-laas/`](assets/scenes/dsh-scene-laas) | 固定的 LAAS 快照：上游源码树、其截图与比对工具、工作笔记与状态记录、简报、参考帧与门禁截图 |
| [`assets/scenes/dsh-scene-laas/SNAPSHOT.md`](assets/scenes/dsh-scene-laas/SNAPSHOT.md) | 快照记录：上游仓库、固定提交、随包树、被排除的上游专用路径、重新同步流程，以及展示运行、无 WebGPU 时的提示与缺工具链时的报错 |
| [`assets/scenes/dsh-scene-laas/LICENSE`](assets/scenes/dsh-scene-laas/LICENSE) | 上游 MIT 许可证声明，随副本一同传播 |
| [`assets/dsh-img2threejs/SKILL.md`](assets/dsh-img2threejs/SKILL.md) | 重建路由正文：操作顺序、硬性规则与加载后的基目录契约 |
| [`assets/dsh-img2threejs/forge/`](assets/dsh-img2threejs/forge) | 仅用标准库的重建管线、它的 profile 与随包 Python 套件 |
| [`assets/dsh-img2threejs/plugin-home/`](assets/dsh-img2threejs/plugin-home) | 随包插件 home：角色插件、`img2_core` 子集，以及 registry 与 expected-domains 清单 |
| [`assets/dsh-img2threejs/integrations/glb_character_pipeline/`](assets/dsh-img2threejs/integrations/glb_character_pipeline) | GLB 参考重建路线及其工作区本地依赖安装 |
| [`assets/dsh-img2threejs/grimoire/`](assets/dsh-img2threejs/grimoire) | 重建路由与脚本在每个阶段读取的参考库 |
| [`assets/dsh-img2threejs/docs/`](assets/dsh-img2threejs/docs) | 分阶段提示词、插件与安装说明，以及重建路由引用的材料 |
| [`assets/dsh-img2threejs/LICENSE`](assets/dsh-img2threejs/LICENSE) | 重建快照的上游 Apache-2.0 许可证 |

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [技能子系统参考](../../../docs/subsystems/skills.zh.md) — 本包接入的注册表、提供方契约与目录渲染。
- [skill](../skill/README.zh.md) — 注册表与调用策略类型。
- [img2threejs 上游](https://github.com/img2threejs/img2threejs) — 重建快照的固定来源及其发布历史。
- [skill-rea](../skill-rea/README.zh.md) — 路由条目沿用其失败约定的同级上游提供方。

-----

<a id="model-experience"></a>
## 模型体验

间接地，通过 `dsh-tool-skill` 渲染目录条目与加载后的正文。

#### KV Cache effect

路由条目、重建条目与每个场景行的描述从第一个请求起就进入会话目录，因此目录随随包场景数量增长。正文只在加载点进入对话：不涉及场景的会话只为那一行描述付出代价，而不是整份快照目录树。重建正文很大，加载它是有意的上下文决定，而不是默认行为。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

这些限制描述本提供方不做什么，是当前包约束，不是任务清单。

- **只发布一个场景，且以固定快照形式** — `dsh-scene-laas` 随包 LAAS 世界 demo 在其固定提交上的完整上游树：约 175 MB 的源码、工具、工作笔记、参考帧与门禁截图。更多场景以一份快照目录加一行清单的形式加入；行与目录必须一致这一规则，正是它阻止残缺副本以更短列表的形式发布。
- **不引入 three.js 依赖** — 本包不提供渲染器、打包器或浏览器自动化。`three`、场景的构建工具与截图工具由使用方安装到工作区副本；缺失时是拒绝而不是跳过。任何 DSH 包都不新增 three.js 运行时依赖。
- **场景需手工同步** — 快照按与其一起记录的流程从上游提交手工复制；没有构建步骤跟踪场景仓库，因此在有人重新同步前快照会与上游漂移，而固定的提交使该漂移可见。
- **不做渲染验证** — 本仓库测试覆盖副本完整性：目录条目、加载正文、基目录、清单一致性、路径契约与失败路径。场景的渲染由它自己的验证矩阵负责，本仓库既不重跑也不重新评判其门禁与下限。
- **展示依赖侧边栏浏览器** — 场景条目会在右侧栏浏览器标签页中打开展示的回环地址。Desktop 默认启用该标签页；Web profile 通过启用其 `ui-sidebar-browser` 行来选择加入。WebGPU 仍是场景自身的要求，因为浏览器标签页只负责渲染页面，无法给缺少 GPU 的浏览器补上 GPU。
- **仅英文** — 路由正文与参考笔记是本产品的英文文本；插件元数据已本地化，但场景条目的描述与正文保持其清单行使用的语言。
- **没有逐场景配置** — 提供方只暴露一个资产根目录，并只发布清单声明的行。
- **重建包的依赖与域在用户侧** — GLB 路线所需的 `numpy` 与 `Pillow` 不随包；缺失时是点名 `integrations/glb_character_pipeline/setup_env.sh` 的 exit-2 拒绝，而不是跳过阶段。CS2 武器皮肤与私有环境插件仍需通过独立的 `img2` harness 安装；点名了未安装的域时运行会显式失败，而不是降级为 `generic`。
- **重建快照需手工同步** — 三份上游快照（本体与集成、角色插件、`img2_core`）通过复制更新的提交并重放本 README 开发备注中记录的改法而来；没有构建步骤跟踪这些仓库。随包的 `plugin-home/expected-domains.json` 与 `plugin-home/plugins.json` 必须一起修改。
- **重建管线门禁不在 Node 测试运行内** — 随包 `forge/tests` 套件在纯 Python 3.10+ 解释器上、从随包重建目录运行，是管线确定性门禁的权威；仓库的 Vitest 运行只覆盖目录条目、加载正文与随包树。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>给维护者的工作上下文 — 点击展开</summary>

路由正文是本产品自有文本，因此没有 `upstream` 标签，`/` 菜单把它归入 Harness 内置分组。请勿把场景专属内容写进路由：属于某个场景的事实应放在该场景的清单行或快照里，路由只陈述共享规则。

清单就是契约。改变场景条目发布什么，就是清单改动加上读取新字段的代码，且在同一提交内完成；包测试断言行字段、目录一致性与失败信息，因此新的必填字段会在到达用户之前就在测试中失败。

新增场景：把快照复制到 `assets/scenes/<id>/`，在 `assets/scenes/manifest.json` 加一行，运行包测试，并在该场景自己的快照笔记里记录上游仓库与提交。不要为新场景改动路由正文。

基础快照为上游提交 `0c0c49bc168e648dbaf9c8c080474de0b3a941b6`（skill-2.0.1 发布）；`integrations/glb_character_pipeline/` 快照来自同一提交，此前被排除。character 插件快照为 `img2threejs/plugin-character` 的提交 `377ddf870e64d976eafaa94920f7b94db6628a0c`（v0.2.0）；其运行时树与标签 `v0.2.0`（`796dd9caf3f299958cf75b2294f54b37dc23ada9`）一致，后续提交只增加了安装器与内部 OpenSpec 证据。`img2_core` 子集为 `img2threejs/img2` 的提交 `76c6fd99912e4964c6df55dcfa25305eeb3db020`（标签 `v0.5.0`）。随包改法为：

1. Frontmatter `name` 改为 `dsh-img2threejs`；description、license 与 version 保持上游原样。
2. 「Canonical shared checkout」一节改为加载后基础目录契约：给每个 `forge/`、`grimoire/`、`docs/`、`integrations/` 与 `plugin-home/` 路径前置报告的基础目录，并把状态与产物写入当前工作区。循环里「从技能根运行脚本」一句遵循同一规则。
3. 「Forge Runtime Contracts」一节把 showcase checkout 命令替换为随包标准库套件命令。
4. `stage5_rig` 的文档字符串改为指向随包绑定契约，而不再指向未发布的 `PLAN_1.5_ANIMATION_READY_RIGS.md`；`img2` harness 段落不再指向上游未随包的 README。
5. 排除仅上游使用的树：安装器（`bin/`）、CI 与发布脚本（`scripts/`）、被 gitignore 的 showcase `runtime/` 树、赞助商图（`assets/`）、`README.md`、`CHANGELOG.md`、`ROADMAP.md`、`CONTRIBUTING.md`、`CLAUDE.md`、`LAB-FINDINGS.md`、`skills/` 安装器变体，以及除 `glb_character_pipeline/` 外的所有 `integrations/` 子树。
6. 随包 Python 套件删除测试对象是已排除树的用例：`test_issue_triage.py`（`scripts/issue_triage.py`）、`test_release_metadata.py`（`scripts/release_metadata.py`）、一个 `.gitignore` 跟踪检查、两个 README/CHANGELOG 发布元数据检查，以及一个 `integrations/vision` 项目检查。记录的最低收集数从 1399 降到 1391；套件在纯 Python 3.10+ 解释器上以 `OK (skipped=64)` 通过，跳过项是需要 showcase 或可选适配器的检查。
7. 每个随包入口脚本都在导入本地模块前设置 `sys.dont_write_bytecode = True`，因此以绝对路径运行不会在只读脚本旁留下字节码。
8. 随包套件新增 `test_packaged_paths.py`，解析路由文本或随包脚本引用的每个 `grimoire/` 与 `docs/` 路径；新增 `test_packaged_run.py`，在临时工作区初始化状态并查询下一步，且断言技能目录未被改动。记录的最低收集数从 1391 升到 1395。
9. 把 `plugin-character` 从上游快照复制到 `plugin-home/plugins/character/`，排除 npm 安装器（`cli/`）、CI（`.github/`）、内部 OpenSpec 记录（`.opencode/`）、`.gitignore`、`README.md`、`CHANGELOG.md` 与 `CLI_QUICKSTART.md`。`SKILL.md` 把安装句改为随包注册，并把套件命令指向随包 harness；`domain.json`、`gates.json`、`plugin.json`、`tools/`、`reference/` 与 `tests/` 保持上游字节。
10. `plugin-home/harness/img2_core/` 携带上游 `img2_core` 子集（`__init__.py`、`paths.py`、`gate_runner.py`、`state.py`）及其 Apache-2.0 `LICENSE`；`plugin-home/plugins.json` 是本包自有的 registry，按记录的提交声明 `character` 插件；`plugin-home/expected-domains.json` 是本包自有的清单，声明该快照必须由该插件提供 `animated-character`。
11. 五个导入 `img2_core` 的插件入口脚本（`gate_rigging`、`rig_glb_reference`、`rig_mesh_parity`、`anim_clip_features`、`anim_action_design`）在 `$IMG2_HOME` 指向没有 `harness/img2_core` 的 home 时回退到同目录的 `tools/_img2_local.py`；每个随包工具都在导入本地模块前设置 `sys.dont_write_bytecode = True`，`_img2_local.py` 相对自身解析随包 harness，而不是写死安装路径。
12. `forge/_shared/domains/__init__.py` 除仓库内模块与选定的 `$IMG2_HOME` 外，还读取随包插件 home。域 id 重复时随包声明优先，因此已安装的同名插件不贡献内容，也不会让整个 registry 失败。
13. `forge/stage3_build/run_gates.py` 先扫描随包 home，再扫描选定的 `$IMG2_HOME`；每个插件的 gate runner 与门禁子进程都收到其注册所在的 home，因此随包插件解析随包 harness。`emit_target.run_bounded` 接受相应的环境覆盖。
14. 路由与安装文本的改法：`SKILL.md` 把 `animated-character` 列为内置，并删除「requires the installed plugin-character」措辞；`docs/PLUGINS.md`、`docs/INSTALL.md`、`docs/ARCHITECTURE.md`、三份 Stage R 文档与 `docs/standard-prompts/build.md` 说明 character 插件已随包、无需 `img2 add`。
15. 随包套件新增 `test_packaged_plugin.py`：在隔离 `HOME` 且无 `$IMG2_HOME` 时 profile 从随包 home 注册，九步绑定步骤解析为随包绝对路径，已安装副本不会覆盖它，门禁在插件夹具上把全部十二项检查（G1-G12）评估为通过，终端门禁扫描运行随包插件，且一次 character 运行后技能树字节不变。记录的最低收集数从 1395 升到 1400；套件为 `Ran 1400 tests`、`OK (skipped=63)`。
16. 插件自己的套件随包在 `plugin-home/plugins/character/tests/`；在该目录下用 `IMG2_HARNESS_DIR=<skill-base>/plugin-home/harness PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests` 运行（纯 Python 3.10+ 解释器上 `OK (skipped=5)`）。
17. 从基础快照复制 `integrations/glb_character_pipeline/`，并新增 `requirements.txt`、`setup_env.sh` 与 `python/check_dependencies.py`。依赖由用户侧提供：`setup_env.sh` 创建工作区本地 venv 并安装 numpy/Pillow；读者把 Node 脚本复制到可写目录并用 `IMG2THREEJS_GLB_NODE_DIR` 指过去。`build-character.sh` 在 Stage 2 与受门控的 UV bake 前运行依赖检查，每个导入 numpy/Pillow 的脚本都先调用 `python/dependency_support.require_modules`，因此缺包时以退出码 2 给出安装命令，而不是跳过阶段。集成的每个 Python 入口都在导入本地模块前设置 `sys.dont_write_bytecode = True`，因此以绝对路径运行不会改动只读技能树。
18. 路由、提示词与安装文本改法：`SKILL.md` 增加基础目录路径、本地 GLB 指引与随包集成的依赖规则；`docs/GLB_CHARACTER_PROMPT.md` 与 `docs/GLB_CHARACTER_POLISH_PROMPT.md` 把 `uv sync`/checkout 命令替换为随包安装与工作区路径；`docs/INSTALL.md` 与 `docs/PLUGINS.md` 说明 GLB 参考集成已随包、依赖由用户侧提供；`docs/GLB_CHARACTER_ANIMATION_PROMPT.md` 增加基础目录规则。
19. 随包套件新增 `test_packaged_glb_route.py`（8 个：probe → 共享 profile → 六通道比对的端到端路线；依赖检查拒绝；编排器拒绝；脚本级拒绝；三份提示词文档点名随包安装；measure 脚本保持技能树不变；安装脚本拒绝技能内 venv；集成快照清单）。记录的最低收集数为 1454；发现阶段收集 1454 个测试且无导入失败，运行器报告 `Ran 1417 tests`、`OK (skipped=63)`（37 个用例属于 `setUpClass` 跳过整个类的测试类）。

20. `docs/INSTALL.md` 改为描述随包构建，而不是上游安装器：不需要安装或链接；第 1、2、4、5、7 节给出加载后基础目录、更新与手工复制的说明，第 3 节保留插件与用户侧 GLB 依赖步骤，排错表点名随包构建的失败模式。`docs/ARCHITECTURE.md` 与 `docs/TOKEN_COST.md` 把指向被排除的上游 README/roadmap 的引用改为上游 URL。

21. 点名被 gitignore 的上游 `runtime/scripts/` 网格导出脚本的步骤，改为由宿主浏览器工具产出同样的 JSON：`SKILL.md`（第 7a 步）、`grimoire/scripts.md`、`docs/GLB_ANIMATED_CHARACTER_PROMPT.md` 与 `docs/STAGE_R_TEST_PLAN.md`；速查表中的 `scripts/character_audit.sh` 与 `integrations/mesh3d/generate_reference_mesh.py` 条目说明二者均未随包，参考网格改由本地工具产出。`forge/stage1_intake/run_vision_adapter.py` 报告用户侧 `integrations/vision` 边界，而不再给出快照无法运行的 `uv sync` 命令；`forge/stage4_review/vertex_region_gate.py` 的文档字符串改为描述该网格 JSON，不再点名缺失的脚本。

22. `forge/state.py` 在 `--profile` 取值被拒绝时点名 registry 失败，而不是 argparse 的裸 "invalid choice"，因此损坏的随包 `plugins.json` 或 `domain.json` 会报出出错文件。`forge/tests/test_domain_registry.py` 增加该用例，`test_packaged_paths.py` 守护安装页；记录的最低收集数从 1445 升到 1447。

23. `plugin-home/expected-domains.json` 声明随包 home 必须提供的域（`character` → `animated-character`）。`forge/_shared/domains/__init__.py` 读取它来校验随包 home：registry、其中对应的行、插件的 `domain.json` 任一缺失，或声明提供了别的域时，错误都会点名缺失路径；既没有 `plugins.json` 也没有该清单的 home 仍不贡献随包 profile。既有的 state CLI 保护让 `generic` 继续可用，并在拒绝 `animated-character` 时点名缺失文件。`test_domain_registry.py` 增加 6 个用例，`test_packaged_plugin.py` 增加 1 个清单/registry 一致性用例；记录的最低收集数从 1447 升到 1454，`Ran 1417 tests`、`OK (skipped=63)`。`docs/INSTALL.md` 的排障行现在说明运行时会点名缺失文件。

24. 随包清单打印的命令现在能在用户工作区直接执行。所有基础步骤用 `{base}/forge/...` 或 `{base}/grimoire/...` 命名技能树，`new_state()` 在落盘时把占位符替换为运行中的技能目录，`_format_command()` 还会把第三方 `domain.json` 里遗留的相对 `forge/` 路径解析到技能树；`forge/_shared/domains/character.py` 与随包 `domain.json` 的 setup 步骤也改用该占位符。`spec-authoring` 不再无条件打印 `--augmentation spec-augmentation.json --domain <profile>`（这曾让 `generic`、`character` 与 `animated-character` 的“保证下一条命令”都以退出码 2 失败）：域 profile 只拿到 `--domain`，只有域 setup 步骤确实在工作区留下 `spec-augmentation.json` 时才追加 `--augmentation`。`orchestrate_passes.quality_first_material_gaps` 现在与严格校验器一样尊重 `textureless` 声明，因此能通过 `--strict-quality` 的平面漆材质也能继续构建 material-pass。`test_workflow_state.py` 增加 3 个用例、`test_textureless_material.py` 增加 1 个，`test_packaged_run.py` 改为期望绝对路径的首条命令，记录的最低收集数从 1454 升到 1458。

25. 多视图参考匹配已落地到基础管线，并在 `grimoire/intake/reference_set.md`（以及 `grimoire/readiness/standard_character_pipeline.md`、`grimoire/review/gates_reference.md`、`grimoire/scripts.md`、`grimoire/character/*`、`docs/ARCHITECTURE.md` 和 `SKILL.md`）中记录。`forge/stage1_intake/reference_set.py` 构建、批准并校验转身参考集（按主体要求正面/侧面/背面，显式用户批准，生成/推断视角与隐藏区域带置信度，声明缺失视角，区分 `multi-view-measurement` 与 `plausibility-check`）。`forge/stage4_review/matching_view_review.py` 要求每个分支（body/head/hair/outfit/accessory）用视角角色、机位、方位角、姿态、比例和像素尺寸相同的已批准参考视角配对，生成成对对比图，并要求角色/复杂道具提供未暴露视角渲染。`append_review.py` 要求视觉 `continue` 带通过且未过期的 `--matching-view-review-json` 并记录 `verificationLevel`；`workflow_state.py` 新增 setup 步骤 `reference-set-approval` 与 pass 步骤 `matching-view-review`。`forge/tests/test_reference_set.py`（8 个）与 `forge/tests/test_matching_view_review.py`（8 个）覆盖新门禁；`test_pipeline.py` 的评审测试创建并批准参考集与匹配视角评审，`test_target_reference_conformance.py` 的最小完成记录携带匹配视角评审。记录的最低收集数从 1458 升到 1474；`python3 -m unittest discover -s forge/tests` 报告 `Ran 1437 tests`、`OK (skipped=63)`。


26. 多视图参考匹配复查补齐了第 25 条的门禁与失败处理：`orchestrate_passes.py`、`validate_sculpt_spec.py` 与 `generate_threejs_factory.py` 现在和 `append_review.py` 一样要求视觉 `continue` 携带通过的 `matchingViewReview` 才能完成 pass，且 `orchestrate_passes.py` 与 `new_sculpt_spec.py` 在 `nextRequiredEvidence` 中列出匹配视角评审。`append_review.py` 会重新校验 `reference-set.json` 与每个被评审渲染的哈希，参考图或渲染图变化会拒绝过期报告。`matching_view_review.py` 在参考图缺失或对比图生成失败时写入失败报告，不再直接中止。`workflow_state.py` 通过域的 `referenceSubject` 可选项（`character` 与 `animated-character` 已声明）确定参考集 subject，不再把任意 profile id 当作 subject。`SKILL.md` 把 1d 步移到预评估之前。`test_matching_view_review.py` 增加 3 个用例（共 11 个），记录的最低收集数从 1474 升到 1477；发现阶段收集 1477 个测试且无导入失败，运行器报告 `Ran 1440 tests`、`OK (skipped=63)`。

27. 生成网格的来源许可记录与显式 `generativeAssist` 标记已落地到 GLB 路线和游戏技能。共享记录模块校验资产记录（文件哈希、`meshSource: procedural|generative`、`generativeAssist`、角色 `measurement-reference|delivered-asset`、方法、服务商/模型、任务 ID、许可与源图像）。`probe_glb.py` 支持记录文件或来源参数（`--generative-assist`、`--method`、`--provider`、`--model`、`--task-id`、`--license`、`--role`、`--source-image`），拒绝无效或哈希不匹配的记录，输出记录状态、`meshSource`、`generativeAssist`、角色与记录本身，未提供记录时告警。`new_sculpt_spec.py --glb-probe` 把准入的参考网格写入 spec：`meshSource: procedural`，`generativeAssist.enabled: true`、角色 `measurement-reference` 与来源记录；`validate_sculpt_spec.py` 对任何 `meshSource: generative` 的交付网格强制完整来源/许可记录和 `delivered-asset` 角色；`generate_threejs_factory.py` 输出 `root.userData.meshSource` 与 `root.userData.generativeAssist`。`render_bridge.py init` 要求 GLB 参考携带该记录并在校验时复查。Tripo 辅助脚本在下载时写出源/许可记录 sidecar，并提供已有资产的子命令；游戏工作室与 Three.js 图像、3D 生成、QA、评审、内容及实现套件文档都要求来源/许可记录，并禁止把生成网格冒充程序化资产。新增记录测试（11 个）与 `test_glb_reference.py`（新增 3 个）覆盖新门禁；记录的最低收集数从 1477 升到 1488，发现阶段收集 1488 个测试且无导入失败，运行器报告 `Ran 1451 tests`、`OK (skipped=63)`。

28. 生成网格来源许可复查修正了默认角色与 CLI 冲突：Tripo 辅助脚本现在对生成下载、`record` 和旧版无 provenance 检查点默认记录 `measurement-reference`，只有显式指定 `--asset-role delivered-asset` 时才作为交付资产（与技能和 Game Studio 文档一致），`record` 对程序化资产仍默认 `delivered-asset`；`probe_glb.py` 在同时传入 `--provenance` 与来源参数时直接拒绝而不是静默忽略，拒绝非对象的 `asset`，并在写 `--out` 前检查 `--provenance-out`；3D 生成技能命令与渲染桥文档措辞已与探针约定对齐。`test_asset_provenance.py` 增加 3 个用例（共 11 个），`threejs-source-record.spec.ts` 增加 2 个用例并禁用 Python 字节码写入以保持随包文件校验稳定；记录的最低收集数从 1488 升到 1491，发现阶段收集 1491 个测试且无导入失败，运行器报告 `Ran 1454 tests`、`OK (skipped=63)`。

29. 命名控制量拟合已落地到角色模板与 `fit_params.py`。`forge/stage2_spec/named_controls.py` 定义 9 个规范控制量（`height` 以毫米计；`headHeight`、`shoulderWidth`、`chestDepth`、`waistHipRatio`、`hipWidth`、`legLength`、`faceWidth`、`noseLength` 以百分比计），每个带物理单位、上下限、默认值、锁标记与来源，并派生 `anatomy` 头身比例、毫米测量值与面部关键点；CLI `init|validate|apply|from-anatomy` 负责写入、校验和应用。`new_sculpt_spec.py --controls` 用这些测量值驱动人形模板的躯干、头部、胸厚、腰宽与鼻子几何，`validate_sculpt_spec.py` 拒绝非法控制量或与控制量不一致的 `anatomy`。`fit_params.py` 新增 `fit_named_controls()`，提供有界 ± 探针、锁定控制、受保护邻域与修改前后记录。`forge/stage4_review/character_control_fit.py` 通过已求解的参考相机把 19 个模板关键点投影到 `extract_landmarks.py` 生成的 `landmarks2d.points` 上计算重投影误差，并加入从脚底起算的正面/侧面分段轮廓间隙；`--in-place` 将拟合结果写回 spec 的 anatomy。`SKILL.md`、`grimoire/`、`docs/ARCHITECTURE.md` 以及游戏工作室 Three.js 生成器、QA 与评审技能记录了同一约定；单视图拟合仍只是合理性检查。`test_named_controls.py`（12 个）与 `test_named_control_fit.py`（15 个）覆盖 schema、派生、校验器、探针、锁定、邻域拒绝、重投影/轮廓评分与 CLI；记录的最低收集数从 1491 升到 1518，发现阶段收集 1518 个测试且无导入失败，运行器报告 `Ran 1481 tests`、`OK (skipped=63)`。

30. 命名控制量拟合复查对齐了门禁、几何与文档：`character_control_fit.py` 现在从与 `named_controls.py` 相同的 `faceLandmarks` 比例派生嘴部与鼻底关键点，忽略 `points` 内的元数据键，`evaluate_controls` 接受 `{"widths": [...]}` 轮廓对象，自定义控制量不再消耗拟合预算，默认受保护邻域按实际报告的指标过滤；`CONTROL_PROTECTED_NEIGHBORHOOD` 注释改为受保护而非可变更指标。`fit_params.py` 对基线目标缺失的受保护指标直接报错，不再静默跳过。`named_controls.py` 拒绝未给颈部与躯干留出空间的头身/腿长比例，并保持 `eyeLine < noseBase < mouthLine` 顺序；`new_sculpt_spec.py` 用 `chestDepthMm` 与 `waistWidthMm` 驱动胸部与腹部附着圆柱半径，使控制量真正进入导出几何；`validate_sculpt_spec.py` 检查 `anatomy.measurements` 漂移；`forge/_shared/domains/character.py` 在角色清单中加入命名控制量初始化与拟合步骤。文档与 CLI 签名一并修正，`test_named_controls.py`（14 个）与 `test_named_control_fit.py`（18 个）新增 5 个用例；记录的最低收集数从 1518 升到 1523，发现阶段收集 1523 个测试且无导入失败，运行器报告 `Ran 1486 tests`、`OK (skipped=63)`。

31. 按部件绑定修订的评审结论已接入评审门禁。`forge/_shared/part_revision_policy.py` 定义 `REWORK`（可见差异）、`UNVERIFIED`（缺视角、缺截图或缺独立评审）与 `PASS`（当前修订按范围检查无可见差异），全部绑定到部件及当前渲染/模型 SHA-256；`PASS` 要求制作者、独立评审者（`targetReviewedBeforeMakerNotes=true`）与负责人依次记录且评审者互不重复，声明结论不得比角色结论更乐观。`forge/stage4_review/part_revision_review.py` 提供 `record|validate|accept-exception|status`：渲染、模型或参考集哈希变化会使旧结论与用户例外失效，只有用户可以按原样接受未完成草稿并留下绑定哈希、保留原非 PASS 结论的随成品例外，评审条目与 `partReviewSummary` 记录 `qualityVerdict: EXCEPTION-ACCEPTED`（绝不记为质量 PASS）；`append_review.py` 之后用 `status --game-studio-out production/qa/part-review-summary.md` 随摘要导出哈希与未完成检查供 Game Studio 复核。`append_review.py` 对视觉 `continue` 要求通过或带用户例外的 `--part-review-json`；`orchestrate_passes.py`、`validate_sculpt_spec.py` 与 `generate_threejs_factory.py` 要求 `reviewHistory` 中嵌入的 `partReview`，必需证据也列明部件评审；`workflow_state.py` 增加 `part-revision-review` 步骤。`test_part_revision_review.py`（22 个）覆盖角色顺序、保守汇总、哈希新鲜度、绑定哈希的用户例外、过期修订、Game Studio 导出与门禁集成；记录的最低收集数从 1523 升到 1545，发现阶段收集 1545 个测试且无导入失败，运行器报告 `Ran 1508 tests`、`OK (skipped=63)`。

32. 代码生成的连续参数化人形/脸模板已落地，通过 `new_sculpt_spec.py --character --parametric-template [--controls CONTROLS] [--face-controls FACE.json]` 替代角色基础体组件树。`forge/stage2_spec/parametric_humanoid.py` 由 9 个规范命名控制量及可选脸部控制量（`jawWidth`、`cheekboneWidth`、`eyeSpacing`、`eyeLine`、`noseBase`、`mouthLine`、`noseProtrusion`、`browRidge`、`jawDepth`）确定性生成 JSON 几何：共享顶点/面/UV 缓冲、17 根代码生成骨骼的 4 影响绑定权重、19 个规范关键点锚点（12 个表面顶点精确钉在拟合坐标上、7 个骨骼关节），以及稀疏相对面部 morph targets（`jawOpen`、`blink`、`smile`、`browRaise`）。CLI `generate|validate|landmarks` 校验闭合外法线壳体拓扑、UV、权重归一化、骨架、关键点位置与 morph 增量；不使用外部模板权重或美术资产。`character_control_fit.py` 的关键点与轮廓计算委托给同一模块，保证拟合与几何一致；`validate_sculpt_spec.py` 接受并校验 `primitive: "parametric-humanoid"` 与 `geometryDescriptor.humanoidTemplate`；`generate_threejs_factory.py` 输出 `buildParametricHumanoidGeometry`，携带 `morphAttributes.position`、`morphTargetsRelative = true`、自带 `skinIndex`/`skinWeight` 并直接绑定到骨架而不重算权重。`forge/_shared/domains/character.py` 在角色清单中加入模板生成步骤。`test_parametric_humanoid.py`（24 个）与 `test_primitive_watertightness.py` 覆盖共享缓冲、闭合外法线壳体、关键点/拟合一致性、脸部控制、规范极值、morph、校验、CLI、spec/骨架派生、工厂输出与原地拟合同步；记录的最低收集数从 1545 升到 1569，发现阶段收集 1569 个测试且无导入失败，运行器报告 `Ran 1532 tests`、`OK (skipped=63)`。

33. `hairProfile` 现已编译为可编辑发组，并在构建期执行几何门禁。`forge/stage2_spec/hair_profile.py` 新增 `hairProfile.groups`（分区、刘海、流向覆盖、长度、宽度、厚度、卷曲、发束数、颜色、standProud），与原有 `masses` 速记互斥，发根仍必须为头皮 `(u, v)`。`forge/stage2_spec/compile_hair_profile.py` 将 profile 编译为贴合头皮的壳与按名字可读的 `tapered-sweep` 发组，发根绑定到头部环栈缩放后的表面，在写出站点前用 Python 执行 `standProud` 间隙推进，并在最终输出顶点上运行 `hair_geometry_gate.py`；`applyStandProud` 现沿环栈 z 中心的径向推进，使轴心头顶顶点也能越过顶盖。`new_sculpt_spec.py --hair-profile PROFILE.json [--hair-calibration CAL.json]` 在生成 spec 时直接编译；`forge/stage4_review/hair_geometry_gate.py` 对未解决的间隙、头皮裸露或整圈裸带判失败，`validate_sculpt_spec.py` 拒绝 `hairBuildGate` 未通过的已编译 spec。`forge/stage1_intake/calibrate_hair_locks.py` 从含分离头发与头部网格的多部件 GLB 标定发束阈值，只有合并参考扫描时则将派生阈值明确标为 `calibrated: false`。`forge/tests/test_hair_profile_compiler.py`、`test_hair_geometry_gate.py` 与 `test_hair_lock_calibration.py` 覆盖编译、可编辑发组、Python 与输出几何的一致性、门禁失败、集成修复和标定；后续集成审查修复了显式发根数组产生的重复组件 id、使发组 `strandCount` 在各层级生效、拒绝非法发组颜色和不支持的图元、对无法描述头皮表面的组件返回结构化门禁失败，并按头部高度归一化标定尖端半径；记录的最低收集数从 1569 升到 1625，发现阶段收集 1625 个测试且无导入失败，运行器报告 `Ran 1588 tests`、`OK (skipped=63)`。
34. 纯代码服装检查链作为 P1 最后一项落地。`forge/stage2_spec/outfit_profile.py` 定义可编辑的 `outfitProfile`（面板、缝线、间隙、底衣覆盖、姿态抽样；纯代码阶段 `solver` 固定为 `"none"`）。`forge/_shared/body_surface.py` 对 spec 自带的参数化人体网格（或环栈放样）计算精确有符号距离，并提供编译与门禁共用的线性混合蒙皮姿态变换。`forge/stage2_spec/compile_outfit_profile.py` 将 band 或显式站点编译为按名字可读的开口 `tapered-sweep` 面板，按身体截面包络贴合，并在写出站点前用 Python 将所有输出顶点推进到 `clearance.minGap`；`new_sculpt_spec.py --outfit-profile PROFILE.json` 支持内联编译。`forge/stage4_review/outfit_check_chain.py` 对最终输出顶点执行纸样、缝合、间隙、穿透与姿态五项硬检查，由 `validate_sculpt_spec.py` 强制，并由 `orchestrate_passes.py` 列为视觉 pass 必需证据；契约与非目标记录在 `docs/OUTFIT_PIPELINE.md`、`SKILL.md`、`docs/ARCHITECTURE.md` 与 `grimoire/scripts.md`。`test_outfit_profile.py`（15 个）、`test_body_surface.py`（13 个）、`test_outfit_check_chain.py`（19 个）和 `test_compile_outfit_profile.py`（16 个）覆盖 schema、精确距离、五类失败、CLI 与管线集成；后续集成审查将环栈放样修正为外法线绕序，把零长度骨骼与畸形缝线边作为结构化失败报告，在门禁中拒绝未实现的 solver 与非法间隙，使端盖绕序与工厂一致，将刚体道具绑定到单一主导骨骼，并写入 `DoubleSide` 开放边界与 `skinBinding` 蒙皮权重供工厂以 `SkinnedMesh` 绑定输出。记录的最低收集数从 1625 升到 1688，发现阶段收集 1688 个测试且无导入失败，运行器报告 `Ran 1651 tests`、`OK (skipped=63)`。

35. 生成网格的来源记录不再要求声明来源许可可用。共享来源记录校验器仅把 `license` 对象当作可选元数据（出现时校验类型），因此 `meshSource: generative` 的记录或交付 spec 只需来源、服务商/模型与角色，不再要求许可名称、URL 或 `--asset-license-verified` 确认。`threejs_3d_asset.py` 移除 `provider terms (unverified)` 默认值、`Confirm the provider's current commercial and redistribution terms before release.` 提示与 `--asset-license` 必填检查，许可参数保留为可选。`probe_glb.py`、`render_bridge.py`、3D 生成/GLB/QA/评审/内容文档与实现套件来源记录覆盖文件去掉许可确认要求，仍保留 `measurement-reference` 默认与显式 `delivered-asset` 声明。后续集成审查让两个辅助脚本在缺少许可名称时明确拒绝附属许可参数，不再静默丢弃或写入空名称。测试验证无许可元数据的生成网格与 spec 可通过校验，显式提供时仍保留可选许可信息；最低收集数升至 1689，发现阶段收集 1689 个测试且无导入失败，运行器报告 `Ran 1652 tests`、`OK (skipped=63)`。

36. Anime 赛璐璐渲染、可编辑的表情/牙齿/眼睛分层与 GLB/OBJ/CSV/PNG 终端导出作为可选角色能力落地，契约与格式边界记录在 `assets/dsh-img2threejs/docs/ANIME_FACE_EXPORT.md`。`forge/stage2_spec/anime_render.py` 解析 `animeRender` 配置（量化 `DataTexture` 渐变、赛璐璐材质、法线外扩描边、高光眼部层），由 `new_sculpt_spec.py --anime-render [PROFILE.json]` 编译进 spec；`generate_threejs_factory.py` 仅在启用时输出 `createAnimeGradientTexture`、`applyAnimeRender` 与 `root.userData.animeRender`。`forge/stage2_spec/face_layers.py` 把 `faceLayers` 编译到 `--parametric-template` spec 上（`--face-layers [PROFILE.json]`）：新增 5 个稀疏相对 morph 通道与互斥分组的表情预设、以 `mouth-line` 关键点定位并由 `jawOpen` 驱动的下牙、以及由 `blink` 驱动的左右镜像巩膜/虹膜/高光组件，通过 `root.userData.faceLayers` 暴露。`forge/stage4_review/face_layer_gate.py` 是构建期硬门禁，由 `validate_sculpt_spec.py` 与视觉 pass 证据强制；`forge/stage3_build/export_formats.py` 输出确定性的 GLB（含 morph、骨骼关节与表情动画的 glTF 2.0）、OBJ、CSV 与正视图赛璐璐预览 PNG，并附带绑定哈希的 `export-manifest.json`。`test_anime_render.py`（9 个）、`test_face_layers.py`（11 个）、`test_face_layer_gate.py`（7 个）与 `test_export_formats.py`（9 个）覆盖配置、门禁、工厂输出与格式边界；记录的最低收集数从 1689 升至 1725。

37. 对已合并的 Anime 渲染、表情分层与终端导出做集成审查并修复了输出 GLB、Three.js 赛璐璐工厂与表情硬门禁。`export_formats.py` 现在写入逆绑定矩阵及场景根下的父子骨骼层级，为 morph POSITION 与动画输入 accessor 补齐 glTF 必需的 `min`/`max` 并写入 `extras.targetNames` 供 three.js 读取 morph 名称，修正球/椭球面绕序，应用 `parametric-humanoid` 变换与 morph 增量，在 PNG 预览中遵循 `glossyLayers`、`outlineWidth` 与 `enabled`，支持标量粗糙度/不透明度，并拒绝空格式列表、不安全 `targetId` 文件名及非法十六进制颜色。`generate_threejs_factory.py` 跳过零不透明度的隐藏枢轴网格，在赛璐璐材质上保留透明与贴图/顶点色标志，为描边设置 wireframe，由 `shadowTint` 决定渐变暗部亮度并由 `keyLightDirection` 定位主光。`face_layer_gate.py` 对畸形数值返回结构化失败，并校验耦合目标、启用标志一致性与编译器元数据；`validate_sculpt_spec.py` 拒绝被篡改的 `faceLayers.compiler` 或组件 ID 不一致，`face_layers.py` 校验 `schemaVersion`/`kind`。文档明确规范预设为 8 个、导出 CLI 使用位置参数，且预设与耦合播放由下游运行时负责。新增 12 个回归测试，记录的最低收集数从 1725 升至 1737。

图片转 GLB 插件于 2026-12-05 移除。`img2threejs/plugin-img2glb` 的 `plugin-img2glb` 在上游提交 `6f7b62a26ca7025a373f1579876ce8e8fff5bb00`（标签 `v0.1.1`）上，其唯一在线路径调用托管 TRELLIS Space，而该托管服务在此无法使用；因此 GLB 参考现在由本地工具（Blender、TripoSR、Hunyuan3D）生成或手工制作，再由 `forge/stage1_intake/probe_glb.py` 接入。插件树、它在 `plugin-home/plugins.json` 中的行、`forge/tests/test_packaged_img2glb.py` 以及 `gradio_client`/`huggingface_hub` 说明随之一并移除；随包 `img2_core` 与 `state.py` 保留，因为 character 插件解析该核心。要恢复该插件，从该提交把 `SKILL.md`、`LICENSE`、`plugin.json`、`gates.json`、`steps.json`、`tools/` 与 `tests/` 复制到 `plugin-home/plugins/img2glb/`，恢复 registry 行与图片转 GLB 的路由/安装文本，重新加入 `test_packaged_img2glb.py` 的测试对象，并把最低收集数提高 4。

重新同步基础层时，从更新的上游提交复制 `SKILL.md`、`LICENSE`、`forge/`、`grimoire/`、`docs/` 与 `integrations/glb_character_pipeline/` 到 `packages/skill/skill-threejs/assets/dsh-img2threejs/`，重放改法 1–8、12–14 与 17–18，重新删除被排除的测试，在该目录下运行 `PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s forge/tests`，并更新此处记录的提交与最低收集数。

重新同步 character 插件时，从更新的 `plugin-character` 提交复制 `SKILL.md`、`LICENSE`、`plugin.json`、`domain.json`、`gates.json`、`tools/`、`reference/` 与 `tests/` 到 `packages/skill/skill-threejs/assets/dsh-img2threejs/plugin-home/plugins/character/`，重放改法 9、11 与 16，让 `plugin-home/plugins.json` 中的行与 `plugin-home/expected-domains.json` 中的声明保持一致（改法 23），并按上面的命令重跑插件套件。`tests/test_domain_declaration.py` 固定的 `reference/` 内容哈希会在上游副本不完整时失败。当 `img2` 的 core API 版本变化时，从更新的标签重新复制 `img2_core`，并更新此处记录的提交。

</details>
