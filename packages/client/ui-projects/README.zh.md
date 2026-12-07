---
description: "侧栏的项目入口、场景列表、每个项目的参考帧与门禁截图和全屏图片查看器，以及可复制的展示触发短语。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-projects

[English](README.md) | 中文

## 概述

`dsh-client-ui-projects` 在 Web 侧栏中加入“项目”入口及其主区域页面。列表按清单顺序显示 [`dsh-skill-threejs`](../../skill/skill-threejs/README.zh.md) 内置场景库的项目：每个场景一张卡片，含预览图、场景 id、清单描述，以及上游仓库与短固定提交。选择卡片会打开项目素材：参考帧以缩略图显示，门禁截图放在按阶段目录分组的可折叠区域中，展示区域提供可复制的本地化触发短语与只读展示链；点击任意缩略图会在所属分组上打开全屏查看器。图片是场景库只读端点提供的随包字节。

## 目录

- [使用本包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与待办](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

通过 Web 打包清单加载该插件。它注册侧栏入口 `projects`（中文标签为“项目”，英文为 Projects）、共享的文件夹图标，以及入口打开的主页面（键 `projects`）；打开该入口即从列表开始。该入口是普通的全局面板：默认显示在其他随包面板旁，并可通过侧栏标准面板列表取消固定。侧栏在折叠栏中把标签显示为提示，与其他面板行一致。

仅当组合提供 `sceneLibrary` Remote 且当前 Peer 可以调用 `sceneLibrary/list` 时，这两个贡献才存在。未加载 [`dsh-skill-threejs`](../../skill/skill-threejs/README.zh.md) 的组合不会挂载该命名空间，因此插件不注册入口和页面。

页面在打开时读取一次场景库，而不是每次渲染都读取。读取进行期间显示居中的加载指示器；读取成功但没有场景时显示本地化的空状态；读取失败或被拒绝时显示带“重试”按钮的本地化错误，且不显示列表。重试会重新读取场景库。每张成功渲染的卡片通过 `api/scene-library/image?scene=<id>&image=<场景相对路径>` 显示声明的预览图，以场景 id 作为名称，清单描述最多显示三行，来源说明由上游仓库和固定提交的前七个字符组成。

选择卡片会在同一面板内打开项目，并提供返回列表的控件。项目页显示场景 id、完整的清单描述和同一行来源说明；其下参考帧以缩略图显示，一个折叠区域按阶段目录对门禁截图分组。每个缩略图都是一个按钮，点击后在页面上方打开共享全屏查看器，且只在所在分组内切换。查看器提供关闭、上一张和下一张控件，也支持 ArrowLeft、ArrowRight 和 Escape 键；焦点会移入对话框，关闭时返回打开它的缩略图，并在减少动态效果偏好下取消入场动画。图片延迟加载，页面和查看器在窄窗口中保持控件和两列缩略图可用。素材下方的展示区域显示本地化的一行触发短语（短语固定场景 id，中文为“展示 dsh-scene-laas”，英文为 Show dsh-scene-laas）、一个只写入该短语并显示已复制提示的复制控件，以及来自清单的四步展示链只读文本；第一步已包含场景条目渲染的随包基础目录。该区域不启动任何东西：面板从不安装、复制文件、运行命令、打开浏览器标签页或离开 GUI 的链接，也不上报产品分析。

-----

<a id="understand-the-implementation"></a>
## 了解实现

<details>
<summary>实现内部细节——点击展开</summary>

`apply` 注册字典并创建一个读取源，然后在 `ctx.remoteAccess.whenAccess('sceneLibrary/list', ...)` 内保持两个插槽贡献：键控的 `main` 页面和 order 为 20 的 `sidebar.panellist` 入口（位于 Plugins 和“自动化任务”之后）。注入 `remote.sceneLibrary` 会让插件等待生成的 Remote 命名空间，因此命名空间缺失时插件不会激活。销毁插件会移除两个注册和字典。

读取源在第一个订阅者（挂载的页面）出现时读取，并忽略页面已经离开的那次读取的迟到结果。一个代次计数器决定哪次读取可以发布，因此重试或重新挂载会取代旧结果，而不是覆盖它。

| 文件 | 作用 |
|---|---|
| [`src/client/index.ts`](src/client/index.ts) | 侧栏入口、主页面注册、访问门控和字典 |
| [`src/client/ProjectsPage.tsx`](src/client/ProjectsPage.tsx) | 页面：加载、列表、空状态、失败状态和选中项目状态 |
| [`src/client/ProjectGallery.tsx`](src/client/ProjectGallery.tsx) | 项目素材、折叠的门禁截图分组，以及覆盖在已打开分组上的查看器 |
| [`src/client/ShowcaseSection.tsx`](src/client/ShowcaseSection.tsx) | 触发短语、复制控件与已复制提示，以及只读展示链 |
| [`src/client/projects-source.ts`](src/client/projects-source.ts) | 每次打开读取一次、快照以及重试 |
| [`src/client/scene-images.ts`](src/client/scene-images.ts) | 已声明场景图片的文档相对地址 |
| [`src/client/ProjectsIcon.tsx`](src/client/ProjectsIcon.tsx) | 侧栏入口图标 |
| [`src/client/locales.ts`](src/client/locales.ts) | `projects` 命名空间文案（中文为键集来源） |

页面外壳沿用同级的首个一级页面：960px 内容列、20px/28px/500 的标题层级、28px 顶部内边距加 macOS 边框余量，以及每张独立卡片使用的共享 R20 设置卡片材质。项目页沿用同一内容列；其选中项目状态在同一主页面内替换列表，因此打开与返回都不会触发浏览器导航。查看器复用 [`dsh-client-ui-primitives`](../ui-primitives/README.zh.md) 的 `ImageLightbox`，并为其增加了可选的分组前后切换和显式焦点返回目标。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [`dsh-skill-threejs`](../../skill/skill-threejs/README.zh.md) — 本页面消费的场景清单、`sceneLibrary` Remote 和 `GET /api/scene-library/image` 端点。
- [`dsh-client-ui-sidebar`](../ui-sidebar/README.zh.md) — 面板列表、折叠栏和标准固定行为。
- [`dsh-client-ui-layout`](../ui-layout/README.zh.md) — 页面注册的键控 `main` 插槽。

-----

<a id="model-experience"></a>
## 模型体验

无。本包只为人渲染随包资源库，不涉及提示、消息、schema、流或工具结果。

#### KV Cache effect

无；本包从不组装或发送服务商请求。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

- **没有搜索、筛选或排序** — 列表保持清单顺序，也就是场景库声明的顺序。
- **没有服务端图片处理** — 端点提供随包图片字节，因此卡片或缩略图按已声明图片自身分辨率和格式显示。
- **查看器没有缩放或下载** — 全屏查看器按适配尺寸在已打开分组中切换，不提供平移、缩放或保存操作。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>供维护者参考的工作上下文——点击展开</summary>

无。

</details>
