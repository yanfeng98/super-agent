# Agent Note：Game Studio 实现配方库

Status: implemented

[English](2026-12-13-gamedev-implementation-kit.md) | 中文

## 问题

Game Studio 覆盖了设计、制作、QA 与发布，但引擎级实现细节——场景与节点、输入、物理、存档、UI、shader、多人、导出——留给模型或项目自己解决。承载这些内容的上游库有 76 个技能；若作为第二个 bundle 接入，会多出约 2.87 万字符目录与第二个路由，而内容仍游离在引擎检测、随包检查与阶段证据之外。

## 决定

- 把 Apache-2.0 库作为 `skill-game-studio` 内第三个家族随包（`assets/implementation-kit/`），使用独立 provider 与署名，只公开一条目录条目 `game-studio-implementation`，覆盖 76 个主题与 14 个家族索引。
- 阶段、简报、QA 证据、阶段门禁与发布批准仍归工作室工作流；配方库只回答实现细节与「哪个检查能证明它」。
- 引擎指纹表原生放在 `engine-detection.ts`，由工作区提示与 `view: engine` 共用；检测只是建议，永不覆盖 `project.yaml`。
- 可配置引擎家族扩到 10 个：tier B 引擎在 `project.yaml` 里按名记录，命令来自项目与配方库，不编造默认值或 coherence。
- 把 5 个只读 Python 检查器接进 engine、design、release 技能；复核发现 K1–K7 与 C1–C4 以 override 或检查器补丁修好，C5 作为已披露漂移留在 `KNOWN-ISSUES.md`。
- 用 `scripts/sync-implementation-kit.mjs` 从固定提交重建，应用 `upstream/overrides/`，并用 `--check` 证明提交树一致。

## 备选方案

**第二个可选 bundle。** 工作室本身不用改，但会多出 77 条目录项（游戏会话约 2.87 万字符）、第二套路由权威，而且配方与工作室检查之间没有连接。

**把 76 个主题作为 76 条技能塞进工作室 provider。** 目录成本与 bundle 相同，且 Apache-2.0 内容会继承工作室的 MIT 上游署名。

**用工具视图代替技能。** 省下一条目录项，但多一套工具协议，catalog 里也没有入口。

## 后果

- 目录只多一条描述（约 250 字符）；配方库 1.81 MB 的指南、参考、脚本与资产随包发布，按需读取。
- 工作室现在检测 12 个引擎身份（10 个 profile 家族），报告证据、档位与版本来源；tier B 的命令来自配方库与项目，不来自编造的 profile。
- three.js 继续走既有手工艺包；配方库排除了上游三个 three.js 技能，不引入第三个 pin。
- 以后每次同步都会重放 override；上游修好某个主题时，必须在同一次变更里删掉对应 override。
