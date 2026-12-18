---
description: "失败恢复 guard：在工具参数格式错误、无效编辑、过期哈希锚点或补丁被拒后追加已记录到日志的纠正提示，供组合或排查该插件的用户与维护者阅读。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-recovery

[English](README.md) | 中文

## 概述

使用 `dsh-tool-recovery` 可在模型直接发起的工具调用因 JSON 参数格式错误、不符合工具 schema、使用过期编辑或哈希锚点、或提交被拒补丁而失败后，给模型补上一条简洁的纠正消息。工具结果保持不变；提示作为追加的已记录上下文消息传递，使模型能够修正调用而不是重复调用。本插件没有配置项，并在 `dsh` 基础组合包中启用。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

`dsh` 基础组合包已经挂载该 guard。当自定义组合希望模型直接工具调用失败时携带针对性的恢复提示，可按名称挂载：

```yaml
- name: '@deepseek-ai/dsh-tool-recovery'
```

### 何时选择

当模型偶尔发送非法 JSON 或不符合 schema 的参数、编辑或哈希锚点文本不匹配、或重复提交过期补丁，并且你希望下一步模型被引导到补救方式时，选择它。当其他策略已经通过替换结果内容处理失败反馈时，避免使用它；本 guard 只追加提示，原样委派结果。

### 你会得到什么

模型直接调用失败后，会话会得到一条归属 `tool-recovery` 的用户角色提示：

- **JSON 参数格式错误：** 告诉模型参数必须是单个合法 JSON 对象，应先修正语法或顶层类型再重试。
- **schema 参数无效：** 告诉模型修正错误中点名的字段，并保持声明的类型与必填字段。
- **编辑与哈希锚点编辑失败：** `old_string` 不匹配时要求重新读取并补足唯一上下文；过期的 `LINE#HASH` 锚点指向不匹配输出中更新后的锚点或要求重读；内容相同时要求提供不同的替换行。
- **补丁被拒：** 要求模型重新读取受影响文件并重新生成补丁，而不是复用被拒文本。

程序内部子调用、没有 Agent 的调用、成功结果以及无关失败都不会收到额外上下文。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

本节解释 guard 如何选择提示消息并传递；可观察行为已在[使用本包](#use-this-package)中完整说明。

### 设计理念

- **只给建议，不改写。** 监听器通过 `next()` 委派，并在下游决策前追加一条 `additionalContexts`。`tool/result` 事件保留工具自己的失败与结构化错误码。
- **优先看错误码。** 恢复提示依据 `result.error.info.code`（`INVALID_ARGS`、`FS_EDIT_NOT_FOUND`、`FS_AMBIGUOUS_EDIT`、`HASHLINE_*`、`PATCH_SYNTAX`、`FS_PATCH_MISMATCH`）以及畸形 JSON 的原始字符串回退来判断，不猜测自由文本。
- **仅限模型直接调用。** 带 `exec.parent` 的调用属于程序内部，不追加额外上下文；没有 Agent 的调用没有可提醒的模型。
- **已记录且可重建。** 提示通过 `additionalContexts`（来源 `{kind: 'tool-recovery', form: 'notice', summary}`）传递，循环会在该步骤工具结果之后将其追加为普通 `user/message`，无需新增会话事件。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：`name`/`inject`/`apply`、失败分类、提示文本、post-execute 监听器 |

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

包级约定不够用时阅读以下页面：

- [工具子系统参考](../../../docs/subsystems/tools.zh.md)——`tools/post-execute` waterfall 与 `additionalContexts` 传递。
- [dsh-tools](../../core/tools/README.zh.md)——执行前的参数修复与校验。
- [dsh-tool-fs](../../fs/tool-fs/README.zh.md)——失败后收到提示的 `edit`、`apply_patch` 与 `hashline_edit` 工具。
- [guard 组映射](../README.zh.md)——同组 guard 包。

-----

<a id="model-experience"></a>
## 模型体验

### 失败恢复上下文消息

#### 模型看到什么

符合条件的模型直接工具调用失败后，agent 会收到下面这样的嵌套提示。不会添加工具 schema 或成功调用文本。

##### 示例恢复提示

```markdown
The edit did not match the file's current content. Re-read the file, copy the exact text you want to replace (include enough surrounding context to make the match unique, or set replace_all), then retry instead of repeating the same old_string.
```

#### Token 影响

成功调用和被忽略的失败不消耗 token；每条提示为有界固定文本，保留在该 agent 历史中。

#### KV Cache 影响

仅追加；新出现的内容位于可复用请求前缀之后，不会使现有 KV Cache 条目失效。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

这些限制说明 guard 的适用范围。它们是当前约束，不是任务积压。

- **只追加提示，不自动重试。** guard 不会重新执行调用或修改参数；模型必须发送修正后的调用。
- **依据错误码判断。** 抛出无结构错误的定制工具若没有 `INVALID_ARGS` 或编辑／补丁错误码，不会收到针对性提示。
- **每次失败最多一条消息。** 除现有重复工具调用提醒外，不跟踪连续失败次数。
- **不处理程序内部提示。** PTC 程序内部的调用交由程序自身错误处理。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
