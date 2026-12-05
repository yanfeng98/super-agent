# Agent Note: 随 img2threejs 技能并入 character 插件，其余域保持外置

Status: implemented

[English](2026-12-05-bundle-the-character-plugin-with-the-img2threejs-skill.md) | 中文

本记录就 character 域收窄了[以固定快照并入 img2threejs 基础管线](2026-12-04-bundle-the-img2threejs-base-pipeline-as-a-pinned-skill-snapshot-not-its-domain-p.zh.md)中的域插件边界；该记录中的基础管线、固定快照与手工同步决策仍然有效。GLB 中介路线由[随包并入 image-to-GLB 与 GLB 角色集成](2026-12-05-bundle-image-to-glb-and-the-glb-character-pipeline-with-the-img2threejs-skill.zh.md)随包；其图片转 GLB 提供方因托管服务无法使用而被移除（[从 img2threejs 技能移除托管 image-to-GLB 插件](2026-12-05-remove-the-hosted-image-to-glb-plugin-from-the-img2threejs-skill.zh.md)），本记录的 character 决策保持有效。

## 问题

此前的决策随包了重建管线，但把所有域插件留在外置层：`img2 add img2threejs/plugin-character` 安装动画角色域，未安装却点名 `animated-character` 的运行会显式失败。这让随包技能止步于角色重建真正需要的能力之前——绑定、蒙皮调理、片段测量与绑定门禁——并让一次动画角色的产出仍然依赖机器级 clone、harness 安装与宿主链接。

提出随包技能的人随后也要求并入 character 插件，并给出四项验收点：`animated-character` 出现在 profile 列表且可用；九步 Stage R 与 G1-G12 门能跑；技能目录保持只读、产物写工作区；记录上游提交与本地差异以便日后手工同步。此前记录已经点明这会引出的审查面——包体积、依赖、维护——并称吸收插件是有意的迁移，而不是改一行挂载。

实测面很小且公开。`plugin-character` 采用 Apache-2.0，连同测试约 1.4 MB，纯 Python 标准库，且已把域声明为数据（`domain.json`、`gates.json`）并自带套件；它导入的 harness 核心（`img2_core`）只有三个小模块。这里不涉及任何私有内容，与此前记录以访问权为由排除的 `environment` 插件不同。

## 决策

把 `plugin-character` 作为第二份固定快照并入 `assets/dsh-img2threejs/plugin-home/`，按插件 home 布局：`plugins.json`、`plugins/character/`，以及 `harness/` 下的 `img2_core` 子集。一次重建用 `--profile animated-character` 启动，无需安装任何东西；随包副本是权威：域 registry 除 `$IMG2_HOME` 外也读取随包 home，声明同一域 id 的已安装插件不贡献内容。

随包 home 通过上游项目已有的机制抵达，而不是新增抽象。插件自己的入口脚本按 harness 的同目录 `_img2_local.py` 约定解析随包核心，并带一道守卫：`$IMG2_HOME` 的 `harness/img2_core` 不存在时忽略它，同时关闭字节码写入；基础管线的门禁扫描读取随包 registry，并用注册该插件的 home 运行它的 gate runner。`{plugin_dir}` 仍由 registry 替换，因此每个绑定步骤都用绝对路径点名随包工具。

其余域在本决策时保持外置。CS2 武器皮肤、图片转 GLB 与私有的 environment 插件仍通过 harness 安装，未安装却点名时仍显式失败。（后续记录随包了图片转 GLB 提供方与 GLB 中介路线；该提供方因托管服务无法使用而被移除，因此图片转 GLB 仍外置。）随包插件的 `domain.json` 仍是绑定步骤顺序的唯一权威；基础管线不点名任何域，也不新增角色专用规则。路由文本与安装文本现在说明 character 插件已随包、无需 `img2 add`。

本记录引入的快照都固定并手工重新同步（后续的图片转 GLB 记录增加集成快照；其插件快照已被移除，GLB 中介集成保留）：基础层为 `0c0c49bc168e648dbaf9c8c080474de0b3a941b6`，插件为 `377ddf870e64d976eafaa94920f7b94db6628a0c`（运行时与 `v0.2.0` 一致），`img2_core` 为 `76c6fd99912e4964c6df55dcfa25305eeb3db020`（`v0.5.0`）。包 README 记录复制排除项、改法清单——包括工具守卫、registry 合并、门禁扫描改动与文档改动——以及两套随包测试的命令和最低收集数。

## 备选方案

- **保持插件外置。** 这能原样保留此前的边界，但正是请求明确要求去掉的东西：加载随包技能的人仍需机器级安装才能给角色做动画。
- **把域吸收成仓库内的 `forge/_shared/domains/animated_character.py` 模块。** 这能用最小的加载器改动让 profile 可见，但要么复制插件的权威声明，要么把 `domain.json` 变成由插件自身顺序固定测试覆盖不到的包装器读取的文件，并让 `gates.json` 与终端扫描留在随包路径之外。
- **把插件层其余部分也吸收进来。** 此前记录已以归属与访问权为由否决：私有 environment 插件无法纳入，每多一个域都会让手工同步面翻倍；而本次请求只点名 character 插件。
- **用 TypeScript 重写插件工具。** 这会丢弃一套经实测、带夹具的绑定测试，并使每次上游修复都变成移植而非拷贝，而请求方并未要求这样。

## 后果

加载后的 `dsh-img2threejs` 现在无需 clone、harness 安装或宿主链接即可重建、绑定并门禁一个动画角色，且首次对夹具运行即证明全部十二项检查（G1-G12）都得到评估。包体积增加约 1.3 MB，主要是插件的测试与参考材料；维护面变成两份记录的固定快照加三个随包核心模块；更新插件版本需要复制插件、重放改法并跑两套测试。已安装的 `plugin-character` 变为不生效——这一点已记录并由测试证明——这是随包行为确定性的代价。核心 API 固定版本必须跟随插件的 `requires.coreApi`；当前的随包门禁扫描会通过 gate runner 自身的拒绝报告不匹配，而不是静默跳过门禁。
