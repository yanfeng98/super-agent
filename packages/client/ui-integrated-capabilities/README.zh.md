---
description: "在 Web 客户端启用并配置 DSH 已集成能力的设置页。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-integrated-capabilities

[English](README.md) | 中文

## 概述

该浏览器插件在设置中注册「集成能力」页面：通过启用四条记忆 Loader 条目开启跨会话记忆，通过选择 Workflow orchestration bundle 开启并行工作流，并通过 `agent-team` 设置命名空间配置新会话的团队模式默认值与命名团队定义。所有写入都经过现有的 `pluginManager` 与 `settings` Remote 服务，无需修改 profile 或 JSONC 文件。

## 目录

- [Use this package](#use-this-package)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

通过 `dsh-web-app` bundle 挂载该包。页面在设置中作为独立分节出现；打开页面时从宿主读取插件、bundle 与团队设置的实时状态，并在每次写入后重新读取。定义名称须符合 Team 服务的规则，成员的类别与提示词不能为空，provider 与 model 必须同时填写。

在此保存的团队定义属于用户作用域。同名时优先级为项目文件（`<项目>/.dsh/teams/<名称>/config.json`）> 设置定义 > 用户文件（`$DSH_HOME/teams/<名称>/config.json`）。

<a id="model-experience"></a>
## Model Experience

None, as the package is a browser-side UI plugin layer that registers nothing model-facing.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work
<a id="known-limitations-and-deferred-work"></a>

- 启用或禁用记忆与工作流会改变 profile 级的组合；启用 HMR 的运行中宿主会立即应用，否则在下次启动时生效。
- 团队模式的单会话开关仍在模型与推理菜单中；设置页的开关控制未来会话的默认值。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
