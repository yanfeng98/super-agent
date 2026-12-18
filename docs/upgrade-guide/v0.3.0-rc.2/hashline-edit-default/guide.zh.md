---
kind: upgrade-guide
description: "dsh-tool-fs 默认开启哈希锚定编辑，改变读取输出并新增 hashline_edit。"
---

# 哈希锚定编辑默认开启

[English](guide.md) | 中文

## 变更

`@deepseek-ai/dsh-tool-fs` 的 `hashlineEdit` 现在默认为 `true`。默认情况下，`read` 把完整行渲染为 `LINE#HASH|content`，并注册 `hashline_edit` 工具。此前 `hashlineEdit` 默认为 `false`，`read` 返回普通行号，`hashline_edit` 不可用。

关闭 `read` 的部署现在还必须在 `@deepseek-ai/dsh-tool-fs` 行上设置 `hashlineEdit: false`；只设置 `read: false` 而保留 `hashlineEdit` 默认值会在加载时以 `tool-fs: hashlineEdit requires read to be enabled` 失败。期望普通读取输出、仅保留旧工具 schema 或只读文件工具集的部署应设置 `hashlineEdit: false`。

## 迁移

1. 如需保留原有行为，在 profile 的 `cordis.patch.yml` 中为 `@deepseek-ai/dsh-tool-fs` 行设置 `hashlineEdit: false`：

   ```yaml
   - id: tool-fs
     config:
       hashlineEdit: false
   ```

   如果该行设置了 `read: false`，即使其他地方想使用新默认值，也要补充 `hashlineEdit: false`。
2. 如果保留新默认值，无需修改。
3. 启动该 profile 并确认结果：默认情况下，`read` 输出包含 `LINE#HASH|` 锚点且 `hashline_edit` 可用；设置 `hashlineEdit: false` 后，读取输出使用普通行号且不提供 `hashline_edit`。
