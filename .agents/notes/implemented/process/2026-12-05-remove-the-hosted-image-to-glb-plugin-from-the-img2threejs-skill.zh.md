# Agent Note: 从 img2threejs 技能移除托管 image-to-GLB 插件

Status: implemented

[English](2026-12-05-remove-the-hosted-image-to-glb-plugin-from-the-img2threejs-skill.md) | 中文

本记录逆转了[随 img2threejs 技能并入 image-to-GLB 与 GLB 角色集成](2026-12-05-bundle-image-to-glb-and-the-glb-character-pipeline-with-the-img2threejs-skill.zh.md)中图片转 GLB 的一半；该记录的 GLB 参考集成决策仍然有效，[以固定快照并入 img2threejs 基础管线](2026-12-04-bundle-the-img2threejs-base-pipeline-as-a-pinned-skill-snapshot-not-its-domain-p.zh.md)中的固定快照与手工同步决策也仍然有效。

## 问题

随包 `img2glb` 插件只有一条在线路径：把参考图发给托管的 TRELLIS Space。该托管服务在本部署中无法使用，因此随包 home 宣扬了一项运行永远无法执行的能力。离线 `--probe` 只检查图像并规划输出，并不产出网格，而路由文本、安装说明与插件页仍在让读者去找该插件，并安装它的用户侧 `gradio_client`/`huggingface_hub` 包。一个在其唯一有用步骤上必然失败的能力，比没有该能力更糟：它让一次运行消耗在本项目无法满足的网络依赖上。

提出该变更的人选择了本地路线：GLB 由本地工具生成或手工制作，再交给既有的 GLB 参考管线。

## 决策

从 `plugin-home/plugins/img2glb/` 移除 `plugin-img2glb` 快照，并从 `plugin-home/plugins.json` 移除其行。移除路由文本中的图片转 GLB 一节，以及点名该插件、其托管服务与其 `gradio_client`/`huggingface_hub` 依赖的安装/插件文本；移除 `forge/tests/test_packaged_img2glb.py` 及其四个收集用例。

替代说明写明：GLB 参考来自 Blender、TripoSR、Hunyuan3D 等本地图片转 3D 工具，或用户自己的手工资产。它在用户工作区运行，并由 `forge/stage1_intake/probe_glb.py` 接入既有路线；路由文本不再要求安装插件或调用托管服务。

请求要保护的内容全部保留：`img2_core` 子集、随包 character 插件及其 registry 行、`integrations/glb_character_pipeline/`、`probe_glb`、`render-profile.v2` 校验与六通道 `compare_region_passes` 比对，连同它们的测试。随包核心保留上游 `state.py`，尽管被移除的插件是其唯一消费者；它属于 character 工具解析的固定 `img2_core` 快照，原样携带一个上游模块胜过让子集分叉。

移除原因与上游提交 `6f7b62a26ca7025a373f1579876ce8e8fff5bb00`（标签 `v0.1.1`，来自 `img2threejs/plugin-img2glb`）及要复制回来的文件一起记录在包 README。当托管服务可达且客户端兼容，或出现值得随包的等价本地生成器时，该能力可以回归。

## 备选方案

- **保留插件并说明托管服务不可用。** 随包 home 仍会宣扬一个在线命令必然无法成功的提供方，依赖说明仍会让读者为它安装包。文档无法把不可达的服务变成可用的能力。
- **把插件改指向另一个托管提供方。** 约束在于托管服务本身，而非某个厂商；另一个由部署管理的端点带来相同的访问、可用性与兼容性风险，在此仍不可用。
- **随包一个本地图片转 3D 运行时。** 模型权重、GPU/CUDA 要求与逐模型许可使它成为独立的产品决策，远超随包一个提供方。本地路线把该选择留给用户及其工具。
- **连同 GLB 参考路线一起移除。** 请求保留该路线，且它在用户提供的 GLB 上可工作；只有生成器依赖托管服务。`probe_glb`、共享渲染 profile 与六通道比对仍然有用且有测试。
- **保留插件文件但不注册该行。** 代码、测试与依赖说明仍会随包却没有所有者或调用者，每次重同步都要携带它。整体移除快照使随包 home 与真正运行的内容一致。

## 后果

加载后的 `dsh-img2threejs` 不再从图片产出 GLB；用户必须从本地工具或手工带来一个。作为交换，随包 home 不再宣称无法提供的能力，路由文本与依赖说明与实际运行一致，随包套件失去四个测试，最低收集数从 1449 降到 1445。维护面从四份记录的固定快照降到三份：基础管线加集成、character 插件、`img2_core`。恢复该提供方是从记录的上游提交做一次有意的复制，而不是改一个配置开关。
