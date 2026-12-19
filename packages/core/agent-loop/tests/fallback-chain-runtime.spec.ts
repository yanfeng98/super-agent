/** Runtime fallback switching: budgets, switch records, re-preparation, reset, exhaustion, cancellation. */
import { Context } from '@deepseek-ai/cordis'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import { describe, expect, it, onTestFinished } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import LlmRuntime, {
  createUserMessage, FallbackChainId, LlmError, ReasoningEffortId, resolveRetryPolicy,
  type FallbackChainSpec, type NormalRetryPolicyConfig, type RetryPolicyConfig,
} from '@deepseek-ai/dsh-llm'
import type { Agent, FallbackSwitchEventData } from '@deepseek-ai/dsh-agent'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import SessionStore from '@deepseek-ai/dsh-session-store'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import { defineContentToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import type { SessionId } from '@deepseek-ai/dsh-session'
import * as retry from '@deepseek-ai/dsh-llm-retry'
import { liveConfig } from '../../../settings/settings/tests/live-config.ts'
import { MockAdapter, textResponse, toolCallResponse } from './mock-adapter.ts'

const FAST = brandString<FallbackChainId>('fast')
const HIGH = brandString<ReasoningEffortId>('high')
const LOW = brandString<ReasoningEffortId>('low')

class PolicyAdapter extends MockAdapter {
  constructor(
    script: ConstructorParameters<typeof MockAdapter>[0],
    private readonly policy: RetryPolicyConfig = normalPolicy(),
  ) {
    super(script, {
      efforts: [{ id: HIGH, name: 'High' }, { id: LOW, name: 'Low' }],
      defaultEffort: HIGH,
    })
  }

  override providerRetryPolicy() {
    return resolveRetryPolicy(this.policy, 'fallback runtime test')
  }
}

function normalPolicy(overrides: Partial<Omit<NormalRetryPolicyConfig, 'mode'>> = {}): NormalRetryPolicyConfig {
  return {
    mode: 'normal',
    maxRetries: 1,
    retryableCodes: ['RATE_LIMIT', 'SERVER', 'TIMEOUT'],
    ...overrides,
    backoff: {
      initialDelayMs: 1,
      maxDelayMs: 1,
      jitterRatio: 0,
      ...overrides.backoff,
    },
    connection: {
      unbounded: false,
      maxRetries: 1,
      backoff: { initialDelayMs: 1, maxDelayMs: 1, jitterRatio: 0 },
      ...overrides.connection,
    },
  }
}

function fail(message: string, code: string): () => never {
  return () => { throw LlmError.fromFailure({ message, code }) }
}

function chainSpec(entries: FallbackChainSpec['entries'], retryLimit?: number): FallbackChainSpec[] {
  return [{
    id: 'fast', name: 'Fast chain', entries,
    ...retryLimit === undefined ? {} : { retryLimit },
  }]
}

async function boot(chains: FallbackChainSpec[], adapter: PolicyAdapter) {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(SessionStore)
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt, { personaPrefix: '', personaSuffix: '' })
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolRegistry)
  await ctx.plugin(AgentRegistry)
  await liveConfig(ctx, LlmRuntime, { fallbackChains: chains })
  await ctx.plugin(retry)
  await ctx.plugin(AgentLoop, {})
  ctx.llm.registerAdapter(['alpha', 'beta'], adapter)
  return { ctx }
}

async function createAgent(ctx: Context, id: string): Promise<Agent> {
  const agent = await ctx.agents.create({
    sessionId: brandString<SessionId>(id),
    agentOptions: { provider: 'alpha', model: 'initial' },
  }).then(handle => handle.agent)
  agent.model.select({ kind: 'fallback-chain', chainId: FAST })
  return agent
}

function send(agent: Agent, text: string): void {
  agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
}

describe('agent loop fallback-chain runtime', () => {
  it('switches after the retry budget, records switch facts and one notice, and attributes the destination request', async () => {
    const adapter = new PolicyAdapter([
      fail('busy', 'RATE_LIMIT'),
      fail('still busy', 'RATE_LIMIT'),
      textResponse('answered by beta'),
    ])
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first', reasoningEffort: HIGH },
      { provider: 'beta', model: 'second', reasoningEffort: 'low' },
    ]), adapter)
    ctx.systemPrompt.section({
      name: 'test-model-route', order: 0, replacement: '',
      text: context => `route ${context.modelSelection?.provider ?? ''}/${context.modelSelection?.model ?? ''}`,
    })
    const agent = await createAgent(ctx, 'fallback-switch-success')
    send(agent, 'answer the question')
    await agent.whenIdle()

    expect(adapter.requests.map(request => ({
      provider: request.provider,
      model: request.model,
      reasoningEffort: request.reasoningEffort,
    }))).toEqual([
      { provider: 'alpha', model: 'first', reasoningEffort: HIGH },
      { provider: 'alpha', model: 'first', reasoningEffort: HIGH },
      { provider: 'beta', model: 'second', reasoningEffort: LOW },
    ])
    const retried = adapter.requests[2]!
    const noticeMessages = retried.messages.filter(message =>
      message.role === 'user'
      && message.source?.kind === 'model-fallback')
    expect(noticeMessages).toHaveLength(1)
    expect(noticeMessages[0]?.content).toEqual([{
      type: 'text',
      text: '[model fallback: alpha/first is unavailable; the session continues with beta/second]',
    }])
    expect(retried.messages.some(message =>
      message.role === 'system'
      && message.content.some(block => block.type === 'text' && block.text.includes('route beta/second')))).toBe(true)

    const events = agent.session.snapshotEvents()
    const switchEvent = events.find(event => event.type === 'model/fallback-switch')
    expect(switchEvent?.data).toEqual({
      chainId: FAST,
      turn: 1,
      step: 1,
      from: { index: 0, selection: { provider: 'alpha', model: 'first', reasoningEffort: HIGH } },
      to: { index: 1, selection: { provider: 'beta', model: 'second', reasoningEffort: LOW } },
      failure: { message: 'still busy', code: 'RATE_LIMIT' },
    } satisfies FallbackSwitchEventData)
    const switchSeq = switchEvent!.seq
    const notice = events.find(event =>
      event.type === 'user/message' && event.data.source.kind === 'model-fallback')
    expect(notice).toMatchObject({
      data: {
        content: [{
          type: 'text',
          text: '[model fallback: alpha/first is unavailable; the session continues with beta/second]',
        }],
        source: { kind: 'model-fallback', form: 'notice', summary: 'alpha/first → beta/second' },
      },
    })
    expect(notice!.seq).toBeGreaterThan(switchSeq)
    const headers = events.filter(event => event.type === 'request/header')
    expect(headers.map(event => event.data.reason)).toEqual(['initial', 'change'])
    expect(headers.at(-1)?.data.header.config).toMatchObject({
      provider: 'beta', model: 'second', reasoningEffort: LOW,
    })
    expect(headers.at(-1)!.seq).toBeGreaterThan(notice!.seq)
    expect(events.filter(event => event.type === 'assistant/attempt')).toHaveLength(2)
    const reply = events.find(event => event.type === 'assistant/message')
    expect(reply?.data.message.source).toMatchObject({ provider: 'beta', model: 'second' })
    expect(reply?.data.usage).toEqual({ inputTokens: 10, outputTokens: 16 })
    expect(events.filter(event => event.type === 'llm/retry')).toHaveLength(1)
    expect(events.filter(event => event.type === 'llm/retry-started')).toHaveLength(1)
    expect(events.filter(event => event.type === 'user/message'
      && event.data.source.kind === 'model-fallback')).toHaveLength(1)
    // Failed attempts stay non-model-visible; the retried request has the durable history plus the notice.
    const visible = agent.session.deriveMessages()
    expect(visible.filter(message => message.source.kind === 'model-fallback')).toHaveLength(1)
    expect(JSON.stringify(visible)).not.toContain('still busy')
    expect(visible.filter(message => message.role === 'assistant')).toHaveLength(1)

    const projected = ctx.sessionProjections.getProjections(agent.session).values.modelSelection
    expect(projected).toEqual({
      lastUsed: { provider: 'beta', model: 'second', reasoningEffort: LOW },
      next: { kind: 'fallback-chain', chainId: 'fast' },
      activeEntry: {
        chainId: 'fast', index: 1,
        selection: { provider: 'beta', model: 'second', reasoningEffort: LOW },
      },
      latestSwitch: switchEvent!.data,
    })
  })

  it('stays on the switched entry for later steps and resets to the first entry on the next turn', async () => {
    const adapter = new PolicyAdapter([
      fail('busy', 'RATE_LIMIT'),
      toolCallResponse('call-1', 'echo', {}),
      textResponse('step two done'),
      textResponse('second turn'),
    ], normalPolicy({ maxRetries: 0 }))
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ]), adapter)
    ctx.tools.register(defineContentToolFixture({
      name: 'echo', description: 'echo', parameters: {},
      execute: async () => [{ type: 'text', text: 'ok' }],
    }))
    const agent = await createAgent(ctx, 'fallback-sticky-reset')
    send(agent, 'use the tool')
    await agent.whenIdle()
    expect(adapter.requests.map(request => `${request.provider}/${request.model}`)).toEqual([
      'alpha/first', 'beta/second', 'beta/second',
    ])
    expect(agent.session.snapshotEvents().filter(event => event.type === 'model/fallback-switch'))
      .toHaveLength(1)
    // Switching happened only once; the second step stayed on the destination.
    expect(adapter.requests[2]!.messages.some(message => message.role === 'tool')).toBe(true)

    send(agent, 'a fresh turn')
    await agent.whenIdle()
    expect(adapter.requests.at(-1)).toMatchObject({ provider: 'alpha', model: 'first' })
    expect(ctx.sessionProjections.getProjections(agent.session).values.modelSelection?.activeEntry).toBeNull()
    expect(ctx.sessionProjections.getProjections(agent.session).values.modelSelection?.latestSwitch)
      .not.toBeNull()
  })

  it('exhausts the last entry with one structured error summarizing every tried entry and stops', async () => {
    const adapter = new PolicyAdapter([
      fail('rate limited', 'RATE_LIMIT'),
      fail('timed out', 'TIMEOUT'),
    ], normalPolicy({ maxRetries: 0 }))
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ]), adapter)
    const agent = await createAgent(ctx, 'fallback-exhausted')
    const errors: unknown[] = []
    ctx.on('agent/error', ({ error }) => { errors.push(error) })
    send(agent, 'do it')
    await agent.whenIdle()

    expect(adapter.requests).toHaveLength(2)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toBeInstanceOf(LlmError)
    expect((errors[0] as LlmError).code).toBe('FALLBACK_CHAIN_EXHAUSTED')
    expect((errors[0] as LlmError).message).toContain('alpha/first')
    expect((errors[0] as LlmError).message).toContain('RATE_LIMIT: rate limited')
    expect((errors[0] as LlmError).message).toContain('beta/second')
    expect((errors[0] as LlmError).message).toContain('TIMEOUT: timed out')
    const events = agent.session.snapshotEvents()
    expect(events.filter(event => event.type === 'model/fallback-switch')).toHaveLength(1)
    expect(events.find(event => event.type === 'turn/end')).toMatchObject({
      data: { reason: { kind: 'error', error: { code: 'FALLBACK_CHAIN_EXHAUSTED' } } },
    })
  })

  it.each(['RATE_LIMIT', 'SERVER', 'TIMEOUT'] as const)(
    'advances to the next entry on an exhausted %s availability failure', async (code) => {
      const adapter = new PolicyAdapter([
        fail(`${code} failure`, code),
        textResponse('destination answer'),
      ], normalPolicy({ maxRetries: 0 }))
      const { ctx } = await boot(chainSpec([
        { provider: 'alpha', model: 'first' },
        { provider: 'beta', model: 'second' },
      ]), adapter)
      const agent = await createAgent(ctx, `fallback-availability-${code}`)
      send(agent, 'do it')
      await agent.whenIdle()
      expect(adapter.requests.map(request => `${request.provider}/${request.model}`)).toEqual([
        'alpha/first', 'beta/second',
      ])
      expect(agent.session.snapshotEvents().find(event => event.type === 'model/fallback-switch')?.data)
        .toMatchObject({ failure: { code } })
      expect(agent.session.snapshotEvents().find(event => event.type === 'turn/end'))
        .toMatchObject({ data: { reason: { kind: 'completed' } } })
    },
  )

  it('stops at a switch preparation failure without trying further entries', async () => {
    const adapter = new PolicyAdapter([
      fail('busy', 'RATE_LIMIT'),
      textResponse('must not happen'),
      textResponse('must not happen'),
    ], normalPolicy({ maxRetries: 0 }))
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
      { provider: 'alpha', model: 'third' },
    ]), adapter)
    ctx.on('agent/model-switch', () => {
      throw LlmError.fromFailure({ code: 'MODEL_SWITCH_COMPACTION_FAILED', message: 'switch compaction failed' })
    })
    const agent = await createAgent(ctx, 'fallback-preparation-failure')
    send(agent, 'do it')
    await agent.whenIdle()
    expect(adapter.requests).toHaveLength(1)
    const events = agent.session.snapshotEvents()
    expect(events.filter(event => event.type === 'model/fallback-switch')).toHaveLength(0)
    expect(events.filter(event => event.type === 'user/message'
      && event.data.source.kind === 'model-fallback')).toHaveLength(0)
    expect(events.find(event => event.type === 'turn/end')).toMatchObject({
      data: { reason: { kind: 'error', error: { code: 'MODEL_SWITCH_COMPACTION_FAILED' } } },
    })
    expect(ctx.sessionProjections.getProjections(agent.session).values.modelSelection?.activeEntry).toBeNull()
  })

  it('stops without trying further entries when the destination route is unavailable', async () => {
    const adapter = new PolicyAdapter([
      fail('busy', 'RATE_LIMIT'),
      textResponse('must not happen'),
    ], normalPolicy({ maxRetries: 0 }))
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'missing', model: 'second' },
      { provider: 'beta', model: 'third' },
    ]), adapter)
    const agent = await createAgent(ctx, 'fallback-unavailable-route')
    send(agent, 'do it')
    await agent.whenIdle()
    expect(adapter.requests).toHaveLength(1)
    const events = agent.session.snapshotEvents()
    expect(events.filter(event => event.type === 'model/fallback-switch')).toHaveLength(1)
    expect(events.filter(event => event.type === 'model/fallback-switch')[0]?.data).toMatchObject({
      from: { index: 0 },
      to: { index: 1, selection: { provider: 'missing', model: 'second' } },
    })
    expect(events.find(event => event.type === 'turn/end')).toMatchObject({
      data: { reason: { kind: 'error', error: { code: 'NO_ADAPTER' } } },
    })
  })

  it('never switches on a non-availability failure', async () => {
    const adapter = new PolicyAdapter([
      fail('bad credential', 'AUTH'),
      textResponse('must not happen'),
    ], normalPolicy({ maxRetries: 0 }))
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ]), adapter)
    const agent = await createAgent(ctx, 'fallback-non-availability')
    send(agent, 'do it')
    await agent.whenIdle()
    expect(adapter.requests).toHaveLength(1)
    const events = agent.session.snapshotEvents()
    expect(events.filter(event => event.type === 'model/fallback-switch')).toHaveLength(0)
    expect(events.filter(event => event.type === 'user/message'
      && event.data.source.kind === 'model-fallback')).toHaveLength(0)
    expect(events.find(event => event.type === 'turn/end')).toMatchObject({
      data: { reason: { kind: 'error', error: { code: 'AUTH' } } },
    })
  })

  it('uses the chain retry limit to bound an always-retry policy before switching', async () => {
    const adapter = new PolicyAdapter([
      fail('busy one', 'RATE_LIMIT'),
      fail('busy two', 'RATE_LIMIT'),
      textResponse('fallback answered'),
    ], { mode: 'always', backoff: { initialDelayMs: 1, maxDelayMs: 1, jitterRatio: 0 } })
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ], 1), adapter)
    const agent = await createAgent(ctx, 'fallback-chain-limit-always')
    send(agent, 'do it')
    await agent.whenIdle()
    expect(adapter.requests.map(request => `${request.provider}/${request.model}`)).toEqual([
      'alpha/first', 'alpha/first', 'beta/second',
    ])
    const retries = agent.session.snapshotEvents().filter(event => event.type === 'llm/retry')
    expect(retries).toHaveLength(1)
    expect(retries[0]?.data.maxRetries).toBe(1)
  })

  it('advances immediately on quota without retrying the same entry', async () => {
    const adapter = new PolicyAdapter([
      fail('quota exhausted', 'QUOTA'),
      textResponse('quota fallback'),
    ], { mode: 'always', backoff: { initialDelayMs: 1, maxDelayMs: 1, jitterRatio: 0 } })
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ]), adapter)
    const agent = await createAgent(ctx, 'fallback-quota-immediate')
    send(agent, 'do it')
    await agent.whenIdle()
    expect(adapter.requests.map(request => `${request.provider}/${request.model}`)).toEqual([
      'alpha/first', 'beta/second',
    ])
    expect(agent.session.snapshotEvents().filter(event => event.type === 'llm/retry')).toHaveLength(0)
  })

  it('cancellation during a retry wait stops the wait and prevents any switch', async () => {
    const adapter = new PolicyAdapter([
      fail('busy', 'RATE_LIMIT'),
      textResponse('must not happen'),
    ], normalPolicy({ maxRetries: 2, backoff: { initialDelayMs: 60_000, maxDelayMs: 60_000, jitterRatio: 0 } }))
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ]), adapter)
    const agent = await createAgent(ctx, 'fallback-cancel')
    ctx.on('session/event', (session, event) => {
      if (session === agent.session && event.type === 'llm/retry') agent.cancel({ kind: 'user' })
    })
    send(agent, 'do it')
    await agent.whenIdle()
    expect(adapter.requests).toHaveLength(1)
    const events = agent.session.snapshotEvents()
    expect(events.filter(event => event.type === 'model/fallback-switch')).toHaveLength(0)
    expect(events.filter(event => event.type === 'user/message'
      && event.data.source.kind === 'model-fallback')).toHaveLength(0)
    expect(events.find(event => event.type === 'turn/end')).toMatchObject({
      data: { reason: { kind: 'aborted', reason: { kind: 'user' } } },
    })
  })

  it('disposal during a retry wait stops the wait and prevents any switch', async () => {
    const adapter = new PolicyAdapter([
      fail('busy', 'RATE_LIMIT'),
      textResponse('must not happen'),
    ], normalPolicy({ maxRetries: 2, backoff: { initialDelayMs: 60_000, maxDelayMs: 60_000, jitterRatio: 0 } }))
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ]), adapter)
    const handle = await ctx.agents.create({
      sessionId: brandString<SessionId>('fallback-dispose'),
      agentOptions: { provider: 'alpha', model: 'initial' },
    })
    const agent = handle.agent
    agent.model.select({ kind: 'fallback-chain', chainId: FAST })
    let disposing: Promise<void> | undefined
    ctx.on('session/event', (session, event) => {
      if (session === agent.session && event.type === 'llm/retry') disposing = handle.dispose()
    })
    send(agent, 'do it')
    await agent.whenIdle()
    await disposing
    expect(adapter.requests).toHaveLength(1)
    const events = agent.session.snapshotEvents()
    expect(events.filter(event => event.type === 'model/fallback-switch')).toHaveLength(0)
    expect(events.filter(event => event.type === 'user/message'
      && event.data.source.kind === 'model-fallback')).toHaveLength(0)
    expect(events.find(event => event.type === 'turn/end')).toMatchObject({
      data: { reason: { kind: 'aborted', reason: { kind: 'disposed' } } },
    })
  })
})
