---
description: "内置 img2threejs 技能：随包携带的基础重建管线、固定的上游快照，以及维护者需要重放的本仓库改编差异。"
kind: "package-reference"
---

# @deepseek-ai/dsh-skill-img2threejs

[English](README.md) | 中文

## 概述

本提供方随包提供一个技能 `dsh-img2threejs`，把参考图重建为通过质量门禁、可动画的程序化 Three.js 模型。正文是 [img2threejs](https://github.com/img2threejs/img2threejs) 在提交 `0c0c49bc168e648dbaf9c8c080474de0b3a941b6`（skill-2.0.1 发布，Apache-2.0）上的路由文本，并随包 [plugin-character](https://github.com/img2threejs/plugin-character) 动画角色域在 `377ddf870e64d976eafaa94920f7b94db6628a0c`（v0.2.0，Apache-2.0）上的快照。它携带 `forge/`、`generic`、`character` 与 `animated-character` profile 及其 Stage R 绑定步骤与 G1-G12 门、`integrations/glb_character_pipeline/` GLB 参考路线、这些文件引用的参考库，以及 `img2_core` 子集。不需要 clone 或安装步骤。GLB 参考由本地工具或用户提供；集成的 Python 依赖由用户侧安装。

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

把本提供方与 skill registry、`dsh-tool-skill` 一起挂载。它以提供方名 `dsh-img2threejs` 注册到 agent 技能层，位于 bundled 技能层级（600），并声明为 `shipped`，因此编排器会把它与其他随包技能一并列出。

```yaml
- id: skill-img2threejs
  name: '@deepseek-ai/dsh-skill-img2threejs'
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `assetRoot` | 随包 `assets/` | 存放 `dsh-img2threejs` 技能目录的绝对路径。可设为迁移后的副本，测试就是这样做的。 |

相对路径的 `assetRoot` 会在加载时失败。若要从某个 profile 移除该技能，把挂载行改为 `disabled: true`。

### 目录里有什么

一个条目 `dsh-img2threejs`，模型与用户都可调用：其描述会匹配「图片转 3D、程序化 Three.js、雕塑规格、分阶段代码生成」这类请求，`/dsh-img2threejs` 按需加载正文。条目携带上游项目 `img2threejs/img2threejs`，因此编排器把它与 Harness 自有技能分开归类。

更近层级的同名技能优先：项目或用户技能目录会替代本提供方提供目录条目和正文；同一层级内 bundled 排在最后。

### 可观察的成功与失败

技能在目录中只出现一次，带上游描述与归属，加载时返回随包路由正文，资源目录指向随包的技能目录。正文会点名加载后的基础目录，并要求把状态与产物写入当前工作区。

缺失或非法的 `SKILL.md` 会从完整目录中省略，并通过 `ctx.logger.warn` 报告一次。其他读取错误会让发现过程保持不完整，registry 会重试；加载会拒绝而不是返回部分正文。释放插件会移除候选项。没有 skill registry 的组合会让挂载行闲置，而不会报告待决依赖。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节 — 点击展开</summary>

提供方持有技能目录名，在发现时和每次加载时读取 `assets/<name>/SKILL.md`，并在发布候选项前校验 frontmatter 契约。目录名就是身份：声明的 `name` 不一致属于非法元数据。`description` 必需且非空。`disable-model-invocation` 与 `user-invocable` 是可选布尔值，会映射到 registry 的调用策略；随包文件未声明这两项，因此技能同时支持模型调用与用户调用。

提供方通过延迟的 `skills` 注入挂载，因此移除 skill registry 的 profile 只会让该挂载行闲置，而不会报告待决依赖。

失败分两类。`ENOENT` 与 `ENOTDIR` 会持续到文件出现，因此技能会从完整目录中省略，加载返回 `undefined` 并使目录失效。YAML、字段或命名错误同样持续。其他读取错误会让观察结果不完整，并从加载处向上传播。

资产目录是一次重建的只读资源材料，不是本仓库的文档：`forge/` 脚本相对技能根解析自己的 `grimoire/` 与 `docs/` 输入，本仓库的文档门禁不扫描 `assets/` 树。一次运行的状态与产物都属于用户工作区。每个随包入口脚本都在导入本地模块前关闭字节码缓存，因此以绝对路径运行不会改动技能目录。

| 文件 | 作用 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口、提供方注册、失败报告 |
| [`assets/dsh-img2threejs/SKILL.md`](assets/dsh-img2threejs/SKILL.md) | 上游路由文本：操作顺序、硬规则与加载后基础目录契约 |
| [`assets/dsh-img2threejs/forge/`](assets/dsh-img2threejs/forge) | 纯标准库重建管线、`generic` 与 `character` profile，以及随包 Python 测试套件 |
| [`assets/dsh-img2threejs/plugin-home/`](assets/dsh-img2threejs/plugin-home) | 随包插件 home：character 插件的 `domain.json`、工具、参考材料与测试套件，`img2_core` 子集，以及让 `animated-character` 可见、并在注册缺失时点名文件的 registry 与 expected-domains 清单 |
| [`assets/dsh-img2threejs/integrations/glb_character_pipeline/`](assets/dsh-img2threejs/integrations/glb_character_pipeline) | GLB 参考重建路线：Python splat/bake 脚本、Node 编码/采集脚本、分阶段方法论，以及工作区本地的依赖安装 |
| [`assets/dsh-img2threejs/grimoire/`](assets/dsh-img2threejs/grimoire) | 路由文本与脚本在各阶段读取的参考库 |
| [`assets/dsh-img2threejs/docs/`](assets/dsh-img2threejs/docs) | 路由文本引用的分阶段提示词、插件与安装说明、材质参考 |
| [`assets/dsh-img2threejs/LICENSE`](assets/dsh-img2threejs/LICENSE) | 上游 Apache-2.0 许可证 |

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [img2threejs 上游](https://github.com/img2threejs/img2threejs) — 随包文本的固定来源及其发布历史。
- [技能子系统参考](../../../docs/subsystems/skills.zh.md) — 本包接入的 registry、提供方契约与目录渲染。
- [skill](../skill/README.zh.md) — registry 与调用策略类型。
- [skill-rust-anything](../skill-rust-anything/README.zh.md) — 本包遵循的同形随包提供方。

-----

<a id="model-experience"></a>
## 模型体验

通过 `dsh-tool-skill` 间接体现：由它渲染目录条目与加载后的技能正文。

#### KV Cache 影响

条目描述从首个请求起就在会话目录里。正文只在加载时进入对话，因此从不询问重建的会话只需付出描述的成本。正文很大：加载它是有意的上下文决定，不是默认行为。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

以下限制描述本随包提供方不做什么，是当前包约束，不是待办清单。

- **其余域仍外置** — 动画角色域已随包，但 CS2 武器皮肤与私有的 environment 插件仍通过独立的 `img2` harness 安装；点名了未安装的 profile 时会显式失败，而不会降级到 `generic`。
- **GLB 路线依赖由用户侧提供** — `numpy` 与 `Pillow` 不随包；缺少包时以退出码 2 拒绝并给出 `integrations/glb_character_pipeline/setup_env.sh`，绝不跳过阶段。首次安装需要网络；Node 侧采集需要把 `integrations/glb_character_pipeline/node/` 复制到可写目录以安装 `playwright`/`esbuild`。
- **随包副本是权威** — 已安装的 `plugin-character` 不会覆盖随包副本：同一个域 id 同时出现在两个插件 home 时，随包声明优先，已安装副本不贡献任何内容。同一规则也让已装过该插件的机器不会把每个 profile 都变成重复声明错误。
- **手动同步** — 三份上游快照（基础管线 + 集成、character 插件、`img2_core`）都通过复制更新的提交并重放已记录的改法引入；没有构建步骤跟踪这些上游仓库。character 插件快照携带自己的测试套件，复制出错会在随包测试中失败，而不是在用户的运行中失败。随包的 `plugin-home/expected-domains.json` 与 `plugin-home/plugins.json` 必须同步更新：缺少 registry、其中一行或某个 `domain.json` 时，受影响的 profile 会得到点名缺失文件的 registry 失败，而不是更短的 profile 列表；`generic` 仍可用。
- **仅英文** — 技能正文沿用上游英文文本；插件元数据已本地化，但目录条目与正文没有。
- **showcase 检查与辅助脚本不随包** — 需要 showcase checkout 的运行时 TypeScript 检查在没有 `IMG2THREEJS_SHOWCASE_ROOT` 时跳过；上游 `runtime/scripts/` 网格导出脚本被 gitignore 且不存在，因此几何门禁接收宿主浏览器工具导出的网格 JSON。路由与速查表已说明。
- **省略可选 Playwright 适配器** — 上游 `scripts/capture_threejs_playwright.py` 适配器未随包。运行改用宿主的浏览器工具采集，`forge/stage4_review/render_bridge.py` 仍是清单权威。
- **无单技能配置** — 提供方只暴露一个 asset root，并始终发布随包技能。
- **GLB 生成由用户侧完成** — 技能不随包图片转 GLB 提供方，也不调用托管服务。GLB 参考必须在运行前用本地工具（Blender、TripoSR、Hunyuan3D）生成或手工制作；`forge/stage1_intake/probe_glb.py` 再将其接入 GLB 参考路线。没有测试生成 GLB，因为该步骤在技能之外。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作背景 — 点击展开</summary>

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


图片转 GLB 插件于 2026-12-05 移除。`img2threejs/plugin-img2glb` 的 `plugin-img2glb` 在上游提交 `6f7b62a26ca7025a373f1579876ce8e8fff5bb00`（标签 `v0.1.1`）上，其唯一在线路径调用托管 TRELLIS Space，而该托管服务在此无法使用；因此 GLB 参考现在由本地工具（Blender、TripoSR、Hunyuan3D）生成或手工制作，再由 `forge/stage1_intake/probe_glb.py` 接入。插件树、它在 `plugin-home/plugins.json` 中的行、`forge/tests/test_packaged_img2glb.py` 以及 `gradio_client`/`huggingface_hub` 说明随之一并移除；随包 `img2_core` 与 `state.py` 保留，因为 character 插件解析该核心。要恢复该插件，从该提交把 `SKILL.md`、`LICENSE`、`plugin.json`、`gates.json`、`steps.json`、`tools/` 与 `tests/` 复制到 `plugin-home/plugins/img2glb/`，恢复 registry 行与图片转 GLB 的路由/安装文本，重新加入 `test_packaged_img2glb.py` 的测试对象，并把最低收集数提高 4。

重新同步基础层时，从更新的上游提交复制 `SKILL.md`、`LICENSE`、`forge/`、`grimoire/`、`docs/` 与 `integrations/glb_character_pipeline/` 到 `assets/dsh-img2threejs/`，重放改法 1–8、12–14 与 17–18，重新删除被排除的测试，在技能目录下运行 `PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s forge/tests`，并更新此处记录的提交与最低收集数。

重新同步 character 插件时，从更新的 `plugin-character` 提交复制 `SKILL.md`、`LICENSE`、`plugin.json`、`domain.json`、`gates.json`、`tools/`、`reference/` 与 `tests/` 到 `plugin-home/plugins/character/`，重放改法 9、11 与 16，让 `plugin-home/plugins.json` 中的行与 `plugin-home/expected-domains.json` 中的声明保持一致（改法 23），并按上面的命令重跑插件套件。`tests/test_domain_declaration.py` 固定的 `reference/` 内容哈希会在上游副本不完整时失败。当 `img2` 的 core API 版本变化时，从更新的标签重新复制 `img2_core`，并更新此处记录的提交。

</details>
