# 复盘：Superagent 交接切片

[English](retro.md) | 中文

本次复盘回顾构建 Superagent 交接切片的会话，并把结论作为环境条目交给 Superagent。

## 范围与证据

复盘覆盖内置交接技能、交接清单解析器、受门的导入、按 frontier 接单、评审门，以及产出它们的会话。

证据来自各切片提交的日志、随包发布的技能正文、解析与导入测试、面板证据脚本，以及在一个新签出的工单目录里第一次运行测试的结果。

## 发现

### 1. 随包发布的交接示例没有检查

`eng-to-superagent` 技能里的示例是人会复制的那份交接清单，但解析测试读的是 [checkout.yml](../../../apps/web/native/dsh-superagent/tests/fixtures/handoff/checkout.yml) 里的另一份副本，没有任何测试解析这份 YAML 示例；最接近的检查只断言正文里有 `## Manifest format` 标题。

因此解析器改了字段后，测试仍可通过，而随包发布的示例可能写出导入会拒绝的字段。

处理：用 `parseHandoffManifest` 解析技能里的 YAML 示例的自动检查。

### 2. 每次改动都要重新摸索面板证据流程

面板的前后对比证据来自真实种子状态、两个端口上的两次构建、从运行日志里读到的 Web token，以及一次 Playwright 抓图；[evidence/](../../../evidence/) 下的种子与抓图脚本记下了其中大部分，但没有任何 cookbook 或 README 说明这套顺序。

下一次需要面板证据的改动会重复这次寻找。

处理：一个记录这套顺序的 cookbook 页面，以及从 Superagent 开发说明指向它的导航指针。

### 3. 新签出在跑包测试前需要构建产物

新签出里第一次运行包测试，在任何测试执行前就停在 `Failed to resolve entry for package @deepseek-ai/cordis`；执行 `pnpm run build:artifacts` 后同一条命令通过。那次运行是本次改动的工单签出里的 `pnpm --filter dsh-superagent exec vitest run tests/handoff-import.spec.ts`。

构建要求写在产物与启动的说明里，但没有写成这个测试失败的原因和解决办法。

处理：一条导航指针，记录包测试前的安装与构建步骤，以及它们避免的错误。

## 交接

这些发现成为 [superagent.yml](superagent.yml) 里的四个环境条目：一个自动检查、一个 cookbook 页面和两个导航指针；指向该流程的指针依赖它链接的 cookbook 页面。

导入把它们建成 Ticket，用的是与功能条目相同的清单和门；这次复盘本身不修改工作区。
