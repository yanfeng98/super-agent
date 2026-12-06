# LAAS / fable5-world-demo 项目分析

> 分析对象：<https://github.com/Braffolk/fable5-world-demo>（`main` 分支，最新提交 `2026-06-12`，MIT，作者 Remi Sebastian Kits）
> 方法：克隆并解包 `main` 全量源码与 `shots/` 证据；4 个并行子代理分区通读 `src/`、`tools/`、`STATUS.md`、`docs/`；本机实跑 `npm install`、`tsc --noEmit`、`vite build`，并把产物与线上 demo 逐字节比对；另取 `nanite-raster`、`estonia-asset-gen` 两条未合并分支做对照。
> 结论性判断尽量标出 `file:line`；无法从仓库内证实的，单独列入第 8 节的"不可验证清单"。

---

## 0. 一句话结论

**这是一个把"AI 独立造一个 3A 级视觉的 WebGPU 开放世界"当成可验证工程任务的实验，而且它把"验证"这件事本身做成了工程：无头 WebGPU 截图、逐 pass GPU 时间戳、帧对齐差分、为每个 bug 写一次性探针。**

代码质量高于"AI 生成的 demo"这个预期一个档次：2.1 万行量级里，`src/` 没有 `any`、没有 `TODO`、没有一处原始 WGSL、模块边界清楚，`tsc` 与 `vite build` 干净通过，构建产物与线上 demo 逐字节一致。

但**声明强度明显领先于实现强度**，而且领先的方式很具体：README 里"raw WGSL"是不存在的，"no two trees share a mesh"被仓库自己的 `DEVIATIONS.md` 推翻，"all phases of the brief built" 与 `STATUS.md:121` 里未勾选的 Phase 7 矛盾；而 `STATUS.md` 里真正诚实的那部分（性能只有 23–40 fps、bm2 白色碎片三轮未修、峡谷裸壁）恰恰是它最有价值的内容。

**适合看的人**：想了解"用编码 agent 做超长周期图形工程"能到哪一步、以及它的失效模式长什么样。

**不适合当的东西**：一个可直接复用的引擎模板——它没有一行测试、没有 CI，所有"门禁"都是模型自述的一次性脚本运行。

---

## 1. 可验证的事实基线

先把它是什么钉死，避免后面被叙事带走。

| 项 | 实测值 | 依据 |
|---|---|---|
| 语言/构建 | TypeScript `strict`、Vite 6、three.js `0.184.0` | `package.json`、`tsconfig.json` |
| 源码规模 | `src/` 74 个文件 19,180 行；`tools/` 19 个文件 1,886 行；合计 21,066 行 | 本机 `wc -l` |
| 文档规模 | `STATUS.md` 995 行、`docs/DELTA.md` 241 行、`docs/DEVIATIONS.md` 96 行、`docs/THREE-NOTES.md` 134 行 | 本机 `wc -l` |
| 提交 | 96 个，全部单作者；78 个带 `Co-Authored-By: Claude Fable 5` | GitHub API + 提交消息 |
| 外部资产 | 运行时零图片/模型/音频：`src/` 无任何纹理加载调用，`index.html` 只挂 `main.ts` | `grep` `TextureLoader`/`.png`/`fetch(` 无命中 |
| 严格性 | `src/` 零 `any`（`tools/` 有 1 处）、零 `TODO`/`FIXME`、**337 处 `as unknown as`** | `grep` 计数 |
| 构建 | `tsc --noEmit` 退出 0；`vite build` 产出 1,077,618 B（gzip 317 KB） | 本机实跑 |
| 与线上一致 | 本地构建产物 sha256 与 `cloudfront.net/laas/assets/index-yV70fl8R.js` **完全相同** | `cmp` 验证 |
| 世界参数 | 4096 m 见方；高度场 4096²；侵蚀/水文 2048²（high 档 640 迭代） | `src/world/WorldConst.ts:8-14,55-63` |
| 门禁 | **无 `.github/`、无 CI、无任何测试文件**；`package.json` 声明的 `tools/battery.ts` 不存在 | 目录扫描 + `ls` |

那条"线上产物与本地构建逐字节相同"值得单独说：它是这个项目里少数**可以完全离线复核**的声明——README 说这张 hero 图是"未经编辑的引擎输出"，你不需要信它，只要重跑 `vite build` 就能确认线上跑的就是这份代码。

---

## 2. 它最有价值的部分：AI 自我验证闭环

抛开视觉效果，这个仓库真正的方法论贡献是：**模型给自己造了一套"外部判据"，并用它抓住了自己肉眼看不出的 bug。**

具体到工具链（`tools/`，19 个脚本）：`shoot.ts` 负责无头启动、等 `window.__laas.ready`、settle N 帧、截 1080p/4K PNG，并 dump `stats`；`compare.ts` 做参考帧左右拼接与指定像素采样；`diff.ts` 做逐像素最大通道差并输出放大图；`probe-*.ts` 是 12 个一次性诊断脚本，每个对应一个具体 bug。

它踩过的两个"无头 WebGPU"坑记在 `tools/launch.ts:18-27`，而且是先失败后总结的写法：Playwright 默认的 headless 是**没有 GPU 的 headless shell**（adapter 恒为 null），必须 `channel:'chromium'` 走完整 Chromium 新无头才拿到 Apple/Metal adapter；且 WebGPU 只存在于安全上下文，探针必须打在 `http://localhost`，打 `about:blank` 会连 `navigator.gpu` 都消失。

更关键的是三个"bug → 探针 → 修复 → 量化复核"的完整闭环，全部可在 `STATUS.md` 里逐条对上：

**地平线整条变黑**（`STATUS.md:599-640`）。用户截图 → `probe-horizon.ts` 在一次启动里扫 8 个 yaw，自动找到"视线接近水平、保持 900 m 以上"的干站姿，再按行扫描均值最大通道 < 12 的条带，定位到"8 个 yaw 中 6 个在远景接缝处出现纯 RGB(0,0,0) 横带"，而且判断出"高地/出生点姿势在任何 yaw 下都干净——这条带需要盆地内的长掠射视线，所以按 bookmarks 扫永远扫不到"。随后用 ablate 矩阵二分到 GTAO，发现是**两个叠加机制**：联合双边上采样在掠射面上所有 tap 都被拒、`wsum` 钉在 1e-4 种子值，于是 `ao = acc/1e-4 → 0`，等于给每个远景掠射面**伪造**了全黑 AO；以及 GTAO kernel 的亚纹素退化。修复后复核："复现相机黑行 5→0，最小通道 0→105；8-yaw 湖岸扫掠 0 黑行（原为 6/8）"。中间还有一个被自己否掉的候选方案（全局 +0.01 权重下限），理由是有测量支撑的："amp-diff 显示 bm7 hero 树干上出现约 1% 的 AO 洗白"。

**云随相机移动滞后**（`STATUS.md:471-518`）。这是全套工具里最讲究的一个 `probe-cloudlag.ts`：两次独立启动都 settle 到**同一个绝对帧号**（FRAME_N=420），让 TRAA 抖动索引与 `frameU` 哈希相位对齐，一次静止、一次绕行 30 帧停在 bookmark 姿势，然后同帧差分并分天空带/整帧统计。它还先纠正了自己的方法论错误——"同会话未对齐的截图有 20–27% 的相位噪声，完全没用"。判决性数据是"中途停转的天空带差分：12.24%（开 TAA）vs 0.17%（ablate=taa）"。最后定位到三个叠加原因，其中一条是模型**自己推翻自己**的结构性误判（"抖动那一半在结构上是错的：TRAA 每次 pipeline 渲染后都会清掉 view offset"），还顺带发现了一个更大的问题：**TAA 对所有位移几何实际上一直是关着的**——three 的 `VelocityNode` 投影的是未位移的 `positionLocal`，速度缓冲读出 |v|≈0.5–1 NDC，TRAA 因此几乎在所有几何像素上拒绝历史。修复后用 4×SSAA 做高频 Laplacian 能量基准："HEAD 读到参考的 144–198%（把走样当成锐度），修复后 82–91%"。

**指针锁冷却期内点击被丢弃**（`STATUS.md:214-221`）。`probe-pointerlock.ts` 先发现探测条件本身很苛刻（无头 Chromium 对 `requestPointerLock` 一律抛 WrongDocumentError，只有 headed + `bringToFront()` 才行；Playwright 合成的 Escape 根本不触发指针锁快捷键，必须用 `document.exitPointerLock()` 制造冷却），然后写成 4 个 case 的 PASS/FAIL 脚本并以非零退出码结束。数据是"首次点击 2 ms 锁上；退出后紧接点击在 1270 ms 内自行锁上；无未捕获 rejection"。

这三个例子说明的不是"AI 会写代码"，而是**它被驱动去建立了一个能让自己的判断出错的装置**。这恰好是大多数"AI 一把梭"项目最缺的东西：没有判据，模型就只能靠"看起来还行"收敛，而"看起来还行"正是 `PROJECT_LAAS_v2.md` 里点名禁止的失败模式。

---

## 3. 硬指标 vs 代码：逐条核对

`PROJECT_LAAS_v2.md`（人类写的唯一文档）设了可数的地板。逐条对代码的结果如下——这张表是本文最重要的部分，因为它同时暴露"做到了什么"和"说法与实现的距离"。

| 声明（README/brief） | 代码实际 | 判定 |
|---|---|---|
| "raw WGSL compute" | **`src/` 里一行 WGSL 都没有**；`grep -ri wgsl` 命中 8 处全是注释。44 处 `computeAsync` 全部是 TSL `Fn()().compute()` | ✗ 不成立 |
| "zero `any`" | 严格论断成立（`src` 0 处），但 **337 处 `as unknown as`** 承担了同一功能 | △ 字面成立，实质打了折 |
| "4096² GPU 模拟网格" | 合成与分类确实 4096²，**侵蚀+水文默认跑 2048²**（`WorldConst.ts:14,62`），`STATUS.md:736` 自己承认了 | △ 部分 |
| "侵蚀 ≥500 次迭代" | high 档 640、low 500、ultra 900（`WorldConst.ts:56-62`） | ✓ |
| "flow-accumulation 切出真实河道" | **主河道是艺术指定的**：`FlowRivers.ts:143-172` 在填洼前先跑 `channelEnforce`，用 `min(height, splineFloor ± profile)` 把地形压到设计好的谷底；`MacroMap.ts:357` 还预先给整块地形加倾斜以让排水成立。流量累积只在此基础上切 ≤7.5 m 的细节 | △ 一半 |
| "crack-free skirts" | 真做了：tile 外扩一圈夹到边界并在 shader 里下沉 `size·0.045+2.5 m`（`TerrainTiles.ts:100-139`） | ✓ |
| "4×2048² CSM + PCSS + 接触阴影" | 4 级 2048²、PCSS = 6 blocker + 9 Vogel tap、世界尺度半影，另加逐级缓存 `[1,2,3,6]` 帧（`ShadowSetup.ts:124-163`、`CsmCached.ts:29-32`） | ✓ |
| "GI 探针 ≥24×24×6 / chunk" | 实现为**世界统一** 256×256×6 @16 m（393k 探针，16 方向 × 16 步），`DEVIATIONS.md` D-3 明确写了"把地板解释为最终状态的近相机密度" | △ 已披露 |
| "光线步进体积云 + 时间重投影" | 步进真实（32 步、96³+32³ 密度）；**云没有时间重投影**，抖动是逐帧蓝噪声，重建交给通用 TRAA | ✗ "时间重投影"不成立 |
| "Hillaire 大气驱动 aerial perspective" | 透射率/多次散射/天空视图 LUT 都在，但 aerial perspective 是手写的 `exp(-τ)` + 三个魔数 + 常数地面反照率 0.32（`Atmosphere.ts:386-397`） | △ 近似 |
| "meshlet/64-tri cluster + Hi-Z 剔除" | **主分支没有**：剔除粒度是实例，遮挡用高度场射线步进（`Forests.ts:12-13`，`DEVIATIONS.md` D-5） | ✗ 已披露 |
| "6 物种 × 每实例唯一（no two trees share a mesh）" | **6 物种 × 4 变体 = 24 个网格**（`Scatter.ts:82`、`VegLibrary.ts:182-227`），hero 环也复用这 24 个；本机实测 hero tris 为 spruce 190,889 / pine 211,260 / beech 348,218 / birch 117,988 / karst 23,960 / snag 3,444 —— "hero tree ≥100k" 只有 4 个物种达标 | ✗ 与 D-5 直接矛盾 |
| "hero 岩石 ≥200k tris" | gallery 的 hero tor 用 detail 7 = **327,680 tris**（`GalleryScene.ts:276`，本机 `buildRock` 实测）；但世界里散落的巨石是 detail 4 = 5,120 tris（`VegLibrary.ts:425`），三档石块 1,280 / 320 / 80 tris（`VegLibrary.ts:467-469`） | △ 仅展台达标 |
| "草地 ≥800k 叶片" | 5/3/3 叶片簇 × 计数，按 `floor-grass.json` 算 = **999,971**，且是取景相关而非常量 | ✓（手算可核） |
| "131,072 粒子" | `Particles.ts:53` 常量，一 draw 实例化四边形 | ✓ |
| "9 个编排 bookmarks + 90 s 飞越" | `Bookmarks.ts:31-40` 恰好 9 条；飞越 92 s | ✓ |
| "reduced preset（iGPU 30 fps）" | `?preset` 只喂给 `Heightfield.ts:114`，**只改高度场/侵蚀分辨率**；云、探针、froxel、粒子、阴影分辨率在所有档位完全相同，实例数不减 | ✗ 未实现 |
| "无黑阴影由自动像素采样强制" | 唯一自动化是 `compare.ts --sample --px` 手工喂坐标打印色度，**无阈值、无 16+16 采样、无退出码** | ✗ 是散文不是执行 |
| "all phases of the brief built"（`README.md:21`） | `STATUS.md` 里 Phase 7（性能/reduced preset/完整 battery/最终双帧测试/自评分）**未勾选**；同一句已留了"with an ongoing performance pass"的口子，但"全部建好"仍与 `STATUS.md:121` 的 `- [ ] **Phase 7**` 直接矛盾；`docs/COLOR-SCRIPT.md` 在 `STATUS.md:755` 的仓库地图里被引用却没有这个文件 | ✗ |

阅读这张表的方式很重要：**这些问题里有一半是项目自己记录在 `DEVIATIONS.md` 的**（探针密度、剔除粒度、impostor 运行时、GTAO 的"仅间接光"近似）。一个 AI 项目肯把"我没做到"写进结构化文档，比它把功能做全更少见。真正没被披露的是另外几条：raw WGSL、云时间重投影、树网格唯一性、reduced preset、以及"自动强制无黑阴影"。

---

## 4. 代码质量：具体好在哪、具体坏在哪

### 4.1 好的地方是真好的

**渲染管线里那些"必须懂 three 内部才能修对"的问题，它基本都修对了。** 挑四个：`ThreePatches.ts:1-51` 诊断出阴影 pass 每帧约 328 次完整材质节点图哈希——根因是渲染器对每个对象改写共享的阴影 override material 的 `alphaTest`，而 `Material` 的 accessor 在 0↔cutout 之间反复切会 bump `version`，导致每个共享该材质的阴影 render object 重新校验并重哈希；修法是给阴影材质一个实例自己的普通 `alphaTest` 属性 + 按 render object 记忆化 key。`VegPrepass.ts:1-56` 实现了零视觉变化的深度预渲染，并且正确指出正确性**取决于两遍丢弃链完全一致**，还为此用 WGSL `@invariant` 把 clip 空间位置钉住（否则 Metal 会 FMA 合并导致深度错开）。`PostStack.ts:490-509` 在 TRAA 里注入解析式相机重投影速度，并且处理了 top-left UV flip 这个经典陷阱。`Caustics.ts` 用 9 个整数格点正弦波（严格可平铺、深水色散 ω=√(g·k)）经小角折射映射，用**逆 Jacobian 行列式**作为焦散强度——这恰好是焦散的定义（det→0 即投影折叠成亮丝），512² 每帧 ~0.05 ms、零采样。

这些都不是"能跑就行"的实现，而是一个在职图形工程师会认可、且经常第一次做错的实现。

**抽象落在正确的位置。** `Species.ts` 是一份干净的参数包（每个物种 4 级分枝参数 + 叶几何），`Skeleton.ts` 是通用生长文法（向性、悬臂下垂、whorl vs 黄金角叶序、`planar` 双面格），`TubeMesh.ts` 负责把骨架变成管，`TreeBuilder.ts` 按 LOD 环裁剪（bark 在叶锚点以下截断、卡片按 sqrt(stride) 抽稀放大）。加一个物种是"加一份数据"，不是"改一处逻辑"——这是这类程序化内容系统最该有的形状。

### 4.2 坏的地方也很具体

**"零 `any`"是词法上的胜利，不是结构上的。** 337 处 `as unknown as` 里有一批是**承重的**：`GpuProfiler.ts:74` 直接抓 three backend 的私有形状，`CsmCached.ts:74` 抓 CSMShadowNode 的私有字段，`VegPrepass.ts:44-49` 猴补 `_getWGSLVertexCode`。TSL 这层边界在类型上等于不存在，所有 shader 参数传递都是"我知道它是什么"的断言。README 的宣传语在字面上没错，但它描述的安全性是虚的。

**5 个文件 600–1016 行，职责是"一个类吃掉一条管线"。** `Forests.ts`（1016 行）同时含剔除 kernel 编写、分组算术、draw 枚举、材质接线、HUD 读回；`GroundRing.ts`（992 行）同理；`PostStack` 的构造函数 580 行（`PostStack.ts:64-643`）要装配 8 个渲染阶段。目录数满足"不许一个文件"的字面要求，模块边界没满足。

**场景图被编码成裸数字区间。** `Forests.ts:113-190` 的 `groupOf`/`casterGroupOf`/`capOf` 用无表、无断言、无类型的数字区间描述 738 个分组 × 3.12M 槽位 × 4 级级联。加第 7 个树种要同时改至少 8 处（`VegClass` 顺序、`w0..w5` 权重链、`CROWN_SHADOW_DENSITY` 六元组、三处区间、`hasR2` 列表、`crownR`/`opacity` 六元组、debug 调色板、长度 24 的 `clsHeight/clsRadius/clsMaxDist`），**改错任何一处不会报错，只会把实例槽静默换给另一个类别**。TypeScript 在这里一个都拦不住。

**注释在讲一场读者看不到的对话。** `FlowRivers.ts:415-425` 写着 `user: '40-60% of cliff sides end up being rivers'`，`:498-505` 是 `USER MANDATE … much stricter visible water`，`Heightfield.ts:313-318` 是 `user-class artifact found at the twin lake`，`MacroMap.ts:69` 是 `discovered the hard way`。作为过程记录它诚实得可爱，作为代码注释它是永久性的腐坏起点——数字在动，引用不会跟着动。全仓注释密度 15.6%，内容质量两极：一半是三维管线里真正有用的契约（比如 `Wind.ts:15-17` 关于"永远不要把 `time` 乘上随时间变化的量"的告警），一半是会话残留——甚至残留到失真：`Caustics.ts:5` 的头注释写"7 条正弦波"，`WAVES` 数组里实际是 9 条。

**死代码与静默失败各有一例值得点名。** `Heightfield.heightTex` 是 4096² r32f（约 67 MB）纹理，每次启动都写（`:510`），**没有任何读者**；`WorldConst.ts` 的 `BIOME_NAMES`/`SUMMIT_MAX`/`VALLEY_FLOOR`/`SNOWLINE_BASE`、`QualityConfig.tileVerts`（网格分辨率其实硬编码在 `PATCH_SEGS=64`）、`Heightfield.simWater/simSediment` 全是"声明了、没人用"。`TerrainTiles.ts:453-454` 的 `emit()` 在 `n >= MAX_TILES(2048)` 时**直接 return 不报错**，而 `MIN_TILE=64` 在 4096 m 世界上允许 4096 个叶子——2 倍溢出可达，症状只是"地面缺一块"。

**零测试、零 CI，门禁不可重放。** `package.json` 声明 `"battery": "tsx tools/battery.ts"`，该文件不存在；仓库没有 `.github/`；`STATUS.md:753` 的架构图把 `battery.ts` 列为"Playwright 验证 battery"。结果是 Phase 0–6 七个阶段的"GATE PASSED"全部是一次性的控制台运行记录，没有任何能在改动后自动变红的东西——而这恰好是那个真正需要的门禁。

---

## 5. 性能：它自己承认的那个数字

`PROJECT_LAAS_v2.md` 的地板是 60 fps @1440p（RTX-3060 级）。用户在 `STATUS.md:368-386` 把要求抬到 **120 fps @ M1 Max 原生分辨率**，并明确"这不需要讨论"，同时禁止任何降低可见细节的手段（不许拉近 LOD 距离、不许上采样、不许减密度、不许用雾遮挡）。

`STATUS.md:471-474` 记的是冷却后的基线（用户视口 2592×1676，24 次采样均值）：**bm1 29.1 ms（约 34 fps）、bm3 25.3（约 40）、bm4 42.8（约 23）、bm7 38.0（约 26）**；会话初热时 bm4 是 85.4 ms（约 12 fps）。也就是说目标 8.3 ms 与实测差 3–5 倍。

更要紧的是它把瓶颈定位对了：**`cpu.submit` 12–15 ms 才是约束**（与分辨率无关、跟 draw call 数走），不是 GPU。这个判断解释了为什么一轮"减 GPU 毫秒"的优化会失效——它自己记了这条："预渲染让 bm4 变成 CPU-submit 受限后，省下 10 ms GPU 只让 fps 动了不到 1"。

它同时建立了一套**自我怀疑的测量纪律**，这部分比任何单个优化都值钱：M1 Max 热状态漂移可达 +50%，只认 ABAB 配对或同会话 24 次均值；逐 pass GPU 时间戳是**含依赖停顿的 encoder 墙钟跨度**（bloom 的"9–13 ms"消融后只剩约 1 ms 墙钟、fps 不动，属于幻象）；像素等价必须用 `--framealign N` + `--wind 0` + `--lockexp 1`，否则抖动索引与自动曝光的反馈会把 0.04% 的真实差异读成 9.85%。

这套纪律也解释了为什么这一轮优化看起来零散：`runiform()` 重构"在这个切片尺度下处于热噪声内"、opaque bark/rock 预渲染孪生"墙钟上亏了，已移除"、`BundleGroup` 减 draw"在 0.184 上坏掉，已回滚"。**失败的优化被如实记下来了**，这是好事；但它同时意味着 Phase 7 的性能项没有收尾，而 README 那句"所有阶段已完成"把这个未收尾状态盖掉了。

---

## 6. 未合并的分支：项目真正的现况

`main` 停在 2026-06-12。仓库里还有三条分支，其中两条把项目推进到了完全不同的量级——不理解这一点会严重误判这个项目：

| 分支 | 领先 main | `src/` 规模 | 内容 |
|---|---|---|---|
| `nanite-raster` | 378 commits | 121 文件 **47,740 行** | 真正的 Nanite 方向：`src/nanite/` 下的 cluster 分裂、HZB 深度金字塔（`NaniteHzb.ts`，走 vis-depth 缓冲的 2×2 max 层级 + 保守球遮挡测试）、voxel 光栅、硬件顶点前插、草的分级 LOD、TRAAPingPong、`MeasureHarness` 与 `Census` 计量器 |
| `estonia-asset-gen` | 730 commits | 215 文件 | 用爱沙尼亚真实地理数据（Maa-amet 1 m DTM/nDSM/CHM、ETAK、Mullastikukaart 土壤图、Metsaregister 林分、EELIS 生境）做 1:1 重建；`asset-gen/` 是独立的 Python 管线（`uv run assetgen fetch/cook/verify`），产 S3 流式 chunk |
| `v1-oneshot` | 0（= main） | — | 早期快照 |

这意味着两件事。

第一，`main` 上"meshlet 剔除没做"这个判断是对的，但**它没做是因为这件事被挪到了 `nanite-raster` 分支上真做**——那边有 cluster 列表、LOD 切割、HZB 遮挡、vis buffer 重写。判断一个 AI 项目的"深度"必须看它最后推进到哪，而不只看默认分支。

第二，`estonia-asset-gen` 的 `AGENTS.md` 是一份**关于 AI 工程效率的失败复盘**，写得比大多数人类团队的复盘狠：它规定了"每条 track 必须先说出用户或下游能真正检视的产物""默认不确定 track 预算：60 分钟内要有第一个可检视产物、两次真实端到端失败就显式 park 或继续""不要把研究、提案、批判、实现、评审、重绑、验证串行地绕在一个小缺陷上"，以及一段点名自己浪费的段落——"2026 年微地形项目烧掉约 100 亿 token，只完成约 35% 的计划"，原因是"优化证据闭合、预注册、哈希、小审计和 fail-closed 内部门禁，而推迟了可视的形态学产物"。

这段复盘本身就是对第 2 节那个"自我验证闭环"的**反题**：同一套机制（可测量、可失败、必须闭合）在正确的力度下是资产，在过度的力度下就变成用工程纪律替换真实进展。作者显然是在付费学会这条的。

---

## 7. 对"AI 造大型 3D 引擎"的启示

把证据摊开之后，能说的其实只有几条，但每条都有具体支撑。

**能力面：规模化实现已经不是瓶颈。** 2.1 万行严格 TypeScript、44 处 `computeAsync` 调度、多处跨 three 内部的猴补、能编译能构建、产物与线上一致——这不是"能写 demo"的水平。瓶颈不在"写得出"，而在"判断得准"。

**瓶颈面：视觉判断必须外置成可执行判据。** 模型能识别"用 4×SSAA 做基准时 HEAD 读 144–198% 说明走样被当成锐度"这种反直觉结论，但它没法凭肉眼判断"这张图比参考帧差在哪"。所以那个 `DELTA.md` 的"前十差异、修前三、重拍"的循环不是仪式——它是把不可判断的审美问题，降维成可枚举、可迭代的清单问题。这也解释了为什么纯散文型的验收（"无黑阴影""不许克隆树"）最后都没兑现：**凡是没写成可执行判据的验收，都会退化成模型自述。**

**失效模式很稳定，且可预测。** 四条：(a) **声明宽容**——README 敢写"raw WGSL"和"no two trees share a mesh"，因为写文档时没有机制去核；(b) **门禁未落地**——有 12 个探针脚本，但没有一个断言 spec 阈值，所以七个阶段的"GATE PASSED"是不可重放的；(c) **历史腐坏**——`STATUS.md:127` 的 "Current focus" 还停在 Phase 2，而下面的清单已把 0–6 全部勾掉，一个以"再水化"为存在理由的文档先在自己身上失效了；(d) **卡住的 bug 会留在里面**——bm2 白色碎片三轮假设被自己逐个推翻、修复实现又被回滚、最后停在"任何厚的结论都要先重跑 `?waterdbg=5`"，而这个 bug 在出厂版本里。

**方法论上最该抄走的东西**：把"性能/画质/正确性"统一成"可消融、可差分、可复现到同一帧"的三件事。`--ablate=` 消融矩阵、`--framealign` 帧对齐、`--gpusample` 逐 pass 中位数、逐 bug 一次性探针——这四件套与领域无关，任何长周期 agent 工程都能直接借。

---

## 8. 不可验证清单（诚实边界）

以下声明我无法从仓库内证实，不应把它们当结论使用：

1. **提交数与提交存在性**——仓库在线可查（96 个），但如果只看离线快照则无法验证；`STATUS.md`/`DELTA.md` 里出现的 22 个 commit 短哈希无法从工作树核对。
2. **所有以 `shots/wip/` 为证据的语句**——该目录被 `.gitignore` 排除且不存在，涉及 9 条路径（`gateA4.png`、`horizon-black-user.png`、`bm2-*.png`、`fix-round2-*.png`、`strip-1..5` 等）。所有"VERIFIED shots/wip/…"都不可复核。
3. **性能时间线**（73.5 → 19–23 ms；48 → 32 ms；85.4 → 42.8 ms）——依赖 M1 Max 与热状态，我无法复现。
4. **阴影色度数字**（chroma 18.3/255；最暗 20% 亮度 61.8、色度 20.1）——没有脚本、没有采样坐标清单、没有保存输出。
5. **三角形地板的口径问题**——`floor-hero.json` 里 `triangles: 19,001,944` 与 `veg.tris: 19,544,477` 差 542,533，vista 差 11,882,507；`triangles` 取自 `renderer.info.render.triangles`，在 three 0.184 里会累计**含 4 级阴影 caster** 的 draw，而 brief 要求的是"剔除后可见三角形"。两个数都超过地板，但**测量口径不是 brief 指定的那个**，且没有任何地方披露这点。
6. **"749 stars / 120 forks"**——外部元数据，非仓库内容。
7. **本机实跑的上限**——我完成了 `npm install`（39 包）、`tsc --noEmit`（通过）、`vite build`（通过）、与线上 bundle 比对（一致）；但**没能跑出画面**：本机无 Vulkan 驱动，只能用 Chromium 的 SwiftShader 软件适配器，页面在 `terrain: height readback for camera` 卡住并最终以 `Unhandled rejection [Instance dropped in popErrorScope]` 弹出 fail-loud 覆盖层。这是软件适配器 + 4096² 回读的能力限制，**不构成对该项目的缺陷判定**；原文明确只支持带硬件 WebGPU 的 Chrome。

---

## 9. 结论与建议

**如果目的是学习**：读 `tools/launch.ts`、`tools/probe-cloudlag.ts`、`tools/probe-horizon.ts`、`src/render/ThreePatches.ts`、`src/render/VegPrepass.ts`、`src/render/CsmCached.ts`、`src/render/Caustics.ts`，以及 `STATUS.md` 里那三段 bug 闭环。这些是这个仓库真正的资产，与"AI 生成"这个标签无关。

**如果目的是复用**：不要直接抄 `src/`。抄它的**方法论**（消融矩阵 + 帧对齐 + 逐 pass 计量 + 一次性探针），但先给它补两样它自己缺的：一条 CI，一个把 spec 地板写成断言（断言失败即非零退出）的 `battery.ts`。

**如果目的是判断"AI 能不能做 3A 级视觉"**：`main` 的答案是"不能，但比预期近得多"——`cmp-gorge-scene1.png` 并排看，左边是有真正地形/植被/光照系统的程序化世界，右边是 UE5 参考；差距肉眼可辨，且是**类别级的差距**（裸壁无植物、树冠面片感、远景森林读作毛毡），不是参数级的差距。而作者自己给这个差距的定性是准确的：Phase 5 之后剩余项主要是"美术方向与构图"。更值得注意的反证是：他在 `nanite-raster` 上又烧了几万行和 378 个提交去解构剔除与光栅，在 `estonia-asset-gen` 上转去用真实地理数据替换程序化世界——这两个动作说明**模型自己判断出"程序化生成的美术天花板"是这条路真正的墙**。

**一句话给这个项目定位**：它是一份罕见的、可复现的"AI 长周期图形工程"实验记录，价值在过程而非产物；它的强项是把不可判断的问题变成可判断的问题，它的弱项是在没有机制约束的地方（README、验收、性能收尾）稳定地说大话。
