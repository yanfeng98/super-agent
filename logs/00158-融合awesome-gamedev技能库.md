# 00158 — 把 awesome-gamedev-agent-skills 融合进 Game Studio

- **日期**：2026-12-13
- **背景**：请求人要求把 `gamedev-skills/awesome-gamedev-agent-skills` 融合进现有的游戏能力，做到 1+1>2。设计先比较了「独立可选 bundle」与「融合进 Game Studio」，选定后者：不新增 bundle、不新增游戏入口、只加一条目录项，把 76 个主题变成工作室的实现配方层，并把引擎检测与检查器接进现有机制。
- **基线**：上游固定提交 `38c4a0267b7fc7e454a53186992ba30d209f04ac`（2026-12-07，Apache-2.0），76 个主题、220 个上游文件、1.81 MB（十进制）。
- **交付**：`assets/implementation-kit/`（76 主题、14 个家族索引、入口技能、Apache-2.0 许可与 upstream 记录）、第三个 provider、`engine-detection.ts`、5 个检查器、`checks.spec`/`corrections.spec` 等测试、双语包 README 与用户指南、设计附录 B。

## 1. 关键决定

| 决定 | 结论 |
|---|---|
| 交付形态 | 有机融合：`skill-game-studio` 内第三个 provider，只公开 `game-studio-implementation` |
| 目录成本 | 29 → 30 条，描述合计 ≤6,500 字符 |
| 引擎检测 | 12 个检测身份、10 个 profile 家族；tier A/B；只建议不改写 `project.yaml` |
| 检查器 | 5 个只读 Python 脚本接入 engine/design/release 技能 |
| 修正 | K1–K7、C1–C4 随包修好；C5 作为已披露漂移写进 `KNOWN-ISSUES.md` |
| three.js | 三个技能不接，改道既有 `threejs-game-director` |

## 2. 命令与结果

```sh
pnpm exec vitest run packages/skill/skill-game-studio/tests --maxWorkers=2
# 31 个测试文件，125 passed / 1 skipped

pnpm exec tsc -p packages/skill/skill-game-studio/tsconfig.json --noEmit   # 0
pnpm exec oxlint <changed files>                                          # 0 warnings / 0 errors
pnpm run test:docs                                                        # 22 passed / 0 failed
node packages/skill/skill-game-studio/scripts/sync-implementation-kit.mjs --source /tmp/awesome-gamedev-agent-skills --check
# implementation kit matches the pinned checkout
```

`checks.spec.ts` 的 fixture 实跑 Godot preload、全透明 PNG、Steam 无 depot、docs `--strict` 与 Unity `--help`；`corrections.spec.ts` 断言 K2/K3/K4/K6/K7/C1–C4 的修正文本与 manifest 字段。

## 3. 回滚

- 删除 `packages/skill/skill-game-studio/assets/implementation-kit/`、三个 `checks/` 目录、`src/engine-detection.ts`、`tests/engine-detection.spec.ts`、`tests/checks.spec.ts`、`tests/corrections.spec.ts`、`scripts/sync-implementation-kit.mjs`。
- 还原 `src/index.ts`、`src/workspace-context.ts`、`src/artifact-tool.ts` 与相关测试、README、MIGRATION、用户指南、设计附录；删除本条日志与设计 note。
- 不影响 Session 格式、持久化数据或 SDK 投影；Game Studio 默认关闭。
