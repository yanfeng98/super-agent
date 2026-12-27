/** Fallback failure boundaries, retry arbitration, and manual overrides. */
import { Context } from '@deepseek-ai/cordis'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import { describe, expect, it, onTestFinished } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import LlmRuntime, {
  createUserMessage, FallbackChainId, LlmError, resolveRetryPolicy,
  type AlwaysRetryPolicyConfig, type FallbackChainSpec, type NormalRetryPolicyConfig, type RetryPolicyConfig,
  type StreamChunk,
} from '@deepseek-ai/dsh-llm'
import type { Agent } from '@deepseek-ai/dsh-agent'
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
const SLOW = brandString<FallbackChainId>('slow')

class PolicyAdapter extends MockAdapter {
  readonly prepareFailures = new Map<string, { code: string; message: string }>()

  constructor(
    script: ConstructorParameters<typeof MockAdapter>[0],
    private readonly policy: RetryPolicyConfig = normalPolicy(),
  ) {
    super(script)
  }

  override providerRetryPolicy() {
    return resolveRetryPolicy(this.policy, 'fallback policy test')
  }

  override async prepareCall(provider: string, model: string, signal?: AbortSignal) {
    const failure = this.prepareFailures.get(`${provider}/${model}`)
    if (failure !== undefined) throw LlmError.fromFailure(failure)
    return super.prepareCall(provider, model, signal)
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

function noRetryPolicy(): NormalRetryPolicyConfig {
  return normalPolicy({
    maxRetries: 0,
    connection: { unbounded: false, maxRetries: 0, backoff: { initialDelayMs: 1, maxDelayMs: 1, jitterRatio: 0 } },
  })
}

function alwaysPolicy(): AlwaysRetryPolicyConfig {
  return { mode: 'always', backoff: { initialDelayMs: 1, maxDelayMs: 1, jitterRatio: 0 } }
}

function fail(message: string, code: string): () => never {
  return () => { throw LlmError.fromFailure({ message, code }) }
}

function partialFailure(text: string, code: string, message: string): StreamChunk[] {
  return [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text },
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'finish', reason: { kind: 'error', failure: { message, code } } },
  ]
}

function chainSpec(entries: FallbackChainSpec['entries'], retryLimit?: number, id = 'fast', name = 'Fast chain'): FallbackChainSpec[] {
  return [{
    id, name, entries,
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

describe('fallback availability failures', () => {
  it.each(['QUOTA', 'ACCOUNT_QUOTA', 'HTTP_402'])(
    'advances immediately on %s quota exhaustion without retrying the same entry', async (code) => {
      const adapter = new PolicyAdapter([
        fail('quota exhausted', code),
        textResponse('answer from the next entry'),
      ], normalPolicy({
        maxRetries: 3,
        retryableCodes: ['RATE_LIMIT', 'QUOTA', 'ACCOUNT_QUOTA', 'HTTP_402'],
      }))
      const { ctx } = await boot(chainSpec([
        { provider: 'alpha', model: 'first' },
        { provider: 'beta', model: 'second' },
      ]), adapter)
      const agent = await createAgent(ctx, `quota-${code}`)
      send(agent, 'do it')
      await agent.whenIdle()

      expect(adapter.requests.map(request => `${request.provider}/${request.model}`))
        .toEqual(['alpha/first', 'beta/second'])
      const events = agent.session.snapshotEvents()
      expect(events.filter(event => event.type === 'llm/retry')).toHaveLength(0)
      expect(events.find(event => event.type === 'model/fallback-switch')?.data)
        .toMatchObject({ failure: { code } })
      expect(events.find(event => event.type === 'turn/end'))
        .toMatchObject({ data: { reason: { kind: 'completed' } } })
    },
  )

  it.each([
    'RATE_LIMIT',
    'SERVER',
    'TIMEOUT',
    'TRANSPORT',
    'STREAM_CLOSED',
    'HTTP_429',
    'HTTP_500',
    'HTTP_503',
    'SERVICE_UNAVAILABLE',
  ])('advances on %s availability failure once its budget is spent', async (code) => {
    const adapter = new PolicyAdapter([
      fail(`${code} failure`, code),
      textResponse('destination answer'),
    ], noRetryPolicy())
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ]), adapter)
    const agent = await createAgent(ctx, `availability-${code}`)
    send(agent, 'do it')
    await agent.whenIdle()

    expect(adapter.requests.map(request => `${request.provider}/${request.model}`))
      .toEqual(['alpha/first', 'beta/second'])
    expect(agent.session.snapshotEvents().find(event => event.type === 'model/fallback-switch')?.data)
      .toMatchObject({ failure: { code } })
    expect(agent.session.snapshotEvents().find(event => event.type === 'turn/end'))
      .toMatchObject({ data: { reason: { kind: 'completed' } } })
  })

  it('keeps provider backoff and eligible codes within the chain retry limit', async () => {
    const adapter = new PolicyAdapter([
      fail('busy one', 'RATE_LIMIT'),
      fail('busy two', 'RATE_LIMIT'),
      textResponse('fallback answered'),
    ], normalPolicy({
      maxRetries: 3,
      retryableCodes: ['RATE_LIMIT'],
      backoff: { initialDelayMs: 2, maxDelayMs: 2, jitterRatio: 0 },
    }))
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ], 1), adapter)
    const agent = await createAgent(ctx, 'normal-chain-limit')
    send(agent, 'do it')
    await agent.whenIdle()

    expect(adapter.requests.map(request => `${request.provider}/${request.model}`))
      .toEqual(['alpha/first', 'alpha/first', 'beta/second'])
    const retries = agent.session.snapshotEvents()
      .filter((event): event is Extract<typeof event, { type: 'llm/retry' }> => event.type === 'llm/retry')
      .map(event => event.data)
    expect(retries).toHaveLength(1)
    expect(retries[0]).toMatchObject({ retry: 1, maxRetries: 1, delayMs: 2, mode: 'normal' })
    expect(agent.session.snapshotEvents().find(event => event.type === 'model/fallback-switch')?.data)
      .toMatchObject({ failure: { code: 'RATE_LIMIT', message: 'busy two' } })
  })

  it('uses the provider finite normal budget and backoff when no chain limit is set', async () => {
    const adapter = new PolicyAdapter([
      fail('busy one', 'RATE_LIMIT'),
      fail('busy two', 'RATE_LIMIT'),
      fail('busy three', 'RATE_LIMIT'),
      textResponse('fallback answered'),
    ], normalPolicy({
      maxRetries: 2,
      retryableCodes: ['RATE_LIMIT'],
      backoff: { initialDelayMs: 3, maxDelayMs: 3, jitterRatio: 0 },
    }))
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ]), adapter)
    const agent = await createAgent(ctx, 'normal-provider-budget')
    send(agent, 'do it')
    await agent.whenIdle()

    expect(adapter.requests.map(request => `${request.provider}/${request.model}`))
      .toEqual(['alpha/first', 'alpha/first', 'alpha/first', 'beta/second'])
    const retries = agent.session.snapshotEvents()
      .filter((event): event is Extract<typeof event, { type: 'llm/retry' }> => event.type === 'llm/retry')
      .map(event => event.data)
    expect(retries.map(event => ({ retry: event.retry, maxRetries: event.maxRetries, delayMs: event.delayMs })))
      .toEqual([
        { retry: 1, maxRetries: 2, delayMs: 3 },
        { retry: 2, maxRetries: 2, delayMs: 3 },
      ])
  })

  it('keeps the provider eligible codes and delegates an ineligible availability code without retrying', async () => {
    const adapter = new PolicyAdapter([
      fail('server failure', 'SERVER'),
      textResponse('fallback answered'),
    ], normalPolicy({
      maxRetries: 2,
      retryableCodes: ['RATE_LIMIT'],
    }))
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ]), adapter)
    const agent = await createAgent(ctx, 'normal-ineligible-code')
    send(agent, 'do it')
    await agent.whenIdle()

    expect(adapter.requests.map(request => `${request.provider}/${request.model}`))
      .toEqual(['alpha/first', 'beta/second'])
    expect(agent.session.snapshotEvents().filter(event => event.type === 'llm/retry')).toHaveLength(0)
    expect(agent.session.snapshotEvents().find(event => event.type === 'model/fallback-switch')?.data)
      .toMatchObject({ failure: { code: 'SERVER' } })
  })

  it('caps an unbounded connection policy at its normal finite connection limit', async () => {
    const adapter = new PolicyAdapter([
      fail('transport one', 'TRANSPORT'),
      fail('transport two', 'TRANSPORT'),
      fail('transport three', 'TRANSPORT'),
      textResponse('fallback answered'),
    ], normalPolicy({
      maxRetries: 9,
      retryableCodes: ['TRANSPORT', 'STREAM_CLOSED'],
      connection: {
        unbounded: true,
        maxRetries: 2,
        backoff: { initialDelayMs: 2, maxDelayMs: 2, jitterRatio: 0 },
      },
    }))
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ]), adapter)
    const agent = await createAgent(ctx, 'unbounded-connection-normal-limit')
    send(agent, 'do it')
    await agent.whenIdle()

    expect(adapter.requests.map(request => `${request.provider}/${request.model}`))
      .toEqual(['alpha/first', 'alpha/first', 'alpha/first', 'beta/second'])
    const retries = agent.session.snapshotEvents()
      .filter((event): event is Extract<typeof event, { type: 'llm/retry' }> => event.type === 'llm/retry')
      .map(event => event.data)
    expect(retries.map(event => ({ retry: event.retry, maxRetries: event.maxRetries, delayMs: event.delayMs })))
      .toEqual([
        { retry: 1, maxRetries: 2, delayMs: 2 },
        { retry: 2, maxRetries: 2, delayMs: 2 },
      ])
    expect(agent.session.snapshotEvents().find(event => event.type === 'model/fallback-switch')?.data)
      .toMatchObject({ failure: { code: 'TRANSPORT', message: 'transport three' } })
  })

  it('caps an unbounded connection policy at the configured chain retry limit', async () => {
    const adapter = new PolicyAdapter([
      fail('transport one', 'TRANSPORT'),
      fail('transport two', 'TRANSPORT'),
      textResponse('fallback answered'),
    ], normalPolicy({
      maxRetries: 9,
      retryableCodes: ['TRANSPORT', 'STREAM_CLOSED'],
      connection: {
        unbounded: true,
        maxRetries: 5,
        backoff: { initialDelayMs: 2, maxDelayMs: 2, jitterRatio: 0 },
      },
    }))
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ], 1), adapter)
    const agent = await createAgent(ctx, 'unbounded-connection-chain-limit')
    send(agent, 'do it')
    await agent.whenIdle()

    expect(adapter.requests.map(request => `${request.provider}/${request.model}`))
      .toEqual(['alpha/first', 'alpha/first', 'beta/second'])
    const retries = agent.session.snapshotEvents()
      .filter((event): event is Extract<typeof event, { type: 'llm/retry' }> => event.type === 'llm/retry')
      .map(event => event.data)
    expect(retries).toHaveLength(1)
    expect(retries[0]).toMatchObject({ retry: 1, maxRetries: 1, delayMs: 2 })
  })

  it.each(['RATE_LIMIT', 'TRANSPORT'])('caps an always-retry policy at the applicable normal finite limit for %s without a chain limit', async (code) => {
    const messages = ['one', 'two', 'three', 'four', 'five', 'six']
    const adapter = new PolicyAdapter([
      ...messages.map(message => fail(`busy ${message}`, code)),
      textResponse('fallback answered'),
    ], alwaysPolicy())
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ]), adapter)
    const agent = await createAgent(ctx, `always-normal-limit-${code}`)
    send(agent, 'do it')
    await agent.whenIdle()

    expect(adapter.requests.map(request => `${request.provider}/${request.model}`))
      .toEqual(['alpha/first', 'alpha/first', 'alpha/first', 'alpha/first', 'alpha/first', 'alpha/first', 'beta/second'])
    const retries = agent.session.snapshotEvents()
      .filter((event): event is Extract<typeof event, { type: 'llm/retry' }> => event.type === 'llm/retry')
      .map(event => event.data)
    expect(retries.map(event => ({ retry: event.retry, maxRetries: event.maxRetries, delayMs: event.delayMs })))
      .toEqual([
        { retry: 1, maxRetries: 5, delayMs: 1 },
        { retry: 2, maxRetries: 5, delayMs: 1 },
        { retry: 3, maxRetries: 5, delayMs: 1 },
        { retry: 4, maxRetries: 5, delayMs: 1 },
        { retry: 5, maxRetries: 5, delayMs: 1 },
      ])
    expect(agent.session.snapshotEvents().find(event => event.type === 'model/fallback-switch')?.data)
      .toMatchObject({ failure: { code, message: 'busy six' } })
  })

  it('caps a bounded connection policy at the chain retry limit', async () => {
    const adapter = new PolicyAdapter([
      fail('transport one', 'TRANSPORT'),
      fail('transport two', 'TRANSPORT'),
      textResponse('fallback answered'),
    ], normalPolicy({
      maxRetries: 9,
      retryableCodes: ['TRANSPORT', 'STREAM_CLOSED'],
      connection: {
        unbounded: false,
        maxRetries: 5,
        backoff: { initialDelayMs: 2, maxDelayMs: 2, jitterRatio: 0 },
      },
    }))
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ], 1), adapter)
    const agent = await createAgent(ctx, 'bounded-connection-chain-limit')
    send(agent, 'do it')
    await agent.whenIdle()

    expect(adapter.requests.map(request => `${request.provider}/${request.model}`))
      .toEqual(['alpha/first', 'alpha/first', 'beta/second'])
    const retries = agent.session.snapshotEvents()
      .filter((event): event is Extract<typeof event, { type: 'llm/retry' }> => event.type === 'llm/retry')
      .map(event => event.data)
    expect(retries).toHaveLength(1)
    expect(retries[0]).toMatchObject({ retry: 1, maxRetries: 1, delayMs: 2 })
  })

  it('keeps bounded always-mode recovery working when a downstream recovery listener fails', async () => {
    const adapter = new PolicyAdapter([
      fail('busy once', 'RATE_LIMIT'),
      textResponse('recovered after the downstream failure'),
      textResponse('must not be reached'),
    ], alwaysPolicy())
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ]), adapter)
    const agent = await createAgent(ctx, 'always-downstream-error')
    ctx.on('agent/request-finish', ({ reason }, next) => {
      if (reason.kind !== 'error' && reason.kind !== 'aborted') return next()
      throw new Error('downstream recovery failed')
    })
    send(agent, 'do it')
    await agent.whenIdle()

    expect(adapter.requests.map(request => `${request.provider}/${request.model}`))
      .toEqual(['alpha/first', 'alpha/first'])
    const events = agent.session.snapshotEvents()
    expect(events.filter(event => event.type === 'llm/retry')).toHaveLength(1)
    expect(events.filter(event => event.type === 'model/fallback-switch')).toHaveLength(0)
    expect(events.find(event => event.type === 'turn/end'))
      .toMatchObject({ data: { reason: { kind: 'completed' } } })
  })
})

describe('fallback chain retry arbitration', () => {
  it('gives entries sharing a provider route independent retry budgets', async () => {
    const adapter = new PolicyAdapter([
      fail('first initial', 'RATE_LIMIT'),
      fail('first retry', 'RATE_LIMIT'),
      fail('second initial', 'RATE_LIMIT'),
      textResponse('second recovered'),
    ], normalPolicy({
      maxRetries: 1,
      retryableCodes: ['RATE_LIMIT'],
      backoff: { initialDelayMs: 1, maxDelayMs: 1, jitterRatio: 0 },
    }))
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'alpha', model: 'second' },
    ]), adapter)
    const agent = await createAgent(ctx, 'same-provider-budgets')
    send(agent, 'do it')
    await agent.whenIdle()

    expect(adapter.requests.map(request => `${request.provider}/${request.model}`))
      .toEqual(['alpha/first', 'alpha/first', 'alpha/second', 'alpha/second'])
    const events = agent.session.snapshotEvents()
    const retries = events
      .filter((event): event is Extract<typeof event, { type: 'llm/retry' }> => event.type === 'llm/retry')
      .map(event => event.data)
    expect(retries.map(event => ({
      provider: event.provider, retry: event.retry, maxRetries: event.maxRetries, policyKey: event.policyKey,
    }))).toEqual([
      { provider: 'alpha', retry: 1, maxRetries: 1, policyKey: retries[0]?.policyKey },
      { provider: 'alpha', retry: 1, maxRetries: 1, policyKey: retries[0]?.policyKey },
    ])
    expect(events.find(event => event.type === 'model/fallback-switch')?.data)
      .toMatchObject({ failure: { message: 'first retry' } })
    expect(events.find(event => event.type === 'turn/end'))
      .toMatchObject({ data: { reason: { kind: 'completed' } } })
  })

  it('tries entries sequentially in order without skipping or cycling back', async () => {
    const adapter = new PolicyAdapter([
      fail('quota gone', 'QUOTA'),
      fail('timed out', 'TIMEOUT'),
      textResponse('third entry answered'),
    ], noRetryPolicy())
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'alpha', model: 'second' },
      { provider: 'beta', model: 'third' },
    ]), adapter)
    const agent = await createAgent(ctx, 'sequential-entries')
    send(agent, 'do it')
    await agent.whenIdle()

    expect(adapter.requests.map(request => `${request.provider}/${request.model}`))
      .toEqual(['alpha/first', 'alpha/second', 'beta/third'])
    const switches = agent.session.snapshotEvents()
      .filter((event): event is Extract<typeof event, { type: 'model/fallback-switch' }> =>
        event.type === 'model/fallback-switch')
      .map(event => ({ from: event.data.from.index, to: event.data.to.index }))
    expect(switches).toEqual([{ from: 0, to: 1 }, { from: 1, to: 2 }])
    const projected = ctx.sessionProjections.getProjections(agent.session).values.modelSelection
    expect(projected?.activeEntry).toEqual({
      chainId: 'fast',
      index: 2,
      selection: { provider: 'beta', model: 'third' },
    })
  })

  it('exhausts all entries once with a summary and never loops back', async () => {
    const adapter = new PolicyAdapter([
      fail('rate limited', 'RATE_LIMIT'),
      fail('timed out', 'TIMEOUT'),
      fail('service unavailable', 'HTTP_503'),
    ], noRetryPolicy())
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'alpha', model: 'second' },
      { provider: 'beta', model: 'third' },
    ]), adapter)
    const agent = await createAgent(ctx, 'exhaust-three-entries')
    const errors: unknown[] = []
    ctx.on('agent/error', ({ error }) => { errors.push(error) })
    send(agent, 'do it')
    await agent.whenIdle()

    expect(adapter.requests.map(request => `${request.provider}/${request.model}`))
      .toEqual(['alpha/first', 'alpha/second', 'beta/third'])
    expect(errors).toHaveLength(1)
    expect(errors[0]).toBeInstanceOf(LlmError)
    const error = errors[0] as LlmError
    expect(error.code).toBe('FALLBACK_CHAIN_EXHAUSTED')
    expect(error.message).toContain('alpha/first')
    expect(error.message).toContain('alpha/second')
    expect(error.message).toContain('beta/third')
    expect(error.message).toContain('RATE_LIMIT: rate limited')
    expect(error.message).toContain('TIMEOUT: timed out')
    expect(error.message).toContain('HTTP_503: service unavailable')
    const events = agent.session.snapshotEvents()
    expect(events.filter(event => event.type === 'model/fallback-switch')).toHaveLength(2)
    expect(events.find(event => event.type === 'turn/end')).toMatchObject({
      data: { reason: { kind: 'error', error: { code: 'FALLBACK_CHAIN_EXHAUSTED' } } },
    })
  })
})

describe('fallback non-availability failures', () => {
  it.each([
    ['missing credential', 'MISSING_CREDENTIAL'],
    ['invalid credential', 'INVALID_CREDENTIAL'],
    ['authentication', 'AUTH'],
    ['unsupported model', 'MODEL_UNSUPPORTED'],
    ['unknown model', 'UNKNOWN_MODEL'],
    ['context window exceeded', 'CONTEXT_WINDOW_EXCEEDED'],
    ['switch compaction failure', 'MODEL_SWITCH_COMPACTION_FAILED'],
    ['content refusal', 'CONTENT_REFUSED'],
    ['malformed response', 'MALFORMED_RESPONSE'],
    ['empty response', 'EMPTY_RESPONSE'],
    ['invalid tool arguments', 'INVALID_TOOL_ARGUMENTS'],
    ['invalid response', 'INVALID_RESPONSE'],
  ])('never advances or skips entries on %s (%s)', async (_label, code) => {
    const adapter = new PolicyAdapter([
      fail(`${code} failure`, code),
      textResponse('must not be reached'),
    ], noRetryPolicy())
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ]), adapter)
    const agent = await createAgent(ctx, `non-availability-${code}`)
    const errors: unknown[] = []
    ctx.on('agent/error', ({ error }) => { errors.push(error) })
    send(agent, 'do it')
    await agent.whenIdle()

    expect(adapter.requests).toHaveLength(1)
    expect(adapter.requests[0]).toMatchObject({ provider: 'alpha', model: 'first' })
    const events = agent.session.snapshotEvents()
    expect(events.filter(event => event.type === 'model/fallback-switch')).toHaveLength(0)
    expect(events.filter(event => event.type === 'user/message'
      && event.data.source.kind === 'model-fallback')).toHaveLength(0)
    expect(events.find(event => event.type === 'turn/end')).toMatchObject({
      data: { reason: { kind: 'error', error: { code } } },
    })
    expect(errors).toHaveLength(1)
    expect(agent.session.deriveMessages().filter(message => message.role === 'assistant')).toHaveLength(0)
    expect(agent.session.deriveMessages().some(message => message.source.kind === 'model-fallback')).toBe(false)
    expect(ctx.sessionProjections.getProjections(agent.session).values.modelSelection?.activeEntry).toBeNull()
  })

  it('keeps retrying a non-availability code allowed by the policy without triggering fallback', async () => {
    const adapter = new PolicyAdapter([
      fail('empty first', 'EMPTY_RESPONSE'),
      fail('empty second', 'EMPTY_RESPONSE'),
      textResponse('must not be reached'),
    ], normalPolicy({
      maxRetries: 1,
      retryableCodes: ['EMPTY_RESPONSE'],
    }))
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ]), adapter)
    const agent = await createAgent(ctx, 'non-availability-policy-retry')
    send(agent, 'do it')
    await agent.whenIdle()

    expect(adapter.requests.map(request => `${request.provider}/${request.model}`))
      .toEqual(['alpha/first', 'alpha/first'])
    const events = agent.session.snapshotEvents()
    expect(events.filter(event => event.type === 'llm/retry')).toHaveLength(1)
    expect(events.filter(event => event.type === 'model/fallback-switch')).toHaveLength(0)
    expect(events.find(event => event.type === 'turn/end')).toMatchObject({
      data: { reason: { kind: 'error', error: { code: 'EMPTY_RESPONSE' } } },
    })
  })

  it('lets an always-retry policy retry a non-availability code but never fall back', async () => {
    const adapter = new PolicyAdapter([
      fail('auth failed once', 'AUTH'),
      textResponse('recovered on the same entry'),
      textResponse('must not be reached'),
    ], alwaysPolicy())
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ]), adapter)
    const agent = await createAgent(ctx, 'non-availability-always-retry')
    send(agent, 'do it')
    await agent.whenIdle()

    expect(adapter.requests.map(request => `${request.provider}/${request.model}`))
      .toEqual(['alpha/first', 'alpha/first'])
    const events = agent.session.snapshotEvents()
    expect(events.filter(event => event.type === 'llm/retry')).toHaveLength(1)
    expect(events.filter(event => event.type === 'model/fallback-switch')).toHaveLength(0)
    expect(events.find(event => event.type === 'turn/end'))
      .toMatchObject({ data: { reason: { kind: 'completed' } } })
  })

  it('does not advance or skip entries when a tool fails', async () => {
    const adapter = new PolicyAdapter([
      toolCallResponse('call-1', 'broken', {}),
      textResponse('answered after the tool failure'),
      textResponse('must not be reached'),
    ], noRetryPolicy())
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ]), adapter)
    ctx.tools.register(defineContentToolFixture({
      name: 'broken', description: 'Always fails', parameters: {},
      execute: async () => { throw new Error('tool exploded') },
    }))
    const agent = await createAgent(ctx, 'tool-failure')
    send(agent, 'use the tool')
    await agent.whenIdle()

    expect(adapter.requests.map(request => `${request.provider}/${request.model}`))
      .toEqual(['alpha/first', 'alpha/first'])
    const events = agent.session.snapshotEvents()
    expect(events.filter(event => event.type === 'model/fallback-switch')).toHaveLength(0)
    expect(events.filter(event => event.type === 'user/message'
      && event.data.source.kind === 'model-fallback')).toHaveLength(0)
    expect(events.some(event => event.type === 'tool/result')).toBe(true)
    expect(events.find(event => event.type === 'turn/end'))
      .toMatchObject({ data: { reason: { kind: 'completed' } } })
  })

  it('stops an in-flight request on cancellation without switching or skipping entries', async () => {
    const adapter = new PolicyAdapter([
      'hang',
      textResponse('must not be reached'),
    ], noRetryPolicy())
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ]), adapter)
    const agent = await createAgent(ctx, 'cancel-in-flight')
    ctx.on('agent/assistant-stream', ({ agent: streamAgent, frame }) => {
      if (streamAgent === agent && frame.type === 'chunk' && frame.chunk.type === 'text-delta') {
        agent.cancel({ kind: 'user' })
      }
    })
    send(agent, 'do it')
    await agent.whenIdle()

    expect(adapter.requests).toHaveLength(1)
    expect(adapter.requests[0]).toMatchObject({ provider: 'alpha', model: 'first' })
    const events = agent.session.snapshotEvents()
    expect(events.filter(event => event.type === 'model/fallback-switch')).toHaveLength(0)
    expect(events.filter(event => event.type === 'user/message'
      && event.data.source.kind === 'model-fallback')).toHaveLength(0)
    expect(events.find(event => event.type === 'turn/end')).toMatchObject({
      data: { reason: { kind: 'aborted', reason: { kind: 'user' } } },
    })
  })
})

describe('fallback destination preparation and manual override', () => {
  it.each([
    ['missing credential', 'MISSING_CREDENTIAL'],
    ['unsupported model', 'MODEL_UNSUPPORTED'],
  ])('stops as a turn error when destination preparation fails with %s', async (_label, code) => {
    const adapter = new PolicyAdapter([
      fail('busy', 'RATE_LIMIT'),
      textResponse('must not be reached'),
      textResponse('must not be reached'),
    ], noRetryPolicy())
    adapter.prepareFailures.set('beta/bad-dest', { code, message: `${code} preparing destination` })
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'bad-dest' },
      { provider: 'beta', model: 'third' },
    ]), adapter)
    const agent = await createAgent(ctx, `destination-prep-${code}`)
    send(agent, 'do it')
    await agent.whenIdle()

    expect(adapter.requests).toHaveLength(1)
    const events = agent.session.snapshotEvents()
    expect(events.filter(event => event.type === 'model/fallback-switch')).toHaveLength(0)
    expect(events.filter(event => event.type === 'user/message'
      && event.data.source.kind === 'model-fallback')).toHaveLength(0)
    expect(events.find(event => event.type === 'turn/end')).toMatchObject({
      data: { reason: { kind: 'error', error: { code } } },
    })
    expect(ctx.sessionProjections.getProjections(agent.session).values.modelSelection?.activeEntry).toBeNull()
  })

  it('lets a manual ordinary model selection win over a later automatic switch without leaking failed output', async () => {
    const adapter = new PolicyAdapter([
      partialFailure('discarded failed draft', 'RATE_LIMIT', 'busy'),
      textResponse('manual model answer'),
    ], noRetryPolicy())
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ]), adapter)
    const agent = await createAgent(ctx, 'manual-ordinary-override')
    ctx.on('agent/request-finish', async (_payload, next) => {
      const decision = await next()
      agent.model.select({ provider: 'alpha', model: 'manual' })
      return decision
    })
    send(agent, 'do it')
    await agent.whenIdle()

    expect(adapter.requests.map(request => `${request.provider}/${request.model}`)).toEqual(['alpha/first'])
    const events = agent.session.snapshotEvents()
    expect(events.filter(event => event.type === 'model/fallback-switch')).toHaveLength(0)
    expect(events.filter(event => event.type === 'user/message'
      && event.data.source.kind === 'model-fallback')).toHaveLength(0)
    expect(events.find(event => event.type === 'turn/end')).toMatchObject({
      data: { reason: { kind: 'error', error: { code: 'RATE_LIMIT' } } },
    })
    expect(agent.model.current()).toEqual({ provider: 'alpha', model: 'manual' })
    const derived = agent.session.deriveMessages()
    expect(derived.filter(message => message.role === 'assistant')).toHaveLength(0)
    expect(JSON.stringify(derived)).not.toContain('discarded failed draft')
    expect(JSON.stringify(derived)).not.toContain('must not be reached')

    send(agent, 'next turn')
    await agent.whenIdle()
    expect(adapter.requests.map(request => `${request.provider}/${request.model}`))
      .toEqual(['alpha/first', 'alpha/manual'])
    expect(agent.session.snapshotEvents().find(event => event.type === 'model/fallback-switch')).toBeUndefined()
  })

  it('lets a manual selection made during a retry wait win at the recovery boundary', async () => {
    const adapter = new PolicyAdapter([
      partialFailure('discarded failed draft', 'RATE_LIMIT', 'busy'),
      textResponse('must not be reached'),
    ], normalPolicy({ maxRetries: 1 }))
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ], 2), adapter)
    const agent = await createAgent(ctx, 'manual-during-retry')
    ctx.on('agent/request-finish', async (_payload, next) => {
      const decision = await next()
      agent.model.select({ provider: 'alpha', model: 'manual' })
      return decision
    }, { prepend: true })
    send(agent, 'do it')
    await agent.whenIdle()

    expect(adapter.requests.map(request => `${request.provider}/${request.model}`)).toEqual(['alpha/first'])
    const events = agent.session.snapshotEvents()
    expect(events.filter(event => event.type === 'model/fallback-switch')).toHaveLength(0)
    expect(events.find(event => event.type === 'turn/end')).toMatchObject({
      data: { reason: { kind: 'error', error: { code: 'RATE_LIMIT' } } },
    })
    expect(agent.model.current()).toEqual({ provider: 'alpha', model: 'manual' })
    expect(JSON.stringify(agent.session.deriveMessages())).not.toContain('discarded failed draft')
  })

  it('clears the active fallback entry when an ordinary model is selected mid-turn', async () => {
    const adapter = new PolicyAdapter([
      toolCallResponse('call-1', 'switch_model', {}),
      textResponse('manual answer'),
      textResponse('must not be reached'),
    ], noRetryPolicy())
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ]), adapter)
    ctx.tools.register(defineContentToolFixture({
      name: 'switch_model', description: 'Select a manual model', parameters: {},
      execute: async () => {
        agent.model.select({ provider: 'alpha', model: 'manual' })
        return [{ type: 'text', text: 'selected' }]
      },
    }))
    const agent = await createAgent(ctx, 'mid-turn-manual-selection')
    send(agent, 'use the tool')
    await agent.whenIdle()

    expect(adapter.requests.map(request => `${request.provider}/${request.model}`))
      .toEqual(['alpha/first', 'alpha/manual'])
    expect(agent.model.current()).toEqual({ provider: 'alpha', model: 'manual' })
    const events = agent.session.snapshotEvents()
    expect(events.filter(event => event.type === 'model/fallback-switch')).toHaveLength(0)
    expect(ctx.sessionProjections.getProjections(agent.session).values.modelSelection?.activeEntry).toBeNull()
    expect(events.find(event => event.type === 'turn/end'))
      .toMatchObject({ data: { reason: { kind: 'completed' } } })
  })

  it('lets a manual chain selection during switch preparation win over the automatic switch', async () => {
    const adapter = new PolicyAdapter([
      partialFailure('discarded failed draft', 'RATE_LIMIT', 'busy'),
      textResponse('slow chain answer'),
    ], noRetryPolicy())
    const chains: FallbackChainSpec[] = [
      ...chainSpec([
        { provider: 'alpha', model: 'first' },
        { provider: 'beta', model: 'second' },
      ]),
      ...chainSpec([
        { provider: 'beta', model: 'slow-first' },
        { provider: 'alpha', model: 'slow-second' },
      ], undefined, 'slow', 'Slow chain'),
    ]
    const { ctx } = await boot(chains, adapter)
    const agent = await createAgent(ctx, 'manual-chain-override')
    ctx.on('agent/model-switch', ({ agent: switchingAgent }) => {
      switchingAgent.model.select({ kind: 'fallback-chain', chainId: SLOW })
    })
    send(agent, 'do it')
    await agent.whenIdle()

    expect(adapter.requests.map(request => `${request.provider}/${request.model}`)).toEqual(['alpha/first'])
    const events = agent.session.snapshotEvents()
    expect(events.filter(event => event.type === 'model/fallback-switch')).toHaveLength(0)
    expect(events.filter(event => event.type === 'user/message'
      && event.data.source.kind === 'model-fallback')).toHaveLength(0)
    expect(events.find(event => event.type === 'turn/end')).toMatchObject({
      data: { reason: { kind: 'error', error: { code: 'RATE_LIMIT' } } },
    })
    expect(agent.model.current()).toEqual({ kind: 'fallback-chain', chainId: SLOW })
    expect(JSON.stringify(agent.session.deriveMessages())).not.toContain('discarded failed draft')

    send(agent, 'next turn')
    await agent.whenIdle()
    expect(adapter.requests.map(request => `${request.provider}/${request.model}`))
      .toEqual(['alpha/first', 'beta/slow-first'])
    expect(agent.session.snapshotEvents().filter(event => event.type === 'turn/end').at(-1))
      .toMatchObject({ data: { reason: { kind: 'completed' } } })
  })

  it('lets a manual selection during destination request preparation prevent the pending switch', async () => {
    const adapter = new PolicyAdapter([
      partialFailure('discarded failed draft', 'RATE_LIMIT', 'busy'),
      textResponse('manual model answer'),
    ], noRetryPolicy())
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ]), adapter)
    const agent = await createAgent(ctx, 'manual-during-request-prep')
    let requests = 0
    ctx.on('agent/request', async (_payload, next) => {
      requests += 1
      const config = await next()
      if (requests === 2) agent.model.select({ provider: 'alpha', model: 'manual' })
      return config
    })
    send(agent, 'do it')
    await agent.whenIdle()

    expect(adapter.requests.map(request => `${request.provider}/${request.model}`)).toEqual(['alpha/first'])
    const events = agent.session.snapshotEvents()
    expect(events.filter(event => event.type === 'model/fallback-switch')).toHaveLength(0)
    expect(events.filter(event => event.type === 'user/message'
      && event.data.source.kind === 'model-fallback')).toHaveLength(0)
    expect(events.find(event => event.type === 'turn/end')).toMatchObject({
      data: { reason: { kind: 'error', error: { code: 'RATE_LIMIT' } } },
    })
    expect(agent.model.current()).toEqual({ provider: 'alpha', model: 'manual' })
    expect(JSON.stringify(agent.session.deriveMessages())).not.toContain('discarded failed draft')

    send(agent, 'next turn')
    await agent.whenIdle()
    expect(adapter.requests.map(request => `${request.provider}/${request.model}`))
      .toEqual(['alpha/first', 'alpha/manual'])
  })

  it('keeps a fallback-switched destination output non-model-visible on failure', async () => {
    const adapter = new PolicyAdapter([
      partialFailure('failed first draft', 'RATE_LIMIT', 'busy'),
      partialFailure('failed destination draft', 'SERVER', 'server failed'),
      textResponse('third answer'),
    ], noRetryPolicy())
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
      { provider: 'alpha', model: 'third' },
    ]), adapter)
    const agent = await createAgent(ctx, 'failed-output-non-visible')
    send(agent, 'do it')
    await agent.whenIdle()

    expect(adapter.requests.map(request => `${request.provider}/${request.model}`))
      .toEqual(['alpha/first', 'beta/second', 'alpha/third'])
    const derived = agent.session.deriveMessages()
    expect(JSON.stringify(derived)).not.toContain('failed first draft')
    expect(JSON.stringify(derived)).not.toContain('failed destination draft')
    expect(derived.filter(message => message.role === 'assistant')).toHaveLength(1)
    expect(derived.find(message => message.role === 'assistant')).toMatchObject({
      content: [{ type: 'text', text: 'third answer' }],
      source: { provider: 'alpha', model: 'third' },
    })
    const attempts = agent.session.snapshotEvents().filter(event => event.type === 'assistant/attempt')
    expect(attempts).toHaveLength(2)
  })
})
