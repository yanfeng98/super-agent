# 使用 Web UI

[English](index.md) | 中文

请先按照[根目录 README](../../../README.md#run) 中的说明启动 Web UI；命令会打印其访问地址。本指南从服务器已经运行的状态开始。`dsh` 进程会把启动时所在的目录作为默认文件系统位置；全新的 Web UI 则不会选中任何工作区，你需要添加一个工作区。

## 配置模型

打开**设置 → 模型**，输入 [DeepSeek API 密钥](https://platform.deepseek.com/)并保存。模型路由会立即可用，不需要重启服务器。

[模型配置指南](./providers.zh.md)介绍其他提供方和自定义 OpenAI 兼容端点。

## 选择工作区

点击**选择工作区**，添加启动 `dsh` 时所在的项目目录，然后选中它。选中工作区前，会话输入框不可用。

工作区在侧边栏中把会话归为一组。你添加的文件夹已经是某个工作区的主目录时，会直接打开那个工作区。删除工作区会保留它的文件夹和它的会话。

## 编辑工作区的文件夹

工作区有一个或多个文件夹，都在运行 `dsh` 的那台电脑上。第一个文件夹是主目录，新会话从这里开始；在 workspace-write 权限模式下，Agent 也可以修改其余文件夹中的文件。

要修改工作区的名称或文件夹，在侧边栏该工作区的菜单中选择**编辑工作区…**，或者点击会话面板「环境」分栏第一行的**编辑工作区**按钮，这一行显示工作区的名称。可以添加或移除文件夹，也可以选择**设为主目录**；工作区至少保留一个文件夹。**保存**不会立即改变任何会话：该工作区的全部会话（包括已有的会话）在下一轮开始时采用新的文件夹，文件夹列表下方的那行说明写的就是这一点。保存被拒绝时（例如刚添加的文件夹已不存在），对话框保持打开并说明原因。文件夹在那台电脑上不存在，或者不是文件夹时，这个对话框和「环境」分栏都在它路径的位置显示**不可用**标签。这样的文件夹不能设为主目录；可以把它移除，或者把文件夹放回原处。

在工作区名称下方，「环境」分栏显示会话的主目录，也就是会话创建时所在的文件夹。工作区还有其余文件夹时，这一行显示它们的数量（如 **+2**）；点这一行列出它们，再点一次收起。其余文件夹里有不可用的时，数量变成黄色，列表会自己展开，直到你把它收起。文件树、`@` 文件引用和 Git 面板只显示工作目录。

## 运行任务

启动一个会话并发送：

> Summarize this repository and identify its main packages.

Agent（智能体）可以读取和编辑工作区文件、运行命令、委派工作并维护计划。如果根据当前权限策略，某项操作需要审批，Web UI 会先询问你。

## 召回之前的输入

输入框会为当前工作区文件夹保留最新 100 条被接受的输入。输入框为空时，按 ↑ 召回最新一条；↑ 和 ↓ 在更旧和更新之间移动，↓ 越过最新一条时清空输入框。触发菜单、IME 组合、非空草稿或附件仍保留各自的箭头行为；编辑召回的内容会结束历史导航。历史保存在当前浏览器中，并按工作区的精确路径分桶，因此更换浏览器，或重命名、移动文件夹后，会从空历史开始。

## 继续使用

- [使用内置工程技能](./engineering-skills.zh.md)
- [用 Game Studio 规划并制作游戏](./game-studio.zh.md)
- [使用 rust-anything 迁移到 Rust](./rust-anything.zh.md)
- [用 fast-anything 让慢的部分变快](./fast-anything.zh.md)
- [配置模型](./providers.zh.md)
- [导入 DeepSeek 对话](./deepseek-chat-import.zh.md)
- [使用自动电脑操作](./computer-use.zh.md)
- [在回答后继续工作：持久续跑模式](./persistent-mode.zh.md)
- [在 Session 之间发送消息](../session-control.zh.md)
- [委派子智能体时选择类别](../../subsystems/subagent.zh.md)
- [配置模型回退链](./providers.zh.md)
- [使用跨会话记忆](../../subsystems/memory.zh.md)
- [ultrawork 工作模式](../../subsystems/ultrawork-mode.zh.md)
- [行锚点编辑与工具调用可靠性](../../upgrade-guide/v0.3.0-rc.2/hashline-edit-default/guide.zh.md)
- [使用已集成的 oh-my-openagent 能力](./integrated-capabilities.zh.md)
- [使用 Python SDK](./python-sdk.zh.md)
- [在反向代理之后发布 Web UI](./public-deployments.zh.md)
- [卸载 DSH 桌面端](./desktop-uninstall-cleanup.zh.md)
- [使用其他 CLI 模式](../../../apps/cli/README.zh.md)
- [开发插件](../develop/basic/index.zh.md)
