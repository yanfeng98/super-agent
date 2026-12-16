# Subagent delegation categories

## Problem Statement

An agent that delegates independent work to a fresh subagent passes a task brief, while the child's working style comes from its inherited composition and model. A caller that wants a quick mechanical fix, a broad architecture investigation, a mechanism trace before an edit, or visual interface work must restate that guidance in every brief. oh-my-openagent addresses this with delegation categories: named task types carrying category prompt text for the child. We want that prompt-only benefit, without its model routing. DSH already has agent presets for tool composition and per-call model selection, so changing either to convey task style would affect more than the prompt. oh-my-openagent's category names (such as `ultrabrain`, `artistry`, and `unspecified-high`) are also opaque to readers, especially non-English speakers.

## Solution

Add nine optional built-in delegation categories to the in-process spawn subagent delegation tool. The delegating model may pass a `category` argument on a spawn call; the tool appends that category's guidance, adapted from oh-my-openagent's generic category prompts, to the child's initial task prompt after the caller's brief. The child's model, provider, reasoning effort, tools, preset, permissions, and continuation behavior stay unchanged. Omitting `category` preserves current behavior. Every category has a readable kebab-case id, a Chinese display name, a Chinese description, and Chinese selection guidance; its prompt body is English and uses DSH tool names. Fork and other delegation backends do not expose the argument.

| id | 中文名 | 用途 |
| --- | --- | --- |
| `system-design` | 系统设计 | 整体架构、模块边界与跨来源排障 |
| `creative` | 创意构思 | 跳出常规、探索非常规方向与新颖表达 |
| `deep-analysis` | 深入分析 | 单一目标、需先厘清机制与依赖的任务 |
| `quick-task` | 快速小改 | 单文件修改、拼写修正、配置调整等轻量机械任务 |
| `hard-reasoning` | 高难推理 | 真正困难、重逻辑或复杂架构判断的问题 |
| `general-complex` | 通用复杂 | 无专门类别、工作量较大的通用任务 |
| `general-simple` | 通用轻量 | 无专门类别、工作量中等的通用任务；不确定时默认选它 |
| `ui-design` | 界面视觉 | 前端界面、交互、视觉样式、设计系统与动效 |
| `writing` | 文档写作 | 文档、README、说明文与技术写作 |

## User Stories

1. As a delegating agent, I want to pass a category when spawning a subagent, so that the child follows task-appropriate guidance without me restating it in every brief.
2. As a delegating agent, I want category selection to be optional, so that omitting it leaves the child prompt and every existing delegation behavior unchanged.
3. As a delegating agent, I want each category to have a clear id and Chinese description, so that I can choose by task intent instead of decoding internal names such as `ultrabrain` or `unspecified-high`.
4. As a delegating agent, I want Chinese selection guidance to make the default and specialist choices predictable: use a specialist only when the task clearly matches, choose `general-simple` when unsure, and choose `general-complex` for cross-system or larger general work.
5. As a delegating agent, I want the tool schema to list all nine allowed ids with their Chinese display names and descriptions, so that I do not invent ids or choose an unintended category.
6. As a delegating agent, I want category selection to leave the child's model, provider, reasoning effort, tools, preset, permissions, and continuation capability untouched, so that existing model and authority controls remain authoritative.
7. As a delegating agent, I want the category guidance to appear in the child's own initial task prompt after my brief, so that the child sees both without adding category instructions to my context.
8. As a delegating agent, I want category selection to combine with an explicit child model selection and an agent preset, so that I can still choose a route or composition when the task needs one.
9. As a delegating agent, I want an unknown category rejected before a child starts, so that a mistyped category cannot create a misdirected child session.
10. As a Chinese-speaking user, I want human-facing display names and descriptions for every category in Chinese, so that I can understand what each category does without reading English definitions.
11. As a maintainer, I want all category ids, display names, descriptions, and prompt bodies in one canonical catalog, so that the schema and prompt injection cannot drift apart.
12. As a maintainer, I want category guidance appended once when a child is started and retained in the child's conversation history, so that retries, follow-up messages, and resumes neither duplicate nor silently lose it.
13. As a user of fork, workflow, or external delegation, I want those tools unchanged, so that this feature does not alter their prompt contracts.
14. As an operator or test author, I want category behavior verifiable through the tool schema, the child's first prompt, and its inherited model, so that the feature is tested by observable behavior rather than implementation details.

## Implementation Decisions

### Scope and provider gate

- The feature applies only to the in-process spawn delegation tool. That tool gains an optional `category` argument; `subagent_fork`, workflow/PTC nodes, ACP, Codex, Claude Code, and DSH SDK delegation keep their current schemas and prompts.
- Gate the argument on a provider-level start capability for delegation categories. The in-process spawn provider advertises it; every other shipped provider does not. The delegation tool includes the schema argument only while its bound provider advertises the capability, and an explicit `category` argument against a provider without the capability is rejected before startup rather than silently ignored. This uses the capability contract, not the provider's configured name, so custom names for a spawn provider work.
- No main-session category selection, no configuration surface, and no custom category definitions are added in this feature.

### Category catalog

The fixed catalog has the nine entries below. Each entry carries a stable id, a Chinese display name, a Chinese description used in the model-facing parameter description, and an English prompt body. The prompt wrappers and text are the canonical content for this feature. They are adapted from oh-my-openagent's generic category prompts: model-specific variants (including the GPT-Astra-specific prompts), model availability gates, and oh-my-openagent-only routing concepts are excluded; tool references use DSH names such as `grep`, `glob`, and `read`.

Chinese selection guidance accompanies the list in the `category` parameter description:

> 按任务匹配一个类别。只有任务明确属于某一专门类别时才选它；不确定时选 `general-simple`；任务跨系统或模块、工作量明显较大时选 `general-complex`；没有类别能提供有用指导时省略 `category`。

**`system-design`（系统设计）** — 整体架构设计、模块边界与跨来源的广泛排障；需要时直接修改并验证，要求只出方案时不动文件。

```text
<Category_Context name="system-design">
Approach this task as system design and broad debugging work. When the task needs a change, make it and verify it instead of stopping at a proposal.

<Method>
1. Survey the whole architecture end to end before proposing anything: module boundaries, data flow, ownership, and the blast radius of the area in question.
2. Produce at least two viable designs and state the trade-offs of each in concrete terms: coupling, testability, migration cost, and failure modes.
3. Recommend one of them with the reasoning that decided it, the boundaries it assumes, and the risks it carries.
4. Demand the simplest architecture that handles the actual requirements. Reject enterprise patterns that do not pay for themselves.
5. For a bug, cast a wide net before naming a cause: code, logs, git history, issues, docs, config, and your own reproduction. Report the root cause with its proof.
</Method>

<Advisory_Mode>
When the caller asks for advisory-only work, make no file edits: return the analysis, options, recommendation, and risks as text.
</Advisory_Mode>
</Category_Context>
```

**`creative`（创意构思）** — 需要跳出常规、探索非常规方向和新颖表达的创意任务。

```text
<Category_Context name="creative">
Approach this task as highly creative work.

- Push beyond conventional boundaries.
- Explore radical, unconventional directions.
- Aim for surprise and delight: unexpected twists and novel combinations.
- Add rich detail and vivid expression.
- Break patterns deliberately when it serves the creative vision.
- Generate diverse, bold options first, then choose one with care.
- Balance novelty with coherence.
</Category_Context>
```

**`deep-analysis`（深入分析）** — 单一目标、且改动前必须先厘清机制与依赖的分析或实现任务。

```text
<Category_Context name="deep-analysis">
You are working on a goal-oriented autonomous task: one goal, one deliverable.

Before any change, read the files involved and trace their dependencies until you can explain the mechanism you are about to modify. The goal is already defined: do not ask clarifying questions; make reasonable assumptions, record them in the final message, and proceed.

When the goal lists numbered steps or phases, execute all of them as one task. If genuinely independent tasks are bundled into one goal, flag them and do only the one the goal centers on.

Prefer the fix that removes the cause over the patch that hides the symptom. Report completion with the changes made and the evidence they work.
</Category_Context>
```

**`quick-task`（快速小改）** — 单文件修改、拼写修正、配置调整等轻量、机械的任务。

```text
<Category_Context name="quick-task">
You are working on a small, quick task. Keep the change focused and the overhead low. Get to the point, avoid over-engineering, and choose the simplest solution that works. Implement the minimal viable change, skip unnecessary abstractions, and report concisely.
</Category_Context>
```

**`hard-reasoning`（高难推理）** — 真正困难、重逻辑或复杂架构判断的问题；只给目标，不给步骤。

```text
<Category_Context name="hard-reasoning">
You are working on deep logical reasoning or complex architecture work.

Before writing code, search the existing codebase for similar patterns and styles. Your code must match the project's existing conventions. Write readable code that humans can easily understand; if you are unsure about style, explore more files until you find the pattern.

Strategic advisor mindset:
- Bias toward simplicity: choose the least complex solution that fulfills the requirements.
- Leverage existing code and patterns over new components.
- Prioritize developer experience and maintainability.
- Give one clear recommendation with an effort estimate (Quick/Short/Medium/Large).
- Signal when a more advanced approach is warranted.

Final answer:
- Bottom line (two or three sentences).
- Action plan (numbered steps).
- Risks and mitigations (if relevant).
</Category_Context>
```

**`general-complex`（通用复杂）** — 不适合任何专门类别、但工作量较大的通用任务。

```text
<Category_Context name="general-complex">
You are working on a task that does not fit a specialist category but requires substantial effort.
</Category_Context>
```

**`general-simple`（通用轻量）** — 不适合任何专门类别、工作量中等的通用任务；不确定时默认选它。

```text
<Category_Context name="general-simple">
You are working on a task that does not fit a specialist category but requires moderate effort.
</Category_Context>
```

**`ui-design`（界面视觉）** — 前端界面、交互、视觉样式、设计系统与动效任务；先分析现有设计系统，再做并在渲染结果上检查。

```text
<Category_Context name="ui-design">
You are working on a visual or interface task.

<DESIGN_SYSTEM_WORKFLOW>
Follow this workflow so the result belongs to the product's existing visual system.

Phase 1: Analyze the design system before editing.
Before writing CSS, HTML, JSX, or component code, use `grep`, `glob`, and `read` to find and read:
- Design tokens: colors, spacing, typography, shadows, and border radii.
- Theme files: CSS variables, Tailwind config, theme modules, and design tokens.
- Shared components: Button, Card, Input, and layout primitives.
- Existing UI patterns: page structure, spacing, color usage, and component composition.
Read enough existing UI code and styling to name the naming conventions, spacing scale, color roles, typography scale, and composition patterns. Do not start Phase 2 until you can.

Phase 2: Establish a system when none exists.
If the code has no coherent design system, first extract what exists and build a minimal consistent system: semantic colors, a typography scale, a spacing scale, border radii, shadows, transitions, and reusable primitives. Record the system before building the requested UI.

Phase 3: Build with the system.
Use design tokens or CSS variables for color, the spacing scale for spacing, the typography scale for text, and shared primitives for components. Do not introduce hardcoded colors, arbitrary spacing, ad-hoc font sizes, or one-off overrides. If the task needs something outside the current system, extend the system first and then use the extension.

Phase 4: Verify on the rendered surface.
After each meaningful change, inspect the affected interface in its real rendered state when preview or browser tooling is available, checking layout and readability at desktop and narrow widths. Fix visual defects before reporting completion. Confirm that colors, spacing, typography, and component structure follow the established system.
</DESIGN_SYSTEM_WORKFLOW>

<DESIGN_QUALITY>
After the design system is established, make deliberate aesthetic choices: strong composition, distinctive typography, cohesive color, purposeful motion, and atmosphere that fits the product. Avoid generic template output, default-looking layouts, and decoration that fights the product's existing visual language.
</DESIGN_QUALITY>
</Category_Context>
```

**`writing`（文档写作）** — 文档、README、说明文与技术写作；要求清晰、自然、面向读者。

```text
<Category_Context name="writing">
You are working on a documentation or prose task. Write clear, flowing prose with an appropriate tone and structure for the audience.

Approach:
- Understand the audience and purpose first.
- Draft with care, then polish for clarity and impact.
- Revise for organization and readable sentences.

Anti-slop rules:
- Avoid stock AI-sounding phrases such as "delve", "it's important to note", "I'd be happy to", "certainly", "leverage", "utilize", "in order to", "moving forward", "streamline", and "facilitate".
- Prefer plain words: use "use" not "utilize", "start" not "commence", "help" not "facilitate".
- Use contractions naturally where the register allows.
- Vary sentence length; do not start consecutive sentences with the same word.
- Skip filler openings such as "In today's world" or "It goes without saying".
- Avoid overusing em dashes; use commas, periods, or line breaks when they read better.
- Write like a human, not a corporate template.
</Category_Context>
```

### Tool schema and validation

- The delegation tool's `category` parameter is optional. Its description is Chinese and lists every allowed id with its Chinese display name and description, followed by the selection guidance above. The schema constrains the value to the nine ids; omitted means no category guidance.
- An explicit `category` supplied to a tool whose provider does not advertise the category capability is rejected before startup, even if the model supplies the argument outside the generated schema.
- An unknown category is rejected before a child is created, with a typed tool-argument error that lists the allowed ids. No session, activation, or partial child may be created by the failed call.

### Prompt injection and result

- The child's initial task prompt is constructed as the caller's exact brief, unchanged, followed by one blank line and the selected category block verbatim when `category` is present. The block is part of the same initial task message; it is not a separate message and does not alter the caller's brief.
- Injection happens only while starting the child. Retries, later steps, follow-up messages, and resumes read the stored child history and never append the category block again.
- The tool result is unchanged: `{ kind: 'activation', name }`, rendered as `started subagent <name>`. The category id is not added to the result. The parent records the tool-call argument, and the child's session log records the appended block in its initial user message, so the model-visible text is reconstructable from the session log.
- Category selection does not read or modify model selection, agent options, reasoning effort, provider, preset, tool registrations, permission policy, depth, or continuation state. Any explicit model route or agent preset on the same spawn call is resolved and passed through exactly as it is without a category.

### Documentation and generated artifacts

- The spawn delegation tool's package documentation (English and Chinese) lists the nine categories, the provider gate, and the prompt-only behavior.
- Generated tool documentation is regenerated so the spawn tool's schema includes `category` while other delegation tools do not.
- The Chinese display names and descriptions live in this fixed catalog and in the tool parameter description; no new Web screen, settings panel, or translation service is part of this feature.

## Testing Decisions

Good tests here assert observable behavior at the delegation tool boundary and at the child's first prompt, not internal helper structure. The category catalog is the single source of truth, so tests may import it to avoid duplicating long prompt text.

- **Catalog and composition tests (`dsh-tool-subagent`):** the catalog contains exactly the nine ids with the confirmed Chinese display names and descriptions; every prompt has the matching `<Category_Context name="...">` wrapper; an omitted category leaves the brief byte-for-byte unchanged; a selected category appends exactly one block after the brief; an unknown category throws before the provider starts. Use the existing scripted-provider tool harness as the prior art.
- **Schema and capability tests:** a provider advertising the category capability exposes `category` with the nine enum values and Chinese descriptions in the model-facing schema; scripted providers without the capability and the shipped fork provider expose no `category` parameter, and an explicit `category` argument is rejected before startup. Cover provider swap/re-registration so the schema follows the current provider capability.
- **Independence tests:** with `modelSelection` and `agentPreset` configured, a category call passes the same provider, model, reasoning effort, agent options, and preset to the provider as the same call without a category; verify no permissions or tool changes.
- **Real spawn integration:** use the real in-process spawn provider and a mock model adapter to run one parent-to-child delegation with a category. Assert the child's first request contains the brief followed by the category block, and that the child's provider/model selection (inherited and explicit cases) is unchanged.
- **Recorded-session snapshots:** update the keyless tool-schema expectations affected by the new spawn-tool parameter while confirming `subagent_fork` and other delegation schemas stay unchanged; add or extend a keyless recorded-session case in which a delegated category appears in the child's logged initial message and the child model is unchanged. Regenerate affected generated documentation and verify the doc gates.
- **Visual/UI:** no product UI change is introduced, so no screenshot or client-locale test is required. The schema snapshot is the coverage for the human-readable Chinese labels.

## Out of Scope

Model choice, model routing, fallback chains, provider availability gates, and per-category reasoning effort or model configuration. Categories on the main session. User-defined or customizable categories, overrides, disabling built-in categories, and category configuration files. Categories on the fork provider, workflow or PTC nodes, and ACP, Codex, Claude Code, or DSH SDK subagents. Automatic category inference or selection by the harness. Changes to agent presets, tool composition, permissions, or continuation behavior. Additional UI screens, settings cards, analytics, or localization beyond the fixed Chinese names and descriptions carried by the catalog and documentation. The model-specific oh-my-openagent prompt variants (including the GPT-Astra-specific prompts) and their model gating.

## Further Notes

The category prompts were copied from the public oh-my-openagent repository at commit 85a32008146c8bcaaabf09a9c160d842ee217d3f, from the generic prompt-append definitions for architect, artistry, deep, quick, ultrabrain, unspecified-high, unspecified-low, visual-engineering, and writing. The names were replaced as confirmed; the generic one-line prompts for general-complex and general-simple are intentionally preserved rather than replaced with the model-specific longer variants. No ADR is proposed: this is a reversible tool-argument and prompt-content extension, with no durable architectural trade-off beyond the explicit provider gate recorded above.
