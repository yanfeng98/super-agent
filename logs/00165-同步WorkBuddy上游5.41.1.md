# 00165 — 同步 WorkBuddy 连接器上游 5.41.1

- **日期**：2026-12-19
- **背景**：`apps/web/native/dsh-connect-workbuddy` 收编的上游
  `dingminhua/dsh-connect-workbuddy` 已从 `v5.38.2` 前进到 `v5.41.1`
  （2026-12-19 发布），请求人要求检查并更新到最新上游版本。
- **范围**：仅 `apps/web/native/dsh-connect-workbuddy`、其 README 本地说明、
  `NATIVE.md` 与本日志；锁文件无变化。
- **基线**：`v5.38.2` → `v5.41.1`（上游提交 `94cc69de`）。

## 1. 上游变化概要

| 版本 | 主要变化 |
|---|---|
| 5.38.3 – 5.38.17 | 凭据 5.13 目录与自动续期、搜索接管可视化与自动模式、刷新令牌到期与边缘 401 回退、reasoning 自检、回退目录重采 |
| 5.39.0 | 适配 DSH 0.3.0-rc.1：移除停发的 `dsh-client-ui-settings-plugins`，peer 上界推到 `<0.4.0-0`，React 19.3，测试改用 `slot-core.ts` 双线解析 `SlotCore` |
| 5.39.1 – 5.40.3 | 搜索接管竞态、凭证有效期与市场兼容、历史思考跨步骤重放、积分账本隔离、国际版积分单位单复数回归 |
| 5.41.0 | 生图/生视频说明书可选由运行时 skill 承载（`runtimeSkillGuides` 默认关闭）；`schemastery` 改为仅 peer + dev，不再进 `dependencies` |
| 5.41.1 | 凭据按来源隔离续期（桌面端/导入只读、插件 OAuth 独立续期）；账号池保存开关回弹、剩余时间进位文案、窄行模型名省略 |

## 2. 本地增量重放

按 `NATIVE.md` 的清单在 v5.41.1 上重放，并因上游已自带部分改动而收缩：

- 上游 5.39.0 已删除 `dsh-client-ui-settings-plugins` 并期望三个客户端注入包，
  旧的第 5/6 条大部分不再需要；`tests/dsh-line.spec.ts` 仍不随本仓分发，
  `tests/issue283-optional-client-ui-peers.spec.ts` 改查 `workspace:*`。
- 私有工作区包、workspace 协议、去掉 `prepare`、`tsc-compat` 版 typecheck 保留；
  `package.json` 跟随上游去掉 `dependencies` 段，`schemastery` 留在 peer 与 dev。
- `src/client/index.tsx` 与 `tsdown.config.ts` 继续把 `@deepseek-ai/dsh-client-ui-slots`
  写成 `/client` 子路径。
- `src/at-rest.ts` 的 WSL 版本化可执行文件校正迁到上游新的候选循环与四处调用点；
  `src/catalog-write.ts` 的 revision CAS 与重试补丁原样保留。
- `tests/slot-core.ts` 额外接受动态导入返回的模块命名空间（本仓 vitest 把
  `./client` 别名到客户端源码入口）；`tests/setup-per-file-home.ts` 的 WSL 终端变量
  清理、`tests/catalog-write.spec.ts` 的重试用例、九个本仓接缝测试与配置别名照旧。
- 两篇 README 的原生构建说明改为 `v5.41.1`，迁移章节保留。

## 3. 验证

| 检查 | 结果 |
|---|---|
| `pnpm --filter dsh-connect-workbuddy run build` | 通过，6 项入口产物齐全 |
| `pnpm --filter dsh-connect-workbuddy run typecheck` | Host 与 Client 两个项目 0 error |
| `pnpm --filter dsh-connect-workbuddy run test` | 305 文件通过 / 1 跳过，4481 用例通过 / 2 跳过 |
| `node scripts/check-pii.mjs --quiet` | clean |
| `pnpm run build:artifacts` | 15 项门禁全部通过（含 WorkBuddy plugin 3.76s） |
| `pnpm run build:check` | 2 项聚合检查通过 |
| `pnpm run typecheck` | 5 项聚合检查通过 |
| `pnpm exec vitest run --config vitest.expected.config.ts apps/cli/tests/profiles/web/tests/workbuddy.expected.e2e.ts` | 2/2 通过 |
| `pnpm run lint` | 0 warning / 0 error（9128 文件） |
| `git diff --check` | clean |
| `pnpm run test:docs` | 22 项中 16 通过、6 项失败，失败项均在本目录之外（`docs/subsystems/filesystem.md`、`docs/persistence-changes/...`、`awesome-gamedev-agent-skills-analysis.zh.md`、`logs/00159-复核上游0.3.0-rc.1同步.md`、`evidence/...`、`docs/specs/...` 四篇双语配对、`packages/memory/memory-automation/README.zh.md`），与本次改动无关 |

与上游 v5.41.1 的 `diff -rq` 只剩 `NATIVE.md`、九个本仓测试文件与 `NATIVE.md` 记录的那些文件差异。
