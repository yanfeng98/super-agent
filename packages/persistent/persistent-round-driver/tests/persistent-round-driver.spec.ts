import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { Context, FiberState } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import GoalService from '@deepseek-ai/dsh-goal'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ContentBlock, GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import PersistentModeController, { type PersistentModeConfig } from '@deepseek-ai/dsh-persistent-mode'
import { PERSISTENT_DONE } from '@deepseek-ai/dsh-persistent-mode/src/names.ts'
import PlanModeController from '@deepseek-ai/dsh-plan-mode'
import { SessionLogOffset, SessionSeq, buildForkSeed } from '@deepseek-ai/dsh-session'
import type { SessionId, UserMessage } from '@deepseek-ai/dsh-session'
import type { SubagentRuntime } from '@deepseek-ai/dsh-subagent'
import { MockAdapter, maxTokensResponse, textResponse, toolCallResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'
import * as roundDriver from '../src/index.ts'

const MODE_CONFIG: PersistentModeConfig = {
  section: 'Test persistent-mode instructions.',
  budgetSeconds: 3_600,
  maxContinuations: 4,
  maxWaitSeconds: 30,
}

const DRIVER_CONFIG = { recheckDelayMs: 5 }

type ScriptEntry = StreamChunk[] | ((options: GenerateOptions) => StreamChunk[]) | 'hang'

interface Harness {
  readonly ctx: Context
  readonly adapter: MockAdapter
  readonly agent: Agent
  readonly driver: Awaited<ReturnType<Context['plugin']>>
}

interface HarnessOptions {
  readonly mode?: PersistentModeConfig
  readonly driver?: { recheckDelayMs: number }
  readonly goals?: boolean
  readonly plan?: boolean
}

let sessions = 0

/**
 * Full-loop integration: a scripted model, the real AgentLoop, real Session
 * log, the real persistent-mode service and this driver. The mode service owns
 * the run; only the model and optional neighbouring services are stubbed.
 */
async function harness(script: ScriptEntry[], options: HarnessOptions = {}): Promise<Harness> {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await mountAgentLoopTestDependencies(ctx)
  if (options.goals === true) await ctx.plugin(GoalService)
  if (options.plan === true) {
    await ctx.plugin(PlanModeController, { section: 'Test plan mode instructions.' })
    // The preset registry is the live plan-mode read for the mode service. A
    // bridge keeps the real plan service without composing a whole preset.
    ctx.provide('agentPresets', {
      serviceFor: (_agent: Agent, service: string) => service === 'planMode' ? ctx.planMode : undefined,
    } as never)
  }
  await ctx.plugin(PersistentModeController, options.mode ?? MODE_CONFIG)
  const driver = await ctx.plugin(roundDriver, options.driver ?? DRIVER_CONFIG)
  await ctx.plugin(AgentLoop, {})
  const adapter = new MockAdapter(script)
  ctx.llm.registerAdapter(['mock'], adapter)
  const agent = (await ctx.agents.create({
    sessionId: brandString<SessionId>(`persistent-driver-${String(sessions += 1)}`),
    agentOptions: { provider: 'mock', model: 'mock' },
  })).agent
  return { ctx, adapter, agent, driver }
}

/** One ordinary human prompt on the live agent. */
function send(agent: Agent, text: string): void {
  agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
}

/** Text of one request or message. */
function textOf(message: { readonly content: readonly ContentBlock[] }): string {
  return message.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('')
}

/** Text of every message one model request received. */
function requestText(request: GenerateOptions | undefined): string {
  return request?.messages.map(textOf).join('\n') ?? ''
}

/** Admitted automatic continuations, in log order. */
function persistentMessages(agent: Agent): { round: number; text: string }[] {
  const found: { round: number; text: string }[] = []
  for (const event of agent.session.snapshotEvents()) {
    if (event.type !== 'user/message' || event.data.source.kind !== 'persistent') continue
    found.push({ round: event.data.source.round, text: textOf(event.data) })
  }
  return found
}

/** Await a specific number of dispatched model requests. */
async function waitForRequests(adapter: MockAdapter, count: number): Promise<void> {
  await vi.waitFor(() => { expect(adapter.requests).toHaveLength(count) }, { timeout: 5_000, interval: 10 })
}

/** Observe messages inserted into one Agent's live next-turn list. */
function onInserted(ctx: Context, agent: Agent, listener: (message: UserMessage) => void): void {
  ctx.on('agent/inbox/inserted', ({ agent: subject, message }) => {
    if (subject === agent && agent.inbox.nextTurn.some(candidate => candidate.id === message.id)) listener(message)
  })
}

/** Observe one claimed message. */
function onClaimed(ctx: Context, agent: Agent, listener: (message: UserMessage) => void): void {
  ctx.on('agent/inbox/claimed', ({ agent: subject, message }) => {
    if (subject === agent) listener(message)
  })
}

/** Let coalesced microtasks and a short timer window settle. */
async function settle(ms = 60): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, ms))
}

describe('automatic persistent continuation', () => {
  it('submits exactly one attributed continuation carrying the instruction, policy and budget', async () => {
    const test = await harness([textResponse('First answer.'), 'hang'])
    test.ctx.persistentMode.set(test.agent, true)
    send(test.agent, 'check the deployment')
    await waitForRequests(test.adapter, 2)

    const admitted = persistentMessages(test.agent)
    expect(admitted).toHaveLength(1)
    expect(admitted[0]?.round).toBe(1)
    expect(admitted[0]?.text).toContain('<persistent_round>')

    const continuation = requestText(test.adapter.requests[1])
    expect(continuation).toContain('<persistent_round>')
    expect(continuation).toContain('Continuation: 1/4')
    expect(continuation).toContain('Test persistent-mode instructions.')
    expect(continuation).toContain('Persistent run budget')
    expect(continuation).toMatch(/Time left before the run deadline: 60 minutes/)

    // One continuation per ended turn, not a burst.
    await settle()
    expect(test.adapter.requests).toHaveLength(2)
    expect(persistentMessages(test.agent)).toHaveLength(1)
    expect(test.ctx.persistentMode.get(test.agent)).toEqual({ active: true })

    test.agent.cancel({ kind: 'user' })
    await test.agent.whenIdle()
  })

  it('waits the configured delay before submitting the continuation', async () => {
    const test = await harness([textResponse('First answer.'), 'hang'], { driver: { recheckDelayMs: 400 } })
    test.ctx.persistentMode.set(test.agent, true)
    send(test.agent, 'answer me')
    await waitForRequests(test.adapter, 1)
    await test.agent.whenIdle()

    expect(persistentMessages(test.agent)).toHaveLength(0)
    await waitForRequests(test.adapter, 2)
    expect(persistentMessages(test.agent)).toHaveLength(1)
  })

  it('lets a human prompt that joins the batch supersede the queued continuation', async () => {
    const test = await harness([
      textResponse('human answer'),
      textResponse('continuation answer'),
      'hang',
    ])
    let joined = false
    onInserted(test.ctx, test.agent, (message) => {
      if (message.source.kind !== 'persistent' || joined) return
      joined = true
      send(test.agent, 'human joined the pending batch')
    })

    test.ctx.persistentMode.set(test.agent, true)
    send(test.agent, 'start the work')
    await waitForRequests(test.adapter, 3)

    // The person's prompt is admitted before automatic work, and the
    // continuation resumes afterwards as a fresh run's first round.
    expect(requestText(test.adapter.requests[0])).not.toContain('<persistent_round>')
    expect(requestText(test.adapter.requests[1])).toContain('human joined the pending batch')
    expect(requestText(test.adapter.requests[1])).not.toContain('<persistent_round>')
    expect(requestText(test.adapter.requests[2])).toContain('<persistent_round>')
    expect(persistentMessages(test.agent)).toHaveLength(1)
    expect(persistentMessages(test.agent)[0]?.round).toBe(1)
  })

  it('rejects a claimed continuation made stale and restores its displaced step context', async () => {
    const test = await harness([textResponse('human answer'), textResponse('later human answer')])
    const displaced = createUserMessage({
      content: [{ type: 'text', text: 'claimed context to restore' }],
      source: { kind: 'user' },
    })
    let staged = false
    onInserted(test.ctx, test.agent, (message) => {
      if (message.source.kind !== 'persistent' || staged) return
      staged = true
      test.agent.inbox.prepend('next-step', displaced)
    })
    let stopped = false
    onClaimed(test.ctx, test.agent, (message) => {
      if (message.source.kind !== 'persistent' || stopped) return
      stopped = true
      // Turning the mode off while its prompt is claimed invalidates the
      // reservation before admission.
      test.ctx.persistentMode.set(test.agent, false)
    })

    test.ctx.persistentMode.set(test.agent, true)
    send(test.agent, 'start the work')
    await vi.waitFor(() => { expect(stopped).toBe(true) }, { timeout: 5_000, interval: 10 })
    await test.agent.whenIdle()

    expect(persistentMessages(test.agent)).toHaveLength(0)
    expect(test.agent.inbox.nextStep.map(message => message.id)).toContain(displaced.id)
    // A withdrawn or rejected attempt never consumes the continuation count.
    expect(test.ctx.persistentMode.runOf(test.agent)?.continuations).toBe(0)

    // The restored context joins the next human step instead of being stranded.
    send(test.agent, 'human after the stale continuation')
    await waitForRequests(test.adapter, 2)
    expect(requestText(test.adapter.requests[1])).toContain('claimed context to restore')
    expect(requestText(test.adapter.requests[1])).not.toContain('<persistent_round>')
  })

  it('pauses for pending and active plan mode, and resumes when plan mode clears', async () => {
    const holder: { ctx?: Context; agent?: Agent } = {}
    const test = await harness([
      () => {
        if (holder.ctx !== undefined && holder.agent !== undefined) holder.ctx.planMode.set(holder.agent, true)
        return textResponse('answer while plan mode is pending')
      },
      textResponse('answer after plan mode commits'),
      'hang',
    ], { plan: true })
    holder.ctx = test.ctx
    holder.agent = test.agent

    test.ctx.persistentMode.set(test.agent, true)
    send(test.agent, 'first request')
    await waitForRequests(test.adapter, 1)
    await test.agent.whenIdle()
    await settle()
    // The selection is pending: no accepted step exists to commit it, and the
    // driver must not continue while it is selected.
    expect(test.adapter.requests).toHaveLength(1)
    expect(test.ctx.planMode.get(test.agent)).toEqual({ active: false, pending: true })

    send(test.agent, 'second request')
    await waitForRequests(test.adapter, 2)
    await test.agent.whenIdle()
    await settle()
    expect(test.ctx.planMode.get(test.agent)).toEqual({ active: true })
    expect(test.adapter.requests).toHaveLength(2)

    test.ctx.planMode.set(test.agent, false)
    await waitForRequests(test.adapter, 3)
    expect(requestText(test.adapter.requests[2])).toContain('<persistent_round>')
    expect(persistentMessages(test.agent)).toHaveLength(1)
  })

  it('yields to an armed goal with remaining rounds and resumes after it clears', async () => {
    const test = await harness([textResponse('human answer'), 'hang'], { goals: true })
    test.ctx.persistentMode.set(test.agent, true)
    const goal = test.ctx.goals.create(test.agent, { objective: 'finish the goal first', maxGoalRounds: 4 })
    send(test.agent, 'start the work')
    await waitForRequests(test.adapter, 1)
    await test.agent.whenIdle()
    await settle()
    expect(test.adapter.requests).toHaveLength(1)
    expect(test.ctx.persistentMode.status(test.agent).pause).toBe('goal')

    test.ctx.goals.clear(test.agent, { id: goal.id, revision: goal.revision })
    await waitForRequests(test.adapter, 2)
    expect(requestText(test.adapter.requests[1])).toContain('<persistent_round>')
  })

  it('stops at the continuation cap and leaves the mode on', async () => {
    const test = await harness(
      [textResponse('human answer'), textResponse('continuation one'), textResponse('continuation two'), textResponse('must not run')],
      { mode: { ...MODE_CONFIG, maxContinuations: 2 } },
    )
    test.ctx.persistentMode.set(test.agent, true)
    send(test.agent, 'start the work')
    await waitForRequests(test.adapter, 3)
    await settle(150)

    expect(test.adapter.requests).toHaveLength(3)
    expect(persistentMessages(test.agent).map(message => message.round)).toEqual([1, 2])
    expect(test.ctx.persistentMode.runOf(test.agent)?.ended?.reason).toBe('continuation-limit')
    expect(test.ctx.persistentMode.get(test.agent)).toEqual({ active: true })
  })

  it('stops after persistent_done and a later human request starts a fresh run', async () => {
    const test = await harness([
      toolCallResponse('call-done', PERSISTENT_DONE, {}, 'Nothing authorized remains.'),
      textResponse('Done.'),
      textResponse('human again'),
      textResponse('fresh continuation'),
      'hang',
    ])
    test.ctx.persistentMode.set(test.agent, true)
    send(test.agent, 'start the work')
    await waitForRequests(test.adapter, 2)
    await test.agent.whenIdle()
    await settle()
    expect(test.adapter.requests).toHaveLength(2)
    expect(persistentMessages(test.agent)).toHaveLength(0)
    expect(test.ctx.persistentMode.runOf(test.agent)?.ended?.reason).toBe('done')
    expect(test.ctx.persistentMode.get(test.agent)).toEqual({ active: true })

    send(test.agent, 'a new request')
    await waitForRequests(test.adapter, 4)
    expect(persistentMessages(test.agent).map(message => message.round)).toEqual([1])
    expect(test.ctx.persistentMode.runOf(test.agent)?.continuations).toBe(1)
  })

  it('stops after /persistent off withdraws the pending continuation', async () => {
    const test = await harness([textResponse('human answer'), 'hang'], { driver: { recheckDelayMs: 500 } })
    test.ctx.persistentMode.set(test.agent, true)
    send(test.agent, 'start the work')
    await waitForRequests(test.adapter, 1)
    await test.agent.whenIdle()

    expect(test.ctx.persistentMode.set(test.agent, false)).toBe('committed')
    await settle(600)
    expect(test.adapter.requests).toHaveLength(1)
    expect(persistentMessages(test.agent)).toHaveLength(0)
    expect(test.ctx.persistentMode.get(test.agent)).toEqual({ active: false })
    expect(test.ctx.persistentMode.runOf(test.agent)?.ended?.reason).toBe('mode-off')
  })

  it('stops at the run deadline', async () => {
    const test = await harness([textResponse('human answer'), 'hang'], {
      mode: { ...MODE_CONFIG, budgetSeconds: 1 },
      driver: { recheckDelayMs: 1_400 },
    })
    test.ctx.persistentMode.set(test.agent, true)
    send(test.agent, 'start the work')
    await waitForRequests(test.adapter, 1)
    await test.agent.whenIdle()

    await vi.waitFor(() => {
      expect(test.ctx.persistentMode.runOf(test.agent)?.ended?.reason).toBe('deadline')
    }, { timeout: 4_000, interval: 20 })
    expect(test.adapter.requests).toHaveLength(1)
    expect(persistentMessages(test.agent)).toHaveLength(0)
    expect(test.ctx.persistentMode.get(test.agent)).toEqual({ active: true })
  })

  it('stops after a cancelled turn', async () => {
    const test = await harness(['hang'])
    test.ctx.persistentMode.set(test.agent, true)
    send(test.agent, 'start the work')
    await waitForRequests(test.adapter, 1)

    test.agent.cancel({ kind: 'user' })
    await test.agent.whenIdle()
    await settle()
    expect(test.adapter.requests).toHaveLength(1)
    expect(persistentMessages(test.agent)).toHaveLength(0)
    expect(test.ctx.persistentMode.runOf(test.agent)?.ended?.reason).toBe('turn-cancelled')
  })

  it('stops after a max-token turn', async () => {
    const test = await harness([maxTokensResponse('unfinished')])
    test.ctx.persistentMode.set(test.agent, true)
    send(test.agent, 'start the work')
    await waitForRequests(test.adapter, 1)
    await test.agent.whenIdle()
    await settle()
    expect(test.adapter.requests).toHaveLength(1)
    expect(test.ctx.persistentMode.runOf(test.agent)?.ended?.reason).toBe('max-tokens')
    expect(test.ctx.persistentMode.get(test.agent)).toEqual({ active: true })
  })

  it('stops after an agent error and keeps the host usable', async () => {
    const test = await harness([
      () => { throw new Error('provider broke') },
      textResponse('recovered human answer'),
      'hang',
    ])
    test.ctx.persistentMode.set(test.agent, true)
    send(test.agent, 'start the work')
    await waitForRequests(test.adapter, 1)
    await test.agent.whenIdle()
    await settle()
    expect(test.adapter.requests).toHaveLength(1)
    expect(test.ctx.persistentMode.runOf(test.agent)?.ended?.reason).toBe('agent-error')
    expect(test.ctx.persistentMode.get(test.agent)).toEqual({ active: true })

    // The host keeps running; a new human request starts a fresh run.
    send(test.agent, 'try again')
    await waitForRequests(test.adapter, 3)
    expect(persistentMessages(test.agent)).toHaveLength(1)
  })

  it('stops scheduling when the agent is disposed', async () => {
    const test = await harness([textResponse('human answer'), 'hang'], { driver: { recheckDelayMs: 400 } })
    const handle = await test.ctx.agents.create({
      sessionId: brandString<SessionId>('persistent-driver-disposed'),
      agentOptions: { provider: 'mock', model: 'mock' },
    })
    test.ctx.persistentMode.set(handle.agent, true)
    send(handle.agent, 'start the work')
    await waitForRequests(test.adapter, 1)
    await handle.agent.whenIdle()

    await handle.dispose()
    await settle(500)
    expect(test.adapter.requests).toHaveLength(1)
    expect(persistentMessages(handle.agent)).toHaveLength(0)
    expect(test.ctx.persistentMode.get(handle.agent)).toEqual({ active: true })
  })

  it('stops scheduling when the plugin unloads and leaves the mode intact', async () => {
    const test = await harness([textResponse('human answer'), 'hang'], { driver: { recheckDelayMs: 500 } })
    test.ctx.persistentMode.set(test.agent, true)
    send(test.agent, 'start the work')
    await waitForRequests(test.adapter, 1)
    await test.agent.whenIdle()

    await test.driver.dispose()
    await settle(600)
    expect(test.adapter.requests).toHaveLength(1)
    expect(persistentMessages(test.agent)).toHaveLength(0)
    expect(test.ctx.persistentMode.get(test.agent)).toEqual({ active: true })
    // The Host keeps running after the driver unloads.
    expect(test.ctx.fiber.state).toBe(FiberState.ACTIVE)
  })
})

describe('persistent continuation precedence with delegated work', () => {
  /** Provide a subagent service whose descendants settle only when the test says so. */
  function provideDescendants(ctx: Context): { settle(): void; waitForTreeWork: ReturnType<typeof vi.fn> } {
    let settleDescendants!: () => void
    const settled = new Promise<boolean>((resolve) => { settleDescendants = () => { resolve(true) } })
    const waitForTreeWork = vi.fn((_parent: Agent): Promise<boolean> => settled)
    ctx.provide('subagents', { waitForTreeWork } as Pick<SubagentRuntime, 'waitForTreeWork'> as SubagentRuntime)
    return { settle: settleDescendants, waitForTreeWork }
  }

  it('waits for the subagent tree to settle before submitting', async () => {
    const test = await harness([textResponse('human answer'), 'hang'])
    const descendants = provideDescendants(test.ctx)
    test.ctx.persistentMode.set(test.agent, true)
    send(test.agent, 'start the work')
    await waitForRequests(test.adapter, 1)
    await test.agent.whenIdle()

    await vi.waitFor(() => { expect(descendants.waitForTreeWork).toHaveBeenCalledWith(test.agent) })
    expect(test.adapter.requests).toHaveLength(1)
    descendants.settle()
    await waitForRequests(test.adapter, 2)
    expect(persistentMessages(test.agent)).toHaveLength(1)
  })

  it('lets human work arriving while descendants progress run first', async () => {
    const test = await harness([textResponse('human answer'), textResponse('human during the wait'), 'hang'])
    const descendants = provideDescendants(test.ctx)
    test.ctx.persistentMode.set(test.agent, true)
    send(test.agent, 'start the work')
    await waitForRequests(test.adapter, 1)
    await test.agent.whenIdle()
    await vi.waitFor(() => { expect(descendants.waitForTreeWork).toHaveBeenCalled() })

    send(test.agent, 'human during the wait')
    await waitForRequests(test.adapter, 2)
    descendants.settle()
    await waitForRequests(test.adapter, 3)

    expect(requestText(test.adapter.requests[1])).toContain('human during the wait')
    expect(requestText(test.adapter.requests[1])).not.toContain('<persistent_round>')
    expect(requestText(test.adapter.requests[2])).toContain('<persistent_round>')
  })

  it('supersedes the delay race with human input', async () => {
    const test = await harness([textResponse('first human answer'), textResponse('second human answer'), 'hang'], {
      driver: { recheckDelayMs: 300 },
    })
    test.ctx.persistentMode.set(test.agent, true)
    send(test.agent, 'first request')
    await waitForRequests(test.adapter, 1)
    await test.agent.whenIdle()

    send(test.agent, 'second request during the delay')
    await waitForRequests(test.adapter, 3)
    expect(requestText(test.adapter.requests[1])).toContain('second request during the delay')
    expect(requestText(test.adapter.requests[1])).not.toContain('<persistent_round>')
    expect(requestText(test.adapter.requests[2])).toContain('<persistent_round>')
    expect(persistentMessages(test.agent)).toHaveLength(1)
  })
})

describe('persistent continuation across restored sessions', () => {
  it('restores the mode from a replayed log without starting work', async () => {
    const test = await harness([textResponse('resumed human answer'), 'hang'])
    test.ctx.persistentMode.set(test.agent, true)
    const sourceEvents = [...test.agent.session.snapshotEvents()]

    const resumed = await test.ctx.agents.createFromData(
      await test.ctx.sessionData.create(
        brandString<SessionId>('persistent-driver-resumed'),
        undefined,
        { seed: sourceEvents },
      ),
      { agentOptions: { provider: 'mock', model: 'mock' } },
    )
    expect(test.ctx.persistentMode.get(resumed.agent)).toEqual({ active: true })
    expect(test.ctx.persistentMode.runOf(resumed.agent)).toBeUndefined()
    await settle(150)
    expect(test.adapter.requests).toHaveLength(0)

    send(resumed.agent, 'resume the work')
    await waitForRequests(test.adapter, 2)
    expect(persistentMessages(resumed.agent).map(message => message.round)).toEqual([1])
    expect(test.ctx.persistentMode.runOf(resumed.agent)?.continuations).toBe(1)
  })

  it('keeps the mode in a forked log and waits for its own human request', async () => {
    const test = await harness([textResponse('forked human answer'), 'hang'])
    test.ctx.persistentMode.set(test.agent, true)
    const sourceEvents = test.agent.session.snapshotEvents()
    const boundary = SessionSeq(sourceEvents.length - 1)
    const seed = buildForkSeed(sourceEvents, boundary)

    const forked = await test.ctx.agents.createFromData(
      await test.ctx.sessionData.create(
        brandString<SessionId>('persistent-driver-fork'),
        { isSeeded: true },
        {
          seed,
          inheritedEventCount: SessionLogOffset(sourceEvents.length),
          parentSource: { sessionId: test.agent.id, endSeq: SessionLogOffset(sourceEvents.length) },
        },
      ),
      { agentOptions: { provider: 'mock', model: 'mock' } },
    )
    expect(test.ctx.persistentMode.get(forked.agent)).toEqual({ active: true })
    await settle(150)
    expect(test.adapter.requests).toHaveLength(0)

    send(forked.agent, 'continue in the fork')
    await waitForRequests(test.adapter, 2)
    expect(persistentMessages(forked.agent).map(message => message.round)).toEqual([1])
  })
})

describe('persistent continuation failure containment', () => {
  it('contains a queue failure, stops scheduling, and recovers on the next human request', async () => {
    const test = await harness([textResponse('first human answer'), textResponse('recovered human answer'), 'hang'])
    const realFollowup = test.agent.followup.bind(test.agent)
    const followupSpy = vi.spyOn(test.agent, 'followup').mockImplementation((message) => {
      if (message.source.kind === 'persistent') throw new Error('queue rejected')
      realFollowup(message)
    })

    test.ctx.persistentMode.set(test.agent, true)
    send(test.agent, 'first request')
    await waitForRequests(test.adapter, 1)
    await test.agent.whenIdle()
    await settle()
    expect(test.adapter.requests).toHaveLength(1)
    expect(persistentMessages(test.agent)).toHaveLength(0)
    expect(test.ctx.persistentMode.get(test.agent)).toEqual({ active: true })

    followupSpy.mockImplementation((message) => { realFollowup(message) })
    send(test.agent, 'second request')
    await waitForRequests(test.adapter, 3)
    expect(persistentMessages(test.agent)).toHaveLength(1)
  })
})
