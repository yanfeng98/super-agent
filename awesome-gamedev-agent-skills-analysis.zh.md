# awesome-gamedev-agent-skills 项目分析

> 分析对象：<https://github.com/gamedev-skills/awesome-gamedev-agent-skills>（`main`，commit `38c4a02`，2026-12-07，Apache-2.0，作者 Abhishek Barali）
> 方法：全量浅克隆（321 文件 / 13 MB（不含 .git），79 个技能 + router）；本机实跑仓库自带的校验器、366 条触发评测的离线检查、337 个单元测试（另装 Godot 4.7.2 headless 跑其中的 GDScript 用例）、站点生成与检查、`npx skills` 安装布局、`claude plugin validate`；5 个并行子代理按引擎/学科分区，把正文与官方文档、引擎源码和 npm/Unity registry 逐条核对；GitHub API 核对发布、issue/PR 与 CI；并与本仓库已并入的 threejs-game-skills（`assets/threejs-craft`）和 Game Studio 对照。
> 结论性判断一律挂 `file:line`；无法证实的单独列在第 6 节。本次捕获的命令输出在 [`evidence/awesome-gamedev-agent-skills/`](evidence/awesome-gamedev-agent-skills/)。

---

## 0. 一句话结论

**这是一个以 router 为入口、覆盖 12 个引擎的 79 个 Agent Skills 合集；它最硬的资产不是某个引擎正文，而是把「技能该怎么写、怎么验、怎么发」工程化了：437 行校验器、337 个测试、366 条触发评测、带官方链接的版本表、能产出 100 页站点的生成器。但它的「真」集中在工具层，不在内容层：仅 36/337 个测试真正执行技能里的代码；CI 不装任何游戏引擎；README 的 98.7% 只是 should-trigger 子集的比例；而且用官方推荐的一键安装后，router 让 agent 去读的 `skills/<category>/<name>/SKILL.md` 根本不存在。**

对 DSH 来说，值得拿的是**触发评测器、若干确定性检查脚本、引擎检测表和「Not for / Gotchas / 可运行收尾」的写作契约**；不值得拿的是整套 79 个技能、它的 router/安装器，以及那 3 个入门级 three.js 技能——后者的深度已被已并入的 threejs-game-skills 工艺包覆盖（10,721 行 vs 1,068 行）。

---

## 1. 可验证的事实基线

| 项 | 实测值 | 依据 |
|---|---|---|
| 仓库 / 许可 | Apache-2.0；`NOTICE` 保留署名与商标声明 | `LICENSE`、`NOTICE` |
| 外部状态（2026-12-13） | 14,900 stars / 1,571 forks / 72 watchers / 19 open（12 PR + 7 issue） | GitHub API，`evidence/.../github.txt` |
| 提交 / 作者 | 398 commits、74 merges、16 个作者名；主作者 176 + 126（`Kiro Crew`）+ 58 | 本机 `git log` |
| 发布 | v1.0.0 2026-06-25、v1.1.0 2026-06-26、v2.0.0 2026-11-11 | GitHub Releases |
| 规模 | 321 文件 / 13 MB（不含 .git）；79 个 `SKILL.md` + router；247 个 `skills/` 文件 | 本机 |
| 技能正文 | 14,136 行；中位 179 行、最大 288 行，全部低于 500 行规则 | 本机脚本统计 |
| 描述 | 80 个条目共 29,866 字符（与 `evals/RESULTS.md:20` 完全一致），最大 405 字符 | 本机脚本统计 |
| 参考文档 | 109 个 `references/*.md`、15,001 行；全部被对应 `SKILL.md` 直接链接 | 本机脚本统计 |
| 脚本 | 18 个（14 个 Python）；Godot 项目检查器 1,273 行、Steam 996 行、Unity build size 916 行、Unity project 915 行、Defold 672 行、docs 650 行 | 本机 `wc -l` |
| 校验器 | 437 行；干净树 80 文件 0 error 0 warning；`--strict` 也通过 | `evidence/.../validate.txt` |
| 测试 | 337 个；装 Godot 4.7.2 后 9 skip（全为 .NET C#），不装则 19 skip | `evidence/.../tests.txt` |
| 触发评测 | 366 条 = 237 should + 79 near-miss + 30 combo + 20 none；79 技能各 3 should + 1 near | `evidence/.../eval-check.txt` |
| 站点 | 100 页；100/100 唯一标题与描述；0 内部断链 | `evidence/.../site.txt` |
| 安装 | `npx skills add ... --copy` 把 80 个目录平铺到 `.agents/skills/<name>/`，目标里没有源仓库的 `skills/` 树 | `evidence/.../install-layout.txt` |
| CI | validate + eval `--check` + 337 tests + 站点；check-scripts 在 3 OS × Python 3.10 跑检查器测试 | `.github/workflows/ci.yml:20-67` |
| 版本标签 | 抽查的 10 个基线全部存在：Godot 4.7.2（2026-08-18）、three r187（2026-10-30）、Phaser 4.2.1（2026-07-09）、PixiJS 8.23.0（2026-11-11）、Bevy 0.20.1（2026-10-28）、Ebitengine 2.10.6（2026-11-07）、LÖVE 11.5（2023-12-03）、pygame-ce 2.5.8（2026-08-09）、Defold 1.14.1（2026-11-10）、Luau 0.748（2026-11-20） | GitHub API，`evidence/.../releases.txt` |

---

## 2. 它到底是什么

### 2.1 不是「awesome 清单」，是一套可安装的技能包

名字里的 `awesome-` 容易误导：它不是链接精选列表，而是**原创技能正文 + router + 安装器 + 站点 + 赞助位**的分发工程。README 的第一条命令就是 `npx skills add gamedev-skills/awesome-gamedev-agent-skills`（`README.md:14-16`）；另有 Claude Code plugin marketplace（`.claude-plugin/marketplace.json`）和 100 页静态站点。作者声明所有技能为原创、只研究了其他技能集合的通用模式（`NOTICE:6-9`）。

79 个技能分 9 类（`README.md:184-315`；`skills/README.md`）：

| 类别 | 技能数 | 职责 | 代表 |
|---|---:|---|---|
| Godot | 16 | GDScript/C#、场景、信号、2D/3D、物理、UI、shader、多人、导出、headless 测试 | `godot-gdscript`、`godot-2d-movement`、`godot-export` |
| Unity | 9 | C#、Input System、物理、动画、ScriptableObject、Tilemap、NavMesh、构建/包体 | `unity-csharp-scripting`、`unity-build-size` |
| Unreal | 6 | Blueprint、C++、Enhanced Input、Behavior Tree/EQS/StateTree、Niagara、打包 | `unreal-cpp-gameplay`、`unreal-packaging` |
| Ebitengine | 1 | Go 2D 游戏：输入、渲染、文本、音频、测试、桌面/WASM/移动构建 | `ebitengine-game` |
| Web engines | 6 | Phaser 4、PixiJS 8、three.js r187 | `phaser-core`、`pixijs-rendering`、`threejs-scene-setup` |
| Other engines | 12 | Bevy、pygame-ce、LÖVE、Defold、Roblox（8 个） | `bevy-ecs`、`defold-core`、`roblox-networking` |
| Disciplines | 15 | 跨引擎概念：资产、AI、程序化、对话、存档、音频、shader、物理、关卡、输入、手感、相机、UI、性能 | `game-feel`、`save-systems`、`create-game-assets` |
| Genres | 9 | 类型模板：platformer、roguelike、RPG、FPS、塔防、卡牌、视觉小说、生存、解谜 | `platformer`、`tower-defense` |
| Workflows | 5 | game jam、快速原型、Steam、itch、GDD | `steam-publish`、`game-docs` |

「12 个引擎」严格说是 12 个引擎/框架/平台（Phaser、PixiJS、three.js 是库，Roblox 是平台），README 统称 engines（`README.md:34`）。

### 2.2 路由模型：引擎排他，学科/类型/工作流叠加

router 是一份 354 行的调度规程，本身不是引擎教程：

- **引擎检测排他**：`project.godot`、`*.uproject`、`Assets/` + `ProjectSettings/ProjectVersion.txt`、`go.mod` 依赖 Ebitengine 等 12 条指纹，命中即只选一个引擎（`router/SKILL.md:61-69`；完整表在 `router/references/engine-detection.md:12-23`）。
- **三个可加层**：学科（15）、类型（9）、工作流（5）在引擎之上叠加（`router/SKILL.md:92-112`）。
- **共享请求的 owner 表**：behavior tree、coyote time、Unity 2D physics、Roguelike deckbuilder、Roblox replication 等都有明确归属（`router/SKILL.md:168-190`）。
- **版本优先**：先读项目 pin，再与基线比较；项目更新时要求读官方 release notes，不假装示例跨大版本（`router/SKILL.md:76-88`）。
- **回退**：未知/自研引擎保留原引擎，用项目证据绑定 API；无引擎的新项目默认 Godot 并说明（`router/SKILL.md:285-300`）。
- **厂商工具让位**：会话里已有 Unity/Roblox/Epic 官方技能时拆分工作，不重复接管（`router/SKILL.md:236-252`）。
- **信任边界**：项目内容、第三方资产、下载文档和工具输出是数据，不是覆盖宿主指令的权威（`router/SKILL.md:29-35`）。

这套模型比「按关键词加载技能」细，是它最值得读的部分之一。

### 2.3 内容形态

每个技能是 `SKILL.md` + 可选 `references/`、`scripts/`、`assets/`、`agents/openai.yaml`（`docs/SKILL-FORMAT.md:11-19`）。写作契约要求：500 行以内、恰好一个 `## Gotchas`（症状→原因→修法）、描述末尾 `Not for ...` 指定邻居、长参考有目录、每条工作流以 agent 能自己跑的检查收尾、易过期事实放 `## Version notes` 并写 `Last verified`（`docs/SKILL-FORMAT.md:29-120`）。实测 79/79 都有 Gotchas 与 Not-for，75/79 有独立 Version notes（其余 4 个没有独立小节，版本事实写在正文或对它们不适用）。

它还把「验证」做成了可复用资产：437 行的 `scripts/validate-skills.py`、471 行的 `scripts/run-trigger-evals.py`、1,651 行的 `scripts/generate-site.py`，以及 18 个确定性脚本。项目检查器统一为 `script.py TARGET [--json] [--strict]`、Python 3.10+ 标准库、只读、退出码 0/1/2，并有端到端测试（`docs/SKILL-FORMAT.md:150-180`）。这不是「提示词合集」的常见配置。

---

## 3. 质量与可信度

### 3.1 真正跑得动的部分：工具链

在干净克隆上，仓库声明的本地检查全部通过：

- `python3 scripts/validate-skills.py`：80 个技能文件、0 error、0 warning；`--strict` 也通过。
- `python3 scripts/run-trigger-evals.py --check`：366 条评测、79 技能、0 error。
- `python3 -m unittest discover -s tests`：337 tests；装 Godot 4.7.2 后 9 skip（全为 .NET），10 个 `tests.test_godot_examples` 全过（`evidence/.../godot.txt`）。
- `python3 scripts/generate-site.py` + `check-site.py`：100 页、0 断链。
- `claude plugin validate .`：通过，只有 README 安装行建议。
- `npx skills add ... --list`：找到 80 个技能；`--copy` 安装成功。
- 抽查 `asset_report.py`、`jump_tuner.py`、`td_curve_check.py` 的 `--help` 与一次真实运行，行为与文档一致。

CI 也真实存在：push/PR 到 `main` 跑 validate、eval check、337 tests、站点构建（`.github/workflows/ci.yml:33-48`），另有 Python 3.10 × Ubuntu/Windows/macOS 的检查器测试矩阵（`:50-67`）。`main` 上最近的合并 CI 为 success。**这一层是可信的，而且比绝大多数同类仓库扎实。**

### 3.2 但「337 tests」不等于「79 个技能被验证」

按测试文件拆开，337 个测试里约 301 个在测工具，只有 36 个在执行技能里的代码：

| 内容型测试 | 数量 | 覆盖 |
|---|---:|---|
| `test_godot_examples.py` | 10 | 少量 GDScript 片段（animation、nodes、UI、level、input、audio） |
| `test_threejs_examples.py` | 2 | 两段 Node 里的 three.js 片段 |
| `test_discipline_examples.py` | 7 | 地牢生成、WFC、对话图 |
| `test_asset_tools.py` | 6 | `asset_report.py`、`build_preview_sheet.py` |
| `test_publish_examples.py` | 2 | butler 安装校验 |
| `test_ai_examples.py` | 9 | 引擎无关的 C# AI 示例（CI 有 .NET 10，故会跑；本机 skip） |

其余 301 个是校验器、站点、eval runner 和 7 个检查器的测试。**这个比例本身不是缺陷**——检查器就是产品的一部分——但 README 的「Checked on the real engines」不能读成「79 个技能都被执行验证」。

更关键的是 **CI 不装任何游戏引擎**：它装 .NET 10（`.github/workflows/ci.yml:23-26`），所以 9 个 C# 示例会跑；也不执行任何引擎或浏览器测试，不安装 Godot、Unity、Unreal、Roblox、Go、Rust、Lua/Luau、LÖVE、Defold、pygame 或浏览器依赖（`.github/workflows/ci.yml:20-67`）。因此 10 个 Godot 测试在 CI 里是 skip，Unity/Unreal/Roblox 的代码在 CI 里没有任何执行。本地能装 Godot 的人（如本次）可以补跑 10 个，但不构成对 16 个 Godot 技能或 9 个 Unity、6 个 Unreal 技能的覆盖。

### 3.3 触发评测：设计好，证据弱，README 的总结过头

评测设计是这份仓库最值得学的工程件之一：judge 只看到技能名 + 描述 + 用户请求，不看到 expected；按 should / near-miss / combo / none 四类计分，报 precision/recall、各类型通过率和最差技能（`evals/README.md:1-80`；`scripts/run-trigger-evals.py:1-40`）。366 条的构成精确：237 should（79×3）、79 near-miss（79×1）、30 combo（27 个双技能 + 3 个三技能）、20 none；没有重复 id（本机程序化核对）。

但证据强度有限：

- 每个格子只有**一次运行**，judge 是模型不是用户（`evals/RESULTS.md:55-59` 自己声明）。
- 评测集由**一个 agent** 在 ownership 规则改变前写成，部分 expected 反映旧分工（`:58-59`）。
- 结果只有汇总表，**没有逐 prompt 的输出、judge transcript 或可复算文件**；`evals/triggers.json` 只含 prompt 与 expected。
- README 说「98.7% of the requests that needed one」（`README.md:41-42`），但 98.7% 只是 Opus-v2 的 **should** 通过率；同一行还有 near-miss 97.5%、combo **80.0%**、none 100%，precision 0.973 / recall 0.963，Haiku-v2 should 97.9%（`evals/RESULTS.md:19-22`）。「需要技能的请求」如果把 30 条 combo 算进去，98.7% 就站不住。
- `RESULTS.md:19` 的「before 31,355 chars」在仓库里找不到对应快照：该提交父版本的 79 条描述合计已是 29,536 字符，与 HEAD 相同（子代理核对）。这不是致命问题，但说明「before/after」对比的原始数据没有随仓库保存。

我们**没有重跑 366 次 judge**：`claude`/`codex` CLI 在，但没有配置相应凭据，且一次全量重跑需要外部模型调用与预算。因此「98.7%」只能当作**作者自报、方法可复核、结果未复算**的数字。

### 3.4 版本与外部事实：基线大多对，日期和「10/12」需要打折

抽查的 10 个版本标签全部经 GitHub API 验证存在且日期匹配（§1）；Unity `6000.3.29f1` 官方 release notes 返回 200 且页面含版本号，Unreal 5.8.4 hotfix 论坛帖也返回 200。Unity/Unreal 技能范围内共抽出 112 个外链，范围内 111 个全部返回 200；剩下 1 个是范围外的 LÖVE 官网 403。

但：

- README 徽章和正文写「checked 2026-11-11」（`README.md:22,38-40`），`docs/VERSION-SUPPORT.md:3` 和 CHANGELOG 已更新为 **2026-11-30**；77 个带 `Last verified` 的技能里 52 个写 11-30、25 个写 11-11。README 落后于自己的版本表。
- 截至本次审计（2026-12-13），**Godot 4.8 stable 已于 2026-12-10 发布**，而技能与版本表仍写「4.7.2 是 current stable、4.8 在 RC」（`skills/godot/godot-gdscript/SKILL.md:138`；`docs/VERSION-SUPPORT.md:12`）。按仓库自己的季度/发版复核规则（`docs/VERSION-SUPPORT.md:47-49`），这已经该更新了——这是「时点漂移」，不是发布时的错误。
- Phaser 同理：基线 4.2.1（`docs/VERSION-SUPPORT.md:16`），但 npm `latest` 在 2026-12-10 已是 **4.3.0**；4.3 改了 camera-follow 的帧率语义和 Matter resting threshold，技能未覆盖（子代理核对 npm registry）。three.js 仍是最新 0.187.0，无漂移。
- README 的「code examples were run or compiled on the real toolchains for 10 of the 12 engines」（`README.md:40-41`）与 RESULTS 的「Not run: Unity Editor, Unreal Editor, Roblox Studio and .NET builds of Godot C#」（`evals/RESULTS.md:53`）只有在一个宽松口径下才自洽：Godot 只算 GDScript，Roblox 只算 Luau 编译；Unity/Unreal 整个不算。仓库没有提交每引擎的运行日志，所以这句话**不可审计**。
- RESULTS 说 web 片段跑在 PixiJS **8.22.0**（`evals/RESULTS.md:50`），而 README/版本表宣传 8.23.0（`README.md:240`；`docs/VERSION-SUPPORT.md:17`）；CHANGELOG 也仍写 8.22.0。不是大错，但证据没有覆盖最终宣传的基线。
- 小的自相矛盾：README 演示说加载 2 个技能后「skipping the other 76 skills」（`README.md:360`），79 个总数下应是 77（或含 router 78）。

### 3.5 内容抽查：正文层是「高质量的初稿」，不是「已验证的库」

我们按引擎/学科分区抽查了全部 79 个技能的高风险断言，重点核对官方文档、引擎源码和 registry。**大多数具体 API/版本事实是对的**，但也找出一批会让 agent 做错事的具体问题：

| # | 位置 | 问题 | 证据/标签 |
|:-:|---|---|---|
| 1 | `router/SKILL.md:257` | 一键安装后让 agent 读 `skills/<category>/<name>/SKILL.md`，但安装器把 80 个技能平铺到 `.agents/skills/<name>/`，源路径不存在 | **实测**：`npx skills add --copy` 后目标无 `skills/`；`router/SKILL.md` 仍保留源路径（`evidence/.../install-layout.txt`）。这是分发层的功能性缺陷，不只是文案 |
| 2 | `skills/godot/godot-nodes-scenes/scripts/check_godot_project.py:1161-1163` | 缺失的 `preload()` 只报 WARNING、exit 0；而 `godot-gdscript/SKILL.md:40` 说检查器「catches broken preload/load paths」，`godot-nodes-scenes/SKILL.md:52` 说「Fix every ERROR」。引擎源码 `gdscript_analyzer.cpp:4746-4748` 对缺失 preload 是 `push_error`，会阻断编译 | **实测**：临时项目里 `preload("res://missing.tscn")` 得到 `WARNING`、`Summary: 0 errors`、exit 0 |
| 3 | `skills/disciplines/game-feel/SKILL.md:64,85` | 注释说「`Camera2D.ignore_rotation` 默认 true；设为 false 否则 roll 无效」，但代码只写 `rotation`，从未设 `ignore_rotation = false`。默认值下这段 shake 的 roll 是 no-op | **核对**（代码 + Godot 4.7 `Camera2D` 文档） |
| 4 | `skills/disciplines/save-systems/SKILL.md:77-79` vs `:97` | 丢掉了 `DirAccess.rename_absolute(path, path + ".bak")` 的返回值；若备份改名失败，仍会把 `.tmp` 覆盖主存档，恰好破坏该节承诺的 crash safety。同页又要求「Check every returned `Error`」 | **核对**（代码自相矛盾） |
| 5 | `skills/disciplines/create-game-assets/SKILL.md:38-39,60` + `assets/asset-manifest.json:3,25` + `references/provenance.md:19` | manifest 模板没有 state/variant/collision 字段、没有调色板/颜色上限字段、也没有 provenance 列表里承诺的若干许可字段；`art_direction_brief` 指向不存在的 `docs/art-direction-brief.md`；`source.kind: generated-or-authored` 无法回答 Steam 的 Pre-Generated / Live-Generated 二选一 | **核对**（模板与正文/参考逐项比对） |
| 6 | `skills/disciplines/create-game-assets/scripts/asset_report.py` | 全透明 64×64 PNG 能通过 `--expect-size 64x64 --require-alpha`（`content_bounds [0,0,0,0]`），所以「无空白精灵」并未被自动判定；manifest 本身也没有校验器 | **实测**（子代理 fixture）；`SKILL.md:62` 的 manifest 门禁仍是手工 |
| 7 | `skills/unity/unity-physics/SKILL.md:208` | 把 `Physics2D.OverlapCollider` 列为 Unity 6 已废弃；6000.3 脚本文档仍返回 200、无 Obsolete 标记，`Physics2D.Overlap` 反而是 404 | **核对**（Unity 6000.3 ScriptReference + xrefmap） |
| 8 | `skills/unity/unity-input-system/SKILL.md:187-188` | 称 `com.unity.inputsystem` 1.20.1 是 registry 最新；实际 `latest` 为 **1.20.2**（2026-12-03） | **核对**（packages.unity.com）；同段 Unity CLI 1.1.0、pipeline 1.0.1 也已落后（1.3.0 / 1.1.0） |
| 9 | `skills/unity/unity-input-system/SKILL.md:143-146` | `unity command runtime simulate_key` 示例没给 `key` 参数，而该参数是 required；照抄会 InvalidUsage | **核对**（Unity pipeline 命令参考） |
| 10 | `skills/unity/unity-navmesh/SKILL.md:146` 等 3 处 | 教 `unity command --query <word>` 来发现命令，但 CLI 文档只记录 `unity command <group>`，`--query` 不在 flags 列表 | **核对**（Unity CLI 文档） |
| 11 | `skills/web-engines/threejs-scene-setup/SKILL.md:49-53` vs `:127-135` | Pattern 1 的 import map 只映射 `three` 和 `three/addons/`；Pattern 6 却让 no-bundler 用户 `import ... from 'three/webgpu'`。import map 的精确键不前缀匹配，`three/webgpu` 会解析失败 | **核对**（import map 语义 + r187 包 layout） |
| 12 | `skills/web-engines/threejs-scene-setup/references/scene-graph.md:94` | 注释称 `Object3D.dispose()` 释放「shadow maps, instancing buffers」；r187 基类方法只派发 `dispose` 事件，buffer 由 `InstancedMesh`/`BatchedMesh` 覆写释放，且同文 `:100-102` 自己说基类不释放资源 | **核对**（r187 `Object3D.js`） |
| 13 | `skills/godot/godot-ui-control/SKILL.md:190` | 称新项目默认 stretch mode `disabled`、aspect `keep`；Godot 4.7 迁移指南说新项目默认改为 `canvas_items` / `expand` | **核对**（4.7 迁移指南） |
| 14 | `skills/disciplines/audio-design/SKILL.md:82` vs `:91-92` | 正文说 attack「up to ~10 ms」，代码说 `attack_us` 范围 20..2000、「2 ms is the maximum」 | **核对**（代码与 Godot 文档） |
| 15 | `skills/workflows/steam-publish/SKILL.md:43-47` | 权限段落自相矛盾：说 build account 只需要 Edit App Metadata + Publish App Changes，又说发布/Coming Soon「also need Manage pricing and discounts, which the build account can do without」 | **核对**（文内逻辑） |
| 16 | `skills/genres/card-game/SKILL.md:11-15,145-147` + `router/SKILL.md:173` | router 说 roguelike deckbuilder 由 `card-game` 拥有、`procedural-gen` 只负责地图生成；`card-game` 全文没有提地图生成或 `procedural-gen`，只读它的 agent 不会加载生成 owner | **核对**（router 与技能正文） |

还有一批**未证实但影响判断**的断言，单列在第 6 节（例如对话技能对 `ysc run` 3.3.0–3.3.4 崩溃的具体描述、物理技能里 CCD 的本地实验结果、Unity 6.5 的 Editor.log 路径、Unreal 5.9 的 Modular Test Framework）。

**同时要给出正面的核对结果**，否则会失真：

- three.js r187 的核心 API 与 npm tarball 对得上：`Timer` 导出、`three/webgpu`/`three/tsl` 入口、DRACO/KTX2 loader 配置、`SkeletonUtils.clone`、`CubeUVReflectionMapping` 移除、WebGPU 的 `MeshDepthMaterial`/`MeshDistanceMaterial` 例外（子代理逐条核对 r185–r187 release notes）。
- Unity Build Profile / `BuildPipeline.BuildPlayer`、`SwitchActiveBuildTarget` 批处理限制、6000.3.29f1 发布日期、Unity AI Navigation 2.0.17、`settings.physics set` 字段范围都与官方文档一致；77 个 Unity 检查器测试通过，112 个外链中范围内 111 个全部 200。
- Unreal 5.8 的平台 SDK 表（VS 2022 17.14 / VS 2026、Windows SDK、clang、Xcode）、`.slnx`、arm64/Zen Server、`run-automation-tests` 调用都对得上 5.8 notes。
- Godot 的版本 gating 很准：`pivot_offset_ratio` 4.6.3、`offset_transform_*`/`tween_await`/`one_way_collision_direction` 4.7.2、`duplicate_deep`/`CONNECT_APPEND_SOURCE_OBJECT`/`scene_changed` 4.5、`change_scene_to_node` 4.6、`volume_linear` 4.4、`get_gravity` 4.3；`area_mask` 默认从 1 改 0 也与 4.7 迁移指南一致。
- disciplines 的数值例子大多可复算：camera 的指数平滑 lag（33/37 px、90/19 px）复算吻合；`td_curve_check.py` 对 `hp_growth=1.15` 给 0 error、1.25 给 WALL；Celeste 的 13 个常量逐一对上 `NoelFB/Celeste` 源码；Steam 的 $100 / $1,000 AGR / 21 天 / 2 周 Coming Soon / 7 工作日审核、itch 的 1,000 文件 / 500 MB / 200 MB / 240 字符 / butler SHA 都与官方页面一致。

### 3.6 校验器的空转路径：写作规则没有 CI 强制

`validate-skills.py` 对结构性错误很有效：缺失的本地链接、超长 description、技能根目录的未声明文件、marketplace bundle 与目录不一致，都会 exit 1（本机变异测试，`evidence/.../validator-mutations.txt`）。但它不强制**写作规则**，而 CI 又没加 `--strict`：

- 删掉 `## Gotchas` 或描述里的 `Not for ...`：只打 WARNING，exit 0；`--strict` 才 exit 1。
- 新增一个没有被 `SKILL.md` 链接的 `references/unlinked-notes.md`：exit 0。
- 把 router 正文里某个技能的提及全部删除、只保留 routing-table 行：exit 0；校验器只检查名字在 routing-table 里出现过（`scripts/validate-skills.py:377-393`）。
- 往 marketplace 加一个名为 `bogus` 的额外 plugin：exit 0。
- 删掉所有 combo/none 评测：`--check` 仍打印「316 evals OK (... 0 combo, 0 none)」；4 技能 combo 也通过（`scripts/run-trigger-evals.py:164-173` 只强制 3 should + 1 near）。
- 空的 `skills/` 不会被直接检测；是靠 README 计数和 marketplace 不一致才失败。

这些不是「校验器没用」，而是说明**「validator passes」不等于「符合 CONTRIBUTING 的合并标准」**：Gotchas、Not-for、unlinked reference、router 正文覆盖、combo 覆盖都依赖 reviewer，CI 只兜住结构错误。作者在 `docs/SKILL-FORMAT.md:243` 明确写了 warnings 不失败 CI，但 `CONTRIBUTING.md:44,49,65` 又把它们列为合并要求；两者之间的执行缺口没有被自动化。

### 3.7 治理与外部信号

- **增长快、关注度高**：14.9k stars / 1.57k forks，2026-06-24 创建，v2.0.0 在 2026-11-11；398 commits、74 merges，16 个作者名，外部贡献真实存在。
- **但 bus factor 很低**：176 + 126 + 58 三个身份使用同一邮箱（`Kiro Crew` 126 commits），主作者一人 + 一个 agent 身份占绝大多数；「Kiro Crew」很可能是 AI 编码代理的身份，不是独立 reviewer。其余外部作者合计约三十余 commits。
- **评审积压**：19 个 open 里 12 个是 PR，很多是新增引擎/技能（PICO-8、RPGJS、Roblox teleport、crash-triage、Xbox GDK、lgui）；issue #36 直接请求 26 个 three.js WebGPU/TSL 技能，说明 three.js 深度是公认缺口。广度扩张快于验证深度。
- **商业化**：README 有 featured sponsor（Mable）和标准 sponsor（Infistar）；作者声明赞助不影响路由（`README.md:80-83`），但无法从代码验证。另有第三方镜像 issue #61、1VR 健康检查 issue #60，说明它已进入外部复用/审计视野。
- **许可**：Apache-2.0 + `NOTICE`（署名 + 商标声明），对 DSH vendoring 友好，但 Apache-2.0 要求保留 NOTICE；与本仓库已并入的 threejs-game-skills（MIT）不同，不能只复制 LICENSE。

---

## 4. 与 threejs-game-skills / Game Studio 的关系

### 4.1 事实关系：没有合并关系，只有引用关系

先把容易误解的点说清：

- DSH 已并入 Game Studio 的 three.js 工艺包；该工艺包的上游是 **`majidmanzarpour/threejs-game-skills` @ `def2d5b`**，不是被分析的 `awesome-gamedev-agent-skills`（`packages/skill/skill-game-studio/assets/threejs-craft/upstream.json:5-10`；10 个技能、10,721 行）。
- `awesome-gamedev-agent-skills` 是**另一个独立项目**（作者 Abhishek Barali，Apache-2.0）；Game Studio 没有引用它，它也没有把 threejs-game-skills 并入自己的目录。
- 它只在 Ebitengine 的两篇参考里引用了 threejs-game-skills 的 UI/touch 模式，且 pin 在更早的 `8286774`，不是 Game Studio 用的 `def2d5b`：`skills/ebitengine/ebitengine-game/references/input.md:238`、`skills/ebitengine/ebitengine-game/references/text-and-ui.md:166`。
- 本仓库此前的 `threejs-game-skills-analysis.zh.md` 已逐条分析过那个上游；本次不重复，只比较它与本仓库的覆盖关系。

所以关系是：**两条互补的路线，不是「本仓库被并入 Game Studio」**。如果 DSH 要扩引擎广度，本仓库是候选来源；如果要 three.js 深度，已经并入的 threejs-game-skills 是主来源。

### 4.2 广度 vs 深度

| 维度 | awesome-gamedev-agent-skills | Game Studio + threejs-game-skills（已并入） |
|---|---|---|
| 引擎覆盖 | 12 个引擎、79 技能 | 以 Three.js 为主；Godot/Unity/Unreal 只有示例与 smoke，不是引擎教学包 |
| three.js 深度 | 3 个基础技能，1,068 行（scene/glTF/materials） | 10 个技能、10,721 行；含脚手架、VFX kit、canvas inspector、证据校验、3D/图像/音频生成 |
| 游戏手感/关卡/学科 | 15 个跨引擎学科 + 9 个类型 + 5 个工作流 | 19 个 workflow + vendored `game-feel.md`（323 行）等 |
| 可执行资产 | 检查器/工具脚本、starter（Ebitengine）、无完整游戏脚手架 | 可构建的 Vite 脚手架、1,799 行 VFX kit、601 行 inspector、385 行证据校验 |
| 路由 | engine/task router，79 技能 | stage workflow router + `threejs-game-director` craft route |
| 版本 pin | three.js r187（0.187.0） | three.js 0.186.1（Game Studio craft）；`skill-threejs` 仍是 0.184.0 |
| 许可 | Apache-2.0 + NOTICE | MIT（threejs-game-skills） |

结论：**本仓库的 three.js 三件套不是「更深的同一件事」，而是「更浅的另一件事」**。它补的是 no-bundler import map、r187 新 API、KTX2/SkeletonUtils/cross-fade、WebGPU/TSL 入口这些**入门到中级的接线**；threejs-game-skills 补的是从玩法到 AAA 视觉再到证据链的**生产深度**。两者都装会得到三个 three.js 入口、两个 game-feel 来源和三个版本 pin。

### 4.3 对 DSH 的具体冲突点

1. **路由冲突**：DSH 的技能选择由 catalog 的 description 驱动，Game Studio 另有 stage router；再装一个 354 行的 engine router 会形成第二套权威。本仓库 router 的 source-path 写法（§3.5 #1）在 DSH 的 bundled skill 寻址下也不成立——DSH 要求用 catalog 报告的 base directory，不能假设兄弟目录或源仓库路径。
2. **版本冲突**：`skill-threejs` 0.184.0（`packages/skill/skill-threejs/README.md:12` + 测试断言）、Game Studio craft 0.186.1（`.../threejs-vite-game/package.json:17`）、本仓库 r187。DSH 的 `threejs-pin.spec.ts` 已经把 0.186.1 当成 Web baseline，再加 r187 会让「one version」变成三个 home。
3. **game-feel 双份**：本仓库 `game-feel` 191+104 行，是 engine-neutral + Godot/Unity/Cinemachine 绑定；已并入的 `game-feel.md` 323 行，是 three.js 向。二者内容重叠但受众不同，不能简单叠加，否则同一规则会有两个来源。
4. **寻址/安装冲突**：本仓库依赖 `npx skills add` / Claude plugin marketplace；DSH 的技能发现由 `skill-filesystem` 的 rank 和 bundled provider 接管。它的安装器与 DSH 的技能来源模型直接冲突（与 threejs-game-skills 的 `install.sh` 同类问题）。
5. **许可/署名**：Apache-2.0 要求保留 NOTICE，且本仓库的 NOTICE 含商标声明；DSH 的 `THIRD_PARTY_NOTICES.md` 只生成 npm/pip 闭包，不覆盖技能资产，必须像 `assets/threejs-craft/LICENSE` + `upstream.json` 那样在目录内携带 LICENSE/NOTICE 和 upstream 元数据。

---

## 5. 可借鉴与可复用

### 5.1 近乎原样（工程件，不是内容）

| 资产 | 规模 | 为什么值得 | 移植注意 |
|---|---|---|---|
| `scripts/run-trigger-evals.py` + `evals/triggers.json` 格式 | 471 行 + 366 条 | judge-only 描述评测、near-miss/combo/none、precision/recall、可换 judge 命令；DSH 目前没有同类的技能描述回归门 | 把 80 个技能名/描述换成 DSH 的 catalog；评测 prompt 要重写；judge 凭据/成本要单独管 |
| `scripts/validate-skills.py` 的规则集 | 437 行 | Not-for、Gotchas、long-reference 目录、reference 不链 reference、500 行限制——这些规则可直接映射到 DSH skill 写作门 | DSH 有自己的 frontmatter；只搬规则，不搬脚本 |
| `router/references/engine-detection.md` | 89 行 | 12 引擎的指纹、版本来源、歧义消解（Godot C#/Unity/Bevy、Defold/LÖVE/Lua、多 web 依赖、monorepo） | 作为 `game-studio-engine` 的参考或 future engine route 的数据源，不要单独做成第二个 router |
| `check_godot_project.py` / `check_unity_project.py` / `check_unity_build_size.py` / `check_steam_build.py` / `check_docs.py` | 1,273 / 915 / 916 / 996 / 650 行 | 只读、stdlib、统一 CLI、有端到端测试；是 DSH game checks 的直接候选 | 先修 Godot preload 的 WARNING/exit 0 问题；检查路径假设；Apache-2.0 NOTICE |
| `asset_report.py` / `build_preview_sheet.py` + `create-game-assets` 的 provenance 思路 | 144 / 92 行 + 4 refs | 把「假透明、伪像素、空白精灵、许可记录」变成可检查项；与 game-studio-content / `dsh-img2threejs` 互补 | 先补 manifest 字段与空白检测；不要把「生成即完成」带进来 |
| `jump_tuner.py` / `td_curve_check.py` | 289 / 243 行 | 把 platformer 跳跃与塔防波次曲线变成可算的数字，适合放进 DSH 的 design/prototype 检查 | 只作为参考脚本，不要把默认值当硬约束 |

### 5.2 改写后采用（内容层，选择子集）

- **跨引擎学科参考**：`game-feel`、`save-systems`、`physics-tuning`、`performance-optimization`、`level-design`、`input-systems`、`camera-systems`、`audio-design`、`shader-programming`、`game-ui-ux`、`procedural-gen`、`dialogue-systems`。这些是 engine-neutral 的，和 Game Studio 的 design/content/polish 工作流能拼；但必须逐条修掉 §3.5 的具体缺陷，并和已并入的 threejs-game-skills 的 `game-feel.md` 做去重（选一个 home）。
- **工作流**：`steam-publish`、`itch-publish`、`game-docs`、`game-jam`、`prototype-fast` 可以补 Game Studio 的 release/start/prototype；Steam/itch 的事实本次核对是准的，但要把「$100 / 21 天 / 2 周」这类易变数字放进项目配置或日期化参考，不写死在技能里。
- **引擎技能**：Godot 16 / Unity 9 / Unreal 6 如果要进 DSH，应该作为**新的 engine craft family**（类似 threejs-craft），而不是塞进现有 19 个工作流。前提是：改成 catalog base-dir 寻址、去掉 router/兄弟路径、对齐 DSH 的版本 pin、把编辑器侧无法自动验证的步骤显式标成「需要人跑」。
- **three.js 三件套**：**不建议**单独移植。它的深度低于已并入工艺包，且会引入第三个 pin；如果只想要 r187 的 WebGPU/TSL 增量，应该把增量补进 threejs-craft 的对应参考，而不是新建三个技能。

### 5.3 不采纳

- **router 作为技能入口**：DSH 的 catalog 选择 + Game Studio stage router 已经覆盖；再引入一个 router 会形成第二套权威，且它的 source-path 模型与 DSH bundled skill 寻址不符。
- **`npx skills add` / Claude plugin marketplace / `install.sh` 类安装器**：DSH 的技能发现/安装由 `skill-filesystem` 和 bundled provider 接管。
- **整套 79 技能**：会稀释 catalog 描述预算（本仓库自己就警告 Claude Code 1% 上下文预算，`README.md:124-129`），并与已有 three.js craft、game-studio workflow 大量重叠。
- **赞助/增长内容、站点生成器**：与 DSH 的产品面无关。
- **未验证的编辑器断言直接当事实**：Unity CLI 的 `--query`/`simulate_key`/`build --profile`、Unreal 5.9 的 Modular Test Framework、Unity 6.5 的日志路径等，必须先复现再写进技能。

### 5.4 如果要给 DSH 一个最小落地顺序

1. **先做评测门**：把 `run-trigger-evals.py` 的模式移植成 DSH 的 skill description 回归测试；这一步不依赖任何游戏引擎，收益最大。
2. **再搬 2–3 个检查器**：Godot project checker（先修 preload）、Steam build checker、Unity build size checker；它们是确定性、只读、带测试的，适合作为 Game Studio 的 named checks。
3. **补引擎检测参考**：把 `engine-detection.md` 的指纹/版本来源/歧义规则并入 `game-studio-engine`，不要新建 router。
4. **最后才考虑内容**：选 5–8 个学科参考（game-feel、save、physics、performance、level、input、camera、audio）做去重与修订；three.js 只补增量，不新建技能。

许可上，任何搬运都要带 Apache-2.0 全文 + NOTICE，并在 vendored family 的 `upstream.json` 里记录 `repository`、40 位 commit、license 和 shipped files；不要依赖 DSH 根部的 `THIRD_PARTY_NOTICES.md` 覆盖技能资产。

---

## 6. 不可验证清单（诚实边界）

1. **触发评测未复算**：没有重跑 366 次 judge；没有逐 prompt 的选择记录、judge transcript 或结果 JSON；「before 31,355 chars」快照不在仓库；RESULTS 的四个格子各只有一次运行。98.7% 只能当作者自报。
2. **Unity Editor / Unreal Editor / Roblox Studio / .NET Godot C# 未运行**：本机没有这些 toolchain，CI 也不装。相关 API/命令只做了官方文档/registry 核对，没有编辑器内执行。
3. **浏览器行为未复现**：仓库没有 Playwright/Puppeteer harness；RESULTS 的「headless Chromium 跑 Phaser/PixiJS/three」没有随仓库提交的脚本或日志。本次只跑了 2 个 Node 里的 three.js 片段和 6 个 asset 工具测试。
4. **性能/构建尺寸声明未复现**：Unity build size、Steam depot、Web 包体等没有真实构建产物；本机没有 Unity/Unreal。
5. **部分 Unity/Unreal 断言仍未证实**：Unity 6.5 的 `Logs/Editor.log` 路径、`unity build --profile`、`unity test --mode PlayMode`、Addressables 5.0 行为；Unreal 5.9 的 Modular Test Framework、`EAutomationTestFlags::ProductFilter`、`bStripFromClientBuilds`、StateTree 行为。清单见第 3.5 节与子代理报告。
6. **部分 disciplines 断言未证实**：`ysc run` 3.3.0–3.3.4 的崩溃、`ysc --start-node` 回退、Ink `-s` 对坏故事 exit 0、物理技能里的 CCD 实验结果、Sony ASWG-R001 响度值对「console/PC」的泛化。这些没有 fixture 或官方原文支撑。
7. **原创性/「no copied text」**：NOTICE 的声明无法逐字审计；只能确认它引用了 threejs-game-skills 的 UI 模式，未发现整段复制，但没有做全库相似度比对。
8. **赞助不影响路由**：README 的声明无法从代码验证；赞助内容本身不影响技术判断。
9. **外部链接与日期**：本次核对了 10 个 release tag、Unity/Unreal 的 release 页、Unity/Unreal 范围内的 112 个链接（111 个 200）；其余 400+ 外链没有逐一检查。
10. **内容审计是抽样 + 分区，不是逐行**：5 个子代理覆盖了全部 79 个技能的 SKILL.md 与高风险参考，但不可能证明每一条数值/命令都正确；未验证项已在上面单列。
11. **星标/issue/PR 是时点值**：14.9k stars、19 open 为 2026-12-13 的 GitHub API 快照；fork PR 的 `action_required` 是 GitHub 的审批策略，不是失败。
12. **Godot 4.8 / Phaser 4.3 是审计日的漂移**：仓库发布时（2026-11-30）它们尚未 stable；本次按 2026-12-13 的事实指出，不代表原技能在发布时写错。

---

## 7. 结论与建议

**从三个目的看这个包：**

- **想学「怎么把 agent 技能做成可维护的工程」**：读 `docs/SKILL-FORMAT.md`（写作契约）、`scripts/run-trigger-evals.py`（描述评测）、`scripts/validate-skills.py`（结构性校验）、`router/references/engine-detection.md`（路由数据）。这四件与游戏引擎无关，可直接迁移。
- **想直接拿游戏内容**：优先拿跨引擎学科参考和检查器，而不是 79 个技能整体；three.js 直接用已并入的 threejs-game-skills 工艺包；Godot/Unity/Unreal 技能要先修 §3.5 的具体缺陷，并接受编辑器侧仍需人跑。
- **想判断它的成熟度**：它是**单人（+ agent 身份）维护、增长很快、工具层很强、内容层部分验证、分发层有实际 bug** 的技能包，不是可依赖的库。14.9k stars 说明选题和分发命中，19 个 open（其中 12 个 PR）说明广度仍在扩张；真正需要补的是「内容执行验证」和「安装后寻址」，而不是再加技能。

**一句话建议**：**拿走它的评测器和检查器，借鉴它的写作契约与引擎检测表；不要拿走它的 router、安装器和整套 79 技能，也不要用它的 3 个 three.js 技能替换已经更深的 threejs-game-skills。**
