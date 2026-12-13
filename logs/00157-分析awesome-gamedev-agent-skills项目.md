# 00157 — 分析 GitHub 项目 gamedev-skills/awesome-gamedev-agent-skills

- **日期**：2026-12-13
- **背景**：请求人给出 <https://github.com/gamedev-skills/awesome-gamedev-agent-skills>，要求分析它是什么、内容结构、质量与可信度、可借鉴与可复用之处（尤其与已并入的 threejs-game-skills / Game Studio 的关系），并区分实测结论与未验证项。这是一个跨 12 引擎、79 个技能的 Agent Skills 合集，14.9k stars，Apache-2.0，2026-06 创建。上一篇日志 00156 分析的是已并入 Game Studio 的 `majidmanzarpour/threejs-game-skills`；本次要回答的是**另一个独立项目**与它的关系，而不是重复 00156。
- **基线**：`main` 分支，最新提交 `38c4a02`（2026-12-07，398 commits、74 merges、16 个作者名、3 个 tag，最新 v2.0.0 / 2026-11-11）。
- **方法**：全量浅克隆（321 文件 / 13 MB（不含 .git））+ 本机实跑仓库自带的 validator、366 条触发评测的离线检查、337 个单元测试（另装 Godot 4.7.2 headless 补跑 10 个 GDScript 用例）、站点生成与检查、`npx skills` 安装布局、`claude plugin validate`；5 个并行子代理按 Godot / Unity+Unreal / Web+资产 / 学科+类型+工作流 / router+评测+文档分区，把正文与官方文档、引擎源码、npm/Unity registry 逐条核对；GitHub API 核对发布、CI、issue/PR；与本仓库 `assets/threejs-craft`（已并入的 threejs-game-skills）和 Game Studio 对照。
- **范围**：`awesome-gamedev-agent-skills-analysis.zh.md`（新，仓库根）、`evidence/awesome-gamedev-agent-skills/`（本次捕获）、`logs/00157`、`.dsh-superagent/pr/`（工单正文）。没有改动本仓库任何代码或配置。

## 1. 交付

| 产物 | 位置 | 内容 |
|---|---|---|
| 项目分析 | `awesome-gamedev-agent-skills-analysis.zh.md` | 8 节（0–7）：一句话结论、可验证事实基线、它到底是什么、质量与可信度、与 threejs-game-skills / Game Studio 的关系、可借鉴与可复用、不可验证清单、结论与建议 |
| 本次捕获 | `evidence/awesome-gamedev-agent-skills/` | validator / eval check / 337 tests+Godot / 站点 / release tags / GitHub 元数据 / 安装布局 / validator 变异测试 / plugin validate |
| 日志 | `logs/00157`（本文件） | 背景、基线、方法、关键发现、校验、边界 |

文档沿用仓库既有的第三方项目分析格式（[`threejs-game-skills-analysis.zh.md`](../threejs-game-skills-analysis.zh.md)、[`fable5-world-demo-analysis.zh.md`](../fable5-world-demo-analysis.zh.md)）：标题下标注对象与基线，结论挂 `file:line`，无法证实的单列一节。与 00156 的关系：**00156 的上游（threejs-game-skills）已经并入 Game Studio；本次对象不是它，也没有并入关系，只在 Ebitengine 参考里引用了它。**

## 2. 关键发现

| 结论 | 证据 |
|---|---|
| 工具层强：validator 437 行 + 337 tests + 366 条触发评测 + 站点生成，干净树全绿 | 本机实跑；`evidence/.../{validate,tests,site,eval-check}.txt` |
| 内容层弱：337 个测试里只有 36 个在执行技能里的代码，301 个在测工具 | 按测试文件统计；`test_godot_examples` 10、`test_threejs_examples` 2、`test_discipline_examples` 7、`test_asset_tools` 6、`test_publish_examples` 2、`test_ai_examples` 9 |
| CI 不装任何游戏引擎：它装 .NET 10，但 10 个 Godot 测试在 CI 始终 skip；Unity/Unreal/Roblox 无执行 | `.github/workflows/ci.yml:20-67`；本机装 Godot 后 337 tests、9 skip（全为 .NET） |
| 一键安装后 router 的路径失效（分发层实际 bug） | `npx skills add --copy` 安装 80 个平铺目录；`router/SKILL.md:257` 仍让 agent 读 `skills/<category>/<name>/SKILL.md`，目标里没有 `skills/` 树（`evidence/.../install-layout.txt`） |
| README 的 98.7% 只是 should 子集，不是整体 | `README.md:41-42` vs `evals/RESULTS.md:19-22`：should 98.7%、near 97.5%、combo **80.0%**、none 100%、precision 0.973 / recall 0.963；Haiku should 97.9% |
| 触发评测只有汇总，没有逐 prompt 输出；每格一次运行；「before 31,355」快照不在仓库 | `evals/RESULTS.md:55-59`；本机未重跑 366 次 judge（无凭据/预算） |
| 版本事实大多对：抽查的 10 个 release tag 全部存在且日期匹配；Unity/Unreal 112 个外链 111 个 200 | GitHub API、`evidence/.../releases.txt`；子代理核对 |
| 但 README 日期落后（2026-11-11 vs 版本表 2026-11-30），Godot 4.8 stable（2026-12-10）与 Phaser 4.3.0（2026-12-10）已出现，技能仍停在 4.7.2 / 4.2.1 | `README.md:22,38-40`；`docs/VERSION-SUPPORT.md:3,12,16`；GitHub/npm 查询 |
| 正文里有会让 agent 做错事的具体缺陷 | Godot 检查器把缺失 preload 当 WARNING/exit 0（实测）；`game-feel` 的 Camera2D roll 默认 no-op；`save-systems` 丢弃 `.bak` 改名返回值；`create-game-assets` manifest 字段与正文不符；Unity `Physics2D.OverlapCollider` 误标废弃；`three/webgpu` 不在 no-bundler import map 里；共 16 条见分析第 3.5 节 |
| validator 不强制写作规则，CI 也没加 `--strict` | 删 Gotchas / Not-for 只 WARNING；unlinked reference、router 正文删除、额外 plugin、删 combo/none、空 skills/ 都 exit 0（本机变异测试，`evidence/.../validator-mutations.txt`） |
| 它是独立项目，不是「被并入 Game Studio 的那个」 | Game Studio 的 `assets/threejs-craft/upstream.json` 指向 `majidmanzarpour/threejs-game-skills @ def2d5b`；本仓库只在 `ebitengine-game/references/input.md:238`、`text-and-ui.md:166` 引用它，pin 在更早的 `8286774` |
| 广度 vs 深度：本仓库 three.js 三件套 1,068 行，已并入工艺包 10 个技能 10,721 行 | 本机统计；两者都装会出现三个 three.js 入口、两个 game-feel、三个版本 pin（r187 / 0.186.1 / 0.184.0） |
| 可复用的是评测器、检查器、引擎检测表和写作契约，不是整套 79 技能 | `run-trigger-evals.py` 471 行；`check_godot_project.py` 1,273 行等；`engine-detection.md` 89 行；`docs/SKILL-FORMAT.md` |
| 治理：14.9k stars / 1.57k forks，但 176+126+58 三个身份同一邮箱（`Kiro Crew` 126 commits），bus factor 低；19 open 里 12 个是 PR，广度扩张快于验证 | GitHub API；`git log` |

## 3. 为什么值得写进日志

这个包对「agent 技能工程」的贡献，不是又多了一个游戏技能集，而是把三件通常靠自觉的事变成了仓库里的机制：

- **技能该怎么写**：`docs/SKILL-FORMAT.md` 的 500 行上限、Gotchas、Not-for、目录、可运行收尾、版本注记，加上 validator 的结构检查；
- **描述该怎么验**：`run-trigger-evals.py` 用 judge-only 的 should/near-miss/combo/none 计分，把「技能会不会被选中」变成可回归的数字；
- **项目该怎么查**：Godot/Unity/Steam/Defold 的只读检查器，统一 CLI、退出码与 fixture 测试。

而它的失效模式也很清楚：**凡是只写成「Checked / validated」而没有在 CI 里执行或提交日志的，都不能当已验证**。337 tests 主要证明工具，不证明 79 个技能；98.7% 是自报的模型评测；「10/12 engines」没有逐引擎日志；一键安装后的 router 路径甚至没有在发布前走过一遍。这和 00156 的结论是同一个规律的两个面：可执行判据可信，散文式验收会漂。

## 4. 对本仓库的直接用处

分析第 5 节给了三桶取舍，核心判断是：**本仓库的 three.js 深度已经由 00156 的上游覆盖，缺的是引擎广度、跨引擎学科和可复用的评测/检查器。**

- **近乎原样**：`run-trigger-evals.py` + 评测格式、`validate-skills.py` 的规则集、`engine-detection.md`、Godot/Unity/Steam/docs 检查器、`asset_report.py`、`jump_tuner.py`、`td_curve_check.py`。
- **改写后**：跨引擎学科参考（game-feel / save / physics / performance / level / input / camera / audio 等）、Steam/itch/game-docs/game-jam/prototype 工作流、Godot/Unity/Unreal 引擎技能（作为新的 engine craft family；先改 catalog base-dir 寻址与版本 pin）。
- **不采纳**：router 入口、`npx skills add`/Claude marketplace 安装器、整套 79 技能、3 个入门 three.js 技能（与已并入工艺包重复且引入第三个 pin）、赞助/站点生成器。

许可侧：本仓库 Apache-2.0 + `NOTICE`，与 threejs-game-skills 的 MIT 不同；搬运必须带 LICENSE 全文与 NOTICE，并在 vendored family 的 `upstream.json` 里记录 repository / 40 位 commit / license / shipped files。DSH 根部的 `THIRD_PARTY_NOTICES.md` 只生成 npm/pip 闭包，不覆盖技能资产。

## 5. 校验

| 命令 | 结果 |
|---|---|
| `python3 scripts/validate-skills.py` | 80 文件，0 error 0 warning，exit 0；`--strict` 也 0 |
| `python3 scripts/run-trigger-evals.py --check` | 366 evals（237 should / 79 near / 30 combo / 20 none），exit 0 |
| `python3 -m unittest discover -s tests`（无 Godot） | 337 tests，OK，19 skip（10 Godot + 9 .NET） |
| 同上，`GODOT_BIN=Godot 4.7.2` | 337 tests，OK，9 skip（全为 .NET）；10 个 Godot 示例测试全过 |
| `python3 scripts/generate-site.py` + `check-site.py` | 100 页，0 断链，exit 0 |
| `claude plugin validate .` | 通过（只有 README 安装行建议） |
| `npx skills add … --list` / `--copy` | 找到 80 个技能；安装为 `.agents/skills/<name>/` 平铺 |
| validator 变异（副本） | 缺链接/超长描述/未声明文件/marketplace 少技能 → exit 1；缺 Gotchas/Not-for、unlinked ref、router 正文删除、额外 plugin、删 combo/none → exit 0 |
| GitHub API | 14.9k stars / 1.57k forks / 19 open；3 releases；10 个 release tag 全存在 |
| Godot 检查器 fixture | 缺失 `preload()` 只报 WARNING，`Summary: 0 errors`，exit 0 |

## 6. 已知边界

- **366 次 judge 未重跑**：本机有 `claude`/`codex` CLI，但未配置对应凭据，也没有为一次全量评测投入预算；98.7% 只能当作者自报，方法可复核、结果未复算。
- **Unity/Unreal/Roblox Studio/.NET Godot C# 未运行**：本机与 CI 都没有这些 toolchain；相关命令只做了官方文档/registry 核对。
- **浏览器行为未复现**：仓库没有 Playwright/Puppeteer harness；RESULTS 的 headless Chromium 运行没有随仓库提交脚本或日志。
- **内容审计是抽样 + 分区**：5 个子代理覆盖了全部 79 个 SKILL.md 与高风险参考，但不可能证明每条数值/命令都正确；未证实项单列在分析第 6 节。
- **时点漂移**：Godot 4.8 / Phaser 4.3 在审计日（2026-12-13）已发布，发布时（2026-11-30）尚未 stable；这不代表原技能当时写错，但说明现在需要复核。
- **星标/issue/PR 是 2026-12-13 快照**；fork PR 的 `action_required` 是 GitHub 审批策略，不是失败。
