import { describe, expect, it, onTestFinished } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import { brandString } from '@deepseek-ai/dsh-brand'
import AgentRegistry, { type Agent } from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import AgentPresets from '@deepseek-ai/dsh-agent-preset-registry'
import CommandRuntime from '@deepseek-ai/dsh-commands'
import GoalService from '@deepseek-ai/dsh-goal'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import SessionStore from '@deepseek-ai/dsh-session-store'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import PlanModeController from '@deepseek-ai/dsh-plan-mode'
import PersistentModeController from '../src/index.ts'
import { boundary, TEST_CONFIG, TEST_SECTION } from './support.ts'

const PLAN_CONFIG = { section: TEST_SECTION }

/** The host plane shared by both pause tests. */
async function host(): Promise<Context> {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(SessionStore)
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolRegistry)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(AgentLoop, {})
  await ctx.plugin(CommandRuntime)
  await ctx.plugin(PersistentModeController, TEST_CONFIG)
  return ctx
}

/** Boot the loop with one preset that mounts its own plan-mode service, as the Web presets do. */
async function presetHost(): Promise<Context> {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  ctx.baseUrl = import.meta.url
  await ctx.plugin(Loader)
  ctx.loader.builtins.planMode = PlanModeController
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(SessionStore)
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolRegistry)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(AgentLoop, {})
  await ctx.plugin(CommandRuntime)
  await ctx.plugin(PersistentModeController, TEST_CONFIG)
  await ctx.plugin(AgentPresets, { default: 'first' })
  await ctx.plugin({ inject: ['agentPresets'], async* apply(owner: Context) {
    yield await owner.agentPresets.register({
      id: 'first',
      plugins: [{ id: 'plan-mode', name: 'cordis:planMode', isolate: { planMode: true }, config: PLAN_CONFIG }],
    })
  } })
  return ctx
}

describe('live pause owners', () => {
  it('pauses for an armed goal with remaining rounds and resumes when it stops owning them', async () => {
    const ctx = await host()
    await ctx.plugin(GoalService)
    const agent = await ctx.agents.create({
      sessionId: brandString<SessionId>('pause-goal'),
      agentOptions: { provider: 'mock', model: 'mock' },
    })
    ctx.persistentMode.set(agent.agent, true)
    await boundary(ctx, agent.agent, 'pre-step')
    expect(ctx.persistentMode.status(agent.agent).pause).toBeUndefined()

    const goal = ctx.goals.create(agent.agent, { objective: 'Ship the change' })
    expect(ctx.persistentMode.status(agent.agent).pause).toBe('goal')
    ctx.goals.pause(agent.agent, { id: goal.id, revision: goal.revision })
    expect(ctx.persistentMode.status(agent.agent).pause).toBeUndefined()
  })

  it('pauses for an active plan mode in a preset realm', async () => {
    const ctx = await presetHost()
    const created = await ctx.agents.create({
      sessionId: brandString<SessionId>('pause-plan'),
      agentOptions: { provider: 'mock', model: 'mock' },
      setup: async (agentCtx) => { await ctx.agentPresets.mount(agentCtx, 'first') },
    })
    const agent: Agent = created.agent
    const plan = ctx.agentPresets.serviceFor(agent, 'planMode')
    expect(plan).toBeDefined()
    ctx.persistentMode.set(agent, true)
    await boundary(ctx, agent, 'pre-step')
    expect(ctx.persistentMode.status(agent).pause).toBeUndefined()

    plan?.set(agent, true)
    expect(ctx.persistentMode.status(agent).pause).toBe('plan-mode')
    plan?.set(agent, false)
    expect(ctx.persistentMode.status(agent).pause).toBeUndefined()
  })
})
