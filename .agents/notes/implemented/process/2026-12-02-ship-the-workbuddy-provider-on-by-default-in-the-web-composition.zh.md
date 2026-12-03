# Agent Note: 在 Web 组合里默认开启 WorkBuddy 供应商

Status: implemented

[English](2026-12-02-ship-the-workbuddy-provider-on-by-default-in-the-web-composition.md) | 中文

## 问题

请求人每天使用 WorkBuddy 的模型，并明确要求收编后的插件默认开启。该插件是使用 WorkBuddy 桌面端登录态与私有接口的非官方集成，存在账号封禁与接口变更风险，而且只要挂载就会启动后台工作。让每个 Web 与 Desktop profile 都加载它很难回退：profile、插件页预期、文档与组合测试都会以它为前提，用户也会把 WorkBuddy 供应商当成产品的一部分。

## 决策

随发布提供的 Web 应用 bundle 依赖收编后的 WorkBuddy 插件，并插入它的行，不覆盖任何配置。现有与新建的 Web profile（含运行同一组合的 Desktop）更新后即加载它。它的可见入口是设置里的 WorkBuddy 分区；插件页不渲染内置 profile bundle 的行，因此组合中的行通过插件管理开关控制。收费与高权限能力保持上游默认关闭，风险、隐私与免责声明文档保留在树内。headless、SDK、SDK-minimal 与 ACP profile 不默认选择它。

## 备选方案

- **做成默认关闭的可选 bundle。** 对一个非官方集成来说这是最安全的默认值，但请求人明确选择默认开启，好让现有 profile 无需动作；而且这样插件会落在默认组合测试之外，行坏了也看不出来。
- **插入但默认 disabled。** 代码仍在发布里，但用户要自己找到这一行并启用，和安装外部 bundle 一样麻烦，不满足请求。
- **作为独立 bundle 写进 Web profile 模板。** 这样有独立卡片，但模板只影响新建 profile；现有 profile 需要迁移，而 Web 应用 bundle 的一行会立即覆盖到它们。
- **放进产品特性开关。** 这会多出请求没要求的配置面和第二条默认规则，并让随构建发布的默认值变得含糊。

## 后果

每个 Web 与 Desktop profile 都会加载该插件及其启动路径，供应商、设置页与插件管理行成为发布产品的一部分。本机用户未登录 WorkBuddy 前不会出现任何模型，收费或高权限能力保持关闭直至启用。本 fork 在上游风险提示可见的前提下接受非官方接口与账号风险；关掉整个集成只需一次插件管理开关操作。组合与同步测试必须持续证明这一行的存在，headless、SDK、SDK-minimal 与 ACP profile 仍保持按需启用。
