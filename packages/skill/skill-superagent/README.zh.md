---
description: "内置的 eng-to-superagent 技能：它生成的交接清单、挂载位置，以及仅限用户的调用方式。"
kind: "package-reference"
---

# @deepseek-ai/dsh-skill-superagent

[English](README.md) | 中文

## 概述

本提供方随包提供一个技能 `eng-to-superagent`，把已确认的工程 spec 与工单整理成 Superagent 导入后建单所用的交接清单。技能正文固定了清单字段：feature slug、spec 路径、可选来源（功能条目的 `spec`，或复盘环境条目的 `retro`），以及每张工单的 key、标题、工作树名、阻塞边与验收标准。base bundle 挂载本提供方，因此四个以 base 为基础的 profile（`web`、`headless`、`acp`、`sdk`）都自带该技能。它仅限用户：只出现在输入框的 `/` 菜单里并带「仅用户」标记，不会进入模型技能目录。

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

base bundle 会插入本提供方，因此无需配置。它以提供方名 `dsh-superagent` 注册到全局技能层，位于 bundled 技能层级（600），并声明为 `shipped`，因此它的技能与 Harness 其他内置技能归入同一分组。

### 目录内容

| 可调用方 | 技能 |
|---|---|
| 仅用户 | `eng-to-superagent` |

`/eng-to-superagent` 按需加载正文。正文要求 agent 收集已确认的 spec 与工单，原样重述、不增不减，为每张工单分配清单 key 与工作树名，并按固定的 YAML 字段写入 `docs/specs/<feature>/superagent.yml`，与它所重述的 spec 放在一起。它只生成清单：不实现工单、不创建工作树、也不导入清单。

更近一层的同名技能胜出：项目 `.dsh/skills`、项目 `.agents/skills`、配置的自定义目录或用户技能目录会替代本提供方提供目录条目与正文。因此项目副本可以在不禁用本行的情况下替换交接指令；在同一层内，bundled 层级排在最后。

### 配置

| 字段 | 默认值 | 含义 |
|---|---|---|
| `assetRoot` | 随包 `assets/` | 存放 `eng-to-superagent` 技能目录的绝对路径。可设为迁移后的副本，测试就是这样做的。 |

```yaml
- id: skill-superagent
  name: '@deepseek-ai/dsh-skill-superagent'
  config:
    assetRoot: /opt/skills/superagent
```

相对 `assetRoot` 会在加载时失败。要从 profile 中移除该技能，把 base 行替换为 `disabled: true`。

### 可观察的成功与失败

技能在用户目录中出现一次，带描述与输入框添加的「仅用户」标记；加载时返回随包正文，并把资源目录解析到随包 assets。它不出现在任何模型目录中。缺失或无效的 `SKILL.md` 会从完整目录中省略，并通过 `ctx.logger.warn` 只报告一次。其他读取错误会让发现过程保持不完整，注册表会在下次查询时重试；加载会拒绝而不是返回部分正文。释放插件会移除候选。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节 — 点击展开</summary>

提供方持有技能目录名，在目录发现与每次加载时读取 `assets/<name>/SKILL.md`，并在发布候选前校验 frontmatter 契约。目录名就是身份：声明的 `name` 与目录名不一致属于无效元数据。`description` 必填且非空。`disable-model-invocation` 与 `user-invocable` 是可选布尔值，投影为注册表的调用策略；随包文件同时声明两者，因此技能保持仅限用户。

提供方通过延迟的 `skills` 注入挂载，因此移除技能注册表的 profile 会让该行保持空闲，而不是报告待处理的依赖。

失败分两种情况。`ENOENT` 与 `ENOTDIR` 会持续到文件出现，因此技能从完整目录中省略，加载在使目录失效后返回 `undefined`。YAML、字段或命名错误同样持续。其他读取错误会让观察不完整，并从加载中抛出。

| 文件 | 作用 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口、frontmatter 契约、提供方注册、失败报告 |
| [`assets/eng-to-superagent/SKILL.md`](assets/eng-to-superagent/SKILL.md) | 交接流程、清单格式与字段规则 |

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [技能子系统参考](../../../docs/subsystems/skills.zh.md) — 本提供方接入的注册表、提供方契约与目录渲染。
- [skill](../skill/README.zh.md) — 注册表与调用策略类型。
- [tool-skill](../tool-skill/README.zh.md) — 模型使用的目录与加载器。
- [skill-engineering](../skill-engineering/README.zh.md) — 产出本交接所消费的 spec 与工单的 vendored 工程工作流技能。
- [Superagent](../../../apps/web/native/dsh-superagent/README.md) — 接收清单的工单执行器。

-----

<a id="model-experience"></a>
## 模型体验

间接地，通过 `dsh-tool-skill` 渲染目录条目与加载后的技能正文。

#### KV Cache effect

该技能仅限用户，因此不会进入模型会话目录或请求前缀；只有用户点名 `/eng-to-superagent` 时，正文才进入对话。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

这些限制描述本提供方不做什么，是当前包约束，不是任务清单。

- **只有技能文本** — 本包提供清单格式与指令。读取清单并创建 Superagent 工单属于 Superagent 导入端，不属于本提供方。
- **固定位置** — 正文把清单写到 `docs/specs/<feature>/superagent.yml`，与 spec 放在一起，因为两者都是进版本库的产物。即使项目的 spec 或工单放在别处，交接副本仍写在此处，除非后续让路径可配置。
- **仅英文** — 技能正文为英文，插件元数据已本地化；需要本地化正文时可使用本地覆盖副本。
- **没有逐技能配置** — 提供方只暴露一个资产根目录，并始终发布随包技能。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>给维护者的工作上下文 — 点击展开</summary>

该技能是本产品自有文本，不是 vendored 上游副本，因此没有 `upstream` 标签，`/` 菜单会把它归入 Harness 的内置分组。请让它与 `skill-engineering` 保持分离：后者的 assets 从 `mattpocock/skills` 同步，在那里加入产品自有文件会与下一次上游同步冲突。

清单格式变化时，请在同一个改动里更新技能正文、本 README 与 Superagent 解析器；正文是解析器读取的格式契约。

</details>
