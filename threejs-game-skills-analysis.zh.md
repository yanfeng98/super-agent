# threejs-game-skills 项目分析

> 分析对象：<https://github.com/majidmanzarpour/threejs-game-skills>（`main`，commit `def2d5b`，2026-12-10，MIT，作者 Majid Manzarpour）
> 方法：全量克隆通读（100 文件 / 2.2 MB）+ 4 个并行子代理分区审阅技能正文、helper 脚本、VFX 代码、外部声明与本仓库对照；本机实跑仓库声明的四项维护者检查、独立生成并构建打包脚手架、连跑 3 次 Playwright、对 vfx-kit 做 strict 类型检查、用自带的 canvas inspector 与 evidence checker 走完整条证据链；对 6 个 demo 站点与三家 provider 的官方文档做在线核对。
> 结论性判断一律挂 `file:line`；无法证实的单独列在第 8 节。

---

## 0. 一句话结论

**这是一个把「agent 怎么把 three.js 游戏做到能交付」写成了可执行规程的包，而它最硬的资产不是 prompt，是四样能跑起来的东西：一个 strict-TS 的游戏脚手架、一个 1,799 行的 VFX 组件库、一个 601 行的 canvas 像素检查器、一个 385 行的证据覆盖校验器。**

这四样我都实际跑通了（构建、Playwright、类型检查、PASS 捕获、证据校验全绿），所以它不是"提示词工程的样子货"。但它的**文本层有明显的技术折旧**：三处重复断言「默认 `EffectComposer` 是 8-bit `UnsignedByteType`」——这条从 r153 起就不成立了；`renderer.capabilities.isWebGL2` 从 r163 起恒为 `true`，所有围绕它的降级分支都是死代码；正文宣称"下面代码可直接粘贴、strict-TS 干净"，实测 10 段里只有 3 段能独立编译。

它的失效模式和这类项目高度一致：**凡是写成可执行判据的（构建、像素、证据覆盖、类型检查）都真；凡是写成散文的（"audit 了所有技能"、"输出可粘贴"、README 的能力表）都会漂。** 而且它没有 CI——四项维护者检查全靠人记得跑。

**适合拿什么**：VFX kit、脚手架、inspector + 证据清单这套验证装置，以及 game-feel / 技术美术预算 / 调试病因表这类具体到数字的正文。
**不要拿什么**：它的安装器体系、它的 director 委派规则、它的"9 个兄弟 skill 相对路径"寻址方式——这三样与本仓库的技能模型直接冲突。

---

## 1. 可验证的事实基线

| 项 | 实测值 | 依据 |
|---|---|---|
| 任何代码依赖 | 无；只依赖 `python3`、`node`、`npm` | `package.json`、脚本自身 |
| 规模（文件） | 100 个：34 `md`、26 `ts`、11 `py`、3 `mjs`、10 `yaml` | 本机 `find` |
| 规模（行） | Markdown 3,359；TS 3,138；Python 4,665；mjs 1,748 | 本机 `wc -l` |
| 技能正文 | 10 个 `SKILL.md` 共 713 行 / 8,663 词；22 篇 `references/` 共 2,320 行 / 22,125 词 | 本机 `wc` |
| 完整游戏的载入成本 | 6 个核心 skill 正文 4,911 词；连带 references 16,978 词 | 本机 `cat \| wc -w` |
| 提交 | 16 个，单作者（两个邮箱），2026-06-14 → 2026-12-10，无 merge；8 个带 `Co-Authored-By: Claude` | `git log` |
| 外部状态 | 3,694 stars / 379 forks / 5 open（3 PR + 2 issue），MIT，无 tag、无分支 | GitHub API |
| CI | **无 `.github/`**，四项检查只在本地手动跑 | 目录扫描 |
| 脚手架实跑 | 34 个 npm 包；`tsc --noEmit` 退出 0；`vite build` 产出 565.66 kB（gzip 143.92 kB）；`npm audit` 4 high | 本机 `/tmp/scaffold-test` |
| 脚手架测试 | `npx playwright test` 连跑 3 次均 `2 passed`（desktop + mobile），每次 9–11 s | 本机实跑 |
| vfx-kit 类型 | 6 文件 1,799 行，在 three 0.184 与 0.187 下 `strict` 均退出 0 | 本机 `/tmp/vfx-check` |
| inspector 实跑 | `PASS desktop active-play`，entropy 1.52、edges 0.087、contrast 77.1、dominant 0.702、budget ok；自动识别 SwiftShader 并标记 FPS 无效 | 本次捕获，见 `evidence/threejs-game-skills/` |
| 证据校验 | `check_evidence.py --manifest` 退出 0，`1 artifact(s) confirmed` | 同上 |
| 维护者检查 | `check:scripts` / `validate:skills` / `test:helpers` 全退出 0（Python 91 + Node 48 测试） | 本机实跑 |

---

## 2. 它到底是什么

十个 skill 不是平级清单，是一条**带入口的分层路由**：

| 层 | skill | 实际职责 |
|---|---|---|
| 路由 | `threejs-game-director` | 定质量档、按阶段加载 9 个兄弟、维护续跑笔记、汇总验证 |
| 玩法 | `threejs-gameplay-systems` | 设计摘要 / 核心循环契约 / 关卡计划三件套，加脚手架 |
| 视觉 | `threejs-aaa-graphics-builder` | 美术方向、材质库、渲染预算表、10 类打分卡 |
| 特效 | `threejs-aaa-vfx-builder` | 5 拍时序、反"旋转圆环"拓扑矩阵、2-pass 深度管线、VFX kit |
| 界面 | `threejs-game-ui-designer` | HUD 分区、触摸、安全区、WebGL overlay 陷阱 |
| 排障 | `threejs-debug-profiler` | 症状→病因表（黑屏、NaN bloom、双 loop、delta 单位） |
| 交付 | `threejs-qa-release` | 构建、视口捕获、像素指标、视觉回归、bot playtest |
| 资产 | `threejs-3d-generator` / `-image-generator` / `-audio-generator` | Tripo / Gemini / ElevenLabs 的付费生成，各带 helper 与 checkpoint |

真正稀缺的是**中间那一半**——把"看起来还行"翻译成可判断的东西：

- `visual-scorecard.md` 给了 10 类 × 四级标尺，配三张游戏截图做校准锚点（1 分档是它自己脚手架的同款界面，2 与 2.5–3 档是外部游戏），并明确规定"Premium = 每类 ≥2、均值 ≥2.3"，还列了自动失败项（HUD 是一堆方形状态卡、用雾和 bloom 顶替缺失几何……）。
- `technical-art.md` 给了桌面/移动两档预算（draw calls 300/150、triangles 750k/300k、post pass 2/0-1），并且说清"这是起点不是上限，超了要写取舍"。
- `game-feel.md` 把"手感"拆成有顺序的五层（输入延迟 → 响应曲线 → 接触反馈 → 相机 → 音画同步），每层给具体数值（创伤抖动 pickup 0.15 / hit 0.4 / explosion 0.7，衰减 1.4/s）。
- `vfx-architecture.md` 的 5 拍时序表（预备 15–25% / 预警 10–20% / 压拍+高潮 5–12% / 持续 30–45% / 冷却 15–25%）是可直接对着做编排的东西。

有意思的是最低那一档用的是自己的东西：`scorecard-anchors/scene-1.jpg` 与它自己的脚手架是同一套界面——同样的 `RELAYS` / `TIME` / `COLLECT RELAYS` 三块 HUD、同样 8 个带白环的青色 pickup、同样的橙红围栏与黄色棋子状玩家（我把它与脚手架实拍做了逐像素对比：整体结构一致，机位与 HUD 排版有差异，应是另一个构建或调过机位的版本，平均通道差 17/255）。用它标"1 分 = 基础"是诚实的——内部产物只做下限、不自证高分——但也意味着"1 分"这一档没有独立于本包的外部参照；2 分与 2.5–3 两档则是真实的外部游戏截图。

---

## 3. 最值钱的部分：四样能跑的东西

### 3.1 脚手架（`assets/threejs-vite-game/`，986 行 TS）

`Loop`（rAF + `delta` 钳到 0.05 + running 守卫）→ `Game`（唯一 owner，update/render 分离）→ `systems`（Collision / Camera / Hud / Audio / Debug，各自 dispose）→ `entities`（自持 geometry+material 并成对 dispose），依赖方向单向。

我把它生成到空目录并实跑：`npm install` 34 包、`tsc --noEmit` 退出 0、`vite build` 通过、`npx playwright test` 连跑三次全过。默认测试只收集到 2 个用例（`--list` 确认），测的是"canvas 非空白 + 按 W 前进 0.3 单位 + 无 console/page error"。

关键设计是**确定性 hook 契约**：`__THREE_GAME_TEST_HOOKS__`（`seed` / `setState` / `setPausedForScreenshot` / `setReducedMotion` / `hideDebugUi`）在 `vite-env.d.ts` 有类型、在 `Game.ts:264` 有真实实现（未知状态**真的 throw**），所有玩法随机走 `createSeededRandom`。这是整个包能被自动验证的地基。

同时有三处实打实的瑕疵：`utils/dispose.ts` 里的 `disposeObject3D` **全仓零调用**（`Game.dispose()` 不释放 floor 的几何、材质和 CanvasTexture）；`AudioSystem.dispose()` 只 `context.close()`，不移除构造器里注册的 `pointerdown`/`keydown` 监听（未触发就 dispose 会残留，之后仍能重新 `new AudioContext()`）；`CameraRig.update()` 每帧 `new THREE.Vector3(0, 0.35, -1.2)`，与 kit 自己写的"零分配"取向相悖。

### 3.2 VFX kit（`assets/vfx-kit/`，1,799 行 strict TS）

我把它拷进独立工程、针对 three 0.184 与 0.187 两版、`strict: true` + `skipLibCheck: false` 跑 `tsc --noEmit`，**两次都退出 0**；再注入一行 `const _bad: number = "x"` 验证 tsc 确实在检查而非空转，随即报错，恢复后又归零。零 `any`、零 `@ts-ignore`。

技术内容是可信的：`DEPTH_FADE_GLSL` 对分母取 `max(0.0001, …)`、深度差取 `max(0.0, …)`，无深度时回退 `99.0`；`createFlowmapTexture` 从 FBM 标量场中心差分取旋度 `(dΨ/dy, -dΨ/dx)`，边界模运算环绕，数学上就是无散速度场；`createLightningStrip` 用 `DynamicDrawUsage` + 预分配 `Float32Array` + 逐段 `cross(seg, toCam)` 做朝向相机的 billboard，退化时回退。噪声图集用 `((fx % px) + px) % px` 保证可平铺。

边界也清楚：**kit 只做消费端**——`grep DepthTexture` 在 6 个文件里只命中注释和类型声明，真正的 2-pass 接线（`opaqueGroup` / `vfxRootGroup` 拆分、pre-pass 时隐藏 VFX 组以避免 WebGL2 feedback loop、`HalfFloatType` MSAA composer）只存在于 `vfx-architecture.md` 的 Markdown 代码块里。两个小 bug：`resetImpactPostUniforms` 漏了 `uImpactMode` / `uImpactAngle`；闪电与拖尾的 `dispose()` 只释放 geometry，材质所有权未在 JSDoc 声明。

### 3.3 canvas inspector（`inspect-threejs-canvas.mjs`，601 行）

这是本包最被低估的一件。它做四件事：拒绝"空白 canvas 也算通过"、算客观像素指标（颜色熵、边缘密度、亮度 p5–p95 对比、主色占比）、比对渲染预算行、**识别是否跑在软件光栅器上**。

我用它跑脚手架，输出：

```
PASS desktop active-play gpu=SOFTWARE(fps-invalid) entropy=1.52 edges=0.087
  contrast=77.1 dominant=0.702 budget=ok
```

其中软件光栅识别很关键：Playwright 默认 headless 是 `chromium_headless_shell`，无 GPU 后端、静默退回 SwiftShader，此时 FPS 数字是假的。它检测到 `softwareRendered: true` 就明确标注 `fps-invalid`，还解释用 `channel: 'chromium'` 修——这是踩过坑才写得出的东西。同一份代码里 `isWebGL2` 又被当成有效的能力开关（见第 4 节），正好说明它是"在 r163 之前学会的 three，之后没再校"。

`--manifest` 模式在一个浏览器里批量捕获声明的视口/状态对，每次一行摘要，报告落盘；`--state` + `--seed` 驱动 hook 冻结画面。截图按 CSS 尺寸保存（移动端 390 px 而非设备分辨率），是明确为省图像 token 做的取舍。

它采到的画面（本次分析在脚手架 `active-play` 状态下实拍，1280×720）：

![脚手架 active-play 捕获](evidence/threejs-game-skills/desktop-active-play.png)

指标说明它判得准：熵 1.52、主色占比 0.702——大量近黑地面，按 `visual-scorecard.md` 自己的阈值（熵 <3.0 或主色 >0.6 → "证据不支持 World/Materials 高于 2 分"），这个自带的 1 分档脚手架正好落在"它就是基础水平"上，判据与锚点自洽。预算行全部绿灯：24 draw calls / 5,202 triangles / 22 geometries / 4 textures，对应上限 300 / 750k / 300 / 60。

### 3.4 证据校验（`check_evidence.py`，385 行）

manifest 模式校验：`runId` 新鲜、`(mode, state)` 不重复、报告路径唯一、`state`/`requestedState`/`appliedState` 全字段一致、截图存在且大于按格式设定的字节下限（PNG ≥1 KiB，防止空写入）、`consoleErrors`/`pageErrors` 为空。我用它校验自己的捕获，退出 0。

它的文档**主动声明了自己的上限**——"检查覆盖与文件存在，不检查美术质量、玩法正确性，也不检查被确认的状态是否真的实现得忠实"（`evidence-manifest.md:3`）——这句自我设限比它多校验十项更值钱。

---

## 4. 技术准确性：逐条核对

这是全文最该看的部分，因为它决定"能直接拿来用"还是"要先修"。

| 声明 | 实测 | 判定 |
|---|---|---|
| 默认 `new EffectComposer(renderer)` 分配 8-bit `UnsignedByteType`，把 HDR 钳到 1.0 | 对 three 逐版本二分：0.152.2 无 `type`（即 8-bit），**0.153.0 起已默认 `HalfFloatType`**，0.184/0.187 同样是 `HalfFloatType` | ✗ **不成立**，且同一条在 `shader-cookbook.md:241`、`vfx-architecture.md:49`、`debug-playbook.md:16` 重复三次 |
| `renderer.capabilities.isWebGL2 ? 4 : 0` 实现"桌面拿 4×MSAA、低端移动回退" | three 从 r163 起移除 WebGL1，`WebGLCapabilities.js:119` 硬编码 `isWebGL2: true, // keeping this for backwards compatibility` | △ **恒真分支**：所谓移动端回退是死代码，低端手机同样会拿到 4×MSAA 与深度采样 |
| `Scene.environmentIntensity` 是 r184 的全局乘子 | r184 `src/scenes/Scene.js:95` 存在 | ✓ |
| r184 的 `RoomEnvironment()` 不接参数 | `examples/jsm/environments/RoomEnvironment.js` 构造函数确实无参 | ✓ |
| `PCFSoftShadowMap` 在"现代 three"已弃用，应用 `PCFShadowMap` | r184 `WebGLShadowMap.js:101` 打印 "has been deprecated. Using PCFShadowMap instead." | ✓ |
| "下面代码可直接粘贴、strict-TS 干净、零依赖" | 抽出 10 段逐一编译：只有 3 段（缓动/Tween、`ShakeRig`、`rumble`）能独立通过；其余 7 段是类体片段（`private timeScale = 1;`、裸方法声明） | ✗ **对 7/10 不成立**，虽然都带 `// Fields on Game:` 之类注释，但"可粘贴"这个词过头了 |
| `three/addons/*` 别名指向 `examples/jsm` | r184 `exports` 地图里 `./addons/* → ./examples/jsm/*` | ✓ |
| 6 个 demo 站点在线且确为 three.js 构建 | 6/6 HTTP 200，首页含 `<canvas>`，bundle 内命中 `WebGLRenderer`/`BufferGeometry`/`PerspectiveCamera`，单包 690 KB–2.87 MB | ✓ |
| Tripo 默认型号 `v3.5-20261108`（H3.5） | 官方文档首页 payload 示例逐字含 `"model": "v3.5-20261108"` 与 `texture_quality: "detailed"`，并有 "Tripo H3.5" 字样 | ✓（其余 `P2-20260801`/`v3.1`/`v3.0` 等 ID 因文档站是 SPA 抓不到，见第 8 节） |
| Gemini 默认 `gemini-nano-banana-3`、2K、8K 放大 | 官方 image-generation 文档逐条列出该型号与 1K/2K/4K/8K | ✓ |
| ElevenLabs `music_v1` 于 2027-01-31 退役 | 官方 models 文档原文一致 | ✓ |
| 覆盖 2026 年的 three.js 技术面 | 全包只有 `AGENTS.md:18` 一行提到 `WebGPURenderer`，零 TSL / NodeMaterial 内容；而 r184 已导出 `three/webgpu` 与 `three/tsl` 两个入口 | △ **结构性空缺**：把 WebGPU 当"可选一行"，等于把 r177 之后 three 的主线演进留在了包外 |
| `npx skills add … -a codex\|claude-code\|antigravity` 可用 | `skills@1.10.1` 实装于 npm，`-s/-a/-g/-y` 全存在，三个 agent id 全命中 | ✓ |

除 API 事实之外，还有三类**内部不一致**值得单列，因为它们会直接指挥 agent 做错事：

| 不一致 | 具体 | 后果 |
|---|---|---|
| 预算表 9 行，检查器只查 4 行 | `technical-art.md:11-19` 列了 draw calls / triangles / geometries / textures / 纹理内存 / 投影灯数 / shadow map 尺寸 / DPR / post passes 共 9 行，并明说 inspector "compares live diagnostics against these numbers"；`inspect-threejs-canvas.mjs:10-13` 的 `RENDER_BUDGETS` 只有前 4 项，而 `withinBudget` 取的是这 4 行的与 | **5 行永不检查**（纹理内存、灯数、阴影尺寸、DPR、post pass），报告却照常打印 "budget=ok"——这正是本包自己痛批过的"散文式验收" |
| 状态契约与脚手架不符 | `visual-test-harness.md:11` 推荐 `active-play-desktop` / `active-play-mobile` / `pause-or-settings` / `fail-or-retry` / `hero-asset` 五个状态；脚手架 `Game.ts:265` 只认 `active-play` 与 `complete`，其余**直接 throw `Unknown test state`** | 照文档写 manifest 的 agent 会拿到失败捕获，且模板自身的断言（`setState` 必须回执）会把这条失败放大成"钩子坏了" |
| 同一参数三个上限 | DPR：`technical-art.md:18` 移动 1.5–2 / `shader-cookbook.md:287` 1.25–1.5 / `vfx-architecture.md:159` 低端 1.25。bloom strength：`vfx-builder/SKILL.md:25` 0.25–0.45 / `shader-cookbook.md:261` 0.25–0.5 / `vfx-architecture.md:101` 峰值可到约 0.55。hitstop：`game-feel.md:143` 说"仅重击，60–90 ms"，同文件 `:306` 的事件表却给"Enemy killed: 40 ms" | 全是"看着都合理"的区间，agent 任选其一都能自证合规；也说明这些数字没有单一来源 |

还有一类会直接卡住执行：**`uv run` 与 `python3` 混用**。`threejs-image-generator/SKILL.md:27` 用 `uv run`，另外两个生成器一律 `python3`（`threejs-3d-generator/SKILL.md:25`、`threejs-audio-generator/SKILL.md:27`），而仓库既无 `pyproject.toml` / `requirements.txt` / `uv.lock`，README 与 AGENTS 也从未提过 uv。没有 uv 环境的机器上，图像生成这条路径第一步就断，而失败信息不会指向"缺 uv"。

最后是一个**自洽性问题**：`visual-scorecard.md:55` 规定"`colorEntropyBits` 低于 ~3.0 即为证据不支持 World/Materials 高于 2 分"，我用包内 inspector 的同一公式测它随附的三张锚图，结果 scene-1 = 1.87、**scene-2 = 2.90**、scene-3 = 4.07——被标为"2 分"的校准锚点正好擦在自家阈值线下。差值在噪声范围内，但足以说明这套阈值没有拿锚点回归验证过：判据与锚点，两个都是它自己定的，却没有互相校核。

一句话：**它是"能跑通、但知识停在 r184 前后"的包**。脚手架 pin `three@^0.184.0`，而本次分析时 npm 最新是 0.187.0；r185–r187 的破坏性变更（`matrixWorldNeedsUpdate`、`Object3D.dispose()`、`Source → TextureSource`、`Sky.up` 移除）它一处都没提。它 2026-12-08 那条 "Update … to current 2026 APIs" 只更新了 provider，没有更新 three 本身。

---

## 5. 验证体系的漏洞

这套东西的设计意图是对的（"先造判据，再谈质量"），但落地有四处漏：

1. **没有 CI。** 仓库无 `.github/`。`check:scripts`、`validate:skills`、`test:helpers` 全部只在人记得时跑。所以"我改完所有技能都验过了"这类陈述没有任何机制能复核。
2. **校验器有空转路径，我做了变异测试证实**：
   - `check-python-syntax.py` 不带参数时退出 0（零文件即通过）；
   - 往某个 `SKILL.md` 追加 `` `references/recipes.yaml` `` 与 `` `scripts/ghost.py` ``（都不存在）后，`validate_skills.py` 仍然 10 个全 `OK`、退出 0——它只认 `references/*.md`、`<this-skill-dir>/…`、`threejs-<x>/{references,scripts,assets}/…` 三种写法（`validate_skills.py:118-146`），非 `.md` 引用与裸 `scripts/…` 一律不查；
   - `check_evidence.py --skip-inspector` 在空目录里退出 0 并打印 `0 artifact(s) confirmed`。
3. **两个关键模板默认不被执行。** `tests/` 里的 `bot-playtest.template.ts` 与 `visual-regression.template.ts` 是 `.template.ts`，Playwright 默认 `testMatch` 不收集；`--list` 实测只有 `visual.spec.ts` 的 2 个用例。也就是说"生成的游戏自带 bot playtest，所以 agent 能自验"这句话，默认状态下不成立——必须由 agent 自己 `cp` 成 `.spec.ts` 并适配输入脚本。README 确实写的是 "templates"，用词没错，但机制上留给 agent 的活比字面看起来多。
4. **`test_packaging.py` 会被环境污染。** 我用不带 `-B` 的方式跑了一次 `python3 -m unittest discover -s scripts/tests`，它生成 `skills/*/scripts/__pycache__`（4 个目录），随后 `test_no_generated_noise_in_package` 失败；清理后重跑恢复 `OK`。声明的入口 `test:helpers` 带 `-B`，所以在干净树上正式命令是绿的；但任何 IDE 或裸 `pytest` 跑一次就会把仓库弄成红的，而 `-B` 之后也救不回来（目录已经在了）。

另外一个观察：`npm run check:scripts` 的 Python 文件清单是**手写枚举**（`package.json` 里 8 个 `.py`，漏了 `scripts/tests/*.py` 四个测试文件）——即"测试自己的语法"没被检查。

---

## 6. 声明与实现的差距

| 声明 | 实际 | 判定 |
|---|---|---|
| README：生成游戏自带"smoke tests、visual-regression baselines、bot playtests"，agent 能端到端自验 | 文件在，但都是 `.template.ts`，默认不收集；默认 `npm test` 只证明 canvas 非空白 + 前进 0.3 单位 | △ 有资产、无默认门禁 |
| 69058ed `add … audit and optimize all skills` | 该提交 38 文件 +2,832/−129，其中 **+2,267 行是新 VFX skill**；九个既有 skill 实际只有 **+181/−85**（每文件 2–28 行散文级润色） | △ 属实、幅度被新技能稀释（"audit"无任何度量或评估数据支撑） |
| 8286774 拿 80 次 A/B 定描述词 | 提交正文给了可核对的口径：`20 prompts × 2 runs × 2 variants`，旧 18/20、新 20/20，专家路由 12/12、无关提示 8/8 | ✓ 少见的可复核度量 |
| "All code below is copy-pasteable, strict-TS clean" | 10 段里 3 段可独立编译 | ✗ 过头 |
| 完整游戏的载入成本 | 6 个核心 `SKILL.md` 4,911 词；连 references 16,978 词。作者自称在 8286774 里"删了约 1,150 token 重复" | △ 只在 token 量级上做过一次收敛；逐字复制的段落只有 2 处（都是那句 "Resolve `<this-skill-dir>`…"，覆盖 7 个文件），但**分层复述很多**：`HalfFloatType` 6 文件 17 处、NaN 防护 7 文件 16 处、确定性 RNG 6 文件 13 处、`active-play` 10 文件 23 处，同一规则在 SKILL → reference → AGENTS → README 各说一遍 |
| 跨 Codex / Claude Code / Antigravity 同一份包 | 10 个 `SKILL.md` 的 frontmatter 只有 `name` + `description`，`name` 与目录名一致且 kebab-case——这一层是通用的 | ✓（但正文含 50 处 `<*-skill-dir>` 占位符与 agent 专属安装路径，见第 7 节） |

---

## 7. 与本仓库能力的对照与取舍

本仓库已有的 three.js 能力是三条路线：`dsh-threejs`（router：场景复用 / 程序化世界 / 技法研读）、`dsh-scene-laas`（一份钉住 MIT 快照的 4×4 km 世界）、`dsh-img2threejs`（图→纯代码 procedural 模型的分阶段流水线）；`skill-game-studio` 提供 19 个游戏 workflow、`game_studio_artifacts` 与可执行 gate 脚本。两边的交集只有"three.js 这一栈"，**分工几乎是互补的**。

| 能力域 | 上游包 | 本仓库 | 强弱 |
|---|---|---|---|
| 手感 / 关卡节奏 | `game-feel.md` 323 行 + `genre-design.md` | 无对应文本（`game-studio-design` 只把 core loop 列为文档一节） | 上游独有 |
| 玩法生产（材质库 / shader cookbook / 渲染预算 / 打分卡） | 4 篇共 606 行 + 3 张锚图 | `techniques/` 6 篇只覆盖世界渲染（地形、侵蚀、散布、LOD、体积光、水） | 上游独有；本仓库赢在技法绑在可运行快照上 |
| VFX 代码 | `vfx-kit` 1,799 行 | 无 | 上游独有 |
| UI/HUD | `ui-patterns.md`（WebGL overlay 陷阱、安全区、触摸取消）——**全包最弱的一环**：`threejs-game-ui-designer/SKILL.md` 36 行、除了 1–7 的步骤号外没有一个可调数值、零段示例代码（`grep -c '```'` 为 0） | `game-studio-content` 有 ux-design 流程，无 three 专属约束 | 各有短板：上游有具体陷阱清单但缺量化，本仓库有流程与审批但无 three 约束 |
| 调试病因表 | `debug-playbook.md` 94 行（双 loop、canvas buffer、NaN bloom 黑屏） | `game-studio-polish` + `engine-profile.ts` 的预算 | 上游强在具体病因，本仓库强在预算来自项目设置而非常量 |
| QA 与证据 | inspector 601 行 + `check_evidence.py` 385 行 + bot 模板 | `game-studio-verify` 的 PASS/FAIL gate、`check-assets.mjs`、`workflow-parity.json` | 混合：证据**管道**本仓库更硬，canvas **像素判据**上游独有（本仓库目前没有任何"非空白 canvas"判定） |
| 3D / 图像 / 音频生成 | Tripo 1,698 行、Gemini 405 行、ElevenLabs 410 行 | `dsh-img2threejs` 是"图→代码"，非托管生成；音频只有 TTS | 上游独有 |
| three.js 版本治理 | scaffold 与正文统一 `^0.184` | `dsh-threejs` pin 0.184 + 有 r177–r186 逐版破坏性变更表；但 `game-studio-engine` 模板与 `upstream-tree` 引擎参考 pin 的是 **0.186.1** | 本仓库更细但**内部有两个 pin**；上游单一 |

### 采纳建议

**(a) 近乎原样**

- `assets/vfx-kit/*.ts`（6 文件 1,799 行）：strict、零依赖、确定性、有 dispose，天然是 packaged resource。只需把正文里的 `<this-skill-dir>/assets/vfx-kit/` 换成 catalog 报告的 base directory。
- 纯技法正文：`game-feel.md`、`shader-cookbook.md`、`vfx-architecture.md`、`vfx-shaders-and-textures.md`、`vfx-geometry-and-motion.md`、`authoring-recipes.md`、`technical-art.md`、`ui-patterns.md`、`debug-playbook.md`、`genre-design.md`、`physics-engine-selection.md`、`visual-scorecard.md`（打分卡阈值须改由项目声明，不写死在技能里当硬约束）。
- `inspect-threejs-canvas.mjs` + `evidence-manifest.md` 格式 + `check_evidence.py`，连同 `scripts/tests/inspect-canvas.test.mjs`（546 行，用 `node:vm` 模拟浏览器回调，是全仓质量最高的测试）与 `test_evidence.py` 作为移植后的回归基线。

**(b) 重写后采纳**

- **10 个 `SKILL.md` 正文**：删掉 50 处 `<*-skill-dir>` 占位符（其中 42 处是 `<this-skill-dir>`）、兄弟 skill 相对路径解析、`~/.claude|.codex|.gemini` 安装位置、`npx skills add`、`install.sh`；改用 catalog 报告的 base directory（`assets/dsh-threejs/SKILL.md:12-17` 是同构范例）。注意 DSH 里**没有"兄弟 skill 相对寻址"这一机制**——一次 load 只报告自己的 base，跨技能必须经 catalog。
- `threejs-game-director` 不应作为第 10 个入口：路由职责并入 `dsh-threejs` 的"Which entry to load"表，否则出现两个 router。
- 脚手架：可采纳骨架，但必须先解 pin 冲突（`^0.184.0` vs 本仓库 `0.186.1`），否则"one version"有三个 home。
- 三个生成器的 provider client：按 DSH 的分层拆成带 `Config` 的 provider 包，skill 只留调用约定；付费调用要走 credentials 与审批，不能只靠在正文里提醒"先 probe"。
- inspector 里的 `RENDER_BUDGETS` 常量（`inspect-threejs-canvas.mjs:10-13`）与 `technical-art.md` 表格、`engine-profile.ts` 的 `draw_call_limit` 重复三份——DSH 规则禁 hardcoded tunables，应从项目设置读。

**(c) 不采纳**

- `install.sh`（183 行）、`validate-skills.sh`、`npx skills add …`：DSH 的技能发现已由 `skill-filesystem` 按 rank 接管（`.dsh/skills` 100 → `.agents/skills` 200 → custom 300 → `~/.dsh/skills` 400 → `~/.agents/skills` 500 → bundled 600），再塞一套安装器只会与 bundled provider 抢同一目录。
- director 的"lead + 最多两个 worker + 一次独立评审"委派规则：DSH 的 subagent / team 服务拥有该语义，写进技能正文会形成第二套权威。
- `agents/openai.yaml`（10 个文件）：只有 Codex 读它。

**许可与署名**：上游 MIT，`Copyright (c) 2026 Majid Manzarpour`，只能在保留许可全文的前提下采纳。DSH 侧对应两件机件：`BundledSkillSource.upstream`（现成范例是 `src/img2threejs.ts:22` 与 `:31` 的 `upstream: 'img2threejs/img2threejs'`）；以及更强的场景库方案——manifest 行必填 `upstream` / `commit`（40 位小写 SHA）/ `license`（指向场景目录内实际存在的文件）。注意 `THIRD_PARTY_NOTICES.md` 由生成器产出、只枚举 npm/pip 闭包，**不会收录技能资产里的 MIT 副本**，技能级 notice 只能靠目录内 LICENSE + `upstream` 字段承载。

---

## 8. 不可验证清单（诚实边界）

1. **Tripo 的型号表完整度**：`platform.tripo3d.ai/docs` 是 SPA，除首页外所有路径都回同一个 153,895 字节外壳，`openapi.tripo3d.ai/v3/*` 无 key 一律 401。`v3.5-20261108`（H3.5）在首页逐字可见，但 `P2-20260801`、`v3.1-20260211`、`v3.5-20260815`、`v3.0-20260909`、`v2.5-20260210`、`v1.0-20240301` 既不能证实也不能证伪。
2. **三家 provider 的真实调用**：本机 `TRIPO_API_KEY` / `GEMINI_API_KEY` / `ELEVENLABS_API_KEY` 均为 MISSING，所有实网生成路径与 Tripo 的 rig/retarget 行为**未跑过**。
3. **Gemini 的"preview 型号于 2026-06-25 关停"**：官方页不含该日期；只列当前可用型号是预期行为，不足以推翻，但也不构成证实。
4. **ElevenLabs `mp3_48000_192` 输出格式与订阅档位门槛**：models 页无此串，可能在 pricing / output-format 页，未定位。
5. **性能相关结论**：本机只有 SwiftShader 软件适配器，inspector 已标注 `fps-invalid`；所有 FPS / 帧时声明都无法复核。脚手架 565 kB 主包与 3.3 MB dist 是在开启 `sourcemap: true` 且 `chunkSizeWarningLimit: 900` 的前提下测得的，告警被调高而非消除。
6. **`npm audit` 的 4 个 high**：走的是 `registry.npmjs.org`；默认 registry 是镜像，`/-/npm/v1/security/*` 返回 404，所以在作者环境下未必看得到这 4 条。
7. **A/B 评测（8286774 的 80 次）**：口径给了，但原始记录不在仓库内，无法复算。
8. **`69058ed` 的"audit"质量**：我能核出它是 +181/−85 的散文改动，但"是否真的对齐了 Claude Opus 5.5 的提示行为"需要一次可重放评测，仓库里没有。
9. **"Battle-tested" / "verified" 一类措辞**：`api-notes.md:68`（"went 0/16 on humanoids"）、`:69`（"verified symmetric 5–6 bone chains"）、`:88`（"verified to corrupt baked clips"）、`vfx-shaders-and-textures.md:3`（"Battle-tested GLSL"）都没有附数据、样本或测试产物；我未付费调用，无法复核，只能把它们当作作者经验而非已验证结论。

---

## 9. 结论与建议

**从三个不同目的看这个包：**

- **想学"怎么让 agent 把游戏做到能交付"**：读 `visual-scorecard.md`（把审美降成十类可数的档）、`technical-art.md`（把"够不够重"降成两档预算）、`debug-playbook.md`（把"黑屏"降成七行病因表）、`inspect-threejs-canvas.mjs`（把"看起来不错"降成一个能退出非零的像素判据）。这四件是自己造判据的模板，与 three.js 无关地可迁移。
- **想直接拿来用**：VFX kit 与脚手架可以直接拿（先用 0.184 或你 pin 的版本跑一遍 `tsc`，我这边 0.184/0.187 都是绿的）；但那三处 `UnsignedByteType` 断言要先删——按它写会让 coding agent 去做一件本来就已做对的事，或者反过来，误以为手里的 8-bit 管线"已经修过了"。
- **想判断它的成熟度**：它是一份**单人维护、无 CI、以三个月为节奏迭代的高质量 prompt 资产**，不是可依赖的库。3,694 stars 说明选题命中，5 个 open（3 个 PR 在加新的生成 provider）说明社区想扩的是生成侧而不是验证侧——这恰好是它最该加固的地方。

**如果要把它装进 DSH**：先做 inspector + evidence manifest 这一层（本仓库目前完全没有渲染层的判据），再搬 VFX kit 与技法正文；`install.sh`、director 委派、`agents/openai.yaml` 一律不要。需要新建 provider 目录并设 `upstream: 'majidmanzarpour/threejs-game-skills'`，LICENSE 全文随目录打包。
