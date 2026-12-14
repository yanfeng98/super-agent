# 用 Game Studio 规划并制作游戏

[English](game-studio.md) | 中文

Game Studio 是一个可选 bundle，把 DSH 变成一间游戏工作室：19 条工作流覆盖概念、可玩原型、系统设计、故事、制作跟踪、评审、QA、发布与线上运营，另有十个随包 Three.js 手工艺技能、3 个工具和可供会话委派的角色。它默认关闭，未启用的 profile 行为与之前完全一致。

## 随包内容

| 形态 | 内容 |
|---|---|
| 工作流 | `game-studio`（路由）、`-start`、`-design`、`-story`、`-content`、`-engine`、`-production`、`-polish`、`-review`、`-verify`、`-release`、`-maintain`、`-combat`、`-cut`、`-team`、`-handoff`、`-grow`、`-settings`、`-prototype` |
| 工具 | `game_studio_artifacts`（16 个只读视图）、`game_studio_checkpoint`、`game_studio_delegate` |
| 角色 | 49 个来自固定上游工作室的 preset，每个都带上其来源声明的工具授权 |
| 参考 | 固定的上游整树：78 条工作流说明、61 份题材芯片集、Godot/Unity/Unreal/Web 的引擎笔记 |
| Web 手工艺 | 十个随包 Three.js 手工艺技能，其中 `threejs-game-director` 是 Web 手工艺路线，另有九个专家；随包的脚手架、VFX 套件、画布检查器与证据校验器 |

只有 `game-studio` 是命令。其余工作流名是随包正文，入口选中时以文件方式读取。

## 开启

在 Web 或 Desktop 的**插件**页打开 Game Studio，或把它加入 profile：

```sh
dsh plugin --profile <name> add @deepseek-ai/dsh-skill-game-studio
```

刷新页面让目录生效；已经在运行的会话仍保留它启动时的技能。

## 第一次会话

打开游戏工作区——含 `project.yaml` 的目录或引擎工程目录——并在那里开会话。输入 `/` 选 `game-studio`，或直接描述要做的事；路由技能按已记录阶段选择工作流。例如：

- 「我们有个十分钟计分追逐的点子，先写 brief。」
- 「按已批准的 brief 做出第一个可玩切片。」
- 「逐节设计战斗系统。」
- 「把这个 epic 拆成评审能逐条核对的故事。」
- 「设计可以进入制作阶段了吗？」

每条工作流都先读项目设置（`rigor`、`docs.density`、本地覆盖），且文档的每一节都要你批准后才落笔。

## 制作 Web 游戏

Web 游戏始终在同一间工作室里完成：各工作流负责 brief、阶段、设计文档、评审、门禁与发布，`threejs-game-director` 是它们内部的 Web 手工艺路线。它把手工艺阶段映射到这些工作流，并按阶段加载九个专家，因此请求仍然是 `/game-studio`，不必切换到第二个游戏入口。

新 Web 游戏从随包脚手架起步。在游戏工作区内，用已安装包的路径运行工作室的 Web 起步工程：

```sh
node <package>/assets/game-studio-engine/web-starter/create-web-starter.mjs --renderer three --title "<title>" --output game
cd game && npm ci && npm run dev
```

起步工程写出脚手架、带 `dev`、`build`、`test` 与 `smoke` 命令的工作室 `project.yaml`、README 与 `verify-starter.mjs`；`three` 固定为 0.186.1，并提交依赖锁。在游戏目录中把 `node verify-starter.mjs --head` 作为 Superagent 检查运行：它复制已提交的游戏，安装锁定依赖，构建并运行浏览器测试；缺少浏览器或工具链时按安装命令报告阻塞。

验证证据留在工作室读取的位置。在 `production/qa/evidence/evidence.json` 声明截图集；手工艺路线的 `verify_evidence.py` 把每个声明的视口/状态对截图到 `production/qa/evidence/<runId>/`，用 `check_evidence.py` 校验，并写出 `production/qa/smoke-<date>-<runId>.md`。`game-studio-verify` 的冒烟检查与阶段门禁所评的正是该带日期的 `Verdict:` 行；缺失、空白或记录到错误的截图会失败，不会计为通过。

## 先看再决定

事实集中在一个工具里：

| 视图 | 回答什么 |
|---|---|
| `gate` | 证据是否够推进一个阶段？结论为 `PASS`、`CONCERNS`、`NOT ASSESSED` 或 `FAIL` |
| `stage` | 文件实际显示处于哪个阶段 |
| `engine`、`coherence` | 解析后的引擎设置、按系统的命令、声明值与实际值 |
| `registries`、`design`、`qa` | 标识符、GDD 章节覆盖、故事验收证据 |
| `rules` | 可机械判定的规则：资产命名、裸 `assert()`、无主 `TODO` |
| `roles` | 某个角色可用与不可用的工具 |
| `parity` | 每条流程与其上游说明的对应程度 |
| `reference` | 任一步骤背后的上游原文：`workflow:<名称>`、`genre:<题材>`、`engine:<引擎>` |

## 读原文

题材芯片集或引擎笔记只差一次调用：`view: reference` 配 `reference: genre:action-roguelite`，或 `reference: engine:godot` 打开该引擎的 VERSION 说明。摘要了某一步的工作流都指向同一份原文，本包与固定上游之间不会丢信息。

## 检测到的引擎与实现配方

`game_studio_artifacts` 的 `view: engine` 先列出工作区根目录识别到的引擎——Godot、Unity、Unreal、Web、 Ebitengine、Bevy、Defold、LÖVE、pygame 与 Roblox——并给出所见的标记、支持档位（A 有原生命令与一致性检查， B 只检测与记录）以及版本来源。冲突会被报告而不是被解决：`project.yaml` 里记录的引擎仍然是权威。

需要引擎级细节时，入口会读取随包的实现正文（`game-studio-implementation`）。它的家族索引覆盖 76 个主题：引擎配方（场景与节点、 输入、物理、存档、UI、shader、多人、导出）、跨引擎学科、类型建造配方与发行流程。它是一个 Apache-2.0 的 只读快照；未修问题列在 `KNOWN-ISSUES.md`，three.js 相关工作改道 Web 手工艺包。

引擎、文档与 Steam 检查以只读 Python 3.10+ 脚本随包：`check_godot_project.py`、`check_unity_project.py`、 `check_unity_build_size.py`、`check_docs.py` 与 `check_steam_build.py`，位于 `assets/.../checks/`。 退出码 1 表示发现问题，2 表示无法检查；跳过的运行不会记成通过。

## 做合并门禁

随包检查针对被评审的提交运行，可作为 Superagent 的合并门禁：

```text
game-phase:      node <base>/assets/game-studio-review/check-phase.mjs --head
game-registries: node <base>/assets/game-studio-review/check-registries.mjs --head
game-coherence:  node <base>/assets/game-studio-engine/check-coherence.mjs --head --platform linux
game-assets:     node <base>/assets/game-studio-verify/check-assets.mjs --head
game-rules:      node <base>/assets/game-studio-maintain/check-rules.mjs --head
game-artifacts:  node <base>/assets/game-studio-review/inspect-project.mjs --head --require concept:engine-setup
```

Superagent 会提供基线与被评审头；`prepare-phase.mjs --base <提交> --to "<阶段>"` 预览两处阶段文件修改，只有加 `--apply` 才写入。

## 交接工作

入口的 handoff 工作流把已批准的故事变成规格与交接清单，写到游戏工作区内；启动与合并仍由 Superagent 自己的导入、依赖、worktree 与评审规则决定。专家通过 `game_studio_delegate` 委派，每个专家都从上游角色声明的工具授权起步。

## 限制

- 本包不安装引擎：构建、运行、测试命令都使用工作区自己的工具链。
- Unity 与 Unreal 只随包提供 shell 与批处理检查，未做真编辑器运行。
- 角色没有轮次上限与记忆作用域，因为运行时没有这两项能力。
- 3 条可判定规则会被强制；其余 11 条上游规则仍是可读指引。

## 继续阅读

- [使用内置工程技能](./engineering-skills.zh.md)
- [包的 README](../../../packages/skill/skill-game-studio/README.zh.md)
- [迁移覆盖](../../../packages/skill/skill-game-studio/MIGRATION.md)
