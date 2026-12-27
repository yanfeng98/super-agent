/** Canonical delegation categories, provider gating, prompt composition, and independence. */
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import { Context } from '@deepseek-ai/cordis'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import AgentPresets from '@deepseek-ai/dsh-agent-preset-registry'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import type { SubagentStartRequest } from '@deepseek-ai/dsh-subagent'
import * as SubagentFork from '@deepseek-ai/dsh-subagent-fork-in-process'
import * as SubagentSpawn from '@deepseek-ai/dsh-subagent-spawn-in-process'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Session, SessionId } from '@deepseek-ai/dsh-session'
import type { ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import { ToolArgsError } from '@deepseek-ai/dsh-tools'
import { MockAdapter, textResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'
import { mountWorkingDirectoryFixture } from '../../subagent/tests/working-directory-fixture.ts'
import { TestSessionQuery } from '../../subagent/tests/test-session-query.ts'
import * as tool from '../src/index.ts'
import {
  composeDelegationPrompt,
  DELEGATION_CATEGORIES,
  DELEGATION_CATEGORY_GUIDANCE,
  DELEGATION_CATEGORY_IDS,
  DELEGATION_CATEGORY_PARAMETER_DESCRIPTION,
  resolveDelegationCategory,
} from '../src/category.ts'
import SubagentModelSelectionConfig from '../src/model-selection-settings.ts'
import { callSubagent, disposeSetupProvider, ownContext, setup, text } from './harness.ts'
import * as mock from './scripted-provider.ts'

const expectations = [
  ['system-design', '系统设计', '整体架构设计、模块边界与跨来源的广泛排障；需要时直接修改并验证，要求只出方案时不动文件。'],
  ['creative', '创意构思', '需要跳出常规、探索非常规方向和新颖表达的创意任务。'],
  ['deep-analysis', '深入分析', '单一目标、且改动前必须先厘清机制与依赖的分析或实现任务。'],
  ['quick-task', '快速小改', '单文件修改、拼写修正、配置调整等轻量、机械的任务。'],
  ['hard-reasoning', '高难推理', '真正困难、重逻辑或复杂架构判断的问题；只给目标，不给步骤。'],
  ['general-complex', '通用复杂', '不适合任何专门类别、但工作量较大的通用任务。'],
  ['general-simple', '通用轻量', '不适合任何专门类别、工作量中等的通用任务；不确定时默认选它。'],
  ['ui-design', '界面视觉', '前端界面、交互、视觉样式、设计系统与动效任务；先分析现有设计系统，再做并在渲染结果上检查。'],
  ['writing', '文档写作', '文档、README、说明文与技术写作；要求清晰、自然、面向读者。'],
] as const

afterEach(() => {
  vi.restoreAllMocks()
})

describe('delegation category catalog', () => {
  it('contains the nine canonical ids, Chinese names and descriptions, and prompt wrappers', () => {
    expect(DELEGATION_CATEGORY_IDS).toEqual(expectations.map(([id]) => id))
    expect(DELEGATION_CATEGORIES).toHaveLength(9)
    expect(DELEGATION_CATEGORIES.map(category => [category.id, category.displayName, category.description]))
      .toEqual(expectations)
    for (const category of DELEGATION_CATEGORIES) {
      expect(category.id).toMatch(/^[a-z]+(?:-[a-z]+)*$/)
      expect(category.prompt.startsWith(`<Category_Context name="${category.id}">\n`)).toBe(true)
      expect(category.prompt.endsWith('\n</Category_Context>')).toBe(true)
      expect(category.prompt.match(/<Category_Context\b/g)).toHaveLength(1)
      expect(category.prompt.match(/<\/Category_Context>/g)).toHaveLength(1)
      expect(DELEGATION_CATEGORY_PARAMETER_DESCRIPTION).toContain(`\`${category.id}\`（${category.displayName}）：${category.description}`)
    }
    expect(DELEGATION_CATEGORIES.find(category => category.id === 'ui-design')?.prompt)
      .toContain('use `grep`, `glob`, and `read`')
    expect(DELEGATION_CATEGORY_PARAMETER_DESCRIPTION).toContain(DELEGATION_CATEGORY_GUIDANCE)
    expect(DELEGATION_CATEGORY_GUIDANCE).toBe('按任务匹配一个类别。只有任务明确属于某一专门类别时才选它；不确定时选 `general-simple`；任务跨系统或模块、工作量明显较大时选 `general-complex`；没有类别能提供有用指导时省略 `category`。')
  })

  it('resolves every canonical id and rejects unknown or non-string values with allowed ids', () => {
    for (const category of DELEGATION_CATEGORIES) {
      expect(resolveDelegationCategory(category.id)).toBe(category)
    }
    for (const invalid of ['absent', '', 'General-Simple', 1, null]) {
      let thrown: unknown
      try {
        resolveDelegationCategory(invalid)
      } catch (error) {
        thrown = error
      }
      expect(thrown).toBeInstanceOf(ToolArgsError)
      const error = thrown as ToolArgsError
      expect(error.code).toBe('INVALID_ARGS')
      for (const id of DELEGATION_CATEGORY_IDS) expect(error.message).toContain(id)
    }
  })

  it('composes the brief unchanged without a category and appends one block verbatim after it', () => {
    const brief = '  Keep  the exact brief.\nWith whitespace and newlines.\n'
    expect(composeDelegationPrompt(brief, undefined)).toBe(brief)
    for (const category of DELEGATION_CATEGORIES) {
      const composed = composeDelegationPrompt(brief, category)
      expect(composed).toBe(`${brief}\n\n${category.prompt}`)
      expect(composed.match(/<Category_Context\b/g)).toHaveLength(1)
    }
  })
})

describe('delegation category provider gate', () => {
  it('exposes the optional category schema only while the bound provider advertises it', async () => {
    const supported = await setup({ provider: 'mock' }, { capabilities: { delegationCategories: true } })
    const schema = supported.tools.getAll().find(candidate => candidate.name === 'subagent')!
    const properties = schema.parameters.properties as Record<string, unknown>
    expect(properties.category).toEqual({
      type: 'string',
      enum: [...DELEGATION_CATEGORY_IDS],
      description: DELEGATION_CATEGORY_PARAMETER_DESCRIPTION,
    })
    expect(schema.parameters.required ?? []).not.toContain('category')

    const unsupported = await setup({ provider: 'mock' }, { capabilities: { delegationCategories: false } })
    const unsupportedSchema = unsupported.tools.getAll().find(candidate => candidate.name === 'subagent')!
    expect(unsupportedSchema.parameters.properties).not.toHaveProperty('category')
    expect(JSON.stringify(unsupportedSchema.parameters)).not.toContain('system-design')
  })

  it('follows provider swap and re-registration for a custom provider name', async () => {
    const ctx = await setup({ provider: 'custom-spawn' }, { name: 'custom-spawn' })
    const definition = () => ctx.tools.getAll().find(candidate => candidate.name === 'subagent')
    expect(definition()?.parameters.properties).not.toHaveProperty('category')
    await disposeSetupProvider(ctx)
    expect(definition()).toBeUndefined()

    const enabled = await mock.mountScriptedProvider(ctx, {
      name: 'custom-spawn', capabilities: { delegationCategories: true },
    })
    expect(definition()?.parameters.properties).toHaveProperty('category')
    await enabled.dispose()
    expect(definition()).toBeUndefined()

    const disabled = await mock.mountScriptedProvider(ctx, {
      name: 'custom-spawn', capabilities: { delegationCategories: false },
    })
    expect(definition()?.parameters.properties).not.toHaveProperty('category')
    await disabled.dispose()
    expect(definition()).toBeUndefined()
  })

  it('rejects an explicit category for a provider without the capability before startup or child creation', async () => {
    const onStart = vi.fn()
    const ctx = await setup({ provider: 'mock' }, { capabilities: { delegationCategories: false }, onStart })
    const agents = ctx.agents.list().length
    const sessions = ctx.sessions.list().length
    const result = await callSubagent(ctx, { description: 'd', prompt: 'p', category: 'quick-task' })
    expect(result.isError).toBe(true)
    expect(result.error?.info).toEqual({ name: 'ToolArgsError', code: 'INVALID_ARGS' })
    expect(text(result)).toContain('category')
    expect(onStart).not.toHaveBeenCalled()
    expect(ctx.agents.list()).toHaveLength(agents)
    expect(ctx.sessions.list()).toHaveLength(sessions)
  })

  it('omits category for the shipped fork provider and rejects it before startup', async () => {
    const ctx = ownContext(new Context())
    await mountAgentLoopTestDependencies(ctx)
    await ctx.plugin(AgentLoop, {})
    await mountWorkingDirectoryFixture(ctx)
    await ctx.plugin(SubagentRuntime)
    await ctx.plugin(SubagentFork, { providerName: 'fork' })
    await ctx.plugin(tool, { provider: 'fork' })
    const schema = ctx.tools.getAll().find(candidate => candidate.name === 'subagent')!
    expect(schema.parameters.properties).not.toHaveProperty('category')
    const parent = (await ctx.agents.create({
      sessionId: brandString<SessionId>('fork-category-parent'),
    })).agent
    const started = vi.fn()
    ctx.on('subagent/start', started)
    const agents = ctx.agents.list().length
    const sessions = ctx.sessions.list().length
    const result = await callSubagent(ctx, {
      description: 'fork work', prompt: 'p', category: 'quick-task',
    }, { agent: parent })
    expect(result.isError).toBe(true)
    expect(result.error?.info).toEqual({ name: 'ToolArgsError', code: 'INVALID_ARGS' })
    expect(text(result)).toContain('category')
    expect(started).not.toHaveBeenCalled()
    expect(ctx.agents.list()).toHaveLength(agents)
    expect(ctx.sessions.list()).toHaveLength(sessions)
  })

  it('rejects an unknown category before startup with a typed error listing every allowed id', async () => {
    const onStart = vi.fn()
    const ctx = await setup({ provider: 'mock' }, { capabilities: { delegationCategories: true }, onStart })
    const agents = ctx.agents.list().length
    const sessions = ctx.sessions.list().length
    const result = await callSubagent(ctx, { description: 'd', prompt: 'p', category: 'not-a-category' })
    expect(result.isError).toBe(true)
    expect(result.error?.info).toEqual({ name: 'ToolArgsError', code: 'INVALID_ARGS' })
    for (const id of DELEGATION_CATEGORY_IDS) expect(text(result)).toContain(id)
    expect(onStart).not.toHaveBeenCalled()
    expect(ctx.agents.list()).toHaveLength(agents)
    expect(ctx.sessions.list()).toHaveLength(sessions)
  })
})

describe('delegation category prompt composition and independence', () => {
  it('passes an omitted brief unchanged and appends one category block after it', async () => {
    const seen: SubagentStartRequest[] = []
    const ctx = await setup(
      { provider: 'mock' },
      { capabilities: { delegationCategories: true }, onStart: (request) => { seen.push(request) } },
    )
    const plainBrief = '  keep\n this brief exactly  '
    const plain = await callSubagent(ctx, { description: 'plain', prompt: plainBrief })
    expect(plain.isError, text(plain)).toBe(false)
    expect(seen[0]?.prompt).toEqual([{ type: 'text', text: plainBrief }])
    expect(plain.isError ? undefined : plain.value).toEqual({ kind: 'activation', name: 'agent-1' })

    const category = DELEGATION_CATEGORIES.find(entry => entry.id === 'deep-analysis')!
    const selected = await callSubagent(ctx, { description: 'analyze', prompt: plainBrief, category: category.id })
    expect(selected.isError, text(selected)).toBe(false)
    expect(seen[1]?.prompt).toEqual([{ type: 'text', text: `${plainBrief}\n\n${category.prompt}` }])
    expect(selected.isError ? undefined : selected.value).toEqual({ kind: 'activation', name: 'agent-2' })
    expect(text(selected)).toBe('started subagent agent-2')
  })

  it('leaves explicit child model selection and agent preset unchanged when combined with a category', async () => {
    const ctx = ownContext(new Context())
    await mountAgentLoopTestDependencies(ctx)
    await ctx.plugin(Loader)
    await ctx.plugin(AgentLoop, {})
    await ctx.plugin(AgentPresets, { default: 'reviewer' })
    await ctx.agentPresets.register({ id: 'reviewer', description: 'Reviewer', plugins: [] })
    await ctx.agentPresets.register({ id: 'writer', description: 'Writer', plugins: [] })
    await mountWorkingDirectoryFixture(ctx)
    await ctx.plugin(SubagentRuntime)
    await ctx.plugin(SubagentModelSelectionConfig, {
      enabled: true,
      allowedModels: [
        { provider: 'alpha', model: 'parent-model' },
        { provider: 'alpha', model: 'selected-model' },
      ],
    })
    const seen: SubagentStartRequest[] = []
    await mock.mountScriptedProvider(ctx, {
      name: 'custom-spawn',
      capabilities: {
        agentOptions: true, agentPreset: true, depthLimit: true,
        delegationCategories: true,
      },
      onStart: (request) => { seen.push(request) },
    })
    await ctx.plugin(tool, {
      provider: 'custom-spawn',
      modelSelection: true,
      allowedAgentPresets: ['reviewer', 'writer'],
      agentOptions: { maxTokens: 321 },
    })
    ctx.llm.registerAdapter(['alpha'], new MockAdapter([], {
      efforts: [
        { id: brandString<ReasoningEffortId>('low'), name: 'Low' },
        { id: brandString<ReasoningEffortId>('high'), name: 'High' },
      ],
      defaultEffort: brandString<ReasoningEffortId>('low'),
    }))
    const parent = (await ctx.agents.create({
      sessionId: brandString<SessionId>('category-independence-parent'),
      agentOptions: {
        provider: 'alpha',
        model: 'parent-model',
        reasoningEffort: brandString<ReasoningEffortId>('high'),
      },
    })).agent
    const base = {
      description: 'combined', prompt: 'work',
      provider: 'alpha', model: 'selected-model', reasoning_effort: 'low', agent_preset: 'writer',
    }
    const without = await callSubagent(ctx, base, { agent: parent })
    expect(without.isError, text(without)).toBe(false)
    const withCategory = await callSubagent(ctx, { ...base, category: 'ui-design' }, { agent: parent })
    expect(withCategory.isError, text(withCategory)).toBe(false)
    expect(seen).toHaveLength(2)
    const plain = seen[0]!
    const selected = seen[1]!
    expect(plain.prompt).toEqual([{ type: 'text', text: 'work' }])
    expect(selected.prompt).toEqual([{
      type: 'text', text: `work\n\n${DELEGATION_CATEGORIES.find(entry => entry.id === 'ui-design')!.prompt}`,
    }])
    expect(selected.parent).toBe(plain.parent)
    expect(selected.agentPreset).toBe('writer')
    expect(selected.agentPreset).toBe(plain.agentPreset)
    expect(selected.agentOptions).toEqual(plain.agentOptions)
    expect(selected.agentOptions).toEqual({
      provider: 'alpha', model: 'selected-model', reasoningEffort: 'low', maxTokens: 321,
    })
    expect(selected.maxDepth).toBe(plain.maxDepth)
    expect(selected.label).toBe(plain.label)
  })
})

describe('delegation category real spawn integration', () => {
  it('delivers the composed prompt in the child first request for inherited and explicit models', async () => {
    const ctx = new Context()
    const root = mkdtempSync(join(tmpdir(), 'dsh-category-spawn-'))
    onTestFinished(async () => {
      await ctx.fiber.dispose()
      rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    })
    await mountAgentLoopTestDependencies(ctx)
    await ctx.plugin(JsonlSessionPersistence, { root })
    await ctx.plugin(AgentLoop, {})
    await ctx.plugin(SubagentModelSelectionConfig, {
      enabled: true,
      allowedModels: [
        { provider: 'mock', model: 'parent-model' },
        { provider: 'mock', model: 'selected-model' },
      ],
    })
    await ctx.plugin(TestSessionQuery)
    await mountWorkingDirectoryFixture(ctx)
    await ctx.plugin(SubagentRuntime)
    await ctx.plugin(SubagentSpawn, { providerName: 'spawn' })
    await ctx.plugin(tool, { provider: 'spawn', modelSelection: true })
    // Completion notices can wake the parent; script enough replies for both children and parent turns.
    const adapter = new MockAdapter(Array.from({ length: 10 }, () => textResponse('done')))
    ctx.llm.registerAdapter(['mock'], adapter)
    const parent = (await ctx.agents.create({ sessionId: brandString<SessionId>('category-spawn-parent'), agentOptions: { provider: 'mock', model: 'parent-model' } })).agent
    const children: SessionId[] = []
    const ended = new Set<SessionId>()
    ctx.on('subagent/start', (info) => {
      if (info.provider === 'spawn' && !children.includes(info.id)) children.push(info.id)
    })
    ctx.on('subagent/end', (info) => { ended.add(info.id) })
    const childRequest = (id: SessionId) => adapter.requests.find(request => request.sessionId === id)
    const category = DELEGATION_CATEGORIES.find(entry => entry.id === 'system-design')!
    const brief = 'Trace the module boundaries.'
    const inherited = await callSubagent(ctx, {
      description: 'inherited child', prompt: brief, category: category.id,
    }, { agent: parent })
    expect(inherited.isError, text(inherited)).toBe(false)
    await vi.waitFor(() => { expect(children).toHaveLength(1) })
    await vi.waitFor(() => { expect(childRequest(children[0]!)).toBeDefined() })
    const inheritedRequest = childRequest(children[0]!)!
    expect(inheritedRequest.provider).toBe('mock')
    expect(inheritedRequest.model).toBe('parent-model')
    const inheritedUser = inheritedRequest.messages.find(message => message.role === 'user')!
    expect(inheritedUser.content).toContainEqual({ type: 'text', text: `${brief}\n\n${category.prompt}` })
    expect(JSON.stringify(inheritedRequest.messages).match(/<Category_Context\b/g)).toHaveLength(1)
    await ctx.subagents.waitForTreeWork(parent)
    await vi.waitFor(() => { expect(ended.has(children[0]!)).toBe(true) })
    await vi.waitFor(async () => {
      const stored = await ctx.sessionPersistence.list()
      expect(stored.some(snapshot => snapshot.header.id === children[0])).toBe(true)
    })

    const followUp = await ctx.subagents.sendMessage(
      parent,
      children[0]!,
      [{ type: 'text', text: 'Follow up on the same child.' }],
      { signal: new AbortController().signal },
    )
    expect(followUp).toBeDefined()
    await vi.waitFor(() => {
      expect(adapter.requests.filter(request => request.sessionId === children[0])).toHaveLength(2)
    })
    const followedRequest = adapter.requests.filter(request => request.sessionId === children[0])[1]!
    const followedText = JSON.stringify(followedRequest.messages)
    expect(followedText.match(/<Category_Context\b/g)).toHaveLength(1)
    const followedInitial = followedRequest.messages.find(message => message.source?.kind === 'agent-message')!
    expect(followedInitial.content).toContainEqual({ type: 'text', text: `${brief}\n\n${category.prompt}` })
    expect(followedText).toContain('Follow up on the same child.')
    await ctx.subagents.waitForTreeWork(parent)

    const explicit = await callSubagent(ctx, {
      description: 'explicit child', prompt: brief, category: category.id,
      provider: 'mock', model: 'selected-model',
    }, { agent: parent })
    expect(explicit.isError, text(explicit)).toBe(false)
    await vi.waitFor(() => { expect(children).toHaveLength(2) })
    await vi.waitFor(() => { expect(childRequest(children[1]!)).toBeDefined() })
    const explicitRequest = childRequest(children[1]!)!
    expect(explicitRequest.provider).toBe('mock')
    expect(explicitRequest.model).toBe('selected-model')
    const explicitUser = explicitRequest.messages.find(message => message.role === 'user')!
    expect(explicitUser.content).toContainEqual({ type: 'text', text: `${brief}\n\n${category.prompt}` })
    expect(JSON.stringify(explicitRequest.messages).match(/<Category_Context\b/g)).toHaveLength(1)
    await ctx.subagents.waitForTreeWork(parent)
    expect(children).toHaveLength(2)
  })

  it('leaves child tools, preset composition, and permission policy unchanged with a category', async () => {
    const ctx = new Context()
    const root = mkdtempSync(join(tmpdir(), 'dsh-category-independence-'))
    onTestFinished(async () => {
      await ctx.fiber.dispose()
      rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    })
    await mountAgentLoopTestDependencies(ctx)
    await ctx.plugin(JsonlSessionPersistence, { root })
    await ctx.plugin(AgentLoop, {})
    await ctx.plugin(TestSessionQuery)
    await mountWorkingDirectoryFixture(ctx)
    await ctx.plugin(SubagentRuntime)
    await ctx.plugin(SubagentSpawn, { providerName: 'spawn' })
    await ctx.plugin(tool, { provider: 'spawn' })
    const adapter = new MockAdapter(Array.from({ length: 10 }, () => textResponse('done')))
    ctx.llm.registerAdapter(['mock'], adapter)
    const parent = (await ctx.agents.create({ sessionId: brandString<SessionId>('category-independence-spawn-parent'), agentOptions: { provider: 'mock', model: 'parent-model' } })).agent
    const children: { id: SessionId; session: Session }[] = []
    ctx.on('subagent/start', (info) => {
      if (info.provider !== 'spawn' || children.some(child => child.id === info.id)) return
      const child = ctx.agents.get(info.id)
      if (child !== undefined) children.push({ id: info.id, session: child.session })
    })
    const childRequest = (id: SessionId) => adapter.requests.find(request => request.sessionId === id)
    const control = await callSubagent(ctx, { description: 'control child', prompt: 'Inspect the module.' }, { agent: parent })
    expect(control.isError, text(control)).toBe(false)
    await vi.waitFor(() => { expect(children).toHaveLength(1) })
    await vi.waitFor(() => { expect(childRequest(children[0]!.id)).toBeDefined() })
    await ctx.subagents.waitForTreeWork(parent)

    const selected = await callSubagent(ctx, {
      description: 'category child', prompt: 'Inspect the module.', category: 'ui-design',
    }, { agent: parent })
    expect(selected.isError, text(selected)).toBe(false)
    await vi.waitFor(() => { expect(children).toHaveLength(2) })
    await vi.waitFor(() => { expect(childRequest(children[1]!.id)).toBeDefined() })
    await ctx.subagents.waitForTreeWork(parent)

    const controlRequest = childRequest(children[0]!.id)!
    const selectedRequest = childRequest(children[1]!.id)!
    const systemOf = (request: typeof controlRequest) => {
      const message = request.messages.find(candidate => candidate.role === 'system')!
      return { content: message.content, source: message.source }
    }
    expect(selectedRequest.tools).toEqual(controlRequest.tools)
    expect(systemOf(selectedRequest)).toEqual(systemOf(controlRequest))
    const compositionEvents = (session: Session) => session.snapshotEvents()
      .filter(event => event.type === 'permission/preset' || event.type === 'sandbox/mode'
        || event.type === 'approval/policy' || event.type === 'agent-preset/selected'
        || event.type === 'model/selection')
      .map(event => ({ type: event.type, data: event.data }))
    expect(compositionEvents(children[1]!.session)).toEqual(compositionEvents(children[0]!.session))
  })
})
