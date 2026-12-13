# 设计：把 awesome-gamedev-agent-skills 融合进 Game Studio

> 状态：设计稿（未实现） · 日期：2026-12-13 · 上游基线：`gamedev-skills/awesome-gamedev-agent-skills` @ `38c4a0267b7fc7e454a53186992ba30d209f04ac`（2026-12-07，Apache-2.0） · 前置分析：`awesome-gamedev-agent-skills-analysis.zh.md`（T-0207 分支 `agent/analyze-awesome-gamedev-skills-890ca1637cfc`，尚未合入 main） · 本版取代同日的独立 bundle 方案（理由见 §3）

## 0. 结论

不新增 bundle、不新增游戏入口、不把 76 个上游技能发布成 76 条目录项。把上游变成 Game Studio 的**实现配方层**：一个随包 vendored 的知识库加**一个**技能条目，知识通过工作室已有的接缝进入——引擎检测、阶段工作流、QA 证据、命名检查、迁移覆盖表。

| 决定 | 值 |
|---|---|
| 交付形态 | `skill-game-studio` 内的第三个 bundled provider；不新增 bundle、不改 preset |
| 目录项 | 29 → 30（+1 条 `game-studio-implementation`，约 +250 字符） |
| 引擎检测 | 4 → 12（原生指纹、版本来源与歧义规则） |
| 知识主题 | 76（47 引擎 + 15 学科 + 9 类型 + 5 工作流），220 个上游文件 / 1.81 MB（另加 14 个索引 README、入口与元数据） |
| 命名检查 | +5（Godot 工程、Unity 工程、Unity 包体、Steam 构建、设计文档） |
| 新工具 / bundle / Session 事件 | 0 |
| 许可 | 包代码 MIT；`implementation-kit` 为 Apache-2.0，随包 `LICENSE`、`NOTICE`、`upstream.json` |
| 排除 | 上游 `router`、安装器、marketplace、赞助/站点；3 个 three.js 技能 |
| 范围（已定 2026-12-13） | 全部 76 主题 + 5 个检查器；F0 映射见附录 A |

为什么这是 1+1>2，而不是 1+1=2：上游真正缺的不是内容，是**被执行的位置**。同样 76 个主题，独立 bundle 只能增加 28.7 千字符的目录和第二个路由；融合后它们落在引擎检测、设计/打磨/发布的既有步骤旁，能触发检查器、写进 QA 证据、被阶段门禁引用——每一条都有工作室机制托底。反过来，Game Studio 缺的是引擎纵深：今天只覆盖 4 个引擎，工程采用、实现配方与发布检查都依赖人工经验，76 个主题正好补在这条缝上。

三个具体场景说明差别不在「内容多少」，而在「内容有没有被执行」：

| 场景 | 只装 Game Studio | 只搬 kit | 融合后 |
|---|---|---|---|
| 采用已有 Ebitengine 项目 | 4 引擎检测不到，只能问用户 | 有 Go 配方，但不知道当前项目是 Ebitengine | 指纹识别 + 版本来源 + tier 记录 + 配方 + 检查 |
| Godot 存档改造 | 阶段与 QA 正确，实现细节靠模型即兴 | 配方正确，但不进阶段、不产证据 | `game-studio-design` 引用配方，K2 修正，检查器与 QA 证据同一条链 |
| Steam 发布 | 有发布门禁，缺平台清单与构建检查 | 有清单，但无门禁与批准 | `game-studio-release` + dated 事实 + `check_steam_build.py` + 用户批准 |

如果产品不接受随包 1.8 MB 第三方内容，退路仍是分析第 5.1 节：只取检查器、触发评测器与引擎检测表，不接正文。

## 1. 上游基线

| 项 | 实测值 |
|---|---|
| 仓库 | <https://github.com/gamedev-skills/awesome-gamedev-agent-skills>（`main`） |
| 固定提交 | `38c4a0267b7fc7e454a53186992ba30d209f04ac`，2026-12-07；最后一个 release 是 `v2.0.0`（`2ee8518`，2026-11-11） |
| 许可 | Apache-2.0，带 `NOTICE`（署名与商标声明） |
| 规模 | 321 个 tracked 文件 / 13 MB；80 个 `SKILL.md`（79 技能 + `router`），保留的 76 个技能 220 个上游文件 / 1.81 MB / 14,125 行正文 |
| 格式 | Agent Skills 最小子集：frontmatter 只有 `name` + `description`；每个技能可带 `references/`、`scripts/`、`assets/`、`agents/openai.yaml` |
| 内容结构 | Godot 16、Unity 9、Unreal 6、Ebitengine 1、Web engines 6（含 three.js 3）、Other engines 12、Disciplines 15、Genres 9、Workflows 5、Router 1 |
| 工程件 | 437 行校验器、366 条触发评测、337 个测试、站点生成器；干净树全绿，但只有 36 个测试执行技能代码 |
| 已知问题 | 分析第 3.5 节列了 16 条具体问题；落在保留范围内 14 条，见 §5 |
| 版本基线 | Godot 4.7.2、Unity 6.3 LTS、Unreal 5.8、Ebitengine 2.10.6、Phaser 4.2.1、PixiJS 8.23、three.js r187、Bevy 0.20、pygame-ce 2.5.8、LÖVE 11.5、Defold 1.14.1、Luau 0.748 |

以上数字在 2026-12-13 直接复核：`git ls-tree -r HEAD` 得 321 个 tracked 文件；YAML 解析 80 条描述合计 29,866、最大 405（`platformer`）；保留的 76 个技能 220 个上游文件、1.81 MB（十进制）；`skills/` 与 `router/` 的技能名与随包 157 个 `SKILL.md` 零交集。DSH 侧复核：`BUNDLED_SKILL_RANK = 600`、`DEFAULT_CATALOG_DESCRIPTION_MAX_LENGTH = 500`、本地 rank 100/200/300/400/500、`SHIPPED_LOCALE_IDS` 为 8 个 locale。固定提交之后 Godot 4.8 stable 与 Phaser 4.3.0（2026-12-10）已经发布，属于时点漂移，写进 §5 的 C5 与 `KNOWN-ISSUES.md`。

## 2. Game Studio 现有的接缝

| 接缝 | 事实 | 融合后果 |
|---|---|---|
| 技能与提供者 | 19 个工作室工作流 + 10 个 `threejs-craft` 技能，分属 `dsh-game-studio` 与 `dsh-game-studio-craft` 两个 provider，各自带 `upstream` 署名（[index.ts](packages/skill/skill-game-studio/src/index.ts)） | 新增第三个 provider 即可带自己的 Apache 署名，不需要新 bundle |
| 目录预算 | 29 条目录项、描述合计 5,978 字符（工作室 1,573 + craft 4,405） | 只加 1 条约 250 字符，几乎不动预算 |
| 引擎视图 | `view: engine` 与 `view: coherence` 只认 Godot/Unity/Unreal/Web；`workspace-context` 扫 4 组标记并报告冲突（[workspace-context.ts](packages/skill/skill-game-studio/src/workspace-context.ts)、[engine-profile.ts](packages/skill/skill-game-studio/src/engine-profile.ts)） | 12 引擎指纹接在这里，是「采用已有项目」的瓶颈 |
| 参考视图 | `view: reference` 支持 `workflow:`、`genre:`、`engine:` 前缀，单次最多 14 KB，超长返回标题大纲（[reference.ts](packages/skill/skill-game-studio/src/reference.ts)） | 证明「大内容 + 按需读」的做法在工作室里已有先例 |
| 类型库 | 上游树里已有 69 个 genre chipset（74 个类型参考文件）、53 个引擎参考文件、78 条工作流、49 个角色、794 条索引 | 9 个上游类型不新增条目，映射到既有 chipset；引擎参考不重复造 |
| 命名检查 | `game-studio-engine/check-coherence.mjs`、`game-studio-maintain/check-rules.mjs` 等可执行检查被 Superagent 以命名检查调用（[MIGRATION.md](packages/skill/skill-game-studio/MIGRATION.md)） | 5 个上游检查器按同一形状接入 |
| 迁移台账 | `upstream/inventory.json` 记录逐文件覆盖状态与 DSH 落点 | 新 kit 用同一词汇记录「哪条上游主题落在哪个技能」 |
| 阶段与证据 | 阶段、简报、QA 证据、发布批准由 19 个工作流技能拥有，`game_studio_artifacts` 提供只读证据 | 新知识只能做配方与检查，不能另立阶段或第二套权威 |

## 3. 为什么独立 bundle 不是 1+1>2

| 方案 | 内容 | 判断 |
|---|---|---|
| A. 独立可选 bundle + 76 条目录项（上一版） | 新包、新 provider、改写入口、默认关闭 | 否决：28.7 千字符目录只服务游戏会话；第二套入口与阶段路由争权威；内容与 QA/检查器脱节，等于把库搬到隔壁房间 |
| B. 76 条目录项塞进现有工作室 provider | 共享 `dsh-game-studio` 署名 | 否决：目录成本同上；且把 Apache-2.0 内容挂到 MIT 上游署名下，署名错误 |
| C. 只加一个工具视图，不发布技能 | `view: kit` 索引全部主题 | 否决：多一套工具协议与路径校验；catalog 里没有入口，模型不会主动发现 |
| D. 只接 29 条跨引擎学科/类型/工作流 | 不要引擎 | 否决：引擎纵深是这次最大的增量，且采用已有项目必须靠引擎检测 |
| E. 全部不做，只搬检查器 | 分析 §5.1 | 退路：收益高但放弃 76 条配方，1+1 只有 1.2 |

选定的方案是「一个 provider + 一个实现技能 + 原生接缝增强」：目录 +1 条，知识 +76 主题，检测 4→12，检查 +5，而入口仍然只有 `/game-studio` 一个。

## 4. 融合设计

### 4.1 总体形状

```text
/game-studio（唯一入口，19 个工作流技能）
├─ 阶段与证据：start → design → prototype → … → verify → release
├─ 引擎：game-studio-engine（检测、pin、coherence）      ← 原生增强：4→12
├─ 实现配方：game-studio-implementation（1 条目录项）    ← 新 provider，76 主题
│    ├─ engines/{godot,unity,unreal,ebitengine,phaser,pixijs,
│    │            bevy,defold,love2d,pygame,roblox}/…
│    ├─ disciplines/（15）
│    ├─ genres/（9，映射到既有 69 个 chipset）
│    └─ workflows/（5）
├─ 检查器：5 个命名检查（Godot/Unity/包体/Steam/文档）    ← 原生增强
└─ Web 工艺：threejs-game-director（既有，不重复 three.js）
```

知识层是**只读配方**：它不定义阶段、不拥有批准、不写证据；阶段、QA 与发布仍由工作室工作流技能决定。这是融合与并行接入的分界线。

### 4.2 新 provider 与 `game-studio-implementation`

在 [index.ts](packages/skill/skill-game-studio/src/index.ts) 增加第三个 `registerBundledSkillProvider`：

- provider 名 `dsh-game-studio-implementation`，`logPrefix` 同名，`upstream: 'gamedev-skills/awesome-gamedev-agent-skills'`；
- `skillNames: ['game-studio-implementation']`，资源根 `assets/implementation-kit/skills/`；
- 继续用 `strictSkillParser`；技能目录名、frontmatter、`/` 菜单三者一致。

技能 `game-studio-implementation` 的正文只做五件事，且每条都有测试：

1. **何时加载**：需要引擎级实现细节（场景/节点、输入、物理、存档、UI、shader、多人、导出、发布）而当前工作流只给到步骤时；不用于选引擎、定阶段或做批准。
2. **引擎路由**：11 个引擎根 + three.js 改道 `threejs-game-director`；每行给 `references/engines/<engine>/README.md`。
3. **学科/类型/工作流路由**：29 个主题按家族列到 `references/{disciplines,genres,workflows}/README.md`；类型主题先读对应 chipset，再读配方。
4. **读取协议**：先读家族 README，再读单篇 `guide.md` 的目标小节；不整目录预读；`references/` 与 `scripts/` 按技能报告的 base directory 解析。
5. **边界与信任**：项目 pin 优先；上游检查日 2026-12-07；脚本只读、无网络、需用户批准；引擎与 Python 由用户自己安装；不把「未运行」写成「通过」。

`description` 控制在 500 字符内，例如：`Engine-level implementation recipes for the engines Game Studio detects: scene and node setup, input, physics, save systems, UI, shaders, multiplayer, export and shipping, plus the checks that prove them.`

为什么只有一个技能：catalog 是每个会话的固定成本，主题清单放在家族 README 里随技能按需读取；76 条描述会把 28.7 千字符压回每个游戏会话。

### 4.3 资产布局与固定快照

```text
packages/skill/skill-game-studio/assets/implementation-kit/
├── skills/game-studio-implementation/
│   ├── SKILL.md
│   └── references/
│       ├── engines/<engine>/README.md          # 该引擎主题清单
│       ├── engines/<engine>/<topic>/guide.md   # 上游 SKILL.md 正文，去掉 frontmatter
│       ├── engines/<engine>/<topic>/{references,scripts,assets}/...
│       ├── disciplines/<topic>/guide.md
│       ├── genres/<topic>/guide.md
│       └── workflows/<topic>/guide.md
└── upstream/
    ├── LICENSE / NOTICE                        # Apache-2.0 原文
    ├── upstream.json                           # 仓库、提交、release、检查日、许可、排除项、覆写项
    ├── catalog.json                            # id、家族、引擎、路径、sha256、上游路径、摘要
    ├── MODIFICATIONS.md                        # Apache-2.0 §4(b) 的逐文件修改说明
    └── KNOWN-ISSUES.md                         # 未修的 C 类问题与版本漂移
```

- 上游 `SKILL.md` 一律转成 `guide.md`，frontmatter 的 description 进 `catalog.json` 的摘要；主题目录内不再出现 `SKILL.md`，避免任何扫描把配方误当成技能发布。
- 目录结构保留「主题目录 + `references/`」的相对关系，正文里的相对链接不需要重写；跨主题的**名字引用**统一改成 kit 相对路径或「见 `references/...`」，见 §5 的 K8。
- 允许清单：每个技能的 `SKILL.md`、`references/`、`scripts/`、`assets/` 接入；`agents/`（含 `openai.yaml`）、技能内 `README*` 与仓库级目录一律不接。`catalog.json` 与逐文件 `sha256` 由同步脚本生成；`src/index.ts` 在 `apply()` 时校验结构（条目存在、名字与家族合法、无重复），逐文件哈希由测试与同步脚本核对；结构不一致直接抛错。
- 同步脚本 `scripts/sync-implementation-kit.mjs`：浅克隆固定提交 → 跑上游 `validate-skills.py` 与 `run-trigger-evals.py --check` → 按 allowlist 复制、去 frontmatter、改引用 → 应用 `overrides/` → 重新生成 catalog/upstream/MODIFICATIONS → 打印与上一版的差异。只在维护者机器执行；CI 只验证提交树与 catalog 一致。

许可：包 `package.json` 仍是 MIT；`implementation-kit` 内保留 Apache-2.0 `LICENSE` 与 `NOTICE`，被修改的文件加 HTML/`#` 注释声明来源、固定提交与修改摘要；包 README 与 `MIGRATION.md` 明确「`assets/implementation-kit/` 为 Apache-2.0」。根 `THIRD_PARTY_NOTICES.md` 只覆盖 npm/pip 闭包，不覆盖技能资产，这一点与现有 `threejs-craft` 相同。

### 4.4 引擎检测：4 → 12（原生）

把上游 `router/references/engine-detection.md` 的指纹与消歧规则并入工作室内核，而不是留在第二个 router 里：

| 引擎 | 主信号 | 版本来源 |
|---|---|---|
| Godot | `project.godot` | `project.godot` 的 feature tags，其次项目文档或 `godot --version` |
| Unreal | `*.uproject` | `EngineAssociation`，其次项目文档或已安装引擎 |
| Unity | `Assets/` + `ProjectSettings/ProjectVersion.txt` | ProjectVersion 与 `Packages/manifest.json`/`packages-lock.json` |
| Ebitengine | `go.mod` 依赖 `github.com/hajimehoshi/ebiten/v2` | `go.mod`/`go.work`/`replace`，必要时看替换检出 |
| Bevy | `Cargo.toml` 含 `bevy` 依赖 | `Cargo.toml` 与 `Cargo.lock` |
| Phaser | `package.json` 依赖 `phaser` | `package.json` 与解析后的锁文件 |
| PixiJS | `package.json` 依赖 `pixi.js` | 同上 |
| three.js | `package.json` 依赖 `three` | 同上；实现改道 `threejs-game-director` |
| Defold | `game.project` | 编辑器或 `bob.jar` 版本、`library.defold_min_version` |
| LÖVE | `conf.lua`，或 `main.lua` 调用 `love.*` | `conf.lua` 声明，其次已安装运行时 |
| pygame | 根级 `*.py` 的 `import pygame`，或依赖清单含 `pygame` | `pyproject.toml`/requirements/锁文件，其次当前环境 |
| Roblox | `*.rbxl`/`*.rbxlx`，或 Rojo `*.project.json` | 平台滚动 API，查 Creator Hub 当前文档 |

落点：

- [workspace-context.ts](packages/skill/skill-game-studio/src/workspace-context.ts)：在现有 4 组标记外补 8 组指纹；一次性并行探测、只读根级与配置级文件（不递归全树），`pygame` 只扫描根级最多 20 个 `.py`；报告「检测到 X，版本来源 Y」，多个指纹并存时按上游规则给出歧义提示而不是替用户决定。
- [engine-profile.ts](packages/skill/skill-game-studio/src/engine-profile.ts)：检测身份扩到 12，profile 家族扩到 10——Phaser/PixiJS/three.js 仍归 Web 家族；Godot/Unity/Unreal/Web 保留今天的 profile、命令、预算与 coherence（tier A），Ebitengine/Bevy/Defold/LÖVE/pygame/Roblox 只有检测与记录（tier B：`code`/`test` 取项目值，命令由 kit 指南给出、由用户写进 `project.yaml`），`view: engine` 明确标注「检测到但无自动 coherence」。
- [game-studio-engine/SKILL.md](packages/skill/skill-game-studio/assets/game-studio-engine/SKILL.md)：新增「检测协议」一节，写指纹、版本来源、消歧与「检测是建议，不确定就问」，并指向 `game-studio-implementation` 的引擎家族。
- 消歧规则必须覆盖：Godot C# 与 Unity 都有 `.csproj` 时以 `project.godot` 判 Godot；Defold 与 LÖVE 都有 `main.lua` 时以 `game.project` 判 Defold；通用 `go.mod` 不是 Ebitengine；`package.json` 同时有 phaser/pixi/three 时看实际 import 或问用户；monorepo 多引擎按请求涉及的子目录；无指纹时不猜。

### 4.5 知识归属映射

| 家族 | 条数 | kit 根 | 工作室归属 | 增量 |
|---|---:|---|---|---|
| Godot | 16 | `engines/godot/` | `game-studio-engine` + `game-studio-design` | 场景/信号/2D-3D/物理/UI/shader/多人/导出/headless 检查 |
| Unity | 9 | `engines/unity/` | 同上 | Input System、物理、动画、ScriptableObject、NavMesh、构建与包体 |
| Unreal | 6 | `engines/unreal/` | 同上 | Blueprint、C++、Enhanced Input、行为树/EQS/StateTree、Niagara、打包 |
| Ebitengine / Bevy / Defold / LÖVE / pygame / Roblox | 13 | `engines/<name>/` | `game-studio-engine` | 6 个今天没有原生 profile 的引擎，从「无法采用」变成「可检测 + 有配方」 |
| Phaser / PixiJS | 3 | `engines/{phaser,pixijs}/` | 同 Web 路线 | 2D Web 引擎的输入、物理与渲染接线 |
| 学科 | 15 | `disciplines/` | `game-studio-design`（9）、`game-studio-polish`（3）、`game-studio-content`（3） | 手感、存档、物理、性能、关卡、输入、相机、音频、UI、程序化、对话、AI、shader、资产 |
| 类型 | 9 | `genres/` | `game-studio-start` + `game-studio-design` | 建造配方叠加到既有 69 个 chipset 的钩子上 |
| 工作流 | 5 | `workflows/` | `game-studio-design`（game-docs）、`game-studio-start`（game-jam、prototype-fast）、`game-studio-release`（Steam、itch） | 步骤与清单并入对应工作流，不新增命令 |

类型映射（9 条全部有既有 chipset 落点，不新增类型条目）：

| 上游类型 | 既有 chipset |
|---|---|
| `platformer` | `platformer`、`puzzle-platformer` |
| `roguelike` | `traditional-roguelike`、`action-roguelite`、`roguelike-deckbuilder` |
| `rpg` | `action-rpg`、`turn-based-jrpg` |
| `fps-shooter` | `first-person-shooter` |
| `tower-defense` | `tower-defense` |
| `card-game` | `card-battler`、`roguelike-deckbuilder` |
| `visual-novel` | `visual-novel` |
| `survival-crafting` | `survival-crafting` |
| `puzzle` | `grid-puzzle`、`logic-puzzle`、`physics-puzzle` |

### 4.6 检查器变成命名检查

上游 5 个只读、stdlib、统一 CLI 的检查器按工作室既有形状接入，脚本放 `assets/game-studio-engine/checks/`、`assets/game-studio-design/checks/` 与 `assets/game-studio-release/checks/`：

| 脚本 | 行数 | 归属 | fixture 断言 |
|---|---:|---|---|
| `check_godot_project.py` | 1,273 | engine / verify | 缺 `preload()` 时 exit 1 且输出 ERROR（上游当前是 WARNING + exit 0） |
| `check_unity_project.py` | 915 | engine / verify | 场景/设置缺项报告；退出码可区分 0/1/2 |
| `check_unity_build_size.py` | 916 | polish | 超预算报告；缺构建产物时 exit 2 而不是 0 |
| `check_steam_build.py` | 996 | release | depot/脚本缺失时失败；通过样例 exit 0 |
| `check_docs.py` | 650 | design | 设计文档缺节时报告；通过样例 exit 0 |

运行约定：优先 `python3`（Windows `py`），缺失时报告「未运行」并跳过，绝不写成通过；只读、无网络、不改项目；退出码 0/1/2 与上游一致；Superagent 命名检查用同一入口。`create-game-assets` 的 `asset_report.py`、`jump_tuner.py`、`td_curve_check.py` 留在 kit 内作为参考脚本，不注册为全局检查。

### 4.7 去重与所有权

- **three.js 三件套不接**：DSH 已有 `threejs-craft`（0.186.1，10 个技能、配套脚手架）与 `skill-threejs`（0.184）；再来 r187 会形成第三个 pin。上游 r187 的 WebGPU/TSL 增量若确实需要，补进 `threejs-craft` 的对应参考，不恢复技能。
- **`game-feel` 一个家**：kit 的 `disciplines/game-feel` 是跨引擎规则的唯一家；`threejs-craft` 的 `game-feel.md` 保留为 three.js 专属实例；`game-studio-polish` 指向 kit，不复制规则。
- **引擎版本事实一个家**：`docs/engine-reference/<engine>/VERSION.md`（`view: reference engine:<name>`）仍是唯一版本事实；kit 只给实现配方与链接。
- **类型钩子一个家**：69 个 chipset 仍是设计钩子；kit 的类型主题只补「怎么建造」，两处都不复制对方的内容。
- **易变事实日期化**：Steam 的 $100、21 天、2 周 Coming Soon 等写进 kit 的 dated 参考并由 `check_steam_build.py` 复核，不写死进工作流步骤。
- **不引入上游分发层**：`router`、`npx skills`、Claude plugin marketplace、`install.sh`、赞助与站点生成器全部不接；`scripts/` 只在用户批准时运行。

### 4.8 成本

| 项 | 今天 | 融合后 |
|---|---|---|
| 目录项 | 29（19 + 10） | 30（+`game-studio-implementation`） |
| 目录描述 | 5,978 字符 | 约 6,230 字符 |
| 随包资产 | 68 MB | 约 70 MB（kit 1.81 MB） |
| 新工具 / Remote / Session 事件 | — | 0 / 0 / 0 |
| 首次模型读取 | 按工作流 | 按需读家族 README 与单篇 guide（100–400 行） |

## 5. 内容验收与修正

上游 validator 通过不等于内容正确。分析的 16 条问题里，2 条属于不接的 three.js，1 条（router 源路径寻址）随 router 不接而消失，其余 13 条按下表落到具体文件；K1–K7 与 C1–C4 覆盖这 13 条；C5 单独处理版本漂移；K8 是融合本身产生的引用修正。

| 编号 | 严重度 | 位置 | 修法 | 验证 |
|---|---|---|---|---|
| K1 | 高 | `check_godot_project.py`（原 H2） | 缺 `preload()` 改为 ERROR、exit 1 | fixture 断言 exit 1 与 ERROR |
| K2 | 高 | `disciplines/save-systems`（原 H3） | 检查 `DirAccess.rename_absolute` 返回值，失败即中止 | 断言示例含返回值检查与失败分支 |
| K3 | 高 | `disciplines/game-feel`（原 H4） | 补 `ignore_rotation = false` 并说明默认值 | 断言代码块含该赋值 |
| K4 | 高 | `disciplines/create-game-assets`（原 H5） | 补 state/variant/collision/调色板/许可字段，修 brief 路径，拆 `source.kind` | JSON 可解析、路径存在、字段清单 |
| K5 | 高 | `asset_report.py`（原 H6） | 增加 content bounds 非空判定 | fixture 断言全透明 PNG 失败 |
| K6 | 高 | `engines/unity/unity-input-system`（原 H7a） | `simulate_key` 补 required `key`；`--query` 改已记录命令 | 断言旧写法消失、示例含参数 |
| K7 | 高 | `workflows/steam-publish`（原 H7b） | 按官方权限表重写权限段 | 断言不再同时出现互斥表述 |
| K8 | 高 | 全 kit 的名字引用（融合产生） | 被排除的三个 `threejs-*` 名字改成 `threejs-game-director` 或普通叙述；跨主题名字改成 kit 相对路径 | 断言保留树无三个名字、无 `skills/<category>/`、无 `$router` |
| C1 | 中 | `engines/godot/godot-ui-control` | 按 4.7 迁移指南更正 stretch 默认值 | 文本断言 |
| C2 | 中 | `disciplines/audio-design` | 统一 attack 数值与单位 | 文本断言 |
| C3 | 中 | `genres/card-game` + 类型映射 | 补交接句，明确由 `procedural-gen` 负责地图生成 | 交叉引用测试 |
| C4 | 中 | Unity 主题 | 以 registry 与 6000.3 文档更正 Input System/CLI/pipeline 版本与 `Physics2D.OverlapCollider` | 文本断言 + 核对记录 |
| C5 | 中 | 多条 Version notes | 复核 Godot 4.8、Phaser 4.3、PixiJS 8.23 漂移；不能核实的进 `KNOWN-ISSUES.md` | 版本表与已知问题一致 |

融合自身还要过的四道静态检查：每篇 `guide.md` 不以 `---` frontmatter 开头；不含其他 agent 的安装目录、`npx skills`、`claude plugin`、`.claude/`；相对链接都能解析；被修改文件都有 Apache-2.0 §4(b) 声明。K1–K8 是合并门槛；C1–C5 可修可披露，但不能既不改也不披露。

## 6. 变更清单

| 文件 | 变更 |
|---|---|
| `packages/skill/skill-game-studio/assets/implementation-kit/` | 新增：1 个技能、76 个主题、220 个上游文件，另加 14 个索引 README 与 upstream 元数据 |
| `packages/skill/skill-game-studio/src/index.ts` | 注册第三个 provider `dsh-game-studio-implementation` |
| `packages/skill/skill-game-studio/src/workspace-context.ts` | 12 引擎指纹、版本来源与歧义提示 |
| `packages/skill/skill-game-studio/src/engine-profile.ts` | 检测身份扩到 12、profile 家族扩到 10（Web 容纳 Phaser/PixiJS/three.js）；tier A 保留 profile/命令/预算，tier B 只检测与记录 |
| `packages/skill/skill-game-studio/src/artifact-tool.ts` | `view: engine` 报告检测结果、版本来源与 tier |
| `packages/skill/skill-game-studio/src/engine-coherence.ts` | tier B 明确「无自动 coherence」，不伪造结论 |
| `packages/skill/skill-game-studio/assets/game-studio-engine/SKILL.md` | 检测协议、版本来源、消歧、kit 指针 |
| 8 个既有 SKILL.md（game-studio、design、polish、content、release、start、verify、settings） | 各加一句到三句的 kit/检查器指针；不复制配方 |
| `packages/skill/skill-game-studio/assets/game-studio-engine/checks/`、`assets/game-studio-design/checks/`、`assets/game-studio-release/checks/` | 5 个检查器与 fixture |
| `packages/skill/skill-game-studio/tests/implementation-kit.spec.ts` 等 | 目录、加载、检测、检查器、预算测试 |
| `packages/skill/skill-game-studio/tests/composition.spec.ts` | 目录 29 → 30，断言第三个 provider 的署名与 base directory |
| `packages/skill/skill-game-studio/tests/skill-bodies.spec.ts` | 第三资源根；总数 30 |
| `packages/skill/skill-game-studio/tests/studio-routing.spec.ts` | `game-studio` 路由正文包含 `game-studio-implementation` 与引擎检测说明 |
| `packages/skill/skill-game-studio/MIGRATION.md`、`README.md`/`.zh.md` | 引擎 kit 一节、覆盖表、许可与体积 |
| `docs/user/guide/game-studio.md`/`.zh.md` | 12 引擎检测、kit 用法、检查器、与 threejs-craft 的分界 |
| `README.md` | 「Game Studio」一行补「12 引擎检测 + 实现配方库」 |
| `packages/skill/README.md`/`.zh.md` | `skill-game-studio` 一行说明新增能力 |
| `.agents/notes/implemented/architecture/2026-12-13-gamedev-implementation-kit.md` | 记录「为什么融合、不并行、不接 three.js、检查器边界」 |
| `logs/00158-融合awesome-gamedev技能库.md` | 实现完成后记录命令、结果与回滚入口 |

不新增 bundle、工具、Remote、Session 事件或持久化格式，因此不涉及版本迁移与 SDK 投影；默认 profile 的目录与行为不变（Game Studio 本身默认关闭）。

## 7. 测试与验收

| 层 | 测试 | 断言 |
|---|---|---|
| 目录完整性 | `tests/implementation-kit.spec.ts` | 76 主题、220 个上游文件；每个条目有 `guide.md`；主题目录不出现 `SKILL.md`；sha256 与 catalog 一致；无 three.js 三名字、无 `$router`、无 `skills/<category>/` 与分发层文本 |
| 加载 | 同上 | 技能经 `ctx.skills.get` 可见；`upstream` 为 Apache 上游；`resourceBase` 指向 `implementation-kit/skills/`；家族 README 与任意 guide 可读 |
| 引擎检测 | `tests/engine-detection.spec.ts` | 12 个 fixture 各判对；Godot C# / Defold+main.lua / 通用 go.mod / 多 web 依赖 / monorepo / 无指纹 6 个歧义用例；冲突时只报告不写入 |
| 视图 | `tests/engine-view.spec.ts` | `view: engine` 报告检测、版本来源与 tier；tier B 不含编造命令；coherence 对 tier B 明确「无自动检查」 |
| 检查器 | `tests/checks.spec.ts` | K1/K5/K7 的 fixture 实跑；缺失解释器时 skip 不计通过；退出码 0/1/2 |
| 预算 | `tests/catalog-budget.spec.ts` | 目录 30 条、描述 ≤6,500 字符；工作室 19 条描述不变 |
| 归属 | `tests/ownership.spec.ts` | 9 个工作室技能（入口、引擎与 7 个指针）都能解析到 kit 家族；类型 9 条全映射到既有 chipset；无第二套阶段/批准文本 |
| 文档 | `pnpm run doc-sync`、`test:docs` | 双语配对、链接、预算通过；`package.json files` 含新资产 |
| 构建 | `pnpm run typecheck`、`build:check`、`lint`、`test:coverage` | 新代码逐文件 100% 覆盖；无克隆告警 |

端到端场景（在临时 `DSH_HOME` 与临时游戏工程上做）：

1. **采用已有 Ebitengine 项目**：工作区上下文报 `Ebitengine` 与 `go.mod` 版本；`view: engine` 标 tier B；`game-studio-engine` 引导记录 `project.yaml`；不再出现「无法识别引擎」。
2. **Godot 存档**：`game-studio-design` 指向 `disciplines/save-systems`；K2 的返回值检查在正文里；`check_godot_project.py` 对缺 `preload()` 的 fixture exit 1。
3. **平台跳跃手感**：`game-studio-story`/`combat` 指向 `disciplines/game-feel` 与 `genres/platformer`；`jump_tuner.py` 给出可复算参数；打磨阶段引用同一规则，不出现第二份 game-feel。
4. **Steam 发布**：`game-studio-release` 指向 `workflows/steam-publish` 与 `check_steam_build.py`；缺 depot 的 fixture 失败；发布命令仍需用户批准。
5. **歧义与冲突**：含 `project.godot` 与 `.csproj` 的项目判 Godot；同时有 Defold `game.project` 与 `main.lua` 判 Defold；两个引擎指纹并存时只提示并问一个问题。

## 8. 实施阶段

| 阶段 | 内容 | 退出条件 |
|---|---|---|
| F0 映射与决策 | 逐主题映射表（附录 A：76 → kit 路径 + 工作室归属 + 检查器/不接清单）；确认 §11 的引擎扩型与检查器语言 | 映射表评审通过；产品/维护者书面确认 |
| F1 知识库 | 固定快照、guide 化、catalog、upstream 元数据与许可、同步脚本、第三 provider 与技能 | 目录/加载/许可/预算测试全绿；kit 可被 `skill` 工具加载 |
| F2 原生检测 | `workspace-context` 12 指纹、`Engine` 扩型、`view: engine`、`game-studio-engine` 检测协议、8 个技能指针（含入口） | 12 个 fixture 与 6 个歧义用例通过；手工场景 1、5 通过 |
| F3 检查器 | 5 个检查器 + fixture + Superagent 命名检查入口 | K1/K5/K7 实跑；缺解释器 skip 不计通过 |
| F4 收尾 | K2–K8、C1–C5 或 `KNOWN-ISSUES`、文档/i18n、快照与迁移台账 | 场景 2–4 通过；文档门禁全绿；已知问题有 owner |

F1 不阻塞 F2；F3 可以在 F1 后独立推进。不要把这些塞进一个 PR：知识库、检测、检查器是三个可独立回滚的变更。

F1–F4 已于 2026-12-13 落地，`project.yaml` 的 10 家族扩型同日完成。记录见附录 B。

## 9. 风险与取舍

| 风险 | 影响 | 缓解 |
|---|---|---|
| 第三方内容错误 | agent 照做写坏项目 | K1–K8 先修；C1–C5 披露；`KNOWN-ISSUES.md`；不宣称「已验证」 |
| 两套上游漂移 | 同步成本、版本互相矛盾 | 两个上游各自固定提交与 `upstream.json`；引擎版本事实只在 `docs/engine-reference`；kit 只读 |
| 检测误报 | 选错引擎引导 | 指纹 + 消歧 + 只提示不写入；歧义时问一个问题；fixture 覆盖 6 类歧义 |
| 目录/资产膨胀 | 安装包 +1.8 MB | 只随包一次；不接 docs/evals/站点/赞助；README 写明体积 |
| 归属混乱 | 用户不知道用工作流还是配方 | `game-studio` 与 `game-studio-engine` 写死边界：阶段/QA/发布归工作流，配方只做实现 |
| 检查器依赖 Python/引擎 | 无法运行被当成通过 | 缺解释器/引擎时显式 skip 并报告「未运行」；退出码与「通过」分开 |
| 许可混合 | 漏 NOTICE 或修改声明 | 目录内 LICENSE/NOTICE；逐文件声明；`MODIFICATIONS.md`；公开内容检查 |
| 与 three.js 冲突 | 第三个 pin | 三件套不接；r187 增量只进 `threejs-craft` |
| 单维护者上游 | 停更 | 固定提交 + 哈希 + 同步脚本；停更后本包仍可独立维护 |

## 10. 回滚

```sh
git checkout -- packages/skill/skill-game-studio/src/index.ts \
  packages/skill/skill-game-studio/src/workspace-context.ts \
  packages/skill/skill-game-studio/src/engine-profile.ts \
  packages/skill/skill-game-studio/src/engine-coherence.ts \
  packages/skill/skill-game-studio/src/artifact-tool.ts \
  packages/skill/skill-game-studio/assets/game-studio-engine/SKILL.md \
  packages/skill/skill-game-studio/assets/game-studio-design/SKILL.md \
  packages/skill/skill-game-studio/assets/game-studio-polish/SKILL.md \
  packages/skill/skill-game-studio/assets/game-studio-content/SKILL.md \
  packages/skill/skill-game-studio/assets/game-studio-release/SKILL.md \
  packages/skill/skill-game-studio/assets/game-studio-start/SKILL.md \
  packages/skill/skill-game-studio/assets/game-studio-verify/SKILL.md \
  packages/skill/skill-game-studio/assets/game-studio-settings/SKILL.md \
  packages/skill/skill-game-studio/assets/game-studio/SKILL.md \
  packages/skill/skill-game-studio/tests/composition.spec.ts \
  packages/skill/skill-game-studio/tests/skill-bodies.spec.ts \
  packages/skill/skill-game-studio/tests/studio-routing.spec.ts \
  packages/skill/skill-game-studio/MIGRATION.md \
  packages/skill/skill-game-studio/README.md packages/skill/skill-game-studio/README.zh.md \
  docs/user/guide/game-studio.md docs/user/guide/game-studio.zh.md \
  packages/skill/README.md packages/skill/README.zh.md README.md
rm -rf packages/skill/skill-game-studio/assets/implementation-kit
rm -rf packages/skill/skill-game-studio/assets/game-studio-engine/checks \
  packages/skill/skill-game-studio/assets/game-studio-design/checks \
  packages/skill/skill-game-studio/assets/game-studio-release/checks
rm -f .agents/notes/implemented/architecture/2026-12-13-gamedev-implementation-kit.md \
  logs/00158-融合awesome-gamedev技能库.md \
  packages/skill/skill-game-studio/tests/implementation-kit.spec.ts \
  packages/skill/skill-game-studio/tests/engine-detection.spec.ts \
  packages/skill/skill-game-studio/tests/engine-view.spec.ts \
  packages/skill/skill-game-studio/tests/checks.spec.ts \
  packages/skill/skill-game-studio/tests/catalog-budget.spec.ts \
  packages/skill/skill-game-studio/tests/ownership.spec.ts
pnpm run doc-sync
```

kit 与检查器是纯新增目录，删掉即回到今天；检测与指针是代码/正文改动，用上面的 checkout 还原。不涉及 Session 格式、持久化数据或 SDK 投影。

## 11. 待决问题

1. **范围（已定 2026-12-13）**：全部 76 主题 + 5 个检查器；不再保留「只接 47 个引擎主题」的子集方案。
2. **引擎扩型（已定 2026-12-13）**：`project.yaml` 接受 10 个 profile 家族；tier B 六个只记录，不伪造命令或 coherence。
3. **检查器语言**：保留上游 Python（需要 `python3`），还是重写成 Node 以免额外运行时？本设计选前者，省下 4,750 行重写风险。
4. **图标/文案**：本次不新增插件卡片，Game Studio 卡片文案补一句即可；是否需要新的插件页截图？
5. **同步责任人**：两个上游（Claude-Code-Game-Studios 与本仓库）分别由谁跟进、按什么节奏（建议跟随各自 release，至少每季度一次）？
6. **前置分析**：T-0207 的分析分支尚未合入 main；是先把分析合并、设计再引用它，还是把分析与设计放进同一个 PR？

## 附录 A：76 主题映射（F0 交付）

### A.1 引擎主题（47）

| 引擎 | kit 根 | tier | 主题 |
|---|---|---|---|
| Godot | `engines/godot/` | A | `godot-2d-movement`、`godot-3d-essentials`、`godot-animation`、`godot-audio`、`godot-csharp`、`godot-export`、`godot-gdscript`、`godot-gdscript-headless-testing`、`godot-multiplayer`、`godot-nodes-scenes`、`godot-physics`、`godot-resources`、`godot-shaders`、`godot-signals-groups`、`godot-tilemap`、`godot-ui-control` |
| Unity | `engines/unity/` | A | `unity-animation`、`unity-build-pipeline`、`unity-build-size`、`unity-csharp-scripting`、`unity-input-system`、`unity-navmesh`、`unity-physics`、`unity-scriptableobjects`、`unity-tilemap-2d` |
| Unreal | `engines/unreal/` | A | `unreal-behavior-trees`、`unreal-blueprints`、`unreal-cpp-gameplay`、`unreal-enhanced-input`、`unreal-niagara`、`unreal-packaging` |
| Ebitengine | `engines/ebitengine/` | B | `ebitengine-game` |
| Bevy | `engines/bevy/` | B | `bevy-ecs` |
| Defold | `engines/defold/` | B | `defold-core` |
| LÖVE | `engines/love2d/` | B | `love2d-core` |
| pygame | `engines/pygame/` | B | `pygame-core` |
| Roblox | `engines/roblox/` | B | `roblox-characters`、`roblox-datastores`、`roblox-luau`、`roblox-networking`、`roblox-physics`、`roblox-simulator-economy`、`roblox-studio-workflow`、`roblox-ui` |
| Phaser | `engines/phaser/` | A（Web） | `phaser-core`、`phaser-arcade-physics` |
| PixiJS | `engines/pixijs/` | A（Web） | `pixijs-rendering` |

每篇 `guide.md` 的相对路径由上游目录直接映射；`references/`、`scripts/`、`assets/` 原样保留，`agents/` 与技能内 `README*` 不接。

### A.2 学科主题（15）

| 主题 | 工作室归属 | 修正/备注 |
|---|---|---|
| `ai-behavior-trees-utility-ai` | `game-studio-design` | 与 `game-ai` 成对：前者讲结构，后者讲决策 |
| `audio-design` | `game-studio-content` | C2：统一 attack 数值与单位 |
| `camera-systems` | `game-studio-design` | 与 `game-studio-polish` 的镜头手感交叉引用 |
| `create-game-assets` | `game-studio-content` | K4 字段与路径；K5 空白图检测；`asset_report.py` 留作参考脚本 |
| `dialogue-systems` | `game-studio-design` | 与 `game-studio-story` 的叙事步骤衔接 |
| `game-ai` | `game-studio-design` | — |
| `game-feel` | `game-studio-polish` | K3：补 `ignore_rotation = false`；跨引擎唯一家 |
| `game-ui-ux` | `game-studio-content` | 与 `game-studio-design` 的 UI 系统设计交叉引用 |
| `input-systems` | `game-studio-design` | 与引擎输入主题（Unity/Unreal/Godot）交叉引用 |
| `level-design` | `game-studio-design` | 与类型 chipset 的关卡钩子衔接 |
| `performance-optimization` | `game-studio-polish` | 与 `view: coherence` 的性能预算对齐 |
| `physics-tuning` | `game-studio-design` | 与引擎物理主题交叉引用 |
| `procedural-gen` | `game-studio-design` | C3：明确负责 roguelike deckbuilder 的地图生成 |
| `save-systems` | `game-studio-design` | K2：检查 `rename_absolute` 返回值 |
| `shader-programming` | `game-studio-polish` | 与引擎 shader 主题交叉引用；three.js 部分改道 craft |

### A.3 类型主题（9）

类型主题只补「怎么建造」，设计钩子仍在 69 个既有 chipset 中；逐条映射见 §4.5。读法固定为：先 `game_studio_artifacts` 的 `view: reference`、`reference: genre:<slug>` 读 chipset，再读 `references/genres/<topic>/guide.md`。

### A.4 工作流主题（5）

| 主题 | 工作室归属 | 备注 |
|---|---|---|
| `game-docs` | `game-studio-design` | GDD/文档步骤合流；不新增强制文档 |
| `game-jam` | `game-studio-start` | 时限与范围裁剪，接 `game-studio-cut` |
| `prototype-fast` | `game-studio-start` | 接 `game-studio-prototype` 的首个可玩版本 |
| `steam-publish` | `game-studio-release` | K7：重写权限段；接 `check_steam_build.py` |
| `itch-publish` | `game-studio-release` | butler/上传清单；发布动作仍需用户批准 |

### A.5 不接清单

| 上游 | 处理 |
|---|---|
| `router` | 正文不接；指纹与消歧并入 `workspace-context` 与 `game-studio-engine`，路由表丢弃 |
| `threejs-scene-setup`、`threejs-gltf-loading`、`threejs-materials-lighting` | 不接；three.js 实现走既有 `threejs-game-director` 与 `skill-threejs` |
| `agents/openai.yaml`、技能内 `README*`、仓库级 `docs/`、`evals/`、`tests/`、`scripts/`、`.github/`、`.claude-plugin/` | 不接；仓库级工具只在同步脚本里运行 |
| 赞助、banner、站点生成器、marketplace 清单 | 不接 |

### A.6 检查器（5）

见 §4.6。落点：`check_godot_project.py`、`check_unity_project.py` → `game-studio-engine/checks/`；`check_docs.py` → `game-studio-design/checks/`；`check_unity_build_size.py` → `game-studio-polish` 引用、脚本放 engine checks；`check_steam_build.py` → `game-studio-release/checks/`。

## 附录 B：F1 落地记录（2026-12-13）

已落地：

- `assets/implementation-kit/`：76 个主题、220 个上游文件、14 个家族索引 README、1 个入口技能；`upstream/` 带 Apache-2.0 `LICENSE`/`NOTICE`、`catalog.json`、`upstream.json`、`MODIFICATIONS.md`、`KNOWN-ISSUES.md`。
- 第三个 provider `dsh-game-studio-implementation`，只发布 `game-studio-implementation` 一条目录项，署名 `gamedev-skills/awesome-gamedev-agent-skills`。
- `scripts/sync-implementation-kit.mjs`：从固定提交重建整棵 kit，`--check` 与已提交树逐字节一致；保留手写的入口与 `KNOWN-ISSUES.md`。
- K8 引用改写落在 4 个 guide（`game-docs` 的 `$router` → `$game-studio`；`pixijs-rendering`、`shader-programming`、`create-game-assets` 的 three.js 名字 → `threejs-game-director`）；主题目录内没有 `SKILL.md`。
- 测试：新增 `tests/implementation-kit.spec.ts`（5 条）；`composition`、`skill-bodies`、`studio-routing` 更新为 30 条目录；包内 28 个测试文件全部通过（103 passed / 1 skipped）。
- 文档：包 README 双语、`MIGRATION.md`、`packages/skill/README*`、根 README 已更新。

F2（检测与视图，2026-12-13 部分落地）：

- `src/engine-detection.ts`：12 个检测身份、10 个 profile 家族、tier A/B、逐家族版本来源与 6 类消歧规则；`detectEngines` 只读工作区根级与配置级文件。
- `workspace-context.ts` 改用同一份检测（`Web` 仍按家族显示）；`artifact-tool.ts` 的 `view: engine` 在配置之前报告检测到的引擎、证据、tier 与版本来源；`game-studio-engine` 增加检测协议一节。
- 测试：`engine-detection.spec.ts`（5 条，覆盖 12 个指纹、6 类歧义与 Web 多渲染器）、`workspace-context` 增加 Ebitengine 工作区、`artifact-scan` 断言 Godot + Ebitengine 并存时的报告。
- `project.yaml` 扩型（同日）：`Engine` 联合类型扩到 10 个家族；tier B 六个家族可被记录，但没有原生命令或 coherence，引擎视图明确标注并向配方库要命令；tier A 的 profile/命令/预算/检查不变。

F3（检查器，2026-12-13 落地）：

- 5 个只读 Python 检查器随包：`assets/game-studio-engine/checks/`（Godot 工程、Unity 工程、Unity 包体）、`assets/game-studio-design/checks/`（文档结构）、`assets/game-studio-release/checks/`（Steam 构建），各带 README 说明退出码与来源（Apache-2.0）。
- K1 修复：Godot 检查器把缺失的 `preload()` 目标记为 error（`load()` 仍是 warning）；K5 修复：`asset_report.py` 对全透明图报 content bounds 为空。K5 通过同步脚本的内置修正重放，重建后 `--check` 仍逐字节一致。
- 测试：`checks.spec.ts` 5 条 fixture（Godot preload、透明 PNG、Steam 无 depot、docs `--strict`、Unity `--help`）；无 Python 时 skip，不记为通过。
- 技能指针：engine / design / release 三个技能正文指向各自的 `checks/`。

F4（内容修正与文档，2026-12-13 落地）：

- K2/K3/K4/K6、K7 正文权限段、C1–C4 以 `upstream/overrides/` 全文件替换随包修好；覆盖 10 个主题、13 个 override 文件（含 manifest、来源与许可记录、`asset_report.py` 与 kit 内 Godot 检查器）；另有 3 篇 guide 因 K8 引用改写标记为 modified。
- C5 保留为已披露漂移：`KNOWN-ISSUES.md` 把 K1–K7 与 C1–C4 标为 fixed，C5 标为 open，并写明快照早于 Godot 4.8 / Phaser 4.3。
- 测试：`corrections.spec.ts` 10 条，断言修正文本、manifest schema 2 与 override 覆盖记录；`checks.spec.ts` 覆盖 K1/K5/K7 的 fixture。
- 文档：`docs/user/guide/game-studio.md`/`.zh.md` 增加「检测到的引擎与实现配方」一节；新增双语 Agent Note 与本条实现日志。

F1–F4 与 `project.yaml` 扩型全部落地。仍未做：C5 的逐版本复核。
