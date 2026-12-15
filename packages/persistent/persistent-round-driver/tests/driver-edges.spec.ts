import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { Agent, AgentCancelCause, AgentStatus, Inbox, InboxTarget } from '@deepseek-ai/dsh-agent'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { MessageSource, UserMessage } from '@deepseek-ai/dsh-llm'
import type { PersistentPauseReason, PersistentRunView } from '@deepseek-ai/dsh-persistent-mode'
import type { SessionId } from '@deepseek-ai/dsh-session'
import * as roundDriver from '../src/index.ts'

/** One in-memory inbox with the public two-list pending view. */
function fakeInbox(): Inbox & { nextTurn: UserMessage[]; nextStep: UserMessage[] } {
  const nextTurn: UserMessage[] = []
  const nextStep: UserMessage[] = []
  const listOf = (target: InboxTarget): UserMessage[] => target === 'next-turn' ? nextTurn : nextStep
  return {
    nextTurn,
    nextStep,
    clear() {
      nextTurn.length = 0
      nextStep.length = 0
    },
    append(target, message) { listOf(target).push(message) },
    prepend(target, message) { listOf(target).unshift(message) },
    replace(messageId, message) {
      for (const list of [nextTurn, nextStep]) {
        const index = list.findIndex(candidate => candidate.id === messageId)
        if (index < 0) continue
        list[index] = message
        return true
      }
      return false
    },
    remove(messageId) {
      for (const list of [nextTurn, nextStep]) {
        const index = list.findIndex(candidate => candidate.id === messageId)
        if (index < 0) continue
        list.splice(index, 1)
        return true
      }
      return false
    },
    splice(target, start, deleteCount, inserted) {
      return listOf(target).splice(start, deleteCount, ...inserted)
    },
  }
}

function runView(overrides: Partial<PersistentRunView> = {}): PersistentRunView {
  const startedAt = Date.now()
  return {
    startedAt,
    deadline: startedAt + 3_600_000,
    budgetSeconds: 3_600,
    refreshIntervalSeconds: 0,
    continuations: 0,
    maxContinuations: 4,
    armed: true,
    ...overrides,
  }
}

interface EdgeHarness {
  readonly ctx: Context
  readonly plugin: Awaited<ReturnType<Context['plugin']>>
  readonly session: object
  readonly agent: {
    id: SessionId
    session: object
    options: object
    status: AgentStatus
    inbox: Inbox & { nextTurn: UserMessage[]; nextStep: UserMessage[] }
    followup(message: UserMessage): void
    cancel(cause: AgentCancelCause): void
    whenIdle(): Promise<void>
  }
  readonly followups: UserMessage[]
  readonly cancellations: AgentCancelCause[]
  readonly mode: {
    active: boolean
    pending?: boolean
    pause?: PersistentPauseReason
    run?: PersistentRunView
  }
  readonly agentsService: {
    get(id: SessionId): Agent | undefined
    list(): Agent[]
    withoutInitiator(task: () => Promise<void>): Promise<void>
  }
  readonly modeService: {
    get(): unknown
    status(): unknown
  }
  readonly warn: ReturnType<typeof vi.fn>
}

/**
 * Event-plane harness: a fake Agent over a fake Session with real driver
 * listeners and a controllable mode view. It reaches scheduling edges a real
 * loop cannot hold still, while the composed-loop suite owns observable
 * behavior.
 */
async function edgeHarness(options: {
  recheckDelayMs?: number
  subagents?: { waitForTreeWork(agent: Agent): Promise<boolean> }
} = {}): Promise<EdgeHarness> {
  const ctx = new Context()
  const sessionId = brandString<SessionId>('persistent-driver-edge')
  const session = { id: sessionId }
  const inbox = fakeInbox()
  const followups: UserMessage[] = []
  const cancellations: AgentCancelCause[] = []

  const agent: EdgeHarness['agent'] = {
    id: sessionId,
    session,
    options: {},
    status: 'idle',
    inbox,
    followup(message) {
      followups.push(message)
      inbox.append('next-turn', message)
      ctx.emit('agent/inbox/inserted', { agent: agent as never, message })
    },
    cancel(cause) {
      cancellations.push(cause)
      agent.status = 'idle'
      ctx.emit('agent/status', { agent: agent as never, status: 'idle' })
      ctx.emit('persistent/state-changed', { agent: agent as never, active: true, run: mode.run })
    },
    whenIdle: () => Promise.resolve(),
  }

  const mode: EdgeHarness['mode'] = { active: true, run: runView() }
  const agentsService: EdgeHarness['agentsService'] = {
    get: id => id === sessionId ? agent as never : undefined,
    list: () => [agent as never],
    withoutInitiator: task => task(),
  }
  const modeService: EdgeHarness['modeService'] = {
    get: () => mode.pending === undefined ? { active: mode.active } : { active: mode.active, pending: mode.pending },
    status: () => ({
      active: mode.active,
      pending: mode.pending !== undefined && mode.pending !== mode.active,
      ...(mode.pause === undefined ? {} : { pause: mode.pause }),
      ...(mode.run === undefined ? {} : { run: mode.run }),
      maxContinuations: 4,
    }),
  }

  ctx.provide('agents', agentsService as never)
  ctx.provide('persistentMode', modeService as never)
  if (options.subagents !== undefined) ctx.provide('subagents', options.subagents as never)
  const warn = vi.fn()
  vi.spyOn(ctx.logger, 'warn').mockImplementation(warn)
  const plugin = await ctx.plugin(roundDriver, { recheckDelayMs: options.recheckDelayMs ?? 1 })
  return { ctx, plugin, session, agent, followups, cancellations, mode, agentsService, modeService, warn }
}

/** Wake the driver with an idle status and wait for one reserved continuation. */
async function driveOnce(harness: EdgeHarness): Promise<UserMessage> {
  harness.ctx.emit('agent/status', { agent: harness.agent as never, status: 'idle' })
  await vi.waitFor(() => { expect(harness.followups).toHaveLength(1) }, { timeout: 2_000, interval: 5 })
  return harness.followups[0] as UserMessage
}

/** Claim one reserved continuation in the fence without an agent loop. */
function claim(harness: EdgeHarness, message: UserMessage): void {
  harness.ctx.emit('agent/inbox/claimed', { agent: harness.agent as never, message, turn: 1 })
}

/** A claimed context message the pre-step displaced. */
function contextMessage(text: string, source: MessageSource = { kind: 'user' }): UserMessage {
  return createUserMessage({ content: [{ type: 'text', text }], source })
}

describe('driver scheduling edges', () => {
  it('withdraws a queued continuation when the mode is no longer authorized', async () => {
    const harness = await edgeHarness()
    const message = await driveOnce(harness)
    expect(harness.agent.inbox.nextTurn.map(candidate => candidate.id)).toEqual([message.id])

    harness.mode.active = false
    harness.ctx.emit('persistent/state-changed', {
      agent: harness.agent as never,
      active: false,
      run: harness.mode.run,
    })
    expect(harness.agent.inbox.nextTurn).toEqual([])
  })

  it('logs and continues when withdrawing from a closed inbox fails', async () => {
    const harness = await edgeHarness()
    const message = await driveOnce(harness)
    expect(message.source.kind).toBe('persistent')
    vi.spyOn(harness.agent.inbox, 'remove').mockImplementationOnce(() => { throw new Error('inbox closed') })

    harness.mode.active = false
    harness.ctx.emit('persistent/state-changed', {
      agent: harness.agent as never,
      active: false,
      run: harness.mode.run,
    })
    expect(harness.warn).toHaveBeenCalledWith(expect.stringContaining('could not withdraw continuation'))
    expect(harness.agent.inbox.nextTurn).toHaveLength(1)
  })

  it('drops a queued reservation that reaches idle instead of leaving it ahead of people', async () => {
    const harness = await edgeHarness()
    await driveOnce(harness)
    harness.mode.active = false
    harness.ctx.emit('agent/status', { agent: harness.agent as never, status: 'idle' })
    expect(harness.agent.inbox.nextTurn).toEqual([])
    expect(harness.followups).toHaveLength(1)
  })

  it('does not reserve a second continuation while its first reservation is live', async () => {
    const harness = await edgeHarness()
    await driveOnce(harness)
    harness.ctx.emit('persistent/state-changed', {
      agent: harness.agent as never,
      active: true,
      run: harness.mode.run,
    })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(harness.followups).toHaveLength(1)
  })

  it('contains a synchronous scheduler start failure and an asynchronous task rejection', async () => {
    const harness = await edgeHarness()
    const spy = vi.spyOn(harness.agentsService, 'withoutInitiator')
    spy.mockImplementationOnce(() => { throw new Error('scheduler closed') })
    harness.ctx.emit('agent/status', { agent: harness.agent as never, status: 'idle' })
    await vi.waitFor(() => { expect(harness.warn).toHaveBeenCalledWith(expect.stringContaining('could not start driver')) })

    // oxlint-disable-next-line typescript/prefer-promise-reject-errors -- the driver must contain a non-Error scheduler failure
    spy.mockImplementationOnce(() => Promise.reject('task exploded'))
    harness.ctx.emit('persistent/state-changed', {
      agent: harness.agent as never,
      active: true,
      run: harness.mode.run,
    })
    await vi.waitFor(() => { expect(harness.warn).toHaveBeenCalledWith(expect.stringContaining('driver task rejected')) })
    expect(harness.followups).toEqual([])
  })

  it('contains a throwing mode read inside a scheduling pass', async () => {
    const harness = await edgeHarness()
    vi.spyOn(harness.modeService, 'status').mockImplementationOnce(() => { throw new Error('projection unavailable') })
    harness.ctx.emit('agent/status', { agent: harness.agent as never, status: 'idle' })
    await vi.waitFor(() => { expect(harness.warn).toHaveBeenCalledWith(expect.stringContaining('driver failed')) })
    expect(harness.followups).toEqual([])
  })

  it('ignores session events of sessions it does not own', async () => {
    const harness = await edgeHarness()
    const event = { type: 'persistent/mode', seq: 0, time: 0, data: { active: true } }
    harness.ctx.emit('session/event', { id: brandString<SessionId>('another-session') } as never, event as never)
    harness.ctx.emit('session/event', { id: harness.agent.id } as never, event as never)
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(harness.followups).toEqual([])
  })

  it('resets a driver failure on the next human request', async () => {
    const harness = await edgeHarness()
    vi.spyOn(harness.modeService, 'status').mockImplementationOnce(() => { throw new Error('projection unavailable') })
    harness.ctx.emit('agent/status', { agent: harness.agent as never, status: 'idle' })
    await vi.waitFor(() => { expect(harness.warn).toHaveBeenCalledWith(expect.stringContaining('driver failed')) })
    expect(harness.followups).toEqual([])

    const human = contextMessage('a new human request')
    harness.ctx.emit('session/event', harness.session as never, {
      type: 'user/message', seq: 1, time: 1, data: human,
    } as never)
    harness.ctx.emit('agent/status', { agent: harness.agent as never, status: 'idle' })
    await vi.waitFor(() => { expect(harness.followups).toHaveLength(1) }, { timeout: 2_000, interval: 5 })
  })
})

describe('driver delay and descendant edges', () => {
  it('re-checks readiness after the delay', async () => {
    const harness = await edgeHarness({ recheckDelayMs: 60 })
    harness.ctx.emit('agent/status', { agent: harness.agent as never, status: 'idle' })
    harness.agent.status = 'running'
    await new Promise(resolve => setTimeout(resolve, 120))
    expect(harness.followups).toEqual([])
  })

  it('stops when unload ends the descendant wait', async () => {
    const harness = await edgeHarness({
      subagents: { waitForTreeWork: () => new Promise<boolean>(() => {}) },
    })
    harness.ctx.emit('agent/status', { agent: harness.agent as never, status: 'idle' })
    await new Promise(resolve => setTimeout(resolve, 20))
    await harness.plugin.dispose()
    expect(harness.followups).toEqual([])
  })

  it('re-checks readiness after descendants settle', async () => {
    const harness = await edgeHarness({
      subagents: {
        waitForTreeWork: async () => {
          harness.agent.status = 'running'
          return true
        },
      },
    })
    harness.ctx.emit('agent/status', { agent: harness.agent as never, status: 'idle' })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(harness.followups).toEqual([])
  })

  it('re-checks authority after descendants settle', async () => {
    const harness = await edgeHarness({
      subagents: {
        waitForTreeWork: async () => {
          harness.mode.active = false
          return true
        },
      },
    })
    harness.ctx.emit('agent/status', { agent: harness.agent as never, status: 'idle' })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(harness.followups).toEqual([])
  })
})

describe('driver admission edges', () => {
  it('rejects a claimed reservation when the mode read fails', async () => {
    const harness = await edgeHarness()
    const message = await driveOnce(harness)
    claim(harness, message)
    vi.spyOn(harness.modeService, 'status').mockImplementationOnce(() => { throw new Error('projection unavailable') })

    const decision = await harness.ctx.waterfall('agent/pre-step', {
      agent: harness.agent as never,
      messages: [message],
      turn: 1,
      step: 1,
      signal: new AbortController().signal,
      modelSelection: { provider: 'mock', model: 'mock' },
    }, () => Promise.resolve({ kind: 'enter' as const, messages: [message] }))
    expect(decision).toEqual({ kind: 'reject' })
    expect(harness.warn).toHaveBeenCalledWith(expect.stringContaining('pre-step check failed'))
  })

  it('propagates a throwing downstream pre-step hook and clears the reservation', async () => {
    const harness = await edgeHarness()
    const message = await driveOnce(harness)
    claim(harness, message)
    harness.ctx.on('agent/pre-step', async () => { throw new Error('downstream hook exploded') })

    await expect(harness.ctx.waterfall('agent/pre-step', {
      agent: harness.agent as never,
      messages: [message],
      turn: 1,
      step: 1,
      signal: new AbortController().signal,
      modelSelection: { provider: 'mock', model: 'mock' },
    }, () => Promise.resolve({ kind: 'enter' as const, messages: [message] }))).rejects.toThrow('downstream hook exploded')
  })

  it('returns an aborted decision and restores its displaced context', async () => {
    const harness = await edgeHarness()
    const message = await driveOnce(harness)
    claim(harness, message)
    const context = contextMessage('claimed context on abort')
    const controller = new AbortController()
    harness.ctx.on('agent/pre-step', async (_payload, next) => {
      controller.abort()
      return next()
    })

    const decision = await harness.ctx.waterfall('agent/pre-step', {
      agent: harness.agent as never,
      messages: [message, context],
      turn: 1,
      step: 1,
      signal: controller.signal,
      modelSelection: { provider: 'mock', model: 'mock' },
    }, () => Promise.resolve({ kind: 'enter' as const, messages: [message, context] }))
    expect(decision.kind).toBe('enter')
    expect(harness.agent.inbox.nextStep.map(candidate => candidate.id)).toEqual([context.id])
  })

  it('rethrows an aborted downstream failure and returns an aborted rejection', async () => {
    const harness = await edgeHarness()
    const message = await driveOnce(harness)
    claim(harness, message)
    const controller = new AbortController()
    harness.ctx.on('agent/pre-step', async () => {
      controller.abort()
      throw new Error('aborted downstream failure')
    })
    await expect(harness.ctx.waterfall('agent/pre-step', {
      agent: harness.agent as never,
      messages: [message],
      turn: 1,
      step: 1,
      signal: controller.signal,
      modelSelection: { provider: 'mock', model: 'mock' },
    }, () => Promise.resolve({ kind: 'enter' as const, messages: [message] }))).rejects.toThrow('aborted downstream failure')

    const second = await edgeHarness()
    const again = await driveOnce(second)
    claim(second, again)
    const aborted = new AbortController()
    second.ctx.on('agent/pre-step', () => {
      aborted.abort()
      return Promise.resolve({ kind: 'reject' as const })
    })
    const decision = await second.ctx.waterfall('agent/pre-step', {
      agent: second.agent as never,
      messages: [again],
      turn: 1,
      step: 1,
      signal: aborted.signal,
      modelSelection: { provider: 'mock', model: 'mock' },
    }, () => Promise.resolve({ kind: 'enter' as const, messages: [again] }))
    expect(decision).toEqual({ kind: 'reject' })
  })

  it('stops automatic work when a downstream hook rejects the continuation', async () => {
    const harness = await edgeHarness()
    const message = await driveOnce(harness)
    claim(harness, message)
    harness.ctx.on('agent/pre-step', () => Promise.resolve({ kind: 'reject' as const }))

    const decision = await harness.ctx.waterfall('agent/pre-step', {
      agent: harness.agent as never,
      messages: [message],
      turn: 1,
      step: 1,
      signal: new AbortController().signal,
      modelSelection: { provider: 'mock', model: 'mock' },
    }, () => Promise.resolve({ kind: 'enter' as const, messages: [message] }))
    expect(decision).toEqual({ kind: 'reject' })

    harness.ctx.emit('agent/status', { agent: harness.agent as never, status: 'idle' })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(harness.followups).toHaveLength(1)
  })

  it('rejects a reservation whose post-decision check throws', async () => {
    const harness = await edgeHarness()
    const message = await driveOnce(harness)
    claim(harness, message)
    const status = harness.modeService.status.bind(harness.modeService)
    let calls = 0
    vi.spyOn(harness.modeService, 'status').mockImplementation((() => {
      calls += 1
      if (calls === 2) throw new Error('post-decision projection failure')
      return status()
    }))

    const decision = await harness.ctx.waterfall('agent/pre-step', {
      agent: harness.agent as never,
      messages: [message],
      turn: 1,
      step: 1,
      signal: new AbortController().signal,
      modelSelection: { provider: 'mock', model: 'mock' },
    }, () => Promise.resolve({ kind: 'enter' as const, messages: [message] }))
    expect(decision).toEqual({ kind: 'reject' })
    expect(harness.warn).toHaveBeenCalledWith(expect.stringContaining('post-decision check failed'))
  })

  it('rejects a reservation whose authority changes during downstream admission', async () => {
    const harness = await edgeHarness()
    const message = await driveOnce(harness)
    claim(harness, message)
    const context = contextMessage('context after authority loss')
    harness.ctx.on('agent/pre-step', async (_payload, next) => {
      harness.mode.pause = 'goal'
      return next()
    })

    const decision = await harness.ctx.waterfall('agent/pre-step', {
      agent: harness.agent as never,
      messages: [message, context],
      turn: 1,
      step: 1,
      signal: new AbortController().signal,
      modelSelection: { provider: 'mock', model: 'mock' },
    }, () => Promise.resolve({ kind: 'enter' as const, messages: [message, context] }))
    expect(decision).toEqual({ kind: 'reject' })
    expect(harness.agent.inbox.nextStep.map(candidate => candidate.id)).toEqual([context.id])
  })

  it('rejects a reservation ahead of the run continuation count', async () => {
    const harness = await edgeHarness()
    const message = await driveOnce(harness)
    claim(harness, message)
    harness.mode.run = runView({ continuations: 3 })

    const decision = await harness.ctx.waterfall('agent/pre-step', {
      agent: harness.agent as never,
      messages: [message],
      turn: 1,
      step: 1,
      signal: new AbortController().signal,
      modelSelection: { provider: 'mock', model: 'mock' },
    }, () => Promise.resolve({ kind: 'enter' as const, messages: [message] }))
    expect(decision).toEqual({ kind: 'reject' })
  })
})

describe('driver lifecycle edges', () => {
  it('ignores next-step insertions and non-persistent sources', async () => {
    const harness = await edgeHarness()
    const step = contextMessage('step context')
    harness.agent.inbox.prepend('next-step', step)
    harness.ctx.emit('agent/inbox/inserted', { agent: harness.agent as never, message: step })
    const other = contextMessage('other source', { kind: 'plan-mode', form: 'notice', summary: 'x' })
    harness.agent.inbox.append('next-turn', other)
    harness.ctx.emit('agent/inbox/inserted', { agent: harness.agent as never, message: other })
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(harness.followups).toEqual([])
  })

  it('drops a discarded queued reservation', async () => {
    const harness = await edgeHarness()
    const message = await driveOnce(harness)
    harness.ctx.emit('agent/inbox/discarded', { agent: harness.agent as never, message })
    harness.ctx.emit('agent/status', { agent: harness.agent as never, status: 'idle' })
    expect(harness.agent.inbox.nextTurn).toEqual([])
  })

  it('withdraws a queued reservation when the plugin unloads', async () => {
    const harness = await edgeHarness()
    await driveOnce(harness)
    await harness.plugin.dispose()
    expect(harness.agent.inbox.nextTurn).toEqual([])
    expect(harness.cancellations).toEqual([])
  })

  it('cancels an admitted continuation and drains it when the plugin unloads', async () => {
    const harness = await edgeHarness()
    const message = await driveOnce(harness)
    claim(harness, message)
    harness.agent.status = 'running'

    await harness.plugin.dispose()
    expect(harness.cancellations).toEqual([{ kind: 'parent' }])
    expect(harness.agent.status).toBe('idle')
    // The teardown's own idle notification never starts another pass.
    expect(harness.followups).toHaveLength(1)
  })

  it('leaves a claimed continuation alone when the agent is already idle at unload', async () => {
    const harness = await edgeHarness()
    const message = await driveOnce(harness)
    claim(harness, message)
    await harness.plugin.dispose()
    expect(harness.cancellations).toEqual([])
    expect(harness.followups).toHaveLength(1)
  })

  it('ignores disposal of an agent it never followed', async () => {
    const harness = await edgeHarness()
    const unknown = { id: brandString<SessionId>('unknown-agent'), session: harness.session }
    harness.ctx.emit('agent/disposed', { agent: unknown as never })
    expect(harness.followups).toEqual([])
  })
})
