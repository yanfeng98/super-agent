/**
 * Canonical catalog of built-in optional delegation categories for the
 * in-process spawn delegation tool. Each entry pairs a readable task-type id
 * and Chinese model-facing name/description with the English prompt block
 * appended to the child's initial task prompt. Selection changes no model,
 * provider, effort, tool, preset, permission, depth, or continuation setting.
 *
 * @module @deepseek-ai/dsh-tool-subagent/category
 */

import { ToolArgsError } from '@deepseek-ai/dsh-tools'

/** Ordered ids accepted by the `category` delegation parameter. */
export const DELEGATION_CATEGORY_IDS = [
  'system-design',
  'creative',
  'deep-analysis',
  'quick-task',
  'hard-reasoning',
  'general-complex',
  'general-simple',
  'ui-design',
  'writing',
] as const

/** One built-in delegation category id. */
export type DelegationCategoryId = typeof DELEGATION_CATEGORY_IDS[number]

/** One built-in delegation category and its fixed child guidance. */
export interface DelegationCategory {
  /** Readable kebab-case category id accepted by the tool schema. */
  readonly id: DelegationCategoryId
  /** Chinese display name shown in the model-facing parameter description. */
  readonly displayName: string
  /** Chinese usage description shown in the model-facing parameter description. */
  readonly description: string
  /** Canonical English prompt block appended to the child's initial prompt. */
  readonly prompt: string
}

/** Chinese selection guidance appended to the `category` parameter description. */
export const DELEGATION_CATEGORY_GUIDANCE = '按任务匹配一个类别。只有任务明确属于某一专门类别时才选它；不确定时选 `general-simple`；任务跨系统或模块、工作量明显较大时选 `general-complex`；没有类别能提供有用指导时省略 `category`。'

/** Fixed catalog; prompts are appended verbatim to the child's initial task prompt. */
export const DELEGATION_CATEGORIES: readonly DelegationCategory[] = [
  {
    id: 'system-design',
    displayName: '系统设计',
    description: '整体架构设计、模块边界与跨来源的广泛排障；需要时直接修改并验证，要求只出方案时不动文件。',
    prompt: `<Category_Context name="system-design">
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
</Category_Context>`,
  },
  {
    id: 'creative',
    displayName: '创意构思',
    description: '需要跳出常规、探索非常规方向和新颖表达的创意任务。',
    prompt: `<Category_Context name="creative">
Approach this task as highly creative work.

- Push beyond conventional boundaries.
- Explore radical, unconventional directions.
- Aim for surprise and delight: unexpected twists and novel combinations.
- Add rich detail and vivid expression.
- Break patterns deliberately when it serves the creative vision.
- Generate diverse, bold options first, then choose one with care.
- Balance novelty with coherence.
</Category_Context>`,
  },
  {
    id: 'deep-analysis',
    displayName: '深入分析',
    description: '单一目标、且改动前必须先厘清机制与依赖的分析或实现任务。',
    prompt: `<Category_Context name="deep-analysis">
You are working on a goal-oriented autonomous task: one goal, one deliverable.

Before any change, read the files involved and trace their dependencies until you can explain the mechanism you are about to modify. The goal is already defined: do not ask clarifying questions; make reasonable assumptions, record them in the final message, and proceed.

When the goal lists numbered steps or phases, execute all of them as one task. If genuinely independent tasks are bundled into one goal, flag them and do only the one the goal centers on.

Prefer the fix that removes the cause over the patch that hides the symptom. Report completion with the changes made and the evidence they work.
</Category_Context>`,
  },
  {
    id: 'quick-task',
    displayName: '快速小改',
    description: '单文件修改、拼写修正、配置调整等轻量、机械的任务。',
    prompt: `<Category_Context name="quick-task">
You are working on a small, quick task. Keep the change focused and the overhead low. Get to the point, avoid over-engineering, and choose the simplest solution that works. Implement the minimal viable change, skip unnecessary abstractions, and report concisely.
</Category_Context>`,
  },
  {
    id: 'hard-reasoning',
    displayName: '高难推理',
    description: '真正困难、重逻辑或复杂架构判断的问题；只给目标，不给步骤。',
    prompt: `<Category_Context name="hard-reasoning">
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
</Category_Context>`,
  },
  {
    id: 'general-complex',
    displayName: '通用复杂',
    description: '不适合任何专门类别、但工作量较大的通用任务。',
    prompt: `<Category_Context name="general-complex">
You are working on a task that does not fit a specialist category but requires substantial effort.
</Category_Context>`,
  },
  {
    id: 'general-simple',
    displayName: '通用轻量',
    description: '不适合任何专门类别、工作量中等的通用任务；不确定时默认选它。',
    prompt: `<Category_Context name="general-simple">
You are working on a task that does not fit a specialist category but requires moderate effort.
</Category_Context>`,
  },
  {
    id: 'ui-design',
    displayName: '界面视觉',
    description: '前端界面、交互、视觉样式、设计系统与动效任务；先分析现有设计系统，再做并在渲染结果上检查。',
    prompt: `<Category_Context name="ui-design">
You are working on a visual or interface task.

<DESIGN_SYSTEM_WORKFLOW>
Follow this workflow so the result belongs to the product's existing visual system.

Phase 1: Analyze the design system before editing.
Before writing CSS, HTML, JSX, or component code, use \`grep\`, \`glob\`, and \`read\` to find and read:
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
</Category_Context>`,
  },
  {
    id: 'writing',
    displayName: '文档写作',
    description: '文档、README、说明文与技术写作；要求清晰、自然、面向读者。',
    prompt: `<Category_Context name="writing">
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
</Category_Context>`,
  },
]

const CATEGORY_BY_ID: ReadonlyMap<string, DelegationCategory> = new Map(
  DELEGATION_CATEGORIES.map(category => [category.id, category]),
)

const CATEGORY_CHOICES = DELEGATION_CATEGORIES
  .map(category => `- \`${category.id}\`（${category.displayName}）：${category.description}`)
  .join('\n')

/** Model-facing Chinese `category` parameter description with choices and selection guidance. */
export const DELEGATION_CATEGORY_PARAMETER_DESCRIPTION = `可选的任务类型。选择后，对应类别的固定工作指导会追加到子任务的初始任务提示词；不改变子任务的模型、工具、preset 或权限。省略此参数时不追加任何类别指导。

${CATEGORY_CHOICES}

${DELEGATION_CATEGORY_GUIDANCE}`

/**
 * Resolve one model-supplied category value against the canonical catalog.
 * @param value - untrusted category argument from a tool call.
 * @returns the matching catalog entry.
 * @throws {ToolArgsError} when the value is absent, non-string, or not a catalog id;
 *   the violation lists every allowed id.
 */
export function resolveDelegationCategory(value: unknown): DelegationCategory {
  const category = typeof value === 'string' ? CATEGORY_BY_ID.get(value) : undefined
  if (category === undefined) {
    throw new ToolArgsError([`\`category\` must be one of: ${DELEGATION_CATEGORY_IDS.join(', ')}`])
  }
  return category
}

/**
 * Compose the child's initial task prompt. An omitted category preserves the
 * caller's brief byte-for-byte; a selected category follows it after exactly
 * one blank line, inside the same initial task message.
 * @param brief - caller-supplied task prompt text.
 * @param category - selected catalog entry, or undefined to leave the brief unchanged.
 * @returns the child's initial task prompt text.
 */
export function composeDelegationPrompt(brief: string, category: DelegationCategory | undefined): string {
  return category === undefined ? brief : `${brief}\n\n${category.prompt}`
}
