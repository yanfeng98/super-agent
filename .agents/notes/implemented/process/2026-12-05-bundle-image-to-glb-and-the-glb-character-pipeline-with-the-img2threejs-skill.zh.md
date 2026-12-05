# Agent Note: 随 img2threejs 技能并入 image-to-GLB 与 GLB 角色集成

Status: implemented

[English](2026-12-05-bundle-image-to-glb-and-the-glb-character-pipeline-with-the-img2threejs-skill.md) | 中文

本记录就图片转 GLB 提供方与 GLB 中介路线再次收窄外置域边界，是对[随 img2threejs 技能并入 character 插件](2026-12-05-bundle-the-character-plugin-with-the-img2threejs-skill.zh.md)的扩展。[以固定快照并入 img2threejs 基础管线](2026-12-04-bundle-the-img2threejs-base-pipeline-as-a-pinned-skill-snapshot-not-its-domain-p.zh.md)中的固定快照与手工同步决策仍然有效。图片转 GLB 的一半因托管服务无法使用而由[从 img2threejs 技能移除托管 image-to-GLB 插件](2026-12-05-remove-the-hosted-image-to-glb-plugin-from-the-img2threejs-skill.zh.md)逆转；本记录的 GLB 参考集成决策仍然有效。

## 问题

随包技能已经能从图片重建、绑定并动画化角色，却停在上游文档所描述 GLB 中介路线之前。缺了两块。`img2glb` 提供方——通过 `img2` harness 安装的 `image → glb` 能力——仍在外置层，因此手里只有参考图、没有 GLB 的人无法用随包技能产出一个。`integrations/glb_character_pipeline/` 集成按上一记录的打包容忍规则被排除在基础快照之外，于是三份上游提示词（build → polish → animation）引用了技能并未携带的路径，尽管路由文本已经描述了六通道、render-profile-v2 的路线。走到该路线的运行必须 clone 上游仓库。

该集成不是纯标准库代码：SDF splat 与 bake 需要 `numpy` 和 `Pillow`，Node 侧采集与往返检查还需要 `playwright`/`esbuild`。forge 核心与其他随包插件刻意只依赖标准库，而技能目录是只读资源材料。因此随包副本必须回答此前快照未面对的两个问题：第三方包从哪来，以及缺失时发生什么。上游自己的编排器把第二个问题答坏了——numpy 缺失时 Stage 2 直接跳过，运行在重新编码空目录后以 0 退出，正是请求点名的静默失败。

## 决策

两块都作为固定快照随包，第三方包保持用户侧。

`plugin-img2glb` 的上游 `6f7b62a26ca7025a373f1579876ce8e8fff5bb00`（标签 `v0.1.1`）随包在 `plugin-home/plugins/img2glb/`，与 `character` 一起注册在随包 home。它声明的是能力而非域，因此不增加 `--profile` 选项，域 registry 也忽略它。其工具用与 character 插件相同的 `_img2_local.py` 约定解析随包 `img2_core`；随包核心增加工具导入用于工作区状态的 `state.py`。在线 TRELLIS 调用仍需要网络与 `gradio_client`/`huggingface_hub`；随包技能会说明，工具缺包时以退出码 2 给出安装名称。离线 `--probe` 路径是纯标准库，随包测试只覆盖它。

`integrations/glb_character_pipeline/` 的上游 `0c0c49bc168e648dbaf9c8c080474de0b3a941b6` 来自已经固定的基础提交，因此两份快照来自同一次上游提交。`numpy` 与 `Pillow` **不随包**：`requirements.txt` 列出它们，`setup_env.sh` 创建工作区本地虚拟环境并安装，`python/check_dependencies.py` 报告导入的版本。编排器在 Stage 2 与受门控的 UV bake 前运行该检查，每个导入 numpy/Pillow 的脚本都先调用 `python/dependency_support.require_modules`，因此缺包时以退出码 2 给出安装命令，而不是跳过阶段。`setup_env.sh` 拒绝在技能树内创建 venv。Node 脚本由读者复制到可写目录（`IMG2THREEJS_GLB_NODE_DIR`），因为 `node_modules` 不能安装进只读资产。

路线本身仍是说明文本加脚本。`probe_glb`、共享的 `render-profile.v2` 校验与六通道 `compare_region_passes` 比对此前已随包并有测试；本次新增一个端到端随包测试，把它们一起从随包树跑通。路由文本、三份提示词、`docs/INSTALL.md` 与 `docs/PLUGINS.md` 现在点名随包路径与用户侧依赖规则。

## 备选方案

- **保持图片转 GLB 外置。** 这能保留上一记录的边界，但请求明确要求随包技能能产出 image → GLB 资产，而路由文本已经让读者去 harness 找该边。
- **把 numpy 与 Pillow 一起打包。** wheel 与平台、Python 版本绑定，而本包是 Node 工作区；随包它们会让技能锁死平台、增大数十 MB，并且仍需为用户解释器解析。说明用户侧安装并显式失败是诚实的选项。
- **保留上游的 Stage 2 静默跳过并写进文档。** 文档拦不住一个已经以 0 退出、却没有几何体的运行。请求明确点名这是不应随包的行为。
- **把集成搬进 `forge/`。** 那会让每次重建都为一条只在存在 GLB 参考时适用的路线安装 numpy/Pillow，并把一个 opt-in 的 companion-showcase 工具塞进标准库核心的依赖契约。
- **像上游那样运行 `uv sync --project <skill>/integrations/...`。** 它会在只读技能目录内写 `.venv`，因此不能作为随包说明；`requirements.txt` 加工作区 venv 在有或没有 `uv` 时都能工作。

## 后果

加载后的 `dsh-img2threejs` 现在能从图片产出 GLB，并从随包树运行 GLB 参考的 build → polish → animation 路线，六通道比对与 render-profile-v2 校验可端到端触达。集成的 Python 与 Node 依赖仍是用户侧安装，每个缺失的包都是显式退出码 2 的拒绝，而不是被跳过的阶段。包体增加约 290 KB（集成）与 70 KB（插件）。维护面变成四份记录的固定快照（基础管线 + 集成、character 插件、图片转 GLB 插件、`img2_core`），改法清单与重同步步骤记录在包 README；更新的集成提交需要重放依赖守卫与 `uv sync` 路径改写。
