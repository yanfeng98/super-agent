---
description: "内置 img2threejs 技能：随包携带的基础重建管线、固定的上游快照，以及维护者需要重放的本仓库改编差异。"
kind: "package-reference"
---

# @deepseek-ai/dsh-skill-img2threejs

[English](README.md) | 中文

## 概述

本提供方随包提供一个技能 `dsh-img2threejs`，把物体或角色的参考图重建为通过质量门禁、可动画的程序化 Three.js 模型。正文是 [img2threejs](https://github.com/img2threejs/img2threejs) 在提交 `0c0c49bc168e648dbaf9c8c080474de0b3a941b6`（skill-2.0.1 发布，Apache-2.0）上的路由文本。它携带纯标准库的 `forge/` 管线、仓库内的 `generic` 与 `character` profile，以及路由文本引用的 `grimoire/` 与 `docs/` 参考库，因此一次重建不需要 clone、链接或安装步骤。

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

- **仅基础管线** — 域 profile 保持外置。动画角色绑定、CS2 武器皮肤与图片转 GLB 插件通过独立的 `img2` harness 安装；点名了未安装的 profile 时会显式失败，而不会降级到 `generic`。
- **手动同步** — 上游变更通过复制更新的提交并重放已记录的改法引入；没有构建步骤跟踪上游仓库。
- **仅英文** — 技能正文沿用上游英文文本；插件元数据已本地化，但目录条目与正文没有。
- **showcase 检查跳过** — 需要 showcase checkout 的运行时 TypeScript 检查在没有 `IMG2THREEJS_SHOWCASE_ROOT` 时跳过；随包树不包含 showcase。
- **省略可选 Playwright 适配器** — 上游 `scripts/capture_threejs_playwright.py` 适配器未随包。运行改用宿主的浏览器工具采集，`forge/stage4_review/render_bridge.py` 仍是清单权威。
- **无单技能配置** — 提供方只暴露一个 asset root，并始终发布随包技能。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作背景 — 点击展开</summary>

快照为上游提交 `0c0c49bc168e648dbaf9c8c080474de0b3a941b6`（skill-2.0.1 发布）。随包改法为：

1. Frontmatter `name` 改为 `dsh-img2threejs`；description、license 与 version 保持上游原样。
2. 「Canonical shared checkout」一节改为加载后基础目录契约：给每个 `forge/`、`grimoire/`、`docs/` 路径前置报告的基础目录，并把状态与产物写入当前工作区。循环里「从技能根运行脚本」一句遵循同一规则。
3. 「Forge Runtime Contracts」一节把 showcase checkout 命令替换为随包标准库套件命令。
4. `stage5_rig` 的文档字符串改为指向随包绑定契约，而不再指向未发布的 `PLAN_1.5_ANIMATION_READY_RIGS.md`；`img2` harness 段落不再指向上游未随包的 README。
5. 排除仅上游使用的树：安装器（`bin/`）、CI 与发布脚本（`scripts/`）、赞助商图（`assets/`）、`README.md`、`CHANGELOG.md`、`ROADMAP.md`、`CONTRIBUTING.md`、`CLAUDE.md`、`LAB-FINDINGS.md`、`skills/` 安装器变体，以及 `integrations/`。
6. 随包 Python 套件删除测试对象是已排除树的用例：`test_issue_triage.py`（`scripts/issue_triage.py`）、`test_release_metadata.py`（`scripts/release_metadata.py`）、一个 `.gitignore` 跟踪检查、两个 README/CHANGELOG 发布元数据检查，以及一个 `integrations/vision` 项目检查。记录的最低收集数从 1399 降到 1391；套件在纯 Python 3.10+ 解释器上以 `OK (skipped=64)` 通过，跳过项是需要 showcase 或可选适配器的检查。
7. 每个随包入口脚本都在导入本地模块前设置 `sys.dont_write_bytecode = True`，因此以绝对路径运行不会在只读脚本旁留下字节码。
8. 随包套件新增 `test_packaged_paths.py`，解析路由文本或随包脚本引用的每个 `grimoire/` 与 `docs/` 路径；新增 `test_packaged_run.py`，在临时工作区初始化状态并查询下一步，且断言技能目录未被改动。记录的最低收集数从 1391 升到 1395。

重新同步时，从更新的上游提交复制 `SKILL.md`、`LICENSE`、`forge/`、`grimoire/` 与 `docs/` 到 `assets/dsh-img2threejs/`，重放改法 1–8，重新删除被排除的测试，在技能目录下运行 `PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s forge/tests`，并更新此处记录的提交与最低收集数。

</details>
