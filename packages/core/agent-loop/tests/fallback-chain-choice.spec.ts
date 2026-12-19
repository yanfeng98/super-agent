/** Turn-start fallback-chain resolution, chain edits, and missing-chain failures. */
import { Context } from '@deepseek-ai/cordis'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import { describe, expect, it, onTestFinished } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import LlmRuntime, {
  createUserMessage, FallbackChainId, ReasoningEffortId, type FallbackChainSpec,
} from '@deepseek-ai/dsh-llm'
import type { Agent } from '@deepseek-ai/dsh-agent'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import SessionStore from '@deepseek-ai/dsh-session-store'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { liveConfig } from '../../../settings/settings/tests/live-config.ts'
import { MockAdapter, textResponse } from './mock-adapter.ts'

const FAST = brandString<FallbackChainId>('fast')
const HIGH = brandString<ReasoningEffortId>('high')

function chainSpec(entries: FallbackChainSpec['entries']): FallbackChainSpec[] {
  return [{ id: 'fast', name: 'Fast', entries }]
}

async function boot(chains: FallbackChainSpec[], adapter: MockAdapter) {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(SessionStore)
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolRegistry)
  await ctx.plugin(AgentRegistry)
  const live = await liveConfig(ctx, LlmRuntime, { fallbackChains: chains })
  await ctx.plugin(AgentLoop, {})
  ctx.llm.registerAdapter(['alpha', 'beta'], adapter)
  return { ctx, live }
}

function send(agent: Agent, text: string): void {
  agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
}

describe('Agent loop fallback-chain choices', () => {
  it('resolves the chain first entry each turn from the latest configuration and ends it on an ordinary model', async () => {
    const adapter = new MockAdapter([textResponse('one'), textResponse('two'), textResponse('three')], {
      efforts: [{ id: HIGH, name: 'High' }, { id: brandString<ReasoningEffortId>('low'), name: 'Low' }],
      defaultEffort: HIGH,
    })
    const { ctx, live } = await boot(chainSpec([
      { provider: 'alpha', model: 'first', reasoningEffort: 'high' },
      { provider: 'beta', model: 'second' },
    ]), adapter)
    const agent = await ctx.agents.create({
      sessionId: brandString<SessionId>('chain-turns'),
      agentOptions: { provider: 'alpha', model: 'initial' },
    }).then(handle => handle.agent)
    agent.model.select({ kind: 'fallback-chain', chainId: FAST })
    expect(agent.session.snapshotEvents().filter(event => event.type === 'model/chain-selection'))
      .toMatchObject([{ data: { chainId: 'fast' } }])

    send(agent, 'first turn')
    await agent.whenIdle()
    expect(adapter.requests.map(request => ({
      provider: request.provider, model: request.model, reasoningEffort: request.reasoningEffort,
    }))).toEqual([{ provider: 'alpha', model: 'first', reasoningEffort: HIGH }])
    expect(agent.model.current()).toEqual({ kind: 'fallback-chain', chainId: FAST })
    expect(ctx.sessionProjections.getProjections(agent.session).values.modelSelection).toEqual({
      lastUsed: { provider: 'alpha', model: 'first', reasoningEffort: HIGH },
      next: { kind: 'fallback-chain', chainId: FAST },
      activeEntry: null, latestSwitch: null,
    })

    // Re-selecting the active chain is a no-op.
    agent.model.select({ kind: 'fallback-chain', chainId: FAST })
    expect(agent.session.snapshotEvents().filter(event => event.type === 'model/chain-selection')).toHaveLength(1)

    // Editing the chain applies from the next turn, starting again at the first entry.
    await live.update({ fallbackChains: chainSpec([
      { provider: 'beta', model: 'edited-first' },
      { provider: 'alpha', model: 'fallback' },
    ]) })
    send(agent, 'second turn')
    await agent.whenIdle()
    expect(adapter.requests.at(-1)).toMatchObject({ provider: 'beta', model: 'edited-first' })
    expect(ctx.sessionProjections.getProjections(agent.session).values.modelSelection).toEqual({
      lastUsed: { provider: 'beta', model: 'edited-first' },
      next: { kind: 'fallback-chain', chainId: FAST },
      activeEntry: null, latestSwitch: null,
    })

    // Selecting an ordinary model ends the chain choice.
    agent.model.select({ provider: 'alpha', model: 'ordinary' })
    send(agent, 'third turn')
    await agent.whenIdle()
    expect(adapter.requests.at(-1)).toMatchObject({ provider: 'alpha', model: 'ordinary' })
    expect(agent.model.current()).toEqual({ provider: 'alpha', model: 'ordinary' })
    expect(ctx.sessionProjections.getProjections(agent.session).values.modelSelection).toEqual({
      lastUsed: { provider: 'alpha', model: 'ordinary' },
      next: { provider: 'alpha', model: 'ordinary' },
      activeEntry: null, latestSwitch: null,
    })
  })

  it('records an options-provided chain choice on first use and keeps it after reload', async () => {
    const adapter = new MockAdapter([textResponse('default chain')])
    const { ctx } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ]), adapter)
    const agent = await ctx.agents.create({
      sessionId: brandString<SessionId>('default-chain'),
      agentOptions: { fallbackChain: FAST },
    }).then(handle => handle.agent)
    expect(agent.model.current()).toEqual({ kind: 'fallback-chain', chainId: FAST })
    send(agent, 'run')
    await agent.whenIdle()
    expect(adapter.requests.at(-1)).toMatchObject({ provider: 'alpha', model: 'first' })
    expect(agent.session.snapshotEvents().filter(event => event.type === 'model/chain-selection'))
      .toMatchObject([{ data: { chainId: 'fast' } }])
    expect(ctx.sessionProjections.getProjections(agent.session).values.modelSelection).toEqual({
      lastUsed: { provider: 'alpha', model: 'first' },
      next: { kind: 'fallback-chain', chainId: FAST },
      activeEntry: null, latestSwitch: null,
    })
  })

  it('preserves a deleted chain choice, fails loudly before a model request, and does not substitute a model', async () => {
    const adapter = new MockAdapter([textResponse('before deletion')])
    const { ctx, live } = await boot(chainSpec([
      { provider: 'alpha', model: 'first' },
      { provider: 'beta', model: 'second' },
    ]), adapter)
    const agent = await ctx.agents.create({
      sessionId: brandString<SessionId>('deleted-chain'),
      agentOptions: { provider: 'alpha', model: 'initial' },
    }).then(handle => handle.agent)
    agent.model.select({ kind: 'fallback-chain', chainId: FAST })
    send(agent, 'run')
    await agent.whenIdle()
    expect(adapter.requests).toHaveLength(1)

    await live.update({ fallbackChains: [] })
    const errors: unknown[] = []
    ctx.on('agent/error', ({ error }) => { errors.push(error) })
    send(agent, 'after deletion')
    await agent.whenIdle()
    expect(adapter.requests).toHaveLength(1)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toBeInstanceOf(Error)
    expect((errors[0] as Error).message).toContain('fallback chain "fast" is not configured')
    expect(agent.model.current()).toEqual({ kind: 'fallback-chain', chainId: FAST })
    const events = agent.session.snapshotEvents()
    const end = events.at(-1)
    expect(end?.type).toBe('turn/end')
    if (end?.type !== 'turn/end' || end.data.reason.kind !== 'error') throw new Error('expected an errored turn end')
    expect(end.data.reason.error?.message).toContain('fallback chain "fast" is not configured')
    expect(ctx.sessionProjections.getProjections(agent.session).values.modelSelection).toEqual({
      lastUsed: { provider: 'alpha', model: 'first' },
      next: { kind: 'fallback-chain', chainId: FAST },
      activeEntry: null, latestSwitch: null,
    })
  })
})
