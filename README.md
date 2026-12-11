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

`pnpm run build` 会生成运行所需的产物，其中包含从 [`native/rust-anything`](native/rust-anything/NATIVE.md) 现场编译的 rust-anything CLI（首次几分钟，中间产物在 `native/rust-anything/target/`，不纳入版本控制；缺少 `cargo` 时整个构建会失败），从 [`native/fast-anything`](native/fast-anything/NATIVE.md) 现场编译的 fast-anything CLI（需要 Rust 1.88 或更新版本），以及从 [`native/rea`](native/rea/NATIVE.md) 安装并构建的 rea MCP server（首次约 3 分钟，`node_modules/` 与 `dist/` 不纳入版本控制，需要网络），还有从 [`native/craft-anything`](native/craft-anything/NATIVE.md) 现场编译的 craft-anything CLI（需要 Rust 1.97 或更新版本，首次约 4 分钟）；`pnpm dsh web` 不会重新构建：宿主端代码由 tsx 直接从 `src` 运行，浏览器端加载构建出的 bundle 与 `apps/web/dist`。首次运行前必须构建；之后宿主端改动重启进程即可生效，浏览器端改动需要重新构建。

该命令默认会在 `http://127.0.0.1:3080` 启动 Web UI，本机启动时还会用默认浏览器打开页面。通过 SSH 启动时只打印宿主机 URL，因为本地转发地址由 SSH 客户端或编辑器持有。传入 `--no-open` 可仅运行服务器而不打开浏览器。详见 [Web UI 指南](docs/user/guide/index.zh.md)。

### 日常开发

`pnpm run dev:web` 先构建一次再启动 Web UI：之后浏览器端源码改动会自动重建产物并刷新页面；宿主端包不在监听范围内，改动后重启进程即可（加 `--skip-build` 复用已有产物）。`pnpm run start:web` 直接启动上一次构建的产物，与 `pnpm dsh web` 等价。

需要后台常驻时用 `make web-bg`（tmux 会话 `dsh-web`，启动后打印带 token 的 URL），停止用 `make web-stop`。

## 使用

打开页面后先在**设置 → 模型**填入 DeepSeek API 密钥（或选择其他提供方、自定义 OpenAI 兼容端点），保存即生效、无需重启；再用**选择工作区**添加启动 `dsh` 的目录并选中，然后新建会话。未选中工作区时输入框不可用。

- **直接描述任务**：Agent 会读取和修改工作区文件、运行命令、委派子智能体并维护计划；按当前权限策略需要审批的操作会先询问。
- **在输入框输入 `/`** 打开技能菜单：工程工作流技能名都带 `eng-` 前缀（`eng-tdd`、`eng-pr`…），32 个全部可点名，其中 11 个还能由模型按任务自动加载，另外 21 个不进入会话技能目录、只能由你点名，菜单里标着「仅用户」。用上游原名放一份 `tdd` 到 `.dsh/skills`、[`.agents/skills`](.agents/skills) 或用户技能目录，它会与 `eng-tdd` 并存而不是互相覆盖。另有 `/eng-to-superagent`：把已确认的工程 spec 与工单整理成 Superagent 交接清单，同样只进 `/` 菜单、不进入模型技能目录。
- **技能菜单按来源分组**：标题是「类别 · 来源」，类别按 内置 → 插件 → 项目 → 用户 → 自定义 排列，例如 `内置`（office）、`内置 · erkamyaman/rust-anything`（rust-anything 技能）、`内置 · EL4CTEO/fast-anything`（fast-anything 技能）、`内置 · morluto/rea`（rea 技能）、`内置 · storytold/craft-anything`（craft-anything 技能）、`内置 · img2threejs/img2threejs`（img2threejs 技能）、`内置 · mattpocock/skills`（工程技能）、`插件 · dsh-superagent`、`项目 · .agents/skills`、`用户 · ~/.agents/skills`、`自定义`；rust-anything、fast-anything、rea、craft-anything、img2threejs 与 office、工程技能一样随 Web bundle 挂载，所有 profile 的 `/` 菜单里都可见（前四者的工具目录仍只在 `standard` preset，img2threejs 不增加模型工具）；输入查询后标题收起，改为按名称匹配排序。
- **空草稿时按 ↑** 召回当前文件夹最近 100 条输入，`↑`、`↓` 前后浏览。
- **插件**页查看已装与实验性插件、添加社区索引，见下一节。

### 内置能力

| 能力 | 入口与说明 |
|---|---|
| IM 机器人 | 设置页「IM 机器人」：微信、飞书、钉钉、企业微信、QQ、iMessage 与邮箱，`/goal`、`/plan` 是原生命令；见 [dsh-im NATIVE.md](apps/web/native/dsh-im/NATIVE.md) |
| Superagent | 侧栏「Superagent」→「执行」→「新建工单」，默认只用本地工单、不需要远端账号、没有 GitHub 集成；见[快速开始](apps/web/native/dsh-superagent/docs/006-deployment.md#quick-start) |
| WorkBuddy 模型 | 设置页「WorkBuddy」接入本机登录的 WorkBuddy 模型（国内版与国际版）：每次刷新自动读取每个模型的积分倍率，支持逐模型图片输入开关与默认推理强度、多账号切换与账号池自动换号，并提供每日签到与只读积分概览；见 [内置副本说明](apps/web/native/dsh-connect-workbuddy/NATIVE.md) |
| 工程工作流技能 | 32 个都在 `/` 菜单里可点名，其中 11 个还能由模型按任务自动加载；见[使用指南](docs/user/guide/engineering-skills.zh.md)与[技能包](packages/skill/skill-engineering/README.zh.md) |
| 工程流程交接 | `/eng-to-superagent` 把已确认的 spec 与工单整理成 Superagent 交接清单，包含 feature、spec 路径，以及每张工单的 key、标题、worktree_name、依赖与验收标准；只进 `/` 菜单、不进入模型技能目录。见[技能包](packages/skill/skill-superagent/README.zh.md)（随 `dsh-base` 挂载） |
| 启动片头 | 默认播放，点按钮或按 Esc 跳过；设置页可调序列参数、换用自己的片头视频，见[启动片头包](packages/client/ui-boot-animation/README.zh.md) |
| 逆向分析 | `standard` preset 自带 rea MCP server 与 `dsh-rea` 技能，用于分析已发布的二进制、应用与运行时行为；见[rea 集成报告](rea-integration.zh.md) |
| 热点提速 | `standard` preset 自带 fast-anything MCP server；`dsh-fast-anything` 技能随 Web bundle 挂载，所有 profile 的 `/` 菜单里都可点名。只把应用最热的纯函数移植到 Rust，并用录制调用验证；见[fast-anything 集成报告](fast-anything-integration.zh.md) |
| 已发布软件调查 | `standard` preset 自带 craft-anything MCP server；`dsh-craft-anything` 技能随 Web bundle 挂载，所有 profile 的 `/` 菜单里都可点名。按证据调查程序、应用包、固件与抓包，工具集按需加载；见[craft-anything 集成报告](craft-anything-integration.zh.md) |
| 图片转 Three.js | 随包技能 `dsh-img2threejs` 把参考图重建为通过质量门禁、可动画的程序化 Three.js 模型，携带基础管线、GLB 参考路线与角色域；见 [threejs 技能包](packages/skill/skill-threejs/README.zh.md) |

### 把代码迁移到 Rust

`standard` preset 的会话已经挂载 rust-anything 与随包技能 `dsh-rust-anything`，不需要安装：说一句「把这个模块重写成 Rust」或「给 `src/parser/` 出一份迁移计划」，也可以用 `/` 点名 `dsh-rust-anything` 先加载技能，Agent 随后调用 `mcp__rust-anything__*` 工具推进。一个单元的循环是 `analyze` → `bridge` → `record` → 写 `port.rs` → `build` → `diff` → `bench` → `gate`，`gate` 不通过就不算完成；整应用改写成纯 Rust 可执行文件走 `app_*`。

CLI 由 `pnpm run build` 从 [`native/rust-anything`](native/rust-anything/NATIVE.md) 编译到 `native/rust-anything/bin/rust-anything`，终端里可以直接用同一套命令（`analyze`、`gate`、`doctor` 等）。生成的 crate 写在**你指定的目标仓库**（要迁移的那个，不是本仓库）的 `rust/<unit>-rs/`，直接出现在它的工作树里；`record`、`bench`、`shadow` 和 `app record` 会真的运行目标项目的代码（`record --from-tests -- <测试命令>` 还会跑它自己的测试套件），这些代码以你的用户身份读写文件、访问网络，所以迁移在副本或临时 worktree 上做，并且不要把生产凭据留在环境里。不需要这项能力时，删掉 [`standard.patch.yml`](packages/bundle/web-app/presets/standard.patch.yml) 里的 `mcp-rust-anything` 行；嫌 22 个工具占请求 token，就把该行的 `toolLoading` 改成 `on-demand`，重启后生效。

单元级流程见[rust-anything 使用指南](docs/user/guide/rust-anything.zh.md)，整应用重写见[技能正文](packages/skill/skill-rust-anything/assets/dsh-rust-anything/whole-app.md)，源码基线与上游同步见 [NATIVE.md](native/rust-anything/NATIVE.md)。

### 让慢的那段代码提速

`standard` preset 的会话还挂载了 fast-anything MCP server 与随包技能 `dsh-fast-anything`：说一句「这个脚本要跑五秒，找出热点函数并让它变快」或「去重那一步占了大部分时间，把它搬到 Rust」，也可以用 `/` 点名 `dsh-fast-anything` 先加载技能，Agent 会用 `mcp__fast-anything__*` 推进 `fast_scan` → `fast_port` → 写 Rust → `fast_verify` → `fast_enable` → `fast_bench`/`fast_report`。它只搬最外层能搬的热点循环，应用的其余部分保持原样；每个移植都回放原代码的真实调用、派生边界用例与收缩输入，全部匹配且不比原来慢才会启用。

CLI 由 `pnpm run build` 从 [`native/fast-anything`](native/fast-anything/NATIVE.md) 编译到 `native/fast-anything/bin/fast-anything`。运行时会在**你指定的目标项目**里写 `.fast/` 目录（录制、单函数 crate、`TASK.md` 与报告），生成的 crate 编译进共享的 `.fast/target`；`scan` 与 `port` 会以你的用户身份执行目标项目的代码，`fast_enable` 还会改写它的调用点，所以请在副本上操作并审查 diff。撤销方式：`fast_disable`、`FAST_ANYTHING_DISABLE=1`，或 `fast-anything clean --all`。不需要这项能力时，删掉 [`standard.patch.yml`](packages/bundle/web-app/presets/standard.patch.yml) 里的 `mcp-fast-anything` 行。

完整流程见[fast-anything 使用指南](docs/user/guide/fast-anything.zh.md)，工具面与限制见 [fast-anything 包说明](packages/mcp/fast-anything/README.zh.md)，技能见 [skill-fast-anything](packages/skill/skill-fast-anything/README.zh.md)，源码基线与上游同步见 [NATIVE.md](native/fast-anything/NATIVE.md)。要把整个应用改写成 Rust，用上一节的 rust-anything。

### 逆向分析已发布的应用

`standard` preset 的会话同时挂载 rea MCP server 与随包技能 `dsh-rea`，不需要安装：说一句「分析这个应用里的搜索是怎么实现的」「比较这两个构建」或「从这个二进制里还原这个功能」，Agent 会先按目标物（原生二进制、ASAR/Electron 应用、.NET 程序集、APK、网站等）选入口，再用 `discover_tools` 按需加载 263 个工具里相关的那几个。默认的 `hot-cold` 目录只先 advertise 5 个工具，上下文不会因为完整工具面而膨胀；加载工具本身会改动系统提示，从那一刻起热 prefix 失效。

server 由 `pnpm run build` 从 [`native/rea`](native/rea/NATIVE.md) 的 vendored 源码安装并构建，运行在 Host 自己的 Node.js 上；深度原生分析仍需要另行安装的 Hopper、Ghidra、IDA 或 JADX，工具会报告 provider 是否可用。运行时观察、截图与环境录制会以你的用户身份执行被分析的目标，所以请在副本上操作，并且不要把生产凭据留在环境里。CLI 是同一份构建：在仓库根目录运行 `node native/rea/scripts/rea.mjs <command>`。不需要这项能力时，删掉 [`standard.patch.yml`](packages/bundle/web-app/presets/standard.patch.yml) 里的 `mcp-rea` 行。

工具面、目录配置与已知限制见 [rea 包说明](packages/mcp/rea/README.zh.md)，技能见 [skill-rea](packages/skill/skill-rea/README.zh.md)，源码基线与上游同步见 [NATIVE.md](native/rea/NATIVE.md)。

### 调查已发布软件

`standard` preset 的会话还挂载了 craft-anything MCP server 与随包技能 `dsh-craft-anything`：说一句「这个应用里的搜索是怎么实现的」「比较这两个构建」或「这个固件镜像里有什么」，也可以用 `/` 点名 `dsh-craft-anything` 先加载技能。Agent 先用 `core_target_open` 打开目标并写下简报与计划，再用 `list_toolsets`/`enable_toolset` 只启用需要的工具集，通过 `mcp__craft-anything__load_tools` 加载工具。初始只公布 28 个 Core 工具与 2 个工具集选择工具，323 个工具不会一次性挤满上下文；每条结论都带证据编号。

CLI 由 `pnpm run build` 从 [`native/craft-anything`](native/craft-anything/NATIVE.md) 编译到 `native/craft-anything/bin/craft-anything-cli`。默认洁净室模式不读取目标内部的文件或源码，深度模式需要你明确同意；执行目标代码或改动设备的工具需要逐次确认，所以请在副本上操作。不需要这项能力时，删掉 [`standard.patch.yml`](packages/bundle/web-app/presets/standard.patch.yml) 里的 `mcp-craft-anything` 行。

工具面与限制见 [craft-anything 包说明](packages/mcp/craft-anything/README.md)，技能见 [skill-craft-anything](packages/skill/skill-craft-anything/README.md)，源码基线与上游同步见 [NATIVE.md](native/craft-anything/NATIVE.md)。

### 把参考图重建为 Three.js 模型

随包技能 `dsh-img2threejs` 随 Web bundle 挂载，所有 profile 的 `/` 菜单里都可点名：说一句「把这张参考图做成可动画的 Three.js 角色」或「检查这套模型的几何门禁」，也可以用 `/` 点名 `dsh-img2threejs` 先加载技能。它把参考图重建为通过质量门禁、可动画的程序化 Three.js 模型，随包携带 `forge/` 基础管线、`generic`/`character`/`animated-character` profile、Stage R 绑定步骤与 G1-G12 门、GLB 参考路线和参考库，不需要 clone 上游仓库或执行安装步骤；运行状态与产物写入当前工作区。

GLB 参考要先用本地工具（Blender、TripoSR、Hunyuan3D 等）生成或手工制作，技能不随包图片转 GLB 提供方；GLB 路线所需的 `numpy`、`Pillow` 与 Node 侧 `playwright`/`esbuild` 由用户在工作区安装，缺少时显式失败而不是跳过阶段。工具面与限制见 [threejs 技能包](packages/skill/skill-threejs/README.zh.md)。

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

`web`、`headless`、`acp`、`sdk`、`sdk-minimal` 这些 profile 首次使用时会从随附模板初始化。桌面端用 `pnpm run dev:desktop`（先构建再启动）或 `pnpm run start:desktop`（复用已有产物）。各模式自己的参数用 `pnpm dsh <名称> --help` 查看；Python 集成见 [Python SDK 指南](docs/user/guide/python-sdk.zh.md)，其余命令见 [CLI 包说明](apps/cli/README.zh.md)。

## 查找插件

社区插件目录：[DSH Marketplace](https://dshmarketplace.dev/)。它汇总 DeepSeek Harness 的第三方插件，提供安装命令、安装验证与公开 API。要在 DSH 内浏览：打开**插件**，在**实验性插件**下启用**自定义插件索引**，再到**发现**标签页点击**添加索引源**，填入 `https://dshmarketplace.dev/market/index.json`。列表不代表安全审查，安装前请阅读源码，并优先在一次性 profile 中验证；索引用法见[插件索引指南](docs/user/guide/plugin-market.zh.md)。

## 开发

请先阅读[开发指南](docs/development.zh.md)与[架构文档](docs/architecture.zh.md)。

`make help` 列出 Web 与 Desktop 对应的 Make target；完整表格见开发指南的「应用命令」一节。

面向 agent：请遵循 [AGENTS.md](AGENTS.md)。

## 与上游的差异

对比基线为上游 [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) 的 `dsh-v0.3.0-alpha.1` 发布线（2026-12-11 的 `master`），本节统计截至 2026-12-11：`main` 相对该基线有 10,531 个文件（+2,327,691/−3,987 行），差异全部来自本仓库自有能力，行数主要来自 vendored 的原生实现 [`native/rea`](native/rea/NATIVE.md)、[`native/craft-anything`](native/craft-anything/NATIVE.md)、[`native/rust-anything`](native/rust-anything/NATIVE.md)、[`native/fast-anything`](native/fast-anything/NATIVE.md)，以及内置应用 [`apps/web/native/dsh-im`](apps/web/native/dsh-im/NATIVE.md)、[`apps/web/native/dsh-connect-workbuddy`](apps/web/native/dsh-connect-workbuddy/NATIVE.md) 与 [`apps/web/native/dsh-superagent`](apps/web/native/dsh-superagent/NATIVE.md)。本次同步的合并说明、冲突处理与验证见 [`logs/00152`](logs/00152-同步上游0.3.0-alpha.1.md)，应用实拍对照见[证据](evidence/upstream-sync-0.3.0-alpha.1/evidence.md)；上一次同步见 [`logs/00151`](logs/00151-同步上游0.2.3-alpha.4.md)，更早见 [`logs/00118`](logs/00118-同步上游0.2.3-alpha.2.md)；逐项实现与校验记录见 `logs/`；需要迁移的破坏性变更另有升级指南。

上述统计已包含原生 IM 机器人（含 `/goal`、`/plan`）与 Slack/Telegram/Discord/WhatsApp 四渠道的移除，见 [`logs/00027`](logs/00027-原生集成dsh-im.md)、[`logs/00028`](logs/00028-移除四渠道.md)、[`logs/00033`](logs/00033-移除Matrix与Office.md) 与 [`logs/00037`](logs/00037-移除企业微信应用渠道.md)。

### 新增与行为调整

| 特性 | 行为 | 源码与文档 |
|---|---|---|
| 启动片头 | Web 与 Desktop 启动时默认播放：先演六幕档案序列（授权对白、鲸标、身份卡、进度条与音效），再播放片头视频；默认可用按钮或 Esc 跳过。设置页可调 36 项序列参数与 6 项播放参数（含阶段顺序、播放时机、适配方式、随机与选中片头，可只播其一）；每个会话可要求重播或固定片头。内置 4 个片头（约 8.7 MiB）与 6 条配音，也支持 `$DSH_HOME/boot-animation/videos/` 中的自有视频。 | 新包 [`ui-boot-animation`](packages/client/ui-boot-animation/README.zh.md)：Host 端 `/dsh-boot-animation` 路由流式提供媒体（Range、ETag、owner-only），浏览器端负责播放与设置页；挂载于 `dsh-web-app`。Windows 标题栏按钮在片头期间隐藏。 |
| 永久删除会话 | 侧栏行悬浮垃圾桶按钮与会话菜单的「Delete session…」打开确认框；确认后删除该 Session 的全部已提交版本（generation），以及 Workspace 账户、归档与置顶引用，并向其他客户端广播；操作不可撤销。运行中的工作、子智能体会话、仍被本控制器之外的 Agent 或存储句柄占用的会话会被拒绝并说明原因。 | [`session/delete`](packages/api/session-controller/src/delete.ts)、[`SessionPersistence.remove`](packages/session/session-persistence/src/index.ts)、`WorkspaceRegistry.forgetSession`、[删除对话框](packages/client/ui-workspace/src/client/session-actions/DeleteSession.tsx)；[升级指南](docs/upgrade-guide/v0.2.2-rc.3/session-deletion/guide.zh.md)。 |
| Composer 文件夹输入历史 | 空草稿时 ↑ 召回当前文件夹最近一条，↑/↓ 前后浏览，↓ 越过最新一条清空；每个文件夹保留最近 100 条。只把成功提交时的文本写入历史，附件、引用 chip 等结构化内容不进入历史；相邻重复去重；多行条目只有在首行/末行才离开光标，斜杠菜单、IME、带修饰键的方向键与附件不触发。 | [`history.ts`](packages/client/ui-conversation/src/client/input/history.ts) 使用 `dsh.conversation.input-history.v1.<cwd>` 存于浏览器 localStorage，配合 `facade.ts`、`keymap.ts`、`hub.ts`；[包契约](packages/client/ui-conversation/README.zh.md)、[用户指南](docs/user/guide/index.zh.md)。 |
| 消息编辑并重发 | 用户消息的 Copy 旁新增 Edit（纯文本可编辑）；弹窗预填原文，确认后从该消息所在 Turn 之前 fork 出新会话并发送编辑文本。源会话的消息不被替换，后续消息留在源会话。首条消息改为在源 Workspace 新建 Session；目标 Turn 运行中先取消；发送失败时打开新会话并恢复编辑文本；附件、非文本或未加载 Turn 起点显示禁用按钮并说明原因，子智能体会话或缺少所需权限时不提供编辑入口。 | [`edit-resend.ts`](packages/client/ui-chat/src/client/chat/edit-resend.ts)、[`EditMessageDialog.tsx`](packages/client/ui-chat/src/client/chat/EditMessageDialog.tsx) 与 Chat slots/locale；[包契约](packages/client/ui-chat/README.zh.md)。 |
| Markdown 表格收进正文列 | 表格不再突破到 transcript 两侧：4 列及以上表格先按自然宽度排版，超过正文列就换行收敛；只有各列 100px 可读下限之和超过容器时，才在表格内部横向滚动。所有 `MarkdownText` 宿主（对话、工具卡、插件文档等）行为一致。 | [`MarkdownText.module.css`](packages/client/ui-primitives/src/client/markdown/MarkdownText.module.css) 使用 `width: fit-content; max-width: 100%`；删除聊天侧宽表突破规则；[Agent Note](.agents/notes/implemented/bug-fix/2026-11-15-markdown-tables-fit-the-column.md)。 |
| 后台 Web 服务 | `make web-bg` 在 tmux 会话 `dsh-web` 中启动 Web UI，日志写入 `/tmp/dsh-web.log`（权限 600，含 token），最多等待 45 秒以打印带 token 的 URL，未出现时提示查看日志；`make web-stop` 结束会话，会话不存在时幂等退出。 | [`Makefile`](Makefile) 的 `web-bg`/`web-stop`；[开发指南](docs/development.zh.md)。 |
| 提供商登录入口 | 模型设置页对「没有密钥可填」且 Host 提供登录流程的路由（当前为 `openai-codex`）显示登录按钮而不是密钥框：弹窗逐条显示流程通知（要打开的页面、设备码），回答问题（如浏览器登录 / 设备码二选一），凭据写入本地凭据存储后该路由立即可用。每个凭据 key 同时只运行一次登录；关闭弹窗即撤回，刷新页面会接回仍在运行的那次，Host 已不持有的尝试报告为「已结束」并可重试；登录刚确认时取消不会把成功显示成取消。 | [`AuthorizationController`](packages/api/settings-controller/src/authorization.ts)（`authorization` Remote namespace）、[`sign-in.ts`](packages/client/ui-settings-models/src/client/sign-in.ts)、[`ProviderSignIn.tsx`](packages/client/ui-settings-models/src/client/ProviderSignIn.tsx)；[用户指南](docs/user/guide/providers.zh.md)、[包契约](packages/client/ui-settings-models/README.zh.md)、[日志](logs/00035-接通提供商登录入口.md) |
| 内置工程工作流技能 | 每个以 base 为基础的 profile 自带 32 个工程工作流技能：全部可在输入框的 `/` 菜单里点名，其中 11 个还会进入会话技能目录、由模型按任务加载，另外 21 个不进入会话技能目录、只能由用户点名，菜单里标着「仅用户」；技能名统一带 `eng-` 前缀，项目或用户目录里用上游原名的同名技能与它并存，只有同名 `eng-…` 才会覆盖；需要关闭时在 profile patch 里禁用 `skill-engineering` 行。技能文本取自上游 `mattpocock/skills` 的 `main`（MIT），并套用本仓库的 `skill` 工具名与「开新会话」措辞。 | 新包 [`skill-engineering`](packages/skill/skill-engineering/README.zh.md)（随 `dsh-base` 挂载）：[用户指南](docs/user/guide/engineering-skills.zh.md)、[子系统页](docs/subsystems/skills.zh.md)、[日志 00088](logs/00088-内置工程工作流技能.md)。 |
| rust-anything 迁移能力 | 默认 `standard` preset 的 agent 直接获得 22 个 `mcp__rust-anything__*` 工具与 3 个共享资源工具，用于按单元把 TypeScript/JavaScript、Python、C、Go、Ruby、Java、Kotlin、PHP、C# 代码迁移到 Rust：`analyze` → `bridge` → `record` → 写 `port.rs` → `build`/`diff`/`bench`/`gate`（单个热点函数走 `go`，整应用走 `app_*`）。随包的 `dsh-rust-anything` 技能随 Web bundle 挂载，所有 profile 的 `/` 菜单里都可点名；CLI 源码 vendored 在 [`native/rust-anything`](native/rust-anything/NATIVE.md)，`pnpm run build` 现场编译，不需要全局安装、也不需要下载预编译二进制；工具目录只在 `standard` 挂载，`minimal`/`ptc` 不受影响。 | 新包 [`rust-anything`](packages/mcp/rust-anything/README.zh.md) 与随包技能 [`skill-rust-anything`](packages/skill/skill-rust-anything/README.zh.md)，工具挂于 [`standard.patch.yml`](packages/bundle/web-app/presets/standard.patch.yml)、技能挂于 [`cordis.patch.yml`](packages/bundle/web-app/cordis.patch.yml)；[使用指南](docs/user/guide/rust-anything.zh.md)；[日志 00099](logs/00099-源码vendored集成rust-anything.md)、[集成报告](rust-anything-integration.zh.md)。 |
| rea 逆向分析能力 | 默认 `standard` preset 的 agent 获得 rea MCP server，用于分析已发布的二进制、托管程序集、Electron/JavaScript 应用、APK、固件、网站与运行时行为：先按目标物选入口，用 `discover_tools` 按需加载 263 个工具中相关的一组，再把证据、推断与未知分开汇报。默认 `hot-cold` 目录只 advertise 5 个工具（约 2.8k tokens），完整 263 个工具按需加载；`minimal`/`ptc` 不受影响。随包的 `dsh-rea` 技能随 Web bundle 挂载，所有 profile 的 `/` 菜单里都可点名。server 源码 vendored 在 [`native/rea`](native/rea/NATIVE.md)，`pnpm run build` 执行 `npm ci` 与上游构建，不需要全局安装、`npx` 或 `rea setup`；深度原生分析仍依赖另行安装的 Hopper/Ghidra/IDA/JADX，工具只报告可用性。 | 新包 [`rea`](packages/mcp/rea/README.zh.md) 与随包技能 [`skill-rea`](packages/skill/skill-rea/README.zh.md)，工具挂于 [`standard.patch.yml`](packages/bundle/web-app/presets/standard.patch.yml)、技能挂于 [`cordis.patch.yml`](packages/bundle/web-app/cordis.patch.yml)；[集成报告](rea-integration.zh.md)；[日志 00127](logs/00127-内建rea.md)。 |
| fast-anything 热点提速能力 | 默认 `standard` preset 的 agent 获得 8 个 `mcp__fast-anything__*` 工具与 3 个共享资源工具：扫描热点、把最热的纯函数移植到 Rust，回放原代码的真实调用与派生用例，全部匹配且不比原来慢才启用；`dsh-fast-anything` 技能随 Web bundle 挂载，所有 profile 的 `/` 菜单里都可点名；CLI 源码 vendored 在 [`native/fast-anything`](native/fast-anything/NATIVE.md)，`pnpm run build` 现场编译，工具目录只在 `standard` 挂载。 | 新包 [`fast-anything`](packages/mcp/fast-anything/README.zh.md) 与随包技能 [`skill-fast-anything`](packages/skill/skill-fast-anything/README.zh.md)，工具挂于 [`standard.patch.yml`](packages/bundle/web-app/presets/standard.patch.yml)、技能挂于 [`cordis.patch.yml`](packages/bundle/web-app/cordis.patch.yml)；[使用指南](docs/user/guide/fast-anything.zh.md)、[集成报告](fast-anything-integration.zh.md)、[日志 00128](logs/00128-内建fast-anything.md)。 |
| craft-anything 软件调查能力 | 默认 `standard` preset 的 agent 获得 craft-anything MCP server：初始公布 30 个工具（28 个 Core 工具与 `list_toolsets`、`enable_toolset`），其余工具按工具集经 `mcp__craft-anything__load_tools` 加载，总计 323 个；按证据调查程序、应用包、固件与抓包，每条结论带证据编号；`dsh-craft-anything` 技能随 Web bundle 挂载，所有 profile 的 `/` 菜单里都可点名；CLI 源码 vendored 在 [`native/craft-anything`](native/craft-anything/NATIVE.md)，`pnpm run build` 现场编译。 | 新包 [`craft-anything`](packages/mcp/craft-anything/README.md) 与随包技能 [`skill-craft-anything`](packages/skill/skill-craft-anything/README.md)，工具挂于 [`standard.patch.yml`](packages/bundle/web-app/presets/standard.patch.yml)、技能挂于 [`cordis.patch.yml`](packages/bundle/web-app/cordis.patch.yml)；[集成报告](craft-anything-integration.zh.md)、[日志 00135](logs/00135-内建craft-anything.md)。 |
| img2threejs 图像重建技能 | 随包技能 `dsh-img2threejs` 把参考图重建为通过质量门禁、可动画的程序化 Three.js 模型：携带 `forge/` 基础管线、`generic`/`character`/`animated-character` profile、Stage R 绑定步骤与 G1-G12 门、GLB 参考路线和参考库，不需要 clone 上游仓库或执行安装步骤；技能随 Web bundle 挂载，所有 profile 的 `/` 菜单里都可点名，不增加模型工具；运行状态与产物写入当前工作区，GLB 路线依赖由用户在工作区安装。 | 随包技能 [`skill-threejs`](packages/skill/skill-threejs/README.zh.md) 的 `dsh-img2threejs` 条目（随 `dsh-web-app` 挂载）；用法见上文「把参考图重建为 Three.js 模型」。 |
| WorkBuddy 连接器 | 设置页「WorkBuddy」接入本机登录的 WorkBuddy 模型（国内版与国际版）：每次刷新自动读取每个模型的积分倍率，支持逐模型图片输入开关与默认推理强度、多账号切换与账号池自动换号，并提供每日签到与只读积分概览；插件随 `dsh-web-app` 挂载，不需要 `dsh plugin add`。 | 内置副本 [`dsh-connect-workbuddy`](apps/web/native/dsh-connect-workbuddy/NATIVE.md)（上游 `v5.36.1`）；包说明见 [`README.md`](apps/web/native/dsh-connect-workbuddy/README.md)。 |
| pi-ai 目录升级到 1.6.0 | 模型目录随 `@earendil-works/pi-ai` 1.3.0 → 1.6.0：`openai-codex` 新增 GPT-6.1 Terra 与 GPT-6.2 Astra/Sol，移除被 Codex 后端对 ChatGPT 账号拒绝的 `gpt-5.5` 与 `gpt-5.3-codex-spark`；`openai`、`github-copilot`、`google`、`opencode-go` 等路由的 id 随之增删；服务端 `anthropic` 路由默认改用 message threads；新增 `qwen-token-plan-individual-cn` 路由与若干网关 compat 开关 | [`packages/llm/llm-pi-ai`](packages/llm/llm-pi-ai/README.md)、[`升级指南`](docs/upgrade-guide/v0.2.2-rc.5/pi-ai-catalog-model-removals/guide.zh.md)、[`logs/00110`](logs/00110-pi-ai升级到1.6.0.md) |

### 移除或收紧的能力

| 项目 | 变化 | 影响与替代 |
|---|---|---|
| 30 个 pi-ai 内置路由 | `amazon-bedrock`、`ant-ling`、`azure`、`baseten`、`cerebras`、`cloudflare-ai-gateway`、`cloudflare-workers-ai`、`fireworks`、`google-vertex`、`groq`、`huggingface`、`meta`、`minimax`、`mistral`、`moonshotai`、`moonshotai-cn`、`nvidia`、`opencode`、`openrouter`、`qwen-token-plan`、`qwen-token-plan-cn`、`qwen-token-plan-individual`、`radius`、`together`、`vercel-ai-gateway`、`xai`、`xiaomi`、`xiaomi-token-plan-sgp`、`xiaomi-token-plan-ams`、`zai` 不再出现在提供商目录、发现、登录与模型解析中。 | pi-ai 目录仍提供 11 个路由、175 个模型；pi-ai 包本身仍带这些路由的元数据，本构建只是屏蔽。存量 profile 点名被移除路由会使 `llm-pi-ai` 加载失败，删除该条目后其余路由恢复；需要继续使用原服务时可按[升级指南](docs/upgrade-guide/v0.2.2-rc.3/llm-pi-ai-removed-providers/guide.zh.md)改用其他路由，或把兼容端点添加为自定义模型 API。按模型 id（去掉厂商前缀并忽略标点）或显示名核对：`azure` 的 45 个条目全部由 `openai` 承接，`minimax` 的三个由 `minimax-cn` 承接，`google-vertex` 的 14 个在 `google` 上以相同 id 提供（一个输出上限、一个缓存价与三个条目的阶梯价不同，且其协议不能作为自定义协议接入），`zai` 的 7 个中 3 个由 `zai-coding-cn` 承接、`glm-5.2` 另见 `opencode-go`；`radius` 的 29 个中 26 个仍在内置路由上（其余三个是意图别名），`opencode` 84 个中剩 58 个、`cloudflare-ai-gateway` 57 个中剩 44 个、`amazon-bedrock` 193 个中剩 26 个、`huggingface` 78 个中剩 15 个、`vercel-ai-gateway` 301 个中剩 87 个、`baseten` 22 个中剩 7 个、`together` 17 个中剩 7 个、`fireworks` 22 个中剩 6 个、`mistral` 40 个中剩 3 个、`nvidia` 20 个中剩 3 个、`qwen-token-plan`（含 `-cn`）20 个中剩 8 个（个人版 9 个中剩 5 个）；`ant-ling` 的 3 个、`cerebras` 的 2 个与 `groq` 的 7 个没有其他内置路由。`meta` 的 6 个 Muse 模型中，两个 `-contributor` 条目在 `opencode-go` 上以相同 id、能力与目录价格提供，其余 4 个没有其他内置路由，需要时把 `api.meta.ai/v1` 接成 `openai-responses` 自定义模型 API。`xai` 的 4 个 Grok 模型中，`grok-4.5`、`grok-4.6` 与 `grok-4.7` 也在 `github-copilot` 上以相同 id 提供（该路由的输出上限为 128,000，`xai` 记录为 500,000；`grok-4.5` 的缓存读取价在该路由更高），`grok-4.7` 另在 `opencode-go` 上以相同 id、能力与目录价格提供，只有 `grok-4.3` 没有其他内置路由；需要 xAI 直连时把 `https://api.x.ai/v1` 接成 `openai-responses` 自定义模型 API。`openrouter` 是移除面最宽的一条：396 个 id（除裸 `auto` 外都带厂商前缀）中 95 个与已提供路由的模型 id 相同、2 个按显示名对应，其余 299 个没有其他内置路由（18 个 `~…-latest` 浮动别名、14 个 `:free` 变体、5 个 `openrouter/*` 路由 id 与 260 个厂商条目，其中 77 个是 `:batch` 变体），381 个条目的端点 `openrouter.ai/api/v1` 与 15 个条目的 `openrouter.ai/api`（Anthropic Messages）可分别作自定义模型 API 接入；`together` 的 `api.together.ai/v1`、`groq` 的 `api.groq.com/openai/v1`、`mistral` 的 `api.mistral.ai/v1`、`baseten` 的 `inference.baseten.co/v1` 与 `nvidia` 的 `integrate.api.nvidia.com/v1` 同样如此，`fireworks` 的 `api.fireworks.ai/inference` 可作 Anthropic Messages 自定义模型 API。`deepseek-official` 与 `deepseek-account` 原生路由不受影响。 |
| 宽表突破布局 | 4 列及以上 Markdown 表格不再横向撑满 transcript；`md-table-wide` 只保留滚动条揭示与键盘聚焦语义，不再决定宽度。 | 表格与段落、标题使用同一条宽度轴；长表换行，极多列或窄视口才在表格内部滚动。相关 e2e 与金标已改为断言该几何。 |

### 工程、测试与文档

| 项目 | 内容 |
|---|---|
| 新包与集成 | 新增 `@deepseek-ai/dsh-client-ui-boot-animation`（78 个文件，Host + Client 双面，自带 locales 与 assets）；四个内置 MCP 服务 `rust-anything`、`fast-anything`、`rea`、`craft-anything`；三个内置应用 `dsh-im`、`dsh-superagent`、`dsh-connect-workbuddy`；以及随包技能 `skill-engineering`、`skill-superagent`、`skill-threejs` 与四个 MCP 服务各自的 `skill-*` 包。它们按归属加入 `dsh-web-app` 或 `dsh-base` bundle 的依赖与启动项，并纳入 workspace 资产约束（`assets/`）。 |
| 持久化契约 | `SessionPersistence` 新增必需抽象方法 `remove` 与 `SessionPersistenceBusyError`；JSONL 后端删除整个 session 目录并持有 write lease；共享契约新增删除用例。自定义后端需实现该方法。 |
| 测试 | 新增 `session-delete.e2e.ts` 与 `composer-input-history.e2e.ts`；更新 `message-actions`、`markdown-wide-table`、`models-settings`、`sidebar-alignment` 等 e2e，以及大量 Client 单测与 Web 金标（用户消息新增 Edit、设置页移除 30 个 option 等）。 |
| 文档与记录 | 新增 2 组中英双语升级指南、3 篇 Agent Note 与多项 `logs/` 变更记录；更新 session、persistence、workspace、web-client 子系统页，config/persistence 生成目录，providers 与 Web UI 用户指南，以及开发指南。 |
| 仓库发布面 | 根 README 改为中文单语：原英文 `README.md` 被中文版替换，删除 `README.zh.md` 与 `README.i18n.yaml`，不再保留上游的 Community、Contributing、Citation 与 npm 运行章节，并改写为本仓库的 clone/build/run 流程。删除根 `LICENSE`、`CONTRIBUTING.md`、`CONTRIBUTING.zh.md` 及配对记录；根 `package.json` 仍声明 MIT，第三方依赖许可保留在 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。包级 README 仍按中英成对维护，根 README 在 `scripts/translation-pairing.manifest.json` 中排除。 |
| 权限与兼容性 | LiveShare 将 `session/delete` 归类为 `owner-only`，viewer 角色不可调用。改动未触及 agent loop、模型可见工具或 Session 日志格式；启动片头不注册工具、prompt 段或 Session 事件，输入历史只存在浏览器。 |

### 原生 IM 机器人

- 社区插件 `dsh-im` 已以源码形式内置到 `apps/web/native/dsh-im/`（基线 5.10.0），并作为 `dsh-web-app` bundle 的默认依赖挂载；`dsh web` 与 Desktop 首次启动即出现「IM bots」设置页，不需要再安装外部插件。内置渠道为微信、飞书、钉钉、企业微信、QQ、iMessage 和邮箱；Slack、Telegram、Discord、WhatsApp、Matrix、企业微信自建应用以及 AI Office 连接器不包含在这个原生构建中。
- 内置副本适配 DSH `0.2.2-rc.5` 的客户端模块名与服务访问方式，修正了 Cordis 4.1 下 `ctx.root` 的无注入访问问题，并关闭了针对上游 npm 包的自更新，避免把内置实现替换成外部版本；构建与测试在 rc.4、rc.5 同步后无需修改即通过，仅把 `package.json` 的 DSH 兼容版本与发布清单跟进到 rc.5。`0.2.3-alpha.3` 同步未改动该包；兼容声明是声明性的，不参与运行时校验。
- `/goal` 与 `/plan` 已提升为所有内置渠道的原生命令：命令直接委派给当前会话绑定的 DSH Host 命令网关，复用 DSH 的持久化目标与自动续跑，不经过模型提示词。
- 上游同步、构建与本地修改记录见 [`apps/web/native/dsh-im/NATIVE.md`](apps/web/native/dsh-im/NATIVE.md)；变更记录见 [`logs/00027`](logs/00027-原生集成dsh-im.md)、[`logs/00028`](logs/00028-移除四渠道.md)、[`logs/00033`](logs/00033-移除Matrix与Office.md) 与 [`logs/00037`](logs/00037-移除企业微信应用渠道.md)。

### 原生 Superagent

- 研究原型 `nano-dsh-superagent-prototype` 已以源码形式内置到 `apps/web/native/dsh-superagent/`（基线提交 `8c32a9d`），并作为 `dsh-web-app` bundle 的默认依赖挂载；`pnpm install && pnpm run build` 后 `dsh web` 与 Desktop 侧栏自动出现「Superagent」，不需要再 clone 原型仓库、单独 profile 或 `dsh plugin add`。重新构建后重启正在运行的 `dsh web`，插件在启动时加载。
- 使用步骤（面板配置、发起请求、跟进/暂停/重试、主动模式与飞书启用）见 [内置副本快速开始](apps/web/native/dsh-superagent/docs/006-deployment.md#quick-start) 与 [NATIVE.md](apps/web/native/dsh-superagent/NATIVE.md)。
- 触发方式：在主会话直接描述要做的事，或以 `设计：` / `设计:` 开头的消息发起设计；设计完成后由请求人本人发整句 `合并`，再发整句 `按清单做`（导入清单、按 frontier 开始，同时即授权接单）；同名设计技能被个人副本占用时，只有整句 `允许使用副本：<技能名>` 才放行。撤销授权、停止设计、合并与推送、`/eng-retro` 复盘和已知限制见[如何触发工作](apps/web/native/dsh-superagent/docs/006-deployment.md#how-to-trigger-work)。
- 默认启用本地工单；飞书 Source 默认挂载，在 dsh-im 飞书机器人的「交给 Superagent」打开后接管该机器人的消息（文本、富文本与图片），并按游标补收重启期间漏掉的消息，关闭即回到普通对话。不需要任何远端账号。本版本没有 GitHub Source：不连接仓库、不创建 PR、不做 PR CI，评审和合并都在本地完成。在「执行 → 新建工单」里写请求即可开工，也可以直接在主会话里说明要做的事（面板右上角「打开主 Session」；由主会话记录成工单，接单后报出工单号），每个工单归档为 Markdown 文件（默认 `<stateDir>/tickets/<请求 id>.md`），请求、回复与结果都写在里面，工单页显示请求全文与归档文件路径，「回复与结果」列出同一批消息，并提供「回复工单」表单用于回答代理提问或补充说明；工单的提问也可以在主会话里直接回答。状态目录默认 `<DSH_HOME>/state/superagent`。
- 工单还支持：结束时的 git 审查（分支/提交/变更文件/未提交改动）与按需 diff、合并（快进/压缩/合并提交，有未解决评审备注、评审要求修改、检查未通过时拒绝，可配置必须批准）、落后时变基、丢弃或清理已合并的 worktree、编辑标题、标签与请求正文、重新打开、结束后的稳定编号 `T-000N`、新建时「先审阅再执行」的批准门、最多 5 个附件（8 MB）、标签筛选、项目级执行根/prepare 命令、结束时检查命令（配置后合并要求通过）、关联工单、按文件/行评审备注（可回复讨论、可标记已解决、可一次发给执行器）、评审结论（批准/要求修改，可配置合并前必须批准）、操作历史与列表批量停止/清理/改标签，来源级通知 Webhook，以及面板通知收件箱（未读数、跳转、全部已读）。交接清单导入建单与依赖门、PR 正文写入分支与报告、合并后自动清理 worktree 与本地分支（有未提交改动时保留）也已接入。搜索支持 `is:`、`tag:`/`label:`、`author:`、`created:` 与 `updated:`。命令行可用 `scripts/dsh-superagent ticket` 投递请求、`backup` 在线备份数据库与归档；细节见 [006 deployment](apps/web/native/dsh-superagent/docs/006-deployment.md)。
- 内置副本适配 DSH `0.2.3-alpha.3` 的 React 19、原生工具注册表与 `ui-slots` / `client` 入口；工单 Session 仍以 `danger-full-access` 创建，`git commit` 不受影响。此前为 `0.2.2-rc.5` 做的适配（Session 转录优先读 live Agent、`writable` 只读判断、`stateDir` 默认值与 Windows 路径、飞书事件 health 竞态）保持不变。
- 管理 API 跟随 Web 绑定地址（默认 `127.0.0.1`，含 `127.0.0.2`、`::1`、容器/LAN 地址），仍受 DSH Web 认证、`x-orchestrator-request` 与同源检查保护。
- 上游同步与本地修改记录见 [`apps/web/native/dsh-superagent/NATIVE.md`](apps/web/native/dsh-superagent/NATIVE.md)；变更记录见 [`logs/00038`](logs/00038-原生集成dsh-superagent.md)、[`logs/00041`](logs/00041-本地工单系统.md)、[`logs/00042`](logs/00042-工单审查通知与重开.md)、[`logs/00044`](logs/00044-工单对账重命名与标签筛选.md)、[`logs/00045`](logs/00045-本地工单附件.md)、[`logs/00046`](logs/00046-工单批准门.md)、[`logs/00047`](logs/00047-工单Webhook通知.md)、[`logs/00048`](logs/00048-项目执行配置.md)、[`logs/00049`](logs/00049-修复审计发现.md)、[`logs/00051`](logs/00051-工单全文变基与清理.md)、[`logs/00052`](logs/00052-工单检查命令.md)、[`logs/00053`](logs/00053-搜索批量关联与历史.md)、[`logs/00054`](logs/00054-工单评审备注.md) 与 [`logs/00055`](logs/00055-修复复核问题.md) 与 [`logs/00056`](logs/00056-文档与日志同步.md) 与 [`logs/00059`](logs/00059-合并检查门标签与评审备注.md) 与 [`logs/00060`](logs/00060-请求编辑备注回复合并策略与通知.md) 、[`logs/00061`](logs/00061-复核续做检查与squash清理.md)、[`logs/00062`](logs/00062-主会话建单与回答.md) 、[`logs/00063`](logs/00063-同步上游0.2.2-rc.5.md) 与 [`logs/00064`](logs/00064-清理hygiene遗留.md)。

## 许可证

第三方依赖及其许可证见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。其中 QQ 渠道依赖的 `@tencent-connect/qqbot-connector` 在 npm 上声明为 `UNLICENSED`，仅在本检出的个人研究范围内使用；对外分发前请先评估该依赖，决定记录见 [`logs/00120`](logs/00120-第三方依赖声明恢复与QQ渠道许可决策.md)。
