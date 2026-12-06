# 00150 — 分析 GitHub 项目 Braffolk/fable5-world-demo

- **日期**：2026-12-06
- **背景**：请求人给出 <https://github.com/Braffolk/fable5-world-demo>，要求"分析这个项目"。这是一个由 Claude Fable 5 在 2026-06-10 至 06-12（首末提交间隔约 44 小时）近乎自主完成、以 WebGPU + three.js 在浏览器里跑全程序化 4×4 km 开放世界的实验项目，分析的价值在于它的工程方法与声明纪律，而不是它的画面。
- **基线**：`main` 分支，最新提交 `2026-06-12`（96 个提交，单作者），MIT。另对照两条未合并分支：`nanite-raster`（领先 378 提交，`src/` 47,740 行）与 `estonia-asset-gen`（领先 730 提交，含独立 Python 资产管线）。
- **方法**：全量克隆 tar 包（175 MB）+ 4 个并行子代理分区通读 `src/`、`tools/`、`STATUS.md`、`docs/`；本机实跑 `npm install`、`tsc --noEmit`、`vite build`；把构建产物与线上 demo 逐字节比对；另取两条分支的源码与文档做对照。
- **范围**：`fable5-world-demo-analysis.zh.md`（新，仓库根）、`logs/00150`、`.dsh-superagent/pr/`（工单正文）。没有改动本仓库的任何代码或配置。

## 1. 交付

| 产物 | 位置 | 内容 |
|---|---|---|
| 项目分析 | `fable5-world-demo-analysis.zh.md` | 10 节（0–9）：一句话结论、可验证事实基线、AI 自我验证闭环、硬指标逐条核对、代码质量的两面、性能实测、未合并分支的现况、对"AI 造大型 3D 引擎"的启示、不可验证清单、结论与建议 |

分析文档沿用了仓库既有的第三方项目分析格式（[`rust-anything-analysis.zh.md`](../rust-anything-analysis.zh.md)、[`rea-integration.zh.md`](../rea-integration.zh.md)）：标题下方标注分析对象与基线，结论一律挂 `file:line`，无法证实的单独列节。

## 2. 关键发现

| 结论 | 证据 |
|---|---|
| 规模与严格性属实 | `src/` 19,180 行 / 74 文件，`tools/` 1,886 行；`tsc --noEmit` 与 `vite build` 均通过；`src` 零 `any`、零 `TODO` |
| 构建产物可离线复核 | 本地 `vite build` 输出的 sha256 与 `cloudfront.net/laas/assets/index-yV70fl8R.js` **完全相同** |
| "raw WGSL compute" 不成立 | `src/` 中 `grep -ri wgsl` 的 8 处命中全是注释；44 处 compute 全为 TSL `Fn()().compute()` |
| "4096² 模拟网格" 部分成立 | 合成/分类 4096²，侵蚀+水文默认 2048²（`WorldConst.ts:14,62`） |
| 主河道是艺术指定而非模拟涌现 | `FlowRivers.ts:143-172` 在填洼前用 `min(height, splineFloor)` 压出设计谷底；`MacroMap.ts:357` 预加地形倾斜保证排水 |
| "no two trees share a mesh" 被仓库自身推翻 | `Scatter.ts:82` + `VegLibrary.ts:182-227`：6 物种 × 4 变体 = 24 网格；`DEVIATIONS.md` D-5 记为 K 变体策略 |
| "云有时间重投影" 不成立 | 抖动为逐帧蓝噪声，重建交给通用 TRAA，无云辐射历史 |
| `?preset` 只影响地形分辨率 | `params.preset` 唯一消费者是 `Heightfield.ts:114`；云/探针/froxel/粒子/阴影分辨率每档相同 |
| 无测试、无 CI，门禁不可重放 | 仓库无测试文件与 `.github/`；`package.json` 声明的 `tools/battery.ts` 不存在 |
| 性能未达自设目标 | `STATUS.md:471-474` 冷基线 23–40 fps @2592×1676，用户指令为 120 fps；瓶颈已正确定位为 `cpu.submit` 12–15 ms |

## 3. 为什么值得写进日志

这个项目的价值不在产物，在过程：

- 它把"AI 自评"从散文变成了装置——`--ablate=` 消融矩阵、`--framealign` 帧对齐、`--gpusample` 逐 pass 中位数、每 bug 一支一次性探针。`STATUS.md:597-640`（地平线全黑）、`:471-518`（云随相机滞后）、`:214-221`（指针锁冷却）是三个完整的 bug→探针→修复→量化复核闭环，其中云那一条还包含模型自己推翻自己结构性误判的记录。
- 它的失效模式同样稳定：凡是没写成可执行判据的验收都会退化成自述（"无黑阴影由自动采样强制"实际是手工喂坐标打印色度，无阈值无退出码）；历史会腐坏（`STATUS.md:127` 的 Current focus 停在 Phase 2，而下方清单已勾掉 0–6）；卡住的 bug 会留在出厂版本里（bm2 白色碎片三轮假设被逐个推翻，修复实现被回滚）。
- `estonia-asset-gen` 分支的 `AGENTS.md` 是一份针对 AI 工程效率的自审："2026 年微地形项目烧掉约 100 亿 token，只完成约 35% 的计划"，原因是把证据闭合与内部门禁排在可视产物之前。它与第 2 节那套闭环是同一机制的正反两面。

因此本文只提交分析文档与这条记录，不引入上游代码，也不改动仓库行为。

## 4. 校验

| 命令 | 结果 |
|---|---|
| `npm install`（在解包的上游树里） | 39 包，通过 |
| `npx tsc --noEmit` | 退出 0 |
| `npx vite build` | 通过，产出 1,077,618 B（gzip 317 KB） |
| `sha256sum` vs 线上 bundle | 一致 |
| 本机无头 WebGPU 实跑 | **未成功**：本机无 Vulkan 驱动，只有 SwiftShader 软件适配器；页面在 `terrain: height readback for camera` 处停滞并以 `Instance dropped in popErrorScope` 触发 fail-loud 覆盖层。属软件适配器 + 4096² 回读的能力限制，不构成缺陷判定，已写入分析文档第 8 节 |

## 5. 已知边界

所有以 `shots/wip/` 为证据的上游语句（9 条路径）无法复核，该目录被 gitignore 且不在仓库内；性能时间线与色度数字依赖作者的 M1 Max 与热状态；三角形地板的两个计数器口径不一致（`renderer.info.render.triangles` 含 4 级阴影 caster，与 `veg.tris` 在 vista 上差 11.9M），两个数都超地板但口径不是 brief 指定的那个。以上均已列进分析文档的"不可验证清单"。
