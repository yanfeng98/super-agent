# 00156 — 分析 GitHub 项目 majidmanzarpour/threejs-game-skills

- **日期**：2026-12-12
- **背景**：请求人给出 <https://github.com/majidmanzarpour/threejs-game-skills>，要求"分析这个项目"。这是一个单作者维护、3,694 stars 的 agent 技能包，用 10 个 skill 把"用编码 agent 做 three.js 浏览器游戏"从设计、玩法、AAA 图形、VFX、UI、调试、QA 一直排到托管资产生成。分析价值在于它把"视觉质量"降成了可执行判据，而且它自己就带着验证装置。
- **基线**：`main` 分支，最新提交 `def2d5b`（2026-12-10，16 个提交，单作者，MIT）。无 tag、无其他分支、无 CI。
- **方法**：全量克隆（100 文件 / 2.2 MB）+ 4 个并行子代理分区审阅技能正文、helper 脚本、VFX 代码、外部声明与本仓库对照；本机实跑四项维护者检查、独立生成并构建脚手架、连跑 3 次 Playwright、对 vfx-kit 做 strict 类型检查、用包自带的 inspector 与 evidence checker 走完整条证据链；在线核对 6 个 demo 站点与三家 provider 的官方文档。
- **范围**：`threejs-game-skills-analysis.zh.md`（新，仓库根）、`evidence/threejs-game-skills/`（本次捕获）、`logs/00156`、`.dsh-superagent/pr/`（工单正文）。没有改动本仓库任何代码或配置。

## 1. 交付

| 产物 | 位置 | 内容 |
|---|---|---|
| 项目分析 | `threejs-game-skills-analysis.zh.md` | 10 节（0–9）：一句话结论、可验证事实基线、它到底是什么、四样能跑的资产、技术准确性逐条核对、验证体系漏洞、声明与实现差距、与本仓库能力对照与采纳取舍、不可验证清单、结论与建议 |
| 本次捕获 | `evidence/threejs-game-skills/` | 脚手架 `active-play` 的 inspector 报告、截图与 manifest（本机 SwiftShader 上跑出） |

文档沿用仓库既有的第三方项目分析格式（[`fable5-world-demo-analysis.zh.md`](../fable5-world-demo-analysis.zh.md)、[`rust-anything-analysis.zh.md`](../rust-anything-analysis.zh.md)）：标题下标注对象与基线，结论挂 `file:line`，无法证实的单列一节。

## 2. 关键发现

| 结论 | 证据 |
|---|---|
| 最硬的资产是可执行物，不是 prompt | 脚手架 986 行 TS + VFX kit 1,799 行 + inspector 601 行 + `check_evidence.py` 385 行；本机构建、Playwright、类型检查、PASS 捕获、证据校验全绿 |
| 脚手架开箱可用但测试面窄 | 34 包、`vite build` 565.66 kB（gzip 143.92）、`playwright test` 连跑 3 次 `2 passed`；默认只测"canvas 非空白 + 前进 0.3 单位" |
| VFX kit 是真 strict-TS | 6 文件在 three 0.184 与 0.187 下 `tsc --noEmit` 均退出 0；注入错误可被捕获，非空转 |
| "默认 EffectComposer 是 8-bit" 不成立 | three 逐版本二分：0.152.2 无 `type`，**0.153.0 起默认 `HalfFloatType`**；该断言在三个文件里重复 |
| `isWebGL2` 分支是死代码 | r163 起 `WebGLCapabilities.js:119` 硬编码 `isWebGL2: true`；所谓"低端移动端回退"恒不生效 |
| "代码可直接粘贴、strict 干净"对 7/10 不成立 | 抽出 `game-feel.md` 全部 10 段逐一编译，只有 3 段能独立通过 |
| 无 CI，校验有空转路径 | 无 `.github/`；`check-python-syntax.py` 无参退出 0；变异注入不存在的 `references/*.yaml` 与裸 `scripts/*.py` 后 `validate_skills.py` 仍全绿；`check_evidence.py --skip-inspector` 空目录退出 0 |
| 两个关键模板默认不执行 | `*.template.ts` 不被 Playwright 默认 `testMatch` 收集；`--list` 只有 `visual.spec.ts` 的 2 个用例 |
| 外部声明基本可信 | 6/6 demo 在线且为 three.js 构建；Tripo H3.5、Gemini nano-banana-3、ElevenLabs music_v1 退役日期与官方文档一致；`npx skills add` 的三个 agent id 均受 `skills@1.10.1` 支持 |
| 技术折旧集中在 three 版本 | 正文与脚手架 pin 0.184，r185–r187 的破坏性变更一处未提；而本仓库 `game-studio-engine` 模板 pin 的是 0.186.1 |
| 预算表 9 行只查 4 行 | `technical-art.md:11-19` 与 `inspect-threejs-canvas.mjs:10-13` 的 `RENDER_BUDGETS` 对不上，5 行永不检查却照打 `budget=ok` |
| 状态契约与脚手架冲突 | `visual-test-harness.md:11` 推荐 5 个状态，`Game.ts:265` 只认 2 个，其余直接 throw |
| 阈值与锚点未互校 | 用包内 inspector 同一公式测锚图：scene-2 entropy 2.90，擦在自家 "<3.0 不支持 2 分" 的门槛线下 |
| 图像生成路径依赖未声明的 uv | `image-generator/SKILL.md:27` 用 `uv run`，仓库无 `pyproject.toml`/`requirements.txt`/`uv.lock`，README 与 AGENTS 从未提 uv |

## 3. 为什么值得写进日志

这个包对"agent 辅助游戏开发"这个题目的贡献，是把三件本来不可判断的事变成了可判断的：

- **审美**——`visual-scorecard.md` 的 10 类 × 四级 + 三张锚图 + 自动失败项。它甚至愿意用自己脚手架的截图当"1 分"档（我逐像素比对确认同源），只做下限、不自证高分。
- **"够不够重"**——`technical-art.md` 的两档渲染预算，加 inspector 的实测行（本次捕获 24/5,202/22/4 vs 上限 300/750k/300/60）。
- **"看到了吗"**——inspector 识别软件光栅并标注 `fps-invalid`，`--manifest` + `runId` + `appliedState` 让"这次改动真的被拍到了"变成一次断言。

而它的失效模式也同样清楚：**凡没写成可执行判据的验收都会退化成散文**。"audit 了所有技能"实际是 +181/−85 的润色（同一提交 80% 的行数给了新 VFX skill）；"代码可直接粘贴"对 70% 的片段不成立；无 CI 让所有"验过了"的陈述都不可复核。这与本仓库 `fable5-world-demo-analysis.zh.md` 第 7 节总结的是同一个规律，只是规模小一个量级。

## 4. 对本仓库的直接用处

第 7 节给了三桶取舍，核心判断是：**本仓库在 three.js 上"有世界渲染技法、缺游戏美术与渲染判据"**。

- 近乎原样：`vfx-kit`（严格 TS、确定性、有 dispose）、技法正文（game-feel / shader cookbook / 技术美术预算 / UI 模式 / 调试病因表 / 场景类型）、`inspect-threejs-canvas.mjs` + `evidence-manifest.md` + `check_evidence.py` 及它们的两套测试。
- 重写后：10 个 `SKILL.md` 正文要删掉 50 处 `<*-skill-dir>` 占位符与 agent 专属安装路径，改用 catalog base directory；`threejs-game-director` 不作为第 10 个入口（与 `dsh-threejs` 的 router 职责冲突）；脚手架先解 pin 冲突；三个 provider client 拆成带 `Config` 的包。
- 不采纳：`install.sh` 与 `npx skills add` 体系（与 `skill-filesystem` 的 rank 表抢同一目录）、director 的委派规则（与 subagent/team 服务冲突）、`agents/openai.yaml`。

许可侧只需记住一点：`THIRD_PARTY_NOTICES.md` 由生成器产出、只枚举 npm/pip 闭包，**不会收录技能资产里的 MIT 副本**，所以技能级 notice 只能靠目录内 LICENSE + `BundledSkillSource.upstream` 承载。

## 5. 校验

| 命令 | 结果 |
|---|---|
| `npm install`（仓库根） | 退出 0，4 包，lock 无变更 |
| `npm run check:scripts` / `validate:skills` / `test:helpers` | 三项全退出 0；Python 91 + Node 48 测试通过 |
| `create_threejs_game.py /tmp/scaffold-test` | 退出 0 |
| `/tmp/scaffold-test`：`npm install` → `tsc --noEmit` → `vite build` | 34 包；退出 0；565.66 kB（gzip 143.92） |
| `/tmp/scaffold-test`：`npx playwright test` ×3 | 每次 `2 passed`（9–11 s），无 flake |
| `/tmp/vfx-check`：vfx-kit + three 0.184 / 0.187，`strict` | 均退出 0；注入错误可捕获 |
| 脚手架 `active-play` 的 inspector 捕获 | `PASS`，entropy 1.52 / edges 0.087 / contrast 77.1 / dominant 0.702 / budget ok，标注 `SOFTWARE(fps-invalid)` |
| `check_evidence.py --manifest` | 退出 0，`1 artifact(s) confirmed` |
| `npm audit`（`registry.npmjs.org`） | **4 high**（vite / nanoid / postcss / source-map-js），可 `npm audit fix` |
| 变异测试（在副本上） | `check-python-syntax.py` 无参 → 0；不存在引用注入 → `validate_skills.py` 仍全绿；`--skip-inspector` 空目录 → 0 |
| 裸 `unittest discover`（不带 `-B`） | 生成 4 个 `__pycache__` 后 `test_no_generated_noise_in_package` 失败；清理后重跑 `OK` |

## 6. 已知边界

- 三家 provider 的实网生成路径**未跑**（本机三个 key 均 MISSING），Tripo 的 rig/retarget 行为只能从代码与文档读。
- Tripo 文档站是 SPA，除首页外一律回同一个外壳；`v3.5-20261108` 可见并逐字吻合，但 `P2-20260801`、`v3.1-*`、`v3.0-*`、`v2.5-*` 等 ID 既不能证实也不能证伪。
- 本机只有 SwiftShader 软件适配器，所有 FPS / 帧时结论不可复核；inspector 已自行标注无效。
- 8286774 的 80 次 A/B 只给了口径，原始记录不在仓库内，无法复算。
- 脚手架 565 kB 主包是在 `sourcemap: true` 且 `chunkSizeWarningLimit: 900` 下测的，告警被调高而非消除。
