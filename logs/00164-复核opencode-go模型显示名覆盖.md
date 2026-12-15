# 00164 — 复核 opencode-go 模型显示名覆盖

- **日期**：2026-12-15
- **背景**：前序工单把本机 `~/.dsh/profiles/web/cordis.patch.yml` 中
  `providers.opencode-go.deepseek-v4.1-flash` 的显示名通过 `modelOverrides`
  覆盖为线上名称 `DeepSeek V4.1 Flash 1214`。本次复核该修改是否正确、是否在
  运行中的 Web 中生效。
- **结论**：修改本身正确，无需改动或修复；本机 profile patch 保持原样，本分支
  只记录复核过程与证据。

## 1. 配置核对

profile patch 的 `llm-pi-ai` 行保持原有 `apiKeyEnv: OPENCODE_GO_API_KEY`，并在
`config.providers.opencode-go.modelOverrides.deepseek-v4.1-flash.name` 写入
`DeepSeek V4.1 Flash 1214`；该行没有 `models` 列表，`opencode-go` 是已安装
pi-ai 目录路由，覆盖键与目录中的模型 id 一致，符合 `modelOverrides` 的使用条件。

| 检查 | 结果 |
|---|---|
| `pnpm dsh --profile web --dump-config` | 合成后的 `llm-pi-ai` 行包含上述 `modelOverrides` 与 `apiKeyEnv` |
| 源码探针读取本机 profile patch 调用 `resolveProfiles` | `deepseek-v4.1-flash` 的 `name` 为 `DeepSeek V4.1 Flash 1214`，id、api `openai-completions`、contextWindow 1000000、maxTokens 384000、模型数 31 均正确，`modelErrors`、`catalogError` 为空，`apiKeyEnv` 为 `OPENCODE_GO_API_KEY` |
| 线上目录 `https://opencode.ai/inference/go/v1/models` | `deepseek-v4.1-flash` 显示名仍为 `DeepSeek V4.1 Flash 1214` |
| 隔离 Web 实例使用本机 profile patch 的完整副本 | 显示 `DeepSeek V4.1 Flash 1214`，服务端 stderr 无告警 |

## 2. 运行中 Web 与热重载

- 运行中的 `127.0.0.1:3080` Web 进程（PID 1994）启动于 07:39，早于 profile
  patch 的 15:19 修改；该进程持有 profile 目录和 `cordis.patch.yml` 的 inotify
  监听，且其启动时加载的 HMR / `llm-pi-ai` 代码与本分支基点 `484c49dadc` 的对应
  逻辑一致（profile patch 监听、配置重新合成、`modelOverrides` 的 `name` 解析均
  未变化）。
- 在同一隔离实例中先以不含覆盖的配置显示 `DeepSeek V4.1 Flash 1017`，运行中写入
  覆盖后不刷新页面即更新为 `DeepSeek V4.1 Flash 1214`，见
  [证据](../evidence/model-name-override-audit/evidence.md)。
- 运行中的 3080 实例需要其进程登录令牌才能直接打开页面，本次没有持有该令牌；
  生效性由运行进程的 profile patch 监听、配置解析结果及上述同版本热重载复现共同
  确认。

## 3. 变更

无产品代码、配置模板或本机 profile 修改；仅新增本记录与
`evidence/model-name-override-audit/` 下的前后截图、捕获脚本和结果。
