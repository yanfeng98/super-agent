# Codex persistent mode 与 reasoning effort 关系分析

> 分析对象：<https://github.com/openai/codex>（`main`，本机浅克隆固定提交 `8b7448bd1489ccff187abb4d59a35809f9fd020d`；并核对了抓取时的最新 `main` `753549c`，相关映射未变）
> 对照实现：本仓库 `main` `8c4a6f6bf6` 已合入的持久续跑模式（`packages/persistent/`）
> 方法：直接阅读 Codex 源码、模型目录与测试；逐条给出来源路径与行号。

## 结论

**Codex 的 persistent mode 会改变请求里的 `reasoning.effort` 字段，但不是一个更高或更低的推理档位，更不是“把思考力度调高”。**它在产品与本地设置中占用 `reasoning_effort` 的选择槽位（`ReasoningEffort::Persistent`），选中时替换掉用户原先的 low/medium/high/xhigh/max/ultra；真正发往 Responses API 时，这个值被规范化为字符串 `"disabled"`。关闭 persistent mode 时，Codex 恢复进入前的推理档位。所谓“更持久、更彻底”的效果主要来自 persistent 专属指令、24 小时时间预算和 harness 的长回合/休眠/异步消息行为，而不是标准 reasoning effort 被调高。

**本仓库刚合入的持久续跑模式与 reasoning effort 完全解耦。**`/persistent` 只写入会话模式事件并增加策略/状态/预算提示、`persistent_wait`、`persistent_done` 和自动续跑驱动；它不读取也不修改模型选择、reasoning effort 或任何模型参数。因此在本实现中打开持久模式不会改变思考程度，也不会像 Codex 那样把请求的 `reasoning.effort` 替换成 `disabled`。

## Codex 源码证据

### 1. `persistent` 是挂在 `ReasoningEffort` 枚举上的模式值，不是排名的档位

- `codex-rs/protocol/src/openai_models.rs:79-92` 定义 `ReasoningEffort`，在 `Low/Medium/High/XHigh/Max/Ultra` 之后增加 `Persistent` 变体。
- 同文件 `:96-108` 的 `as_str()` 给 `Persistent` 返回 `"persistent"`，`:160-177` 的 `FromStr` 把 `"persistent"` 解析为该变体；它可与 `Custom(String)` 一样保存非标准值。
- `codex-rs/protocol/src/openai_models/catalog_selection.rs` 的目录校验把模型目录声明的 `supported_reasoning_levels` 当作允许值；当前 `codex-rs/models-manager/models.json` 中只有 `gpt-6.3-astra` 的 `supported_reasoning_levels` 含 `persistent`（描述为“Keep working on long-running tasks”），其余模型不包含。
- `codex-rs/core/src/session/model_catalog_settings.rs:35-63` 在所选 effort 不属于目标模型支持列表时会替换成可排名档位或模型默认档位；`:73-83` 的 `effort_rank()` 对 `Persistent` 返回 `None`，明确它不参与 low→max 的强度排序。

### 2. 请求线上的值被映射为 `"disabled"`

- `codex-rs/protocol/src/openai_models/reasoning_effort.rs:10-40` 的 `ModelInfo::resolve_reasoning_effort()` 处理所有请求值：`Ultra` 按多代理/支持档位回退，`Persistent` 则返回 `ReasoningEffort::Custom("disabled".to_string())`；注释直说：“Keep "persistent" in local settings; the Responses API calls it "disabled".”
- `codex-rs/core/src/client.rs:1295-1304` 的 `build_reasoning()` 在构造请求时调用 `resolve_reasoning_effort(effort)`，所以普通推理请求携带的 `reasoning.effort` 是 `"disabled"`，不是用户进入前选的档位，也不是新的更高档位。
- `codex-rs/core/src/session/reasoning_effort.rs:147-166` 构造历史里的 `configuration_update` 时同样归一化，并注释“Persistent normalizes to "disabled"”；只有 `"disabled"` 这类已知后端模式会写入持久配置更新。
- `codex-rs/protocol/src/openai_models/reasoning_effort_tests.rs:35-51` 与 `codex-rs/core/src/client_tests.rs:1332-1351` 固定了这条行为：普通档位原样透传，`Persistent` 发成 `Custom("disabled")`。注意枚举里另有 `ReasoningEffort::None => "none"`（`openai_models.rs:98`），`"disabled"` 不是“none”的同义词，Codex 源码只把它当作 Responses API 对 persistent 模式的线上称呼；客户端源码无法证明服务端收到 `"disabled"` 后内部如何分配推理预算。

### 3. 交互上它替换所选 effort，并在退出时还原

- `codex-rs/tui/src/chatwidget/model_command.rs:146-225`：`/persistent` 切换时把会话模型选择的 reasoning effort 设为 `ReasoningEffort::Persistent`；禁用 persistent 时从 `effort_before_persistent` 恢复进入前的档位，若没有记录则退回模型默认档位。终端底部同时显示 `persistent` 标签与 `∞ Persistent` 状态（见 `codex-rs/tui/src/chatwidget/snapshots/` 的 persistent 快照）。
- `codex-rs/tui/src/model_catalog.rs:23-29`：只有模型目录把 `persistent` 列为支持 effort 且模型可选的会话才提供 `/persistent`。

### 4. “更持久/更彻底”来自模式指令、时间预算与 harness 行为

- `codex-rs/features/src/lib.rs:759-762` 的 `persistent_execution_enabled()` 仅判断 `reasoning_effort == Persistent`；`codex-rs/core/src/session/world_state.rs:452-458` 据此注入 `PersistentModeState`（`<persistent_mode>` 开发者段落），内容来自模型目录 `persistent_instructions` 或 `codex-rs/prompts/templates/persistent_mode.md`。
- `codex-rs/core/src/session/step_context.rs:84-91` 仅当 `effective_reasoning_effort() == Persistent` 时启用模型目录的 `PersistentTurnBudget`；`gpt-6.3-astra` 的目录给出 `budget_seconds: 86400`、`refresh_interval_seconds: 43200`、要求“Be extremely persistent… Do not rush, compromise on quality”等指令。`codex-rs/core/src/session/time_reminder.rs` 由此渲染并刷新 deadline，并默认启用当前时间提醒与 sleep 工具（`apply_persistent_defaults`）。
- 这些是提示词、时间预算、回合持续与工具行为层面的“工作更久更彻底”，不是把 `reasoning.effort` 调成 high/xhigh/max；相反线上 effort 字段固定变为 `"disabled"`。

## 本仓库持久续跑模式对照

- `packages/persistent/persistent-mode/src/index.ts:116` 的服务注入只有 `['tools', 'systemPrompt', 'sessionProjections', 'agents']`，不接触模型/LLM 选择服务；`:132-168` 只注册 `persistent:policy`、`persistent:status` 系统段落与 `persistent:budget` 运行时上下文；`:174-175` 注册 `persistent_wait`/`persistent_done`；`:250-310` 提供 `/persistent` 命令；`:423` 或 `:474` 通过 `session.append('persistent/mode', { active })` 记录模式。整包没有读取或写入 reasoning effort / 模型选择 / 采样参数的代码。
- `packages/persistent/persistent-round-driver/src/index.ts:209-214` 只构造带 `persistent` 消息来源的用户回合并调用 `agent.followup(message)`；它不改变请求头里的 `reasoningEffort`。模型与 reasoning effort 仍由现有的会话模型选择（`agent.model.select()` / 请求头 `config.reasoningEffort`）独立决定。
- `packages/bundle/web-app/cordis.patch.yml:76-103` 只挂载模式服务与续跑驱动，配置里只有策略文本与 `budgetSeconds`/`maxContinuations`/`maxWaitSeconds`/`recheckDelayMs`，没有任何 effort 字段。
- 本仓库规格 `docs/specs/persistent-mode/spec.md:116` 也记录了 Codex 的该映射；本仓库刻意采用 `/persistent` 会话命令 + 日志模式事件，而不是 reason effort 选择器（`spec.md:122` 对照表，`:133` 拒绝以 reasoning-effort 作为触发方式）。

## 回答原问题

1. **Codex 的 persistent mode 是否影响思考程度（reasoning effort 等）？** 会影响请求中的 `reasoning.effort` 字段：选择 persistent 会用 `persistent` 槽位替换原档位，并在线上归一化为 `"disabled"`；它并不选择更高的推理强度档位，“更持久、更彻底”由 persistent 指令、24 小时预算、刷新 deadline 与 harness 行为驱动。退出 persistent 会恢复进入前的 reasoning effort。
2. **我们的持久续跑模式会不会影响思考程度？** 不会。`/persistent` 开启/关闭只改变会话模式、模型可见的持久策略/状态/预算上下文和自动续跑调度，不修改模型选择与 reasoning effort；用户的思考力度设置保持原样。
