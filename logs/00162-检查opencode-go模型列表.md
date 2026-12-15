# 00162 — 检查 opencode-go 模型列表

- **日期**：2026-12-15
- **背景**：请求人要求更新 `opencode-go` 的模型列表，并检查是否有新模型。
- **范围**：`@earendil-works/pi-ai` 内置目录、OpenCode Go 线上 `/v1/models` 与发布版本核对；本次不产生产品代码或界面改动。

## 1. 目录来源与版本

- `llm-pi-ai` 对已编目路由使用 `@earendil-works/pi-ai` 的静态内置目录（`getBuiltinModels`），不发起网络刷新。`packages/llm/llm-pi-ai/package.json` 声明 `^1.10.0`，锁文件解析到 1.10.0；npm 最新版本同为 1.10.0（2026-12-11 发布），没有可升级的新版本。
- 1.10.0 的目录清单 `generatedAt` 为 `2026-12-11T22:05:30.887Z`。
- `opencode-go` 内置目录：31 个对话模型，加 3 个分类模型（`gemini-decision-1`、`gpt-6-luna-decision`、`jev-1.14`）；模型选择器只列对话模型。

## 2. 与 OpenCode Go 线上目录对比

- 2026-12-15 拉取 `https://opencode.ai/inference/go/v1/models`，共 37 条：31 个 `chat`、3 个 `decision`、3 个 `embedding`。
- 31 个 `chat` 与 3 个 `decision` 的 id 与 1.10.0 内置目录逐条相同，没有新增或移除的对话或分类 id。
- 3 个 `embedding` 为 `text-embedding-3-small`、`qwen3-embedding-8b`、`gemini-embedding-2`；本仓库 LLM seam 与 pi-ai 目录只建模 chat、image、classifier，没有 embedding 路由，模型选择器不展示它们。
- 唯一字段差异：`deepseek-v4.1-flash` 的线上显示名为 `DeepSeek V4.1 Flash 1214`（models.dev 于 2026-12-14 更新），1.10.0 目录仍为 `DeepSeek V4.1 Flash 1017`；id、上下文 1,000,000、输出 384,000、输入价格 0.15、输出价格 0.6、缓存读取价 0.003 与输入模态均一致。要显示新名称需等待上游 pi-ai 发布新目录，或在该 profile 的 `providers.opencode-go.modelOverrides.deepseek-v4.1-flash.name` 中覆盖显示名。
- 1.9.0 到 1.10.0 之间 `opencode-go` 的目录差异只有 `step-5` 的 reasoning map（`off`、`minimal` 标为不支持），已随 pi-ai 1.10.0 进入 `main`；两次版本之间也没有新增模型 id。

## 3. 结论

当前 `main` 的 `opencode-go` 已包含 OpenCode Go 线上全部 31 个对话模型，没有需要补充的新模型 id。本次请求没有可修改的模型列表；唯一过期的显示名与 3 个 embedding 模型都取决于上游目录或本构建不支持的模型类型。

运行中的 `127.0.0.1:3080` 进程在 10:40 安装 pi-ai 1.10.0 之前（07:39）启动，仍持有旧模块；重启后会读取当前 1.10.0 目录，但线上模型 id 与 1.9.0 相同，因此可见的新增模型仍为空。

## 4. 校验

| 检查 | 结果 |
|---|---|
| `npm view @earendil-works/pi-ai version` | `1.10.0` |
| 线上 `GET https://opencode.ai/inference/go/v1/models` | 37 条：31 chat、3 decision、3 embedding |
| 已安装 pi-ai 源码探针 | `getBuiltinModels('opencode-go')` 31 个对话模型；`getAllBuiltinModels` 34 个条目（含 3 个分类模型） |
| 逐条对比线上与内置目录 | 31 个 chat 与 3 个 decision id 全匹配；仅 `deepseek-v4.1-flash` 显示名不同 |
| 1.9.0/1.10.0 对照 | 无新增或移除 id；仅 `step-5` 的 reasoning map 变化 |
| `git diff --check` | 通过 |
