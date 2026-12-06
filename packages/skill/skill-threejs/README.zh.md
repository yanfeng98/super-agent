---
description: "内置的 three.js 能力：负责在场景、程序化世界与技法之间路由的路由条目，以及按清单发布、每一行各自成为目录条目的场景库。"
kind: "package-reference"
---

# @deepseek-ai/dsh-skill-threejs

[English](README.md) | 中文

## 概述

本提供方把内置的 three.js 能力按路线发布成多个目录条目。`dsh-threejs` 是路由条目：它说明任务属于哪个条目，写明固定的 three.js 0.184 及其已验证 API 笔记，给出只读快照规则与「复制—安装—运行—打开」的流程，并列出新增场景的准入条件。随包 `scenes/manifest.json` 索引到的每个场景各自成为一个条目，并携带自己的上游归属；因此新增场景是一份快照目录加一行清单，而不是改路由正文。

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

把本提供方与技能注册表、`dsh-tool-skill` 一起挂载。路由条目以提供方名 `dsh-threejs` 注册到 bundled 技能层级（600）并声明 `shipped`，因此与 Harness 其他内置技能同组；每个场景以场景 id 为名注册提供方。

```yaml
- id: skill-threejs
  name: '@deepseek-ai/dsh-skill-threejs'
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `assetRoot` | 随包 `assets/` | 存放 `dsh-threejs` 路由目录与 `scenes/` 场景库的绝对路径。可设为迁移后的副本，测试就是这样做的。 |

相对 `assetRoot` 会在加载时失败。要从 profile 中撤下该能力，把挂载行替换为 `disabled: true`。

### 目录内容

| 条目 | 可调用方 | 归属 |
|---|---|---|
| `dsh-threejs` | 模型与用户 | 无：本产品自有文本 |
| `dsh-scene-laas` | 模型与用户 | `Braffolk/fable5-world-demo`，即 LAAS 场景仓库 |
| 之后每个清单行一个条目 | 模型与用户 | 该行声明的场景仓库 |

路由条目的描述覆盖它负责的三条路线——复用或展示场景、程序化构建世界、学习场景的绘制方法——因此普通任务无需用户点名也能找到它。场景条目的描述取自该行的 `description`，把模型引导到该场景的复用或学习。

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
| `entryCommand` | 是 | 在工作区副本中打开该场景的命令。 |
| `showcaseCommand` | 是 | 以回环地址提供其展示的命令。 |
| `toolchain` | 是 | 非空的包名到版本的映射，声明使用方必须安装什么。 |
| `referenceMaterial` | 是 | 非空的场景目录内路径列表，例如参考帧与门禁截图。 |

新增场景是一份 `assets/scenes/<id>/` 目录加一行清单。场景目录、许可证文件或参考材料缺失，`commit` 不是固定 SHA，`id` 与另一行重复，或有目录没有对应清单行时，加载会失败并指出出错字段或目录。清单文档或某行上出现未知字段时同样失败，因此拼写错误不会悄悄丢掉一项声明。

### 可观察的成功与失败

路由条目在目录中出现一次，加载返回随包正文，基目录位于包内；每个场景行各自成为条目，加载返回写明其上游、提交、工具链、命令与参考路径的正文。这些正文引用的每个路径都能在包内解析。

与随包目录不一致的清单会在插件 apply 期间、任何注册发生之前失败，并指出出错字段或目录。路由条目保持共享 bundled provider 的失败语义：缺失或无效的 `SKILL.md` 会从完整目录中省略，并通过 `ctx.logger.warn` 只报告一次；加载在使目录失效后返回 `undefined`。没有技能注册表的组合会让每一行保持空闲，而不是报告待处理的依赖；释放插件会移除所有注册。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节 — 点击展开</summary>

`apply` 解析资产根目录，读取并校验场景清单，然后通过共享 bundled provider 注册路由条目，并为每个场景行注册一个提供方。注册顺序跟随清单，因此各行保持作者写下的顺序。

共享 bundled-provider 源码只携带一个 `upstream` 归属，而这里的每个条目都需要自己的归属：路由条目属于本产品，每个场景属于其仓库。因此场景直接对 `ctx.skills.registerProvider` 注册，而不是扩展该辅助函数，同时保留其行为——每个条目一个提供方、`shipped`、bundled 层级、目录型资源基址，以及延迟的 `skills` 注入使该行在注册表缺失时空闲。场景行在加载时已完成校验，因此它们的发现过程不会报告失败，正文来自该行而非读取文件。

清单校验同时覆盖文档、每一行与随包目录。字段检查在读取该行时进行；目录检查在所有行解析完成后进行，因此游离目录与坏行会在同一次加载中报告。参考材料与许可证路径相对场景目录解析，越界即拒绝。

| 文件 | 作用 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：资产解析、清单读取、路由与场景注册 |
| [`src/scene-manifest.ts`](src/scene-manifest.ts) | 清单文档与行校验，以及与随包目录的一致性检查 |
| [`src/scene-library.ts`](src/scene-library.ts) | 每行一个提供方，以及按该行渲染的场景正文 |
| [`assets/dsh-threejs/SKILL.md`](assets/dsh-threejs/SKILL.md) | 路由正文：加载哪个条目、固定版本、展示流程与准入条件 |
| [`assets/dsh-threejs/references/threejs-api-notes.md`](assets/dsh-threejs/references/threejs-api-notes.md) | 固定 three.js 版本的已验证 API 笔记 |
| [`assets/dsh-threejs/references/techniques/`](assets/dsh-threejs/references/techniques) | 地形、侵蚀、散布、LOD 与贴片、体积光、水体 |
| [`assets/scenes/manifest.json`](assets/scenes/manifest.json) | 场景库索引，也是声明场景的唯一位置 |
| [`assets/scenes/dsh-scene-laas/`](assets/scenes/dsh-scene-laas) | 固定的 LAAS 快照：上游源码树、其截图与比对工具、工作笔记与状态记录、简报、参考帧与门禁截图 |
| [`assets/scenes/dsh-scene-laas/SNAPSHOT.md`](assets/scenes/dsh-scene-laas/SNAPSHOT.md) | 快照记录：上游仓库、固定提交、随包树、被排除的上游专用路径与重新同步流程 |
| [`assets/scenes/dsh-scene-laas/LICENSE`](assets/scenes/dsh-scene-laas/LICENSE) | 上游 MIT 许可证声明，随副本一同传播 |

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [技能子系统参考](../../../docs/subsystems/skills.zh.md) — 本包接入的注册表、提供方契约与目录渲染。
- [skill](../skill/README.zh.md) — 注册表与调用策略类型。
- [skill-img2threejs](../skill-img2threejs/README.zh.md) — 将成为该能力另一个条目的重建路线。
- [skill-rea](../skill-rea/README.zh.md) — 路由条目沿用其失败约定的同级上游提供方。

-----

<a id="model-experience"></a>
## 模型体验

间接地，通过 `dsh-tool-skill` 渲染目录条目与加载后的正文。

#### KV Cache effect

路由条目与每个场景行的描述从第一个请求起就进入会话目录，因此目录随随包场景数量增长。正文只在加载点进入对话：不涉及场景的会话只为那一行描述付出代价，而不是整份快照目录树。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

这些限制描述本提供方不做什么，是当前包约束，不是任务清单。

- **只发布一个场景，且以固定快照形式** — `dsh-scene-laas` 随包 LAAS 世界 demo 在其固定提交上的完整上游树：约 175 MB 的源码、工具、工作笔记、参考帧与门禁截图。更多场景以一份快照目录加一行清单的形式加入；行与目录必须一致这一规则，正是它阻止残缺副本以更短列表的形式发布。
- **不引入 three.js 依赖** — 本包不提供渲染器、打包器或浏览器自动化。`three`、场景的构建工具与截图工具由使用方安装到工作区副本；缺失时是拒绝而不是跳过。任何 DSH 包都不新增 three.js 运行时依赖。
- **场景需手工同步** — 快照按与其一起记录的流程从上游提交手工复制；没有构建步骤跟踪场景仓库，因此在有人重新同步前快照会与上游漂移，而固定的提交使该漂移可见。
- **不做渲染验证** — 本仓库测试覆盖副本完整性：目录条目、加载正文、基目录、清单一致性、路径契约与失败路径。场景的渲染由它自己的验证矩阵负责，本仓库既不重跑也不重新评判其门禁与下限。
- **仅英文** — 路由正文与参考笔记是本产品的英文文本；插件元数据已本地化，但场景条目的描述与正文保持其清单行使用的语言。
- **没有逐场景配置** — 提供方只暴露一个资产根目录，并只发布清单声明的行。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>给维护者的工作上下文 — 点击展开</summary>

路由正文是本产品自有文本，因此没有 `upstream` 标签，`/` 菜单把它归入 Harness 内置分组。请勿把场景专属内容写进路由：属于某个场景的事实应放在该场景的清单行或快照里，路由只陈述共享规则。

清单就是契约。改变场景条目发布什么，就是清单改动加上读取新字段的代码，且在同一提交内完成；包测试断言行字段、目录一致性与失败信息，因此新的必填字段会在到达用户之前就在测试中失败。

新增场景：把快照复制到 `assets/scenes/<id>/`，在 `assets/scenes/manifest.json` 加一行，运行包测试，并在该场景自己的快照笔记里记录上游仓库与提交。不要为新场景改动路由正文。

</details>
