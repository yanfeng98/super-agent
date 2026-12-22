# DeepSeek Harness

DeepSeek Harness（`dsh`）是由 [DeepSeek AI](https://deepseek.com) 开发的开源 agent harness（智能体框架）。

它构建于**一切皆插件**的架构之上，由 [Cordis](https://github.com/cordiverse/cordis) 驱动，其设计参见论文 [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512)。

文档：[https://deepseek-harness.github.io/deepseek-harness/](https://deepseek-harness.github.io/deepseek-harness/)

## 开发者预览

DeepSeek Harness 处于 _开发者预览_ 阶段，正在快速迭代。**未来将出现破坏兼容性的变更。**

运行本项目前，请阅读[安全说明](SAFETY.zh.md)。

<a id="run"></a>

## 运行

本仓库是 DeepSeek Harness 的个人魔改分支，直接以本仓库的代码和本地构建产物运行，不发布到 npm。

<a id="run-from-source"></a>

### 从源码运行

安装 `Node.js`（≥ 24.22.3，与 `package.json` 的 `engines` 一致）、pnpm 11.28.5（推荐 `corepack enable pnpm`）与 Rust（通过 [`rustup`](https://rustup.rs) 安装；构建按 crate 固定的 1.97.0 拉取工具链），然后：

```sh
git clone https://github.com/yanfeng98/super-agent.git
cd super-agent
pnpm install
pnpm run build
pnpm dsh web
```

`pnpm run build` 会现场编译四个 vendored 原生实现，首次需要数分钟，中间产物（`target/`、`dist/`、`node_modules/`）不纳入版本控制。缺 `cargo`、缺网络或工具链版本不符时构建直接失败，不会跳过：

| 原生实现 | 构建要求 |
|---|---|
| [`native/rust-anything`](native/rust-anything/NATIVE.md) | Rust 1.97.0（crate 内有 `rust-toolchain.toml`） |
| [`native/fast-anything`](native/fast-anything/NATIVE.md) | Rust 1.88 或更新，无版本固定 |
| [`native/rea`](native/rea/NATIVE.md) | 无 Rust 依赖；`npm ci` 加上游构建，需要网络 |
| [`native/craft-anything`](native/craft-anything/NATIVE.md) | Rust 1.97.0（crate 内有 `rust-toolchain.toml`） |

`pnpm dsh web` 不会重新构建：宿主端代码由 tsx 直接从 `src` 运行，浏览器端加载构建出的 bundle 与 `apps/web/dist`。首次运行前必须构建；之后宿主端改动重启进程即可生效，浏览器端改动需要重新构建。

该命令默认在 `http://127.0.0.1:3080` 启动 Web UI，本机启动时还会用默认浏览器打开页面。通过 SSH 启动时只打印宿主机 URL，因为本地转发地址由 SSH 客户端或编辑器持有。传入 `--no-open` 可仅运行服务器而不打开浏览器。详见 [Web UI 指南](docs/user/guide/index.zh.md)。

### 日常开发

`pnpm run dev:web` 先构建一次再启动 Web UI：之后浏览器端源码改动会自动重建产物并刷新页面；宿主端包不在监听范围内，改动后重启进程即可（加 `--skip-build` 复用已有产物）。`pnpm run start:web` 直接启动上一次构建的产物，与 `pnpm dsh web` 等价。需要后台常驻时用 `make web-bg`（tmux 会话 `dsh-web`）。

## 使用

打开页面后先在**设置 → 模型**填入 DeepSeek API 密钥（或选择其他提供方、自定义 OpenAI 兼容端点），保存即生效、无需重启；再用**选择工作区**添加启动 `dsh` 的目录并选中，然后新建会话。未选中工作区时输入框不可用。

- **直接描述任务**：Agent 会读取和修改工作区文件、运行命令、委派子智能体并维护计划；按当前权限策略需要审批的操作会先询问。
- **在输入框输入 `/`** 打开技能菜单，按来源分组（内置 → 插件 → 项目 → 用户 → 自定义）。用上游原名放一份 `tdd` 到 `.dsh/skills`、[`.agents/skills`](.agents/skills) 或用户技能目录，它会与内置的 `eng-tdd` 并存而不是互相覆盖。
- **空草稿时按 ↑** 召回当前文件夹最近 100 条输入，`↑`、`↓` 前后浏览。

<a id="features"></a>

## 集成的功能

下表是本仓库集成进 DSH 的全部功能。「类别」列说明它的挂载方式：

- **应用**、**客户端**、**模型**：随 `dsh-web-app` 挂载，`pnpm run build` 之后 `dsh web`（或 Desktop）即出现，不需要 `dsh plugin add`。
- **MCP 工具**：随 `dsh-web-app` 挂载，但工具目录只加进 `standard` preset 的 agent；`minimal`/`ptc` 看不到这些工具。
- **技能**：`eng-*` 与 `/eng-to-superagent` 随 `dsh-base` 挂载，所以每个以 base 为基础的 profile（`web`、`headless`、`acp`、`sdk`、`sdk-preset`）的 `/` 菜单里都有；three.js 相关能力随 `dsh-web-app` 挂载，只在 Web 与 Desktop profile 里出现。
- **可选安装**：默认不挂载，需要手动执行 `dsh plugin --profile <名称> add <包名>`。
- **核心**：随 `dsh-base` 挂载，所有以 base 为基础的 profile（`web`、`headless`、`acp`、`sdk`、`sdk-preset`）都有，不需要 `dsh plugin add`。

| 功能 | 类别 | 是什么 | 详细文档 |
|---|---|---|---|
| IM 机器人 | 应用 | 设置页「IM 机器人」：微信、飞书、钉钉、企业微信、QQ、iMessage 与邮箱；`/goal`、`/plan` 是所有渠道的原生命令 | [NATIVE.md](apps/web/native/dsh-im/NATIVE.md) |
| Superagent | 应用 | 侧栏「Superagent」：把请求变成工单，每张工单在独立 worktree 里执行，git 审查与合并都在本地完成 | [快速开始](apps/web/native/dsh-superagent/docs/006-deployment.md#quick-start) · [如何触发工作](apps/web/native/dsh-superagent/docs/006-deployment.md#how-to-trigger-work) · [NATIVE.md](apps/web/native/dsh-superagent/NATIVE.md) |
| WorkBuddy 模型 | 应用 | 设置页「WorkBuddy」：接入本机登录的国内版与国际版模型，逐模型积分倍率、图片输入开关、多账号与账号池、每日签到 | [NATIVE.md](apps/web/native/dsh-connect-workbuddy/NATIVE.md) |
| 迁移到 Rust | MCP 工具 | rust-anything：按单元把 TS/JS、Python、C、Go、Ruby、Java、Kotlin、PHP、C# 代码迁移到 Rust，`gate` 不过就不算完成 | [使用指南](docs/user/guide/rust-anything.zh.md) · [包说明](packages/mcp/rust-anything/README.zh.md) · [CLI 基线](native/rust-anything/NATIVE.md) |
| 热点提速 | MCP 工具 | fast-anything：只把最热的纯函数搬到 Rust，回放真实调用与派生用例，全部匹配且不变慢才启用 | [使用指南](docs/user/guide/fast-anything.zh.md) · [包说明](packages/mcp/fast-anything/README.zh.md) · [CLI 基线](native/fast-anything/NATIVE.md) |
| 逆向分析 | MCP 工具 | rea：分析已发布的二进制、托管程序集、Electron 应用、APK、固件、网站与运行时行为，263 个工具按需加载 | [包说明](packages/mcp/rea/README.zh.md) · [集成报告](rea-integration.zh.md) · [CLI 基线](native/rea/NATIVE.md) |
| 已发布软件调查 | MCP 工具 | craft-anything：洁净室模式下按证据调查程序、应用包、固件与抓包，323 个工具按工具集加载，每条结论带证据编号 | [包说明](packages/mcp/craft-anything/README.md) · [集成报告](craft-anything-integration.zh.md) · [CLI 基线](native/craft-anything/NATIVE.md) |
| 工程工作流技能 | 技能 | 32 个 `eng-*` 技能，组成 `grill` → `to-spec` → `to-tickets` → `implement` → `pr` → `retro` 的主流程 | [使用指南](docs/user/guide/engineering-skills.zh.md) · [技能包](packages/skill/skill-engineering/README.zh.md) |
| 工程流程交接 | 技能 | `/eng-to-superagent`：把已确认的 spec 与工单整理成 Superagent 交接清单 | [技能包](packages/skill/skill-superagent/README.zh.md) |
| 图片转 Three.js | 技能 | `dsh-img2threejs`：参考图重建为可动画的程序化 Three.js 模型，带 G1-G12 质量门 | [技能包](packages/skill/skill-threejs/README.zh.md) |
| 场景库 | 技能 | `dsh-scene-laas`：随包一份 175 MB 的 LAAS 开放世界快照，可展示、可研究其绘制方法 | [场景库](packages/skill/skill-threejs/README.zh.md#场景库) |
| 项目面板 | 客户端 | 侧栏「项目」：列出场景库中的项目，展示参考帧与门禁截图，并给出可复制的展示触发短语 | [包说明](packages/client/ui-projects/README.zh.md) |
| 启动片头 | 客户端 | Web 与 Desktop 启动时先播六幕档案序列再播片头视频；可跳过、可换片源、可按会话重播 | [包说明](packages/client/ui-boot-animation/README.zh.md) |
| 永久删除会话 | 客户端 | 侧栏垃圾桶按钮删除一个会话的全部已提交版本与工作区记账，不可撤销；运行中或子智能体会话会被拒绝 | [升级指南](docs/upgrade-guide/v0.2.2-rc.3/session-deletion/guide.zh.md) · [包说明](packages/api/session-controller/README.zh.md) |
| 消息编辑并重发 | 客户端 | 用户消息的 Edit 从该 Turn 之前 fork 出新会话并重发，源会话保持不变 | [包说明](packages/client/ui-chat/README.zh.md#edit-and-resend) |
| Composer 输入历史 | 客户端 | 空草稿时 ↑/↓ 浏览当前文件夹最近 100 条已提交输入，只存在浏览器 localStorage | [包说明](packages/client/ui-conversation/README.zh.md) |
| Markdown 表格收窄 | 客户端 | 4 列及以上表格收进正文列换行，只有各列 100px 下限装不下时才在表格内部横向滚动 | [包说明](packages/client/ui-primitives/README.zh.md) · [Agent Note](.agents/notes/implemented/bug-fix/2026-11-15-markdown-tables-fit-the-column.md) |
| 提供商登录入口 | 客户端 | 没有密钥可填但 Host 提供登录流程的路由（当前为 `openai-codex`）显示登录按钮，凭据写入本地凭据存储 | [用户指南](docs/user/guide/providers.zh.md) · [包说明](packages/client/ui-settings-models/README.zh.md) |
| 模型目录 | 模型 | `@earendil-works/pi-ai` 1.9.0 的目录里筛出 12 条路由、187 个模型，另 30 条路由被移除 | [目录变更](docs/upgrade-guide/v0.2.2-rc.3/llm-pi-ai-removed-providers/guide.zh.md) · [包说明](packages/llm/llm-pi-ai/README.zh.md) |
| 委派类别提示词 | 核心 | `subagent` 委派工具的可选 `category` 参数：9 个内置类别把任务风格提示词追加到子智能体初始提示，模型、工具与权限不变；仅 spawn 后端提供 | [包说明](packages/subagent/tool-subagent/README.zh.md) · [子系统页](docs/subsystems/subagent.zh.md) |
| 模型回退链 | 核心 | 设置页「模型」里配置具名回退链，当前档因可用性故障失败并耗尽预算后切到下一档；回退链与普通模型一样可选为会话或默认模型 | [用户指南](docs/user/guide/providers.zh.md) · [包说明](packages/llm/llm/README.zh.md) |
| Kibitzer 跨会话记忆 | 应用 | 用户私有的跨会话记忆仓库、显式记忆工具、写入提醒与主动召回旁路；提醒作为带来源的已记录上下文投递 | [包说明](packages/memory/memory/README.zh.md) · [子系统页](docs/subsystems/memory.zh.md) |
| 编辑可靠性 | 核心 | 默认开启 `hashline_edit` 行锚点编辑，配工具参数修复与失败后的纠正提示；过期锚点会被拒绝 | [升级指南](docs/upgrade-guide/v0.3.0-rc.2/hashline-edit-default/guide.zh.md) · [包说明](packages/fs/tool-fs/README.zh.md) |
| ultrawork 工作模式 | 核心 | `/ultrawork` 打开逐 agent 的日志态工作模式：委派独立工作、在真实界面证明每个增量，提交仍需本人批准 | [包说明](packages/ultrawork/ultrawork-mode/README.zh.md) · [子系统页](docs/subsystems/ultrawork-mode.zh.md) |
| mass ulw 并行工作流 | 可选安装 | 在**设置 → 集成能力**或插件页启用 Workflow orchestration bundle：`workflow` 工具用 define/start/verify/retry 等动作编排依赖有序的节点，写节点各自独立 worktree，验证由主 agent 亲自执行，不自动提交 | [使用指南](docs/user/guide/integrated-capabilities.zh.md) · [包说明](packages/experimental/workflow/README.zh.md) · [规格](docs/specs/workflow-orchestration/spec.md) |
| 团队模式（含 3 个边界强制点） | 核心 | 随 `dsh-base` 挂载但默认关闭，在**设置 → 集成能力**配置新会话默认值，或在根会话模型与推理菜单切换当前会话；命名团队定义可在 Web 中直接添加，可声明 wallClockMs、maxTurnsPerMember、maxUnreadBytes 三处循环强制点，另有 maxMembers、maxParallel、maxMessageBytes | [使用指南](docs/user/guide/integrated-capabilities.zh.md) · [包说明](packages/team/agent-team/README.zh.md) · [规格](docs/specs/team-mode-gap-filling/spec.md) |
| Game Studio | 技能 · 可选安装 | 把 DSH 变成游戏工作室：19 条工作流、3 个工具、可委派的角色，以及 76 条引擎/学科/类型/发行实现配方，默认关闭；插件页里带「游戏」标记，与本 harness 自带的能力区分开 | [使用指南](docs/user/guide/game-studio.zh.md) · [技能包](packages/skill/skill-game-studio/README.zh.md) |

表中委派类别提示词、模型回退链、Kibitzer 跨会话记忆、ultrawork 与团队模式取自 [oh-my-openagent](https://github.com/code-yeongyu/oh-my-openagent) 的公开设计，mass ulw 并行工作流沿用其工作流思路，按 DSH 的扩展点重写：不引入它的关键词注入、模型路由与自动提交，提交授权门仍由本人掌握；编辑可靠性与它们同期集成，改进行锚点编辑、工具参数修复与失败后的纠正提示。逐步操作见[已集成能力使用指南](docs/user/guide/integrated-capabilities.zh.md)。

## 如何使用已集成能力

下面只列每一步的第一个动作与结果；命令、配置与边界的完整说明见[已集成能力使用指南](docs/user/guide/integrated-capabilities.zh.md)。

1. **委派类别提示词**：让智能体委派任务时，在 `subagent` 调用里加可选 `category`（九个 id，如 `quick-task`、`deep-analysis`，不确定时用 `general-simple`）；它只追加提示词块，不改模型与权限，仅进程内 spawn 后端支持。
2. **模型回退链**：在**设置 → 模型 → 回退链**选**添加回退链**，填标识符与名称、加至少两个不同模型条目并设重试上限，保存后在输入框模型选择器或 `/model` 中选中；可用性故障耗尽每项预算才切换到下一档。
3. **编辑可靠性**：`read` 默认输出 `LINE#HASH|` 锚点，定点编辑调用 `hashline_edit` 并引用精确锚点；锚点过期会返回带 `>>>` 标记的新锚点供重新读取重试。要恢复普通行号，在 profile patch 的 `tool-fs` 行设 `hashlineEdit: false`。
4. **Kibitzer 跨会话记忆**：在**设置 → 集成能力**开启**跨会话记忆**，保存即生效，无需改 profile 或手写 JSONC；Web 会启用四条记忆插件并加入「记忆」面板。让模型用 `memory` 工具写笔记并提交，用 `/memory status|list|search` 查看，召回提醒在活跃会话中自动投递，空闲会话不会被唤醒。
5. **ultrawork 工作模式**：输入 `/ultrawork`（或 `/ultrawork <消息>`）进入，按指令在真实界面证明每个增量并整理成待批准的提交提案；用 `/ultrawork off` 或让智能体调用 `ultrawork_done` 退出。
6. **mass ulw 并行工作流**：在**设置 → 集成能力**开启**并行工作流**（或在插件页启用 Workflow orchestration bundle），保存即生效，无需改 profile 或手写 JSONC；让模型用 `workflow` 的 `define`／`start` 启动依赖有序的节点，写节点各自在独立 worktree，主 agent 亲自跑测试再 `verify`，提交仍需本人批准。
7. **团队模式**：在**设置 → 集成能力**开启**为新会话启用团队模式**，或在根会话模型与推理菜单选择**智能体团队协作**切换当前会话；同名具名定义可在设置的「命名团队定义」中直接添加，保存即生效，无需手写 JSONC，同名时优先级为项目文件 > 设置定义 > 用户文件。Lead 用 `team_create` 播种、`team_task_*` 管任务、`team_status` 查看状态，任务全部结束后用关闭握手退出。三处循环强制点是 `wallClockMs`、`maxTurnsPerMember` 与 `maxUnreadBytes`。

四个 MCP 服务各有随包技能（`dsh-rust-anything`、`dsh-fast-anything`、`dsh-rea`、`dsh-craft-anything`），在 `standard` 会话里已经挂好，说一句「把这个模块重写成 Rust」或「分析这个应用里的搜索是怎么实现的」就会命中。它们的 CLI 由 `pnpm run build` 现场编译到各自的 `bin/` 下，终端里可以直接用同一套命令。这些 CLI 会以你的用户身份执行目标项目的代码（`fast_enable` 还会改写调用点，`rea` 会采集运行时数据），所以只在副本上使用，并避免把生产凭据放进环境。

被移除或收紧的部分只有两类：30 条 pi-ai 内置路由不再出现在提供商目录、发现、登录与模型解析中（清单与逐厂商承接关系见[升级指南](docs/upgrade-guide/v0.2.2-rc.3/llm-pi-ai-removed-providers/guide.zh.md)），以及 IM 机器人里的 Slack、Telegram、Discord、WhatsApp、Matrix、企业微信自建应用与 AI Office 连接器（见[变更记录](logs/00028-移除四渠道.md)）。

### 命令行模式

```sh
pnpm dsh web                          # 启动 Web UI，等同于 dsh --profile web
pnpm dsh headless "跑一下测试"         # 一次性任务，打印结果后退出（需 DEEPSEEK_API_KEY）
pnpm dsh --profile acp                # 通过 ACP stdio 为自动化客户端提供服务
pnpm dsh --profile sdk                # 以 JSON-RPC SDK 服务方式启动
pnpm dsh web --patch ./extra.yml      # 在 profile 之上再叠一层配置覆盖
pnpm dsh web --dump-config            # 打印合成后的插件树后退出，用于排障
pnpm dsh plugin --profile <名称> add <包名>   # 给已有 profile 安装插件
```

`web`、`headless`、`acp`、`sdk`、`sdk-minimal`、`sdk-preset` 这些 profile 首次使用时会从随附模板初始化。桌面端用 `pnpm run dev:desktop`（先构建再启动）或 `pnpm run start:desktop`（复用已有产物）。各模式自己的参数用 `pnpm dsh <名称> --help` 查看；Python 集成见 [Python SDK 指南](docs/user/guide/python-sdk.zh.md)，其余命令见 [CLI 包说明](apps/cli/README.zh.md)。

<a id="find-plugins"></a>

## 查找插件

社区插件目录：[DSH Marketplace](https://dshmarketplace.dev/)。它汇总 DeepSeek Harness 的第三方插件，提供安装命令、安装验证与公开 API。要在 DSH 内浏览：打开**插件**，在**实验性插件**下启用**自定义插件索引**，再到**发现**标签页点击**添加索引源**，填入 `https://dshmarketplace.dev/market/index.json`。列表不代表安全审查，安装前请阅读源码，并优先在一次性 profile 中验证；索引用法与自建索引见[插件索引指南](docs/user/guide/plugin-market.zh.md)。

## 开发

请先阅读[开发指南](docs/development.zh.md)与[架构文档](docs/architecture.zh.md)。

`make help` 列出 Web 与 Desktop 对应的 Make target；完整表格见开发指南的「应用命令」一节。

面向 agent：请遵循 [AGENTS.md](AGENTS.md)。

## 与上游的差异

对比基线为上游 [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) 的 `dsh-v0.3.0-alpha.1` 发布线（2026-12-11 的 `master`）。截至 2026-12-12，`main` 相对该基线有 10,544 个文件（+2,328,326/−3,991 行）；差异就是[上面这张表](#features)里的功能，加上被移除的 30 条 pi-ai 路由与四个 IM 渠道，行数主要来自 vendored 的 [`native/rea`](native/rea/NATIVE.md)、[`native/craft-anything`](native/craft-anything/NATIVE.md)、[`native/rust-anything`](native/rust-anything/NATIVE.md)、[`native/fast-anything`](native/fast-anything/NATIVE.md)、175 MB 的场景快照，以及三个内置应用。

发布形态上也有差异：本仓库不发布到 npm，根 README 为中文单语（不含上游的 Community、Contributing、Citation 章节），并删除了根 `LICENSE`；根 `package.json` 仍声明 MIT，第三方依赖许可保留在 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。包级 README 仍按中英成对维护。

本次同步的合并说明、冲突处理与验证见 [`logs/00152`](logs/00152-同步上游0.3.0-alpha.1.md) 与[复核记录](logs/00153-复核上游0.3.0-alpha.1同步.md)，应用实拍对照见[证据](evidence/upstream-sync-0.3.0-alpha.1/evidence.md)；上一轮见 [`logs/00151`](logs/00151-同步上游0.2.3-alpha.4.md)，更早见 [`logs/00118`](logs/00118-同步上游0.2.3-alpha.2.md)。逐项实现与校验记录见 `logs/`，需要迁移的破坏性变更见[升级指南](docs/upgrade-guide/)。

## 许可证

第三方依赖及其许可证见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。其中 QQ 渠道依赖的 `@tencent-connect/qqbot-connector` 在 npm 上声明为 `UNLICENSED`，仅在本检出的个人研究范围内使用；对外分发前请先评估该依赖，决定记录见 [`logs/00120`](logs/00120-第三方依赖声明恢复与QQ渠道许可决策.md)。
