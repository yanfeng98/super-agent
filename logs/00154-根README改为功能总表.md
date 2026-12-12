# 00154 — 根 README 改为一张功能总表 + 文档链接

- **日期**：2026-12-12
- **背景**：用户两次要求整理根 README。第一轮按「去重 + 历史外移」重排后仍被判定为混乱，第二轮的要求更具体：**要有一张表格介绍所有集成进的功能，详情给出相应文档的链接**。问题出在结构本身——功能信息原本散落在「内置能力」表、5 个特性小节、3 张差异表与两个应用小节里，读者无法一次看完本仓库到底集成了什么。
- **范围**：只改根 [`README.md`](../README.md)；不改代码、不改包级文档。

## 1. 结构

README 现在是一条直线：运行 → 使用 → **集成的功能（一张表）** → 命令行模式 → 查找插件 → 开发 → 与上游的差异 → 许可证。

| 原结构 | 现结构 |
|---|---|
| 「内置能力」表（11 行）+ 5 个特性小节（rust-anything / fast-anything / rea / craft-anything / img2threejs）+ 「新增与行为调整」表（15 行）+ 「移除或收紧」表 + 「工程、测试与文档」表 + 「原生 IM 机器人」小节 + 「原生 Superagent」小节 | 一张 **20 行**的「集成的功能」表，四列：功能 / 类别 / 是什么 / 详细文档；表后两段分别说明 MCP 服务的通用边界与被移除的部分 |

同一功能原本最多出现在三处（入口表、特性小节、差异表），现在只有表格一行，其余全部靠链接。

体积：198 行 / 45 KB → 136 行 / 15 KB。

## 2. 表格设计

| 列 | 作用 |
|---|---|
| 功能 | 一行一个集成项，共 20 项 |
| 类别 | 挂载方式，且与「在哪生效」一一对应：**应用**/**客户端**/**模型** 随 `dsh-web-app` 挂载；**MCP 工具**同样随 web-app 挂载但工具目录只进 `standard` preset；**技能**中 `eng-*` 与 `/eng-to-superagent` 随 `dsh-base` 挂载，three.js 系随 `dsh-web-app`；**可选安装**需要 `dsh plugin add` |
| 是什么 | 一句话说清它做什么、入口在哪个界面 |
| 详细文档 | 每个 1–3 个链接，指向使用指南、包说明、NATIVE.md 或升级指南 |

「类别」的四种取值不是形容，是挂载事实：

- `web`、`headless`、`acp`、`sdk`、`sdk-preset` 的 profile 模板都以 `@deepseek-ai/dsh-base` 起头，`sdk-minimal` 不是（[`bundles.ts`](../packages/util/official-bundles/src/bundles.ts)），所以 base 里的技能在这些 profile 都有。
- `skill-threejs`、`ui-projects`、`ui-boot-animation` 与三个内置应用只挂在 `dsh-web-app` 的依赖与 `cordis.patch.yml` 里，其他 bundle 的 patch 里没有对应行。
- 四个 `mcp-*` 行只在 [`standard.patch.yml`](../packages/bundle/web-app/presets/standard.patch.yml) 里，`minimal`/`ptc` 不受影响。

## 3. 表格覆盖的 20 项与依据

| 功能 | 依据 |
|---|---|
| IM 机器人、Superagent、WorkBuddy 模型 | `dsh-web-app` 的三个 `apps/web/native/` 内置应用 |
| 迁移到 Rust、热点提速、逆向分析、已发布软件调查 | `standard.patch.yml` 的四条 `mcp-*` 行 |
| 工程工作流技能、工程流程交接 | `dsh-base` 的 `skill-engineering`、`skill-superagent` 行 |
| 图片转 Three.js、场景库 | `dsh-web-app` 的 `skill-threejs` 行，其三个目录条目 |
| 项目面板 | `dsh-web-app` 的 `ui-projects` 行（侧栏标签「项目」） |
| 启动片头 | `dsh-web-app` 的 `ui-boot-animation` 行 |
| 永久删除会话、消息编辑并重发、Composer 输入历史、Markdown 表格收窄、提供商登录入口 | 上游基线里不存在的五个客户端行为，各有包 README 或升级指南 |
| 模型目录 | `llm-pi-ai` 的 `WITHHELD_PROVIDERS` 与实测目录 |
| Game Studio | 默认不挂载，需 `dsh plugin add @deepseek-ai/dsh-skill-game-studio` |

## 4. 事实核对

| 事实 | 结论 | 依据 |
|---|---|---|
| 上游差异统计 | 原写 10,540 个文件（+2,328,120/−3,991），实测 10,544（+2,328,326/−3,991） | `git diff --numstat 741a7ae1a5 HEAD` |
| 本构建提供的 pi-ai 路由与模型 | 目录 43 条路由，本构建筛出 12 条、187 个模型 | 用 `catalogProviderIds()`、`catalogModels()` 实测（临时 spec 验证后删除） |
| 30 条被移除路由能否靠改配置恢复 | 不能，`resolveProfiles()` 直接抛错 | [`config.ts:511`](../packages/llm/llm-pi-ai/src/config.ts) |
| WorkBuddy 上游基线 | 原写 `v5.36.1`，实际副本为 `v5.38.2` | [`dsh-connect-workbuddy/NATIVE.md`](../apps/web/native/dsh-connect-workbuddy/NATIVE.md) |
| 场景快照体积 | 175 MB | `du -sh packages/skill/skill-threejs/assets/scenes/dsh-scene-laas` |
| Game Studio 规模 | 19 条工作流、3 个工具 | `docs/user/guide/game-studio.zh.md` |
| 工程技能 32 / 11 / 21 | 不变 | `packages/skill/skill-engineering/assets` 下 32 个 `SKILL.md`，21 个带 `disable-model-invocation` |

## 5. 校验

| 检查 | 结果 |
|---|---|
| `pnpm run verify-md-links` | 3,356 个文件，相对链接与锚点全部可解析（含中文锚点 `#场景库`） |
| `pnpm run verify-md-wrap` | 3,434 个文件，无硬换行段落 |
| `run-gates doc-quick` | 21/22；唯一失败见下 |

失败的是 `verify-repository-references`：它命中未纳入版本控制的 `.turbo/cache/*.json`。把 README 暂存起来重跑，报的仍是同样三个文件，与本次改动无关。根目录的 `.turbo/` 没有被 `.gitignore` 覆盖（`.gitignore` 里只有 `native/rea/.turbo/`）。

根 README 不在 `verify-doc-budgets` 与 `verify-translation-pairing` 的范围内（`scripts/translation-pairing.manifest.json` 的 `excluded` 首条即 `README.md`），因此没有预算与配对记录需要同步。

## 6. 取舍

- **只保留一张表，不再按主题拆三张**：「新增能力」「移除或收紧」「工程、测试与文档」三张表合并后，移除项与工程侧变更各留一段文字。理由：读者问的是「集成了什么」，不是「这些属于哪次同步」。
- **表格不写实现路径与测试名**：那属于包 README 与 `logs/`。第一轮曾把它们留在表里，正是「混乱」的主要来源。
- **`类别` 列承担「是否已挂载」的答案**：这是新读者最容易踩的坑（以为装了就有、或以为 MCP 工具在所有 preset 都有），值得单独一列。
- **未处理的遗留**：`apps/web/native/dsh-superagent/NATIVE.md` 的本地改动清单里有两个编号 47（`A Ticket's question…` 与 `DSH 0.3.0-alpha.1 API adaptation`），属于 vendored 文档内部问题，留待同步该副本时一并修。
