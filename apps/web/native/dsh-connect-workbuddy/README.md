<p align="center">
  <img src="docs/assets/dsh-connect-workbuddy-usage-card.png" width="640" alt="dsh-connect-workbuddy 设置卡：模型目录与倍率、图片与可关闭思考开关、活动标签（本页不含任何账号信息）" />
</p>

<h1 align="center">dsh-connect-workbuddy</h1>

<p align="center"><b>把本机登录的 WorkBuddy 模型（国内版与国际版）接入 DeepSeek Harness：每次刷新自动读取积分倍率，逐模型开关图片输入，多账号可切换，并带每日签到与只读积分概览。</b></p>

<p align="center">
  <a href="README.en.md">English</a> ·
  <a href="#文档索引">文档索引</a> ·
  <a href="CHANGELOG.md">更新日志</a> ·
  <a href="https://github.com/dingminhua/dsh-connect-workbuddy/issues">问题反馈</a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-connect-workbuddy"><img src="https://img.shields.io/npm/v/dsh-connect-workbuddy?style=flat-square&label=npm&color=cb3837" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/dsh-connect-workbuddy"><img src="https://img.shields.io/npm/d18m/dsh-connect-workbuddy?style=flat-square&label=downloads&color=cb3837" alt="npm downloads"></a>
  <a href="https://github.com/dingminhua/dsh-connect-workbuddy/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/dingminhua/dsh-connect-workbuddy/ci.yml?branch=main&style=flat-square&label=tests" alt="test status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/dingminhua/dsh-connect-workbuddy?style=flat-square" alt="MIT license"></a>
  <a href="https://github.com/dingminhua/dsh-connect-workbuddy/stargazers"><img src="https://img.shields.io/github/stars/dingminhua/dsh-connect-workbuddy?style=flat-square" alt="GitHub stars"></a>
  <a href="https://dshfind.com/plugins/dingminhua/dsh-connect-workbuddy"><img src="https://dshfind.com/api/badge/dingminhua/dsh-connect-workbuddy" alt="dshfind plugin"></a>
</p>

> **原生构建说明：** 本目录是 DeepSeek Harness 分叉内置的 WorkBuddy 连接器，取自上游 [dingminhua/dsh-connect-workbuddy](https://github.com/dingminhua/dsh-connect-workbuddy) 的 `v5.41.1`（提交 `94cc69de0bd96a6c3fe8dba58c912e5ae461f78a`），随本分叉的 Web/Desktop 构建使用，不从 npm 安装。上游仓库仍是本插件的开发主场；本副本相对于上游的全部改动和同步步骤见 [NATIVE.md](NATIVE.md)。

## 简介

一个独立的 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) bundle 插件，把本机已登录的 WorkBuddy 账号接到 DSH 的模型选择器。
国内版与国际版是两个并行供应商（`workbuddy` / `workbuddy-global`），可同时使用、互不干扰；只需本机 WorkBuddy 登录态，或在浏览器里登录一次。

插件本身不提供账号、不共享凭据、不绕过计费：每次调用都消耗**你自己账号**的额度，按上游给出的倍率真实扣费，插件从不修改账号状态。

## 风险提示

> **WorkBuddy 已开始限制非官方客户端请求。上游一旦收紧限制，插件可能失效。请先阅读[免责声明](#免责声明)，自行评估账号风险；使用官方 WorkBuddy 客户端始终是最安全的选择。**

本插件依赖 WorkBuddy 客户端自身的接口（非官方开放 API），上游调整时可能需要跟着调整。详见[风险提示](docs/README/01-风险提示.md)与[已知限制](docs/README/16-已知限制.md)。

## 快速开始

本分叉的 Web/Desktop 构建已内置该连接器，**不需要执行下面的安装命令**；它们只适用于没有内置它的其他 DSH 安装。如果当前 profile 之前装过 npm 版，先按[从 npm 版迁移](#从-npm-版迁移)移除。

前置：已安装并登录 WorkBuddy 桌面 App；DSH 版本需 `0.1.7-rc.1` 及以上（详见[安装与版本要求](docs/README/07-安装.md)）。

```sh
# 安装
dsh plugin --profile desktop add dsh-connect-workbuddy

# 更新到最新版本（写精确版本号，避免 pnpm 新版本等待期静默回退）
dsh plugin --profile desktop add dsh-connect-workbuddy@<version>
dsh plugin --profile desktop exec dsh-connect-workbuddy doctor   # 第一行确认版本
```

安装、更新或卸载后需重启对应的 DSH 进程。配置入口在**设置面板左侧导航的「WorkBuddy」**。刚发布的版本请写精确版本号，原因与两种绕过路径见[更新](docs/README/08-更新.md)。

### 受支持的宿主范围

本插件要求 DSH `0.1.7-rc.1` 及以上，上界为 `<0.4.0-0`（`0.4.0` 线明确拒绝；`0.3.0-rc.1` 已真机复核）。
随包门禁逐条核对 `dsh-*` peer 范围，任一条不满足就会跳过整个组合包。
完整版本判定表与预发布说明见[安装 · 受支持的宿主范围](docs/README/07-安装.md)。

## 从 npm 版迁移

本分叉的 Web/Desktop 构建把该连接器作为内置行提供，行标识同样是 `dsh-connect-workbuddy`。某个 profile 如果还依赖 npm 版，它的 bundle patch 会在 Web 应用 bundle 之后插入同一个行标识，两份副本互相遮蔽或重复，所以升级前要先移除 npm 版。本分叉不会自动卸载它。

内置行随 `@deepseek-ai/dsh-web-app` 一起加载，不写在 profile 自己的 bundle 列表里：既有 Web profile 升级后下次启动就会带上它，不需要改 profile。之后在插件管理里关掉该行会卸载插件和两个供应商，重新打开时沿用原来的设置、账号和模型选择。

1. 停掉该 profile 对应的 DSH 进程。
2. 从 profile 移除这个包。Web 应用和其他具名 profile 用下面的命令（把 `web` 换成实际的 profile 名）；桌面端的 `desktop` profile 由 Electron 应用独占，源启动器会拒绝 `--profile desktop`，请在桌面应用的插件管理里卸载这个 bundle：

   ```sh
   dsh plugin --profile web remove dsh-connect-workbuddy
   ```

   该命令在 profile 目录里转发给 pnpm，并同步更新 `dsh.profile.bundles`，移除后它不再作为 bundle 层加载。
3. 确认 profile 已不再选择它：`<DSH Home>/profiles/web/package.json` 的 `dependencies` 里没有 `dsh-connect-workbuddy`，`dsh.profile.bundles` 也不再列出它。`node_modules` 里的残留目录只要不再是依赖就无影响。
4. 如果 `<DSH Home>/profiles/web/cordis.patch.yml` 还留着这个行标识的条目（例如之前把该行关掉时写入的 `disabled: true`），删掉那一条。内置行与插件管理里的开关共用同一个行标识，残留的开关会让升级后的内置副本默认处于关闭状态。
5. 重新启动 DSH。设置左侧的「WorkBuddy」由内置副本提供；供应商 id（`workbuddy`、`workbuddy-global`）、共享模型身份、`workbuddy` 设置命名空间，以及插件自己的凭据库（`$DSH_HOME/workbuddy-vault` 和 `.workbuddy-auth.<region>.json` 副本）都没有变化，原有账号、模型选择和已保存设置会直接沿用，无需重新登录。

迁移之后再把 npm 包装回 profile 不属于受支持的配置。

## 功能一览

| 功能 | 说明 | 详细文档 |
| --- | --- | --- |
| 双供应商并行 | 国内版 `workbuddy` / 国际版 `workbuddy-global`，可同时在线，按 tab 分栏管理 | [功能特性](docs/README/02-功能特性.md) |
| 模型管理 | 刷新目录、逐项勾选（草稿需保存）、默认推理档、图片输入、可关闭思考、活动徽标与繁忙度 | [功能特性](docs/README/02-功能特性.md) |
| 自动刷新倍率 | 默认开启、每 6 小时只读重读已保存行的价格与活动徽标，不增删模型；带抖动、失败退避与 429 处理 | [功能特性](docs/README/02-功能特性.md) |
| 账号池 | 多选账号、批量签到/测试、开启后自动换号；成员默认空、显式勾选；每区独立的「自动刷新即将过期的登录」开关 | [账号池](docs/README/06-账号池.md) |
| 只读积分读数 | 卡片与输入框胶囊显示余额，按会话模型自动切区，每 5 分钟刷新 | [功能特性](docs/README/02-功能特性.md) |
| 生图 / 生视频 | `workbuddy_draw_image` / `workbuddy_draw_video`，默认关闭、逐区授权，**会真实扣费** | [功能特性](docs/README/02-功能特性.md) |
| 联网搜索 | 让 DSH 的 `web_search` 走 WorkBuddy 登录态，默认关闭 | [联网搜索](docs/README/03-联网搜索.md) |
| CLI 路线 | `codebuddy_ask` 工具 + `/codebuddy` 指令，让本机 CodeBuddy CLI 直接干活，默认关闭 | [CLI 路线](docs/README/10-CLI路线.md) |
| 命令行诊断 | `status` / `doctor` / `logout`，无需浏览器确认状态 | [命令行](docs/README/11-命令行.md) |

更多能力（模型可用性测试、排队位次、福利领取、扫码登录、凭据导入导出、渠道校验兜底等）见[功能特性全文](docs/README/02-功能特性.md)。

**图标样式**：在设置页「能力」tab 最下方选择，默认是本插件图标，另一个皮肤跟随主题文字颜色；选择立即应用到侧边栏、页头和面板，保存在当前浏览器（其他浏览器需单独设置）。

## 文档索引

各项能力的完整说明按章节放在 `docs/README/`，点击标题即可跳转：

**入门与安全**

- [风险提示](docs/README/01-风险提示.md) — 非官方接口风险与账号评估
- [安装](docs/README/07-安装.md) — 版本要求、宿主范围、安装排错（`ERR_PNPM_IGNORED_BUILDS`）
- [更新](docs/README/08-更新.md) — 市场索引滞后、pnpm 等待期与绕过路径
- [平台支持](docs/README/09-平台支持.md) — Windows / macOS / Linux 差异、服务器搬运凭据
- [免责声明](docs/README/17-免责声明.md) — 账号风险与使用边界

**核心功能**

- [功能特性](docs/README/02-功能特性.md) — 全部能力的完整说明
- [工作原理](docs/README/04-工作原理.md) — 双栈隔离、凭据读取、加密字段处理
- [账号池](docs/README/06-账号池.md) — 自动换号、排序规则、批量动作、出池/回池
- [联网搜索](docs/README/03-联网搜索.md) — WorkBuddy 搜索提供方配置与边界

**网络与排障**

- [CN 网关回退](docs/README/05-CN网关回退.md) — 公司网络 SNI 拦截与备选主机
- [反向代理 / 局域网访问](docs/README/15-反向代理.md) — `trustedHosts` 与 403 排查
- [命令行](docs/README/11-命令行.md) — 诊断命令与设备身份环境变量
- [已知限制](docs/README/16-已知限制.md) — 凭据、策略拒绝、跨区域上下文等已知问题

**进阶与项目**

- [CLI 路线](docs/README/10-CLI路线.md) — CodeBuddy CLI 桥接的配置、权限与边界
- [开发](docs/README/12-开发.md) — 构建、`link:` 安装、宿主心跳、`chatStream()` 用法
- [市场收录与展示](docs/README/13-市场收录.md) — 注册表条目、截图与包元数据
- [隐私与脱敏](docs/README/14-隐私与脱敏.md) — 无遥测承诺与仓库脱敏规则
- [致谢](docs/README/18-致谢.md) — 参照项目与许可证

第三方依赖合规说明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)，许可证见下方。

## 平台支持

Windows、macOS、Linux 都是受支持目标，**Windows 是一等目标平台**：CI 在 `windows-latest`
跑完整套件，凭据路径、进程心跳、App 定位、设置写入四处都有 Windows 专属分支与测试。
各平台差异与已知限制见[平台支持](docs/README/09-平台支持.md)，平台约束登记处见
[`docs/WINDOWS.md`](docs/WINDOWS.md)。

## 免责声明

本项目**仅供个人学习和研究使用**，第三方接入存在账号或功能受限、**账号封禁**等风险；能够正常调用、正常扣费不代表获得官方授权。因使用本项目产生的后果由使用者自行承担，作者不对任何直接或间接损失负责。
本项目与腾讯、WorkBuddy、DeepSeek 均无关联，未获其授权或认可。完整条款见[免责声明](docs/README/17-免责声明.md)。

## 许可证

[MIT](LICENSE) · Copyright (c) 2026 LaoDing
