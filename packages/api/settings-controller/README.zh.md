---
description: "settings、凭据与登录配置界面的 Host Remote owner，涵盖脱敏读取、写入、凭据引用、登录流程与原生文档打开。"
kind: "package-reference"
---
# Settings Controller

[English](README.md) | 中文

## 概述

`@deepseek-ai/dsh-api-settings-controller` 为浏览器配置界面提供生成的 `ctx.remote.settings`、`ctx.remote.credentials`、`ctx.remote.authorization` 与 `ctx.remote.models` namespace。它返回脱敏的 settings 与凭据元数据，支持 settings 与凭据写入而不返回机密值，驱动由人完成的登录以取得凭据，列出模型目录，并在 Host 桌面打开由提供方持有的 settings 或 Agent preset 位置。模型控制器依赖 LLM 注册表与 Agent 默认模型服务。提供方缺失时，namespace 仍会注册，并返回可操作的配置错误。

## 目录

- [使用本包](#use-this-package)
- [配置](#configuration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

请把本包作为 Loader entry 挂载到提供浏览器配置的 profile 中。本 entry 不依赖提供方是否存在而注册各 namespace，因此缺少提供方会在调用时产生具名配置错误。它生成的 descriptor 进入严格 Typert 注册表，而 settings 与凭据 Definition 仍是普通 Cordis 服务，自身不承担任何 wire 义务。

`describe(refs)` 以请求的名字为键返回一份 map，因此设置页描述其各行携带的全部引用时，这些行会一起落定。单次调用最多接受 64 个名字，无效名字或空写入值报告为 `bad-request`，并逐字段复制每个答案——提供方返回超出 `CredentialInfo` 声明的内容也无法扩大跨越 wire 的字段。视图可包含提供方生成的 `masked` 预览，不包含完整的已保存值。有效的 `set(ref, value)` 与 `unset(ref)` 调用把提供方拒绝报告为 `credential-rejected`，携带提供方的消息，details 中只有该引用。完整机密值只在这个方向跨越 wire：这里没有任何方法会返回它。

`authorization.list()` 返回每个已注册登录流程，以及它写入的凭据 key、可用方法与当前是否有尝试在运行。`authorization.begin(key, method)` 启动一次尝试并返回它已达到的状态；`authorization.state(key)` 重新读取该状态，重新加载后的页面据此接回它离开时的那次尝试，因为每个 key 同时只允许一次尝试是 authorization seam 自身的规则。`authorization.answer(key, promptId, value)` 回答该尝试正在等待的问题，`authorization.cancel(key)` 撤回它。不再等待中的 prompt id 会被拒绝，而不是被迟到地回答。

`models.catalog()` 返回可用的提供方和模型、默认选择、推理强度、配置档提供的活跃辅助任务、来自共享链目录的已配置回退链以及各提供方的独立失败。自动选择预览复用同一份提供方列表，并区分查询失败和回退到主模型。`models.initializeDefaultModel()` 在账号登录后、其他提供方均未配置 API key 时，将第一个可用账号模型保存为默认模型，已保存的默认模型若是账号目录仍列出的模型，则连同其推理强度一并保留；凭据检查使用已配置的引用，不依赖模型是否可用。提供方没有可用模型时，初始化以 `models/provider-models-unavailable` 拒绝；缺少 settings 或凭据服务时，以 `models/provider-credentials-unavailable` 拒绝。

`settings.describe()` 返回部署信息，以及在 `redactSecrets: true` 下读取的所有 namespace。`settings.update`、`settings.replace` 与 `settings.mutate` 暴露 settings 服务的三种写入操作，并返回该 namespace 的新脱敏视图；陈旧写入使用 `settings-conflict`，其他提供方拒绝使用 `settings-rejected`。

`settings.openSettingsDocument()` 准备提供方持有的文档，并用原生文本编辑器打开；该方法不接受浏览器提供的文件系统目标。

-----

<a id="configuration"></a>
## 配置

| 字段 | 默认值 | 含义 |
|---|---|---|

生成的[配置目录](../../../docs/config-catalog.zh.md#deepseek-aidsh-api-settings-controller)是所有受支持字段及其 JSDoc 的完整来源。

-----

<a id="model-experience"></a>
## 模型体验

无，因为 settings 与凭据配置属于浏览器和 Host 状态，并且不注册提示词、工具或会话事件。

#### KV Cache 影响

无直接影响；读取或写入这些配置值不会改变已经在途的模型请求。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- 批量上限固定为 64 个引用，不是可按部署配置的字段。
- 每个凭据 key 同时只运行一次登录尝试，未被回答的尝试会在十五分钟后过期；页面无法延长任一边界。
- 每次尝试最多保留 64 条通知，按最旧优先丢弃，因此停止读取的页面会丢失较早的进度信息，而不会丢失最新的指示。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
