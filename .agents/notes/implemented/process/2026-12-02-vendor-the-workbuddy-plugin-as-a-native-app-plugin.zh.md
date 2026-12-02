# Agent Note: 把 WorkBuddy 插件作为原生应用插件收编

Status: implemented

[English](2026-12-02-vendor-the-workbuddy-plugin-as-a-native-app-plugin.md) | 中文

## 问题

本 fork 已经在 apps/web/native 下自带两个私有原生插件，而负责人希望把 WorkBuddy 连接器（v5.36.1 的成熟外部 bundle，约 150 个源文件、160 个测试）并入同一套构建。落位决定适用哪些仓库门禁、这个包是否发布，以及每次上游发版是复制还是合并。事后再搬会改变包身份、发布渠道与文档链接。

## 决策

把上游仓库 v5.36.1（commit 45a5ba2e556ebecca8ee3cf5a695e21d8809b83f）收编到 apps/web/native/dsh-connect-workbuddy，作为名为 dsh-connect-workbuddy 的私有 workspace 包。保留上游目录结构、风格、测试与文档，只为本 fork 当前包调整打包、构建与宿主绑定接缝。上游仓库仍是开发主仓；本 fork 记录基线 commit 与本地改动清单，同步时复制较新版本并重放该清单。本 fork 不发布这份收编副本。

## 备选方案

- **作为 @deepseek-ai/dsh-workbuddy 发布到 packages/connector。** 这会把它变成带市场条目的一等发布产物，但要把收编树送进 packages 流水线：对约 150 个第三方文件强制逐文件 100% 覆盖率、导出 JSDoc、错误类型、类型转换与风格门禁，而且每次上游同步都会变成合并而不是复制。它还会让这个非官方 WorkBuddy 集成被理解为由 DeepSeek 拥有并提供支持。
- **保持外部包，只加进官方目录。** 这是改动最小的方案，但不满足“随构建默认启用”的要求：每个 profile 仍要安装 npm 包，本 fork 的构建、类型与组合测试也永远看不到这些代码。
- **在仓库内重写插件。** 忠实重写一个成熟且带 160 个测试的实现会丢掉上游修复，并重复负责人已在做的维护，而请求并没有要求这样做。

## 后果

插件以默认方式随本 fork 的 Web 与 Desktop 构建发布，保留上游包名、作者与许可证，但不会成为本 fork 的 npm 发布物。放在 apps/web/native 下使它和 dsh-im、dsh-superagent 一样享受 linter 与覆盖率豁免，上游风格得以保留；代价是本 fork 要维护一份记录在案的小改动清单，并为上游修复手工重新收编。将来若要迁入 packages，会是一次有意的迁移而不是改名，因为包身份、发布方式和覆盖率预期都会改变。
