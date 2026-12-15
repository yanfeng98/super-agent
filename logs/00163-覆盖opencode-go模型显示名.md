# 00163 — 覆盖 opencode-go 的 deepseek-v4.1-flash 显示名

- **日期**：2026-12-15
- **背景**：前序核对（`logs/00162-检查opencode-go模型列表.md`）发现 OpenCode Go 线上
  `deepseek-v4.1-flash` 显示名为 `DeepSeek V4.1 Flash 1214`，而 `@earendil-works/pi-ai`
  1.10.0 内置目录仍为 `DeepSeek V4.1 Flash 1017`。请求人要求在本机 profile 的
  `providers.opencode-go.modelOverrides.deepseek-v4.1-flash.name` 覆盖该显示名。
- **范围**：仅修改本机 `$DSH_HOME/profiles/web/cordis.patch.yml` 中 `llm-pi-ai` 行的
  `config.providers.opencode-go`；仓库不涉及产品代码、配置模板或界面改动。

## 1. 配置变更

`llm-pi-ai` 行的 `opencode-go` 保留原有 `apiKeyEnv: OPENCODE_GO_API_KEY`，增加：

```yaml
modelOverrides:
  deepseek-v4.1-flash:
    name: DeepSeek V4.1 Flash 1214
```

## 2. 校验

| 检查 | 结果 |
|---|---|
| `pnpm dsh --profile web --dump-config` | 合成后的 `llm-pi-ai` 行包含上述 `modelOverrides`，`opencode-go` 的 `apiKeyEnv` 保留 |
| 源码探针（读取该 profile patch 后调用 `resolveProfiles`） | `deepseek-v4.1-flash` 的 `name` 为 `DeepSeek V4.1 Flash 1214`，`id`、上下文 1,000,000、输出上限 384,000、31 个模型与 `apiKeyEnv` 均保持不变 |
| 隔离 Web 实例实拍（同一检出、独立 `DSH_HOME`、1440x900、浅色主题、英文界面） | 基线显示 `DeepSeek V4.1 Flash 1017`，改动后显示 `DeepSeek V4.1 Flash 1214`，见[证据](../evidence/model-name-override/evidence.md) |
| `git diff --check` | 通过 |

运行中的 `127.0.0.1:3080` Web 实例读取该 profile；HMR 监听 profile patch 的文件变更，
重载后下一次模型目录读取使用新显示名。
