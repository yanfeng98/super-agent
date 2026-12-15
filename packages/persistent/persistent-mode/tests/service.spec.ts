import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { agentEvents } from '@deepseek-ai/dsh-agent'
import CommandRuntime from '@deepseek-ai/dsh-commands'
import type { CommandId } from '@deepseek-ai/dsh-commands'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage, type UserMessage } from '@deepseek-ai/dsh-llm'
import type { ToolCallId } from '@deepseek-ai/dsh-llm/types'
import type { ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import { executeModelToolFixture, executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { ToolStep } from '@deepseek-ai/dsh-tools/pipeline'
import { RUN_CODE_NAME } from '@deepseek-ai/dsh-tools'
import * as PtcToolRegistry from '@deepseek-ai/dsh-tool-registry-ptc'
import { PtcInspectableValue, PtcRuntime, type PtcRunRequest, type PtcRunResult, type PtcRunSpec } from '@deepseek-ai/dsh-ptc-runtime'
import {
  MemorySessionDataService, createUnpublishedSession, provideWorkingDirectoryFixture,
} from '@deepseek-ai/dsh-agent-loop-testkit'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import type { SessionId } from '@deepseek-ai/dsh-session'
import PersistentModeController from '../src/index.ts'
import { PERSISTENT_DONE, PERSISTENT_WAIT } from '../src/names.ts'
import {
  agentWithSession, assembleFor, boundary, closeTurn, foldPersistent, noticeTexts, openTurn, setup,
  TEST_CONFIG, TEST_SECTION,
} from './support.ts'

const START = Date.parse('2026-12-14T09:00:00.000Z')
let callCounter = 0

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(START)
})

afterEach(() => {
  vi.useRealTimers()
})

function call(
  ctx: Context,
  agent: Agent,
  name: string,
  args: unknown,
  signal = new AbortController().signal,
): Promise<ToolExecutionResult> {
  return executeToolFixture(ctx, {
    callId: brandString<ToolCallId>(`call-${++callCounter}`),
    name,
    arguments: args,
    signal,
    agent,
  })
}

function failureCode(result: ToolExecutionResult): string | undefined {
  return result.isError ? result.error.info?.code : undefined
}

describe('activation', () => {
  it('stays pending without the required projection registry', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(NativeToolRegistry)
    await ctx.plugin(AgentRegistry)
    await ctx.plugin(PersistentModeController, TEST_CONFIG)
    expect(ctx.get('persistentMode')).toBeUndefined()
  })
})

describe('ctx.persistentMode: get/set', () => {
  it('reads the folded state and commits between turns', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'mode-idle')
    expect(ctx.persistentMode.get(agent)).toEqual({ active: false })
    expect(ctx.persistentMode.set(agent, true)).toBe('committed')
    expect(foldPersistent(agent.session.snapshotEvents()).active).toBe(true)
    expect(ctx.persistentMode.get(agent)).toEqual({ active: true })
    expect(noticeTexts(agent.session)).toEqual(['The user switched this session to persistent mode.'])
    expect(ctx.persistentMode.set(agent, true)).toBe('noop')
    expect(ctx.persistentMode.set(agent, false)).toBe('committed')
    expect(noticeTexts(agent.session)).toEqual([
      'The user switched this session to persistent mode.',
      'The user switched persistent mode off for this session.',
    ])
  })

  it('queues an open-turn selection and commits it at the next accepted pre-step', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'mode-open-turn')
    openTurn(agent.session)
    expect(ctx.persistentMode.set(agent, true)).toBe('queued')
    expect(ctx.persistentMode.get(agent)).toEqual({ active: false, pending: true })
    await boundary(ctx, agent, 'pre-step')
    expect(foldPersistent(agent.session.snapshotEvents()).active).toBe(true)
    expect(ctx.persistentMode.get(agent)).toEqual({ active: true })
  })

  it('cancels a queued reversal without logging', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'mode-cancel')
    expect(ctx.persistentMode.set(agent, true)).toBe('committed')
    openTurn(agent.session)
    expect(ctx.persistentMode.set(agent, false)).toBe('queued')
    closeTurn(ctx, agent.session)
    expect(ctx.persistentMode.set(agent, true)).toBe('cancelled')
    expect(agent.session.snapshotEvents().filter(event => event.type === 'persistent/mode')).toHaveLength(1)
    expect(ctx.persistentMode.get(agent)).toEqual({ active: true })
  })

  it('publishes a process-local change event after each commit', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'mode-events')
    const seen: boolean[] = []
    ctx.on('persistent/state-changed', (payload) => { seen.push(payload.active) })
    ctx.persistentMode.set(agent, true)
    ctx.persistentMode.set(agent, false)
    expect(seen).toEqual([true, false])
  })
})

describe('the run lifecycle', () => {
  it('starts a run when a human message is admitted under an active mode', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'run-start')
    ctx.persistentMode.set(agent, true)
    expect(ctx.persistentMode.runOf(agent)).toBeUndefined()
    await boundary(ctx, agent, 'pre-step')
    const run = ctx.persistentMode.runOf(agent)
    expect(run).toMatchObject({
      startedAt: START,
      deadline: START + TEST_CONFIG.budgetSeconds! * 1_000,
      budgetSeconds: TEST_CONFIG.budgetSeconds,
      continuations: 0,
      maxContinuations: TEST_CONFIG.maxContinuations,
      armed: true,
    })
  })

  it('starts nothing while the mode is off', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'run-inactive')
    await boundary(ctx, agent, 'pre-step')
    expect(ctx.persistentMode.runOf(agent)).toBeUndefined()
  })

  it('resets anchor, deadline and counter on a later human message', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'run-reset')
    ctx.persistentMode.set(agent, true)
    await boundary(ctx, agent, 'pre-step')
    const continuation = agent.session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'automatic continuation' }],
      source: { kind: 'persistent', round: 1 },
    }), { surfaceOp: 'append' })
    ctx.emit('session/event', agent.session, continuation)
    expect(ctx.persistentMode.runOf(agent)?.continuations).toBe(1)
    vi.setSystemTime(START + 60_000)
    await boundary(ctx, agent, 'pre-step')
    expect(ctx.persistentMode.runOf(agent)).toMatchObject({
      startedAt: START + 60_000,
      continuations: 0,
      armed: true,
    })
  })

  it('anchors a mid-turn mode commit at that commit', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'run-commit-anchor')
    openTurn(agent.session)
    // The opening human step tracked the turn, then the mode is switched on mid-turn.
    await boundary(ctx, agent, 'pre-step')
    ctx.persistentMode.set(agent, true)
    expect(ctx.persistentMode.runOf(agent)).toBeUndefined()
    await boundary(ctx, agent, 'pre-step', { human: false })
    expect(ctx.persistentMode.runOf(agent)?.startedAt).toBe(START)
  })

  it('ends the run on Stop, token-limit and completion stays live otherwise', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'run-turn-end')
    ctx.persistentMode.set(agent, true)
    openTurn(agent.session, 1)
    await boundary(ctx, agent, 'pre-step')
    closeTurn(ctx, agent.session, 1)
    expect(ctx.persistentMode.runOf(agent)?.ended).toBeUndefined()
    openTurn(agent.session, 2)
    await boundary(ctx, agent, 'pre-step', { turn: 2 })
    closeTurn(ctx, agent.session, 2, { kind: 'aborted', reason: { kind: 'user' } })
    expect(ctx.persistentMode.runOf(agent)?.ended?.reason).toBe('turn-cancelled')
    expect(ctx.persistentMode.get(agent)).toEqual({ active: true })
  })

  it('ends the run at its deadline', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'run-deadline')
    ctx.persistentMode.set(agent, true)
    await boundary(ctx, agent, 'pre-step')
    vi.setSystemTime(START + TEST_CONFIG.budgetSeconds! * 1_000 + 1)
    const status = ctx.persistentMode.status(agent)
    expect(status.run?.ended?.reason).toBe('deadline')
    expect(status.pause).toBe('run-ended')
  })

  it('ends the run when the continuation cap is reached', async () => {
    const ctx = await setup({ ...TEST_CONFIG, maxContinuations: 2 })
    const agent = await agentWithSession(ctx, 'run-cap')
    ctx.persistentMode.set(agent, true)
    await boundary(ctx, agent, 'pre-step')
    for (const round of [1, 2]) {
      const continuation = agent.session.append('user/message', createUserMessage({
        content: [{ type: 'text', text: `continuation ${String(round)}` }],
        source: { kind: 'persistent', round },
      }), { surfaceOp: 'append' })
      ctx.emit('session/event', agent.session, continuation)
    }
    expect(ctx.persistentMode.runOf(agent)).toMatchObject({
      continuations: 2,
      ended: { reason: 'continuation-limit' },
      armed: false,
    })
  })

  it('keeps a live run armed across compaction', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'run-compacted')
    ctx.persistentMode.set(agent, true)
    await boundary(ctx, agent, 'pre-step')
    ctx.emit('agent/created', { agent, source: 'compact' })
    expect(ctx.persistentMode.runOf(agent)?.armed).toBe(true)
    expect(ctx.persistentMode.status(agent).pause).toBeUndefined()
    // The retained policy/status sections and the live budget context are
    // re-assembled after the compaction lifecycle edge.
    const assembly = await assembleFor(ctx, agent)
    expect(assembly.sections.find(section => section.name === 'persistent:policy')?.text).toContain(TEST_SECTION)
    expect(assembly.sections.find(section => section.name === 'persistent:status')?.text)
      .toContain('Persistent mode is active.')
    expect(assembly.contexts.find(context => context.name === 'persistent:budget')?.text).toContain('Persistent run budget')
    const continuations = ctx.persistentMode.runOf(agent)?.continuations
    expect(continuations).toBe(0)
  })

  it('rolls the deadline forward on each configured renewal interval', async () => {
    const ctx = await setup({ ...TEST_CONFIG, budgetSeconds: 100, refreshIntervalSeconds: 50 })
    const agent = await agentWithSession(ctx, 'run-renew')
    ctx.persistentMode.set(agent, true)
    await boundary(ctx, agent, 'pre-step')
    expect(ctx.persistentMode.runOf(agent)).toMatchObject({
      startedAt: START,
      deadline: START + 100_000,
      budgetSeconds: 100,
      refreshIntervalSeconds: 50,
    })
    vi.setSystemTime(START + 50_000)
    expect(ctx.persistentMode.runOf(agent)).toMatchObject({
      startedAt: START,
      deadline: START + 150_000,
    })
    // A long gap renews from the check time instead of replaying missed intervals.
    vi.setSystemTime(START + 1_000_000)
    expect(ctx.persistentMode.runOf(agent)).toMatchObject({
      startedAt: START,
      deadline: START + 1_100_000,
    })
    expect(ctx.persistentMode.runOf(agent)?.ended).toBeUndefined()
  })

  it('keeps a run alive beyond a former cap when no continuation cap is configured', async () => {
    const uncapped = { ...TEST_CONFIG }
    delete uncapped.maxContinuations
    const ctx = await setup(uncapped)
    const agent = await agentWithSession(ctx, 'run-uncapped')
    ctx.persistentMode.set(agent, true)
    await boundary(ctx, agent, 'pre-step')
    for (let round = 1; round <= 70; round += 1) {
      const continuation = agent.session.append('user/message', createUserMessage({
        content: [{ type: 'text', text: `continuation ${String(round)}` }],
        source: { kind: 'persistent', round },
      }), { surfaceOp: 'append' })
      ctx.emit('session/event', agent.session, continuation)
    }
    expect(ctx.persistentMode.runOf(agent)).toMatchObject({
      continuations: 70,
      armed: true,
    })
    expect(ctx.persistentMode.runOf(agent)?.ended).toBeUndefined()
    expect(ctx.persistentMode.runOf(agent)?.maxContinuations).toBeUndefined()
    expect(ctx.persistentMode.status(agent)).not.toHaveProperty('maxContinuations')
    await boundary(ctx, agent, 'pre-step')
    expect(ctx.persistentMode.runOf(agent)).toMatchObject({ continuations: 0, armed: true })
    expect(ctx.persistentMode.runOf(agent)?.maxContinuations).toBeUndefined()
  })

  it('clears inherited persistent mode and hides its context in subagent sessions', async () => {
    const ctx = await setup()
    const subagent = await agentWithSession(ctx, 'run-subagent', { logged: [true], subagent: true })
    expect(ctx.persistentMode.get(subagent)).toEqual({ active: false })
    expect(foldPersistent(subagent.session.snapshotEvents()).active).toBe(false)
    expect(ctx.tools.getAll(subagent).some(tool => tool.name === PERSISTENT_WAIT)).toBe(false)
    const assembly = await assembleFor(ctx, subagent)
    expect(assembly.sections.find(section => section.name === 'persistent:policy')?.text ?? '').toBe('')
    expect(assembly.sections.find(section => section.name === 'persistent:status')?.text ?? '').toBe('')
    expect(assembly.contexts.find(context => context.name === 'persistent:budget')?.text ?? '').toBe('')

    const fresh = await agentWithSession(ctx, 'run-subagent-fresh', { subagent: true })
    expect(fresh.session.snapshotEvents().some(event => event.type === 'persistent/mode')).toBe(false)
    const pending = await agentWithSession(ctx, 'run-subagent-pending', {
      subagent: true,
      seed: (session) => {
        const commandId = brandString<CommandId>('inherited-pending-on')
        session.append('command/run', { commandId, name: 'persistent', args: '', source: { kind: 'user' } })
        session.append('command/done', { commandId, kind: 'success', text: 'Persistent mode on.' })
      },
    })
    expect(ctx.persistentMode.get(pending)).toEqual({ active: false })
  })

  it('restores the mode on resume and fork but starts no run until a human message', async () => {
    const ctx = await setup()
    const resumed = await agentWithSession(ctx, 'run-resume', { logged: [true], source: 'resume' })
    expect(ctx.persistentMode.get(resumed)).toEqual({ active: true })
    expect(ctx.persistentMode.runOf(resumed)).toBeUndefined()
    const status = ctx.persistentMode.status(resumed)
    expect(status).toMatchObject({ active: true })
    expect(status.pause).toBeUndefined()
    expect(status.run).toBeUndefined()
    await boundary(ctx, resumed, 'pre-step')
    expect(ctx.persistentMode.runOf(resumed)?.armed).toBe(true)
  })

  it('disarms an armed run while an off switch is still pending', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'run-pending-off')
    ctx.persistentMode.set(agent, true)
    await boundary(ctx, agent, 'pre-step')
    openTurn(agent.session)
    expect(ctx.persistentMode.set(agent, false)).toBe('queued')
    expect(ctx.persistentMode.runOf(agent)).toMatchObject({ armed: false })
    expect(ctx.persistentMode.status(agent)).toMatchObject({ active: false, pending: true })
  })

  it('re-adopts a logged selection whose step boundary never ran', async () => {
    const ctx = await setup()
    const resumed = await agentWithSession(ctx, 'run-revived-on', {
      source: 'resume',
      seed: (session) => {
        const commandId = brandString<CommandId>('stale-on')
        session.append('command/run', { commandId, name: 'persistent', args: '', source: { kind: 'user' } })
        session.append('command/done', { commandId, kind: 'success', text: 'Persistent mode on.' })
      },
    })
    expect(ctx.persistentMode.get(resumed)).toEqual({ active: false, pending: true })
    ctx.emit('agent/created', { agent: resumed, source: 'resume' })
    expect(ctx.persistentMode.get(resumed)).toEqual({ active: false, pending: true })
    expect(ctx.tools.getAll(resumed).some(tool => tool.name === PERSISTENT_WAIT)).toBe(true)
    // Adopting the selection does not start a run by itself.
    expect(ctx.persistentMode.runOf(resumed)).toBeUndefined()
    await boundary(ctx, resumed, 'pre-step')
    expect(foldPersistent(resumed.session.snapshotEvents()).active).toBe(true)
    expect(ctx.persistentMode.get(resumed)).toEqual({ active: true })
    expect(ctx.persistentMode.runOf(resumed)?.armed).toBe(true)
  })

  it('re-adopts a logged exit whose step boundary never ran', async () => {
    const ctx = await setup()
    const resumed = await agentWithSession(ctx, 'run-revived-off', {
      logged: [true],
      source: 'resume',
      seed: (session) => {
        const commandId = brandString<CommandId>('stale-off')
        session.append('command/run', { commandId, name: 'persistent', args: 'off', source: { kind: 'user' } })
        session.append('command/done', { commandId, kind: 'success', text: 'Persistent mode off.' })
      },
    })
    expect(ctx.persistentMode.get(resumed)).toEqual({ active: true, pending: false })
    expect(ctx.persistentMode.runOf(resumed)).toBeUndefined()
    await boundary(ctx, resumed, 'pre-step', { human: false })
    expect(foldPersistent(resumed.session.snapshotEvents()).active).toBe(false)
    expect(ctx.persistentMode.get(resumed)).toEqual({ active: false })
  })
})

describe('the command', () => {
  it('enables, reports status, turns off, and submits a message', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'command-agent')
    const signal = new AbortController().signal
    let execution = await ctx.commands.execute(agent, '/persistent', [], signal)
    expect(execution?.result.kind).toBe('success')
    expect(foldPersistent(agent.session.snapshotEvents()).active).toBe(true)

    await boundary(ctx, agent, 'pre-step')
    execution = await ctx.commands.execute(agent, '/persistent', [], signal)
    expect(execution?.result.kind).toBe('success')
    const text = execution?.result.kind === 'success' ? execution.result.text ?? '' : ''
    expect(text).toContain('Persistent mode: on')
    expect(text).toContain('Run: active until')
    expect(text).toContain('Time left: 60 minutes')
    expect(text).toContain('Continuations: 0/4')
    expect(text).not.toMatch(/commandId|revision/i)

    execution = await ctx.commands.execute(agent, '/persistent off', [], signal)
    expect(execution?.result).toEqual({ kind: 'success', text: 'Persistent mode off.' })
    expect(foldPersistent(agent.session.snapshotEvents()).active).toBe(false)
    expect(ctx.persistentMode.runOf(agent)?.ended?.reason).toBe('mode-off')

    execution = await ctx.commands.execute(agent, '/persistent off', [], signal)
    expect(execution?.result).toEqual({ kind: 'success', text: 'Persistent mode is already off.' })

    execution = await ctx.commands.execute(agent, '/persistent check the deployment', [], signal)
    expect(execution?.result.kind).toBe('success')
    expect(foldPersistent(agent.session.snapshotEvents()).active).toBe(true)
    const submitted = agent.session.snapshotEvents().filter(
      (event): event is Extract<SessionEvent, { type: 'user/message' }> =>
        event.type === 'user/message' && event.data.source.kind === 'user',
    )
    expect(submitted.at(-1)?.data.content).toEqual([{ type: 'text', text: 'check the deployment' }])
  })

  it('rejects attachments on /persistent off before changing the mode', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'command-attachments')
    ctx.persistentMode.set(agent, true)
    const signal = new AbortController().signal
    const execution = await ctx.commands.execute(agent, '/persistent off', [{
      type: 'image', mediaType: 'image/png' as never, data: 'AAAA', name: 'shot.png',
    }], signal)
    expect(execution?.result.kind).toBe('error')
    expect(ctx.persistentMode.get(agent)).toEqual({ active: true })
  })
})

describe('the model-facing actions', () => {
  it('are disclosed from the first activation and kept afterwards', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'actions-disclosure')
    expect(ctx.tools.getAll(agent).filter(tool => tool.name.startsWith('persistent_'))).toEqual([])
    ctx.persistentMode.set(agent, true)
    expect(ctx.tools.get(PERSISTENT_WAIT, agent)).toBeDefined()
    expect(ctx.tools.getAll(agent).filter(tool => tool.name.startsWith('persistent_')).map(tool => tool.name).sort())
      .toEqual([PERSISTENT_DONE, PERSISTENT_WAIT])
    ctx.persistentMode.set(agent, false)
    expect(ctx.tools.getAll(agent).filter(tool => tool.name.startsWith('persistent_'))).toHaveLength(2)
  })

  it('rejects invalid wait intervals before reading run state', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'actions-bounds')
    ctx.persistentMode.set(agent, true)
    for (const seconds of [0, -1, 1.5, TEST_CONFIG.maxWaitSeconds! + 1]) {
      const result = await call(ctx, agent, PERSISTENT_WAIT, { seconds })
      expect(result.isError).toBe(true)
      expect(failureCode(result)).toBe('INVALID_ARGS')
      expect(result.isError ? result.error.message : '').toMatch(/seconds/)
    }
  })

  it('returns the typed unavailable codes outside an active run', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'actions-unavailable')
    ctx.persistentMode.set(agent, true)
    ctx.persistentMode.set(agent, false)
    expect(failureCode(await call(ctx, agent, PERSISTENT_WAIT, { seconds: 1 }))).toBe('PERSISTENT_NOT_ACTIVE')
    expect(failureCode(await call(ctx, agent, PERSISTENT_DONE, {}))).toBe('PERSISTENT_NOT_ACTIVE')

    const resumed = await agentWithSession(ctx, 'actions-run-inactive', { logged: [true], source: 'resume' })
    expect(failureCode(await call(ctx, resumed, PERSISTENT_WAIT, { seconds: 1 }))).toBe('PERSISTENT_RUN_INACTIVE')
    expect(failureCode(await call(ctx, resumed, PERSISTENT_DONE, {}))).toBe('PERSISTENT_RUN_INACTIVE')
  })

  it('waits, reports UTC time and remaining minutes, and clamps to the budget', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'actions-wait')
    ctx.persistentMode.set(agent, true)
    await boundary(ctx, agent, 'pre-step')
    const started = Date.now()
    const result = await call(ctx, agent, PERSISTENT_WAIT, { seconds: 2 })
    expect(result.isError).toBe(false)
    if (result.isError) return
    expect(result.value).toMatchObject({
      remainingMinutes: 60,
      modeActive: true,
      runActive: true,
      interrupted: false,
    })
    const value = result.value as { time: string }
    expect(value.time).toBe(new Date(Date.now()).toISOString())
    expect(result.content[0]).toMatchObject({ type: 'text' })
    expect(result.content[0]?.type === 'text' ? result.content[0].text : '').not.toContain('ended early')

    // Near the deadline the wait is clamped to the remaining budget.
    vi.setSystemTime(started + TEST_CONFIG.budgetSeconds! * 1_000 - 250)
    const clampedPromise = call(ctx, agent, PERSISTENT_WAIT, { seconds: 30 })
    setTimeout(() => { vi.setSystemTime(started + TEST_CONFIG.budgetSeconds! * 1_000 + 1) }, 50)
    const clamped = await clampedPromise
    expect(clamped.isError).toBe(false)
    if (clamped.isError) return
    expect(clamped.value).toMatchObject({ remainingMinutes: 0, runActive: false })
    expect(ctx.persistentMode.runOf(agent)?.ended?.reason).toBe('deadline')
  })

  it('returns immediately when human input is already queued during the wait', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'actions-wait-input')
    ctx.persistentMode.set(agent, true)
    await boundary(ctx, agent, 'pre-step')
    const queued = agent.inbox.nextStep as UserMessage[]
    queued.push(createUserMessage({
      content: [{ type: 'text', text: 'new human instruction' }],
      source: { kind: 'user' },
    }))
    const result = await call(ctx, agent, PERSISTENT_WAIT, { seconds: 30 })
    expect(result.isError).toBe(false)
    if (result.isError) return
    expect(result.value).toMatchObject({ interrupted: true, modeActive: true, runActive: true })
    expect(result.content[0]?.type === 'text' ? result.content[0].text : '')
      .toContain('Wait ended early because new input arrived.')
  })

  it('does not interrupt the wait for non-human input', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'actions-wait-notice')
    ctx.persistentMode.set(agent, true)
    await boundary(ctx, agent, 'pre-step')
    const controller = new AbortController()
    const pending = call(ctx, agent, PERSISTENT_WAIT, { seconds: 30 }, controller.signal)
    setTimeout(() => {
      agent.ctx.emit('agent/inbox/inserted', {
        agent,
        message: createUserMessage({
          content: [{ type: 'text', text: 'mode notice' }],
          source: { kind: 'persistent-mode', form: 'notice', summary: 'mode notice' },
        }),
      })
    }, 10)
    setTimeout(() => { controller.abort(new Error('stopped')) }, 30)
    const result = await pending
    expect(result.isError).toBe(true)
    expect(failureCode(result)).toBe('ABORTED')
  })

  it('cancels with the turn', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'actions-cancel')
    ctx.persistentMode.set(agent, true)
    await boundary(ctx, agent, 'pre-step')
    const controller = new AbortController()
    const pending = call(ctx, agent, PERSISTENT_WAIT, { seconds: 30 }, controller.signal)
    setTimeout(() => { controller.abort(new Error('stopped')) }, 20)
    const result = await pending
    expect(result.isError).toBe(true)
    expect(failureCode(result)).toBe('ABORTED')
  })

  it('persistent_done ends the run without disabling the mode and the next request starts fresh', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'actions-done')
    ctx.persistentMode.set(agent, true)
    await boundary(ctx, agent, 'pre-step')
    const result = await call(ctx, agent, PERSISTENT_DONE, {})
    expect(result.isError).toBe(false)
    expect(result.isError ? undefined : result.value).toEqual({ modeActive: true, runActive: false })
    expect(ctx.persistentMode.get(agent)).toEqual({ active: true })
    expect(ctx.persistentMode.runOf(agent)?.ended?.reason).toBe('done')
    expect(failureCode(await call(ctx, agent, PERSISTENT_DONE, {}))).toBe('PERSISTENT_RUN_INACTIVE')
    await boundary(ctx, agent, 'pre-step')
    expect(ctx.persistentMode.runOf(agent)).toMatchObject({ continuations: 0, armed: true })
  })
})

describe('the PTC root', () => {
  it('binds persistent_done in a program and reports the run end', async () => {
    class DoneRuntime extends PtcRuntime {
      resolve(request: PtcRunRequest): PtcRunSpec {
        return { ...request, cwd: request.cwd ?? process.cwd(), timeoutMs: request.timeoutMs ?? 120_000 }
      }

      readonly language = 'typescript'
      readonly isolation = 'fake'

      async run(request: PtcRunRequest): Promise<PtcRunResult> {
        const done = request.bindings[0]?.functions[PERSISTENT_DONE]
        if (done === undefined) throw new Error('missing persistent_done binding')
        const resolved = await done({})
        return { output: [], value: resolved instanceof PtcInspectableValue ? resolved.value : resolved }
      }
    }
    const ctx = new Context()
    await ctx.plugin(MemorySessionDataService)
    await ctx.plugin(SessionProjectionRegistry)
    await ctx.plugin(AgentRegistry)
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(PtcToolRegistry)
    await ctx.plugin(DoneRuntime)
    provideWorkingDirectoryFixture(ctx)
    await ctx.plugin(PersistentModeController, TEST_CONFIG)
    const agent = await agentWithSession(ctx, 'ptc-done')
    ctx.persistentMode.set(agent, true)
    await boundary(ctx, agent, 'pre-step')
    const result = await executeModelToolFixture(ctx, {
      toolStep: ToolStep.capture(ctx.tools, agent),
      callId: brandString<ToolCallId>(`call-ptc-${++callCounter}`),
      name: RUN_CODE_NAME,
      arguments: { code: `return await tools.${PERSISTENT_DONE}({})`, description: 'Declare persistent completion' },
      signal: new AbortController().signal,
      agent,
    })
    expect(result.isError).toBe(false)
    expect(ctx.persistentMode.runOf(agent)?.ended?.reason).toBe('done')
    expect(ctx.persistentMode.get(agent)).toEqual({ active: true })
    expect(agent.session.snapshotEvents().find(event => event.type === 'tool/ptc-dispatch')?.data)
      .toMatchObject({ name: PERSISTENT_DONE, isError: false })
  })
})


describe('lifecycle edges and defensive paths', () => {
  it('renders no model text without an agent', async () => {
    const ctx = await setup()
    const assembly = await ctx.systemPrompt.assemble()
    expect(assembly.sections.find(section => section.name === 'persistent:policy')?.text ?? '').toBe('')
    expect(assembly.sections.find(section => section.name === 'persistent:status')?.text ?? '').toBe('')
    expect(assembly.contexts.find(context => context.name === 'persistent:budget')?.text ?? '').toBe('')
  })

  it('leaves a pending switch for a later accepted step when the step is rejected or aborted', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'edges-reject')
    openTurn(agent.session)
    expect(ctx.persistentMode.set(agent, true)).toBe('queued')
    const events = agentEvents(ctx, agent)
    const message = createUserMessage({ content: [{ type: 'text', text: 'probe' }], source: { kind: 'user' } })
    const rejected = await events.waterfall(
      'agent/pre-step',
      { modelSelection: { provider: 'mock', model: 'mock' }, messages: [message], turn: 1, step: 1, signal: new AbortController().signal },
      () => Promise.resolve({ kind: 'reject' as const }),
    )
    expect(rejected.kind).toBe('reject')
    const aborted = new AbortController()
    aborted.abort(new Error('stopped'))
    await events.waterfall(
      'agent/pre-step',
      { modelSelection: { provider: 'mock', model: 'mock' }, messages: [message], turn: 1, step: 1, signal: aborted.signal },
      () => Promise.resolve({ kind: 'enter' as const, messages: [message] }),
    )
    expect(agent.session.snapshotEvents().some(event => event.type === 'persistent/mode')).toBe(false)
    expect(ctx.persistentMode.get(agent)).toEqual({ active: false, pending: true })
  })

  it('keeps the switch retryable when the durable append fails', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'edges-append-failure')
    openTurn(agent.session)
    expect(ctx.persistentMode.set(agent, true)).toBe('queued')
    const append = agent.session.append.bind(agent.session)
    const spy = vi.spyOn(agent.session, 'append').mockImplementation(() => { throw new Error('durable write failed') })
    await boundary(ctx, agent, 'pre-step', { source: { kind: 'persistent-mode', form: 'notice', summary: 'probe' } })
    expect(ctx.persistentMode.get(agent)).toEqual({ active: false, pending: true })
    spy.mockRestore()
    void append
    await boundary(ctx, agent, 'pre-step')
    expect(ctx.persistentMode.get(agent)).toEqual({ active: true })
  })

  it('anchors a mid-turn commit at that commit when the step admits no new human message', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'edges-commit-anchor')
    openTurn(agent.session, 1)
    await boundary(ctx, agent, 'pre-step', { turn: 1, step: 1 })
    ctx.persistentMode.set(agent, true)
    expect(ctx.persistentMode.runOf(agent)).toBeUndefined()
    await boundary(ctx, agent, 'pre-step', {
      turn: 1, step: 2, source: { kind: 'persistent-mode', form: 'notice', summary: 'probe' },
    })
    expect(ctx.persistentMode.runOf(agent)?.startedAt).toBe(START)
  })

  it('ignores session events for sessions without a live agent', async () => {
    const ctx = await setup()
    const foreign = await createUnpublishedSession(ctx, { id: brandString<SessionId>('edges-foreign') })
    const ended = foreign.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
    expect(() => { ctx.emit('session/event', foreign, ended) }).not.toThrow()
    const selected = foreign.append('agent-preset/selected', { agentPreset: 'standard' })
    expect(() => { ctx.emit('session/event', foreign, selected) }).not.toThrow()
  })

  it('ends a run on an errored turn, an agent error and disposal', async () => {
    const ctx = await setup()
    const errored = await agentWithSession(ctx, 'edges-turn-error')
    ctx.persistentMode.set(errored, true)
    openTurn(errored.session, 1)
    await boundary(ctx, errored, 'pre-step')
    closeTurn(ctx, errored.session, 1, { kind: 'error', error: { message: 'provider failed', code: 'UNKNOWN' } })
    expect(ctx.persistentMode.runOf(errored)?.ended?.reason).toBe('agent-error')

    const agentError = await agentWithSession(ctx, 'edges-agent-error')
    ctx.persistentMode.set(agentError, true)
    await boundary(ctx, agentError, 'pre-step')
    ctx.emit('agent/error', { agent: agentError, turn: 1, step: 1, error: new Error('boom') })
    expect(ctx.persistentMode.runOf(agentError)?.ended?.reason).toBe('agent-error')

    const disposed = await agentWithSession(ctx, 'edges-disposed')
    ctx.persistentMode.set(disposed, true)
    await boundary(ctx, disposed, 'pre-step')
    ctx.emit('agent/disposed', { agent: disposed })
    expect(ctx.persistentMode.runOf(disposed)?.ended?.reason).toBe('disposed')
  })

  it('re-discloses actions when a preset is selected on a live session', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'edges-preset')
    const event = agent.session.append('agent-preset/selected', { agentPreset: 'standard' })
    expect(() => { ctx.emit('session/event', agent.session, event) }).not.toThrow()
    ctx.persistentMode.set(agent, true)
    expect(ctx.tools.getAll(agent).some(tool => tool.name === PERSISTENT_WAIT)).toBe(true)
  })

  it('rejects attachments on /persistent off through the command admission path', async () => {
    const ctx = await setup()
    ctx.provide('attachments', {
      imageLimits: {
        maxImageBytes: 1024, maxImagesPerMessage: 4, maxMessageImageBytes: 1024,
        maxImagePixels: 1_000_000, mediaTypes: ['image/png'],
      },
      validateImage: () => Promise.resolve(),
      saveImage: () => Promise.reject(new Error('unused')),
      saveImages: () => Promise.resolve([]),
      saveFile: () => Promise.reject(new Error('unused')),
    })
    ctx.commands.registerFileReceiptResolver((_agent, receiptId) => receiptId === 'notes'
      ? { attachmentId: 'file-notes' as never, bytes: 5, name: 'notes.txt' }
      : undefined)
    const agent = await agentWithSession(ctx, 'edges-attachments')
    ctx.persistentMode.set(agent, true)
    const execution = await ctx.commands.execute(agent, '/persistent off', [{ type: 'file', receiptId: 'notes' }], new AbortController().signal)
    expect(execution?.result).toEqual({ kind: 'error', text: 'Attachments cannot accompany /persistent off.' })
    expect(ctx.persistentMode.get(agent)).toEqual({ active: true })

    const attached = await ctx.commands.execute(agent, '/persistent', [{ type: 'file', receiptId: 'notes' }], new AbortController().signal)
    expect(attached?.result).toEqual({
      kind: 'success',
      text: 'Persistent mode is already on; your message starts the next request.',
    })
    const submitted = agent.session.snapshotEvents().filter(
      (event): event is Extract<SessionEvent, { type: 'user/message' }> =>
        event.type === 'user/message' && event.data.source.kind === 'user',
    )
    expect(submitted.at(-1)?.data.content).toEqual([expect.objectContaining({ type: 'file' })])
  })

  it('reports queued and cancelled command outcomes', async () => {
    const ctx = await setup()
    const signal = new AbortController().signal
    const agent = await agentWithSession(ctx, 'edges-command-outcomes')
    openTurn(agent.session)
    expect((await ctx.commands.execute(agent, '/persistent', [], signal))?.result)
      .toEqual({ kind: 'success', text: 'Entering persistent mode (applies from the next step). Use /persistent off to stop it.' })
    expect((await ctx.commands.execute(agent, '/persistent off', [], signal))?.result)
      .toEqual({ kind: 'success', text: 'Persistent mode entry cancelled.' })

    const queuedOff = await agentWithSession(ctx, 'edges-command-queued-off')
    ctx.persistentMode.set(queuedOff, true)
    openTurn(queuedOff.session)
    expect((await ctx.commands.execute(queuedOff, '/persistent off', [], signal))?.result)
      .toEqual({ kind: 'success', text: 'Turning persistent mode off from the next step.' })
    expect((await ctx.commands.execute(queuedOff, '/persistent off', [], signal))?.result)
      .toEqual({ kind: 'success', text: 'Turning persistent mode off from the next step.' })

    // A message submitted while the mode is already on reports that state.
    const activeMessage = await agentWithSession(ctx, 'edges-command-active-message')
    ctx.persistentMode.set(activeMessage, true)
    expect((await ctx.commands.execute(activeMessage, '/persistent keep watching', [], signal))?.result)
      .toEqual({ kind: 'success', text: 'Persistent mode is already on; your message starts the next request.' })
  })

  it('discloses actions for agents that already existed when the service loaded', async () => {
    const ctx = new Context()
    await ctx.plugin(MemorySessionDataService)
    await ctx.plugin(SessionProjectionRegistry)
    await ctx.plugin(AgentRegistry)
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(NativeToolRegistry)
    await ctx.plugin(CommandRuntime)
    const agent = await agentWithSession(ctx, 'edges-existing-agent')
    await ctx.plugin(PersistentModeController, TEST_CONFIG)
    expect(ctx.persistentMode.get(agent)).toEqual({ active: false })
    ctx.persistentMode.set(agent, true)
    expect(ctx.tools.getAll(agent).some(tool => tool.name === PERSISTENT_WAIT)).toBe(true)
  })

  it('rejects state reads before the projection registration settles', async () => {
    const ctx = new Context()
    await ctx.plugin(MemorySessionDataService)
    await ctx.plugin(SessionProjectionRegistry)
    await ctx.plugin(AgentRegistry)
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(NativeToolRegistry)
    await ctx.plugin(CommandRuntime)
    const bare = new PersistentModeController(ctx, TEST_CONFIG)
    const agent = await agentWithSession(ctx, 'edges-bare')
    expect(() => bare.get(agent)).toThrow(expect.objectContaining({ code: 'PERSISTENT_STATE_UNAVAILABLE' }) as Error)
  })

  it('reuses the run anchor when the same human admission is retried', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'edges-retry')
    ctx.persistentMode.set(agent, true)
    const message = createUserMessage({ content: [{ type: 'text', text: 'continue' }], source: { kind: 'user' } })
    await boundary(ctx, agent, 'pre-step', { message })
    const first = ctx.persistentMode.runOf(agent)
    vi.setSystemTime(START + 5_000)
    await boundary(ctx, agent, 'pre-step', { message })
    expect(ctx.persistentMode.runOf(agent)?.startedAt).toBe(first?.startedAt)
  })

  it('re-arms a live run when a pending exit is reversed', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'edges-rearm')
    ctx.persistentMode.set(agent, true)
    await boundary(ctx, agent, 'pre-step')
    openTurn(agent.session)
    expect(ctx.persistentMode.set(agent, false)).toBe('queued')
    expect(ctx.persistentMode.runOf(agent)?.armed).toBe(false)
    expect(ctx.persistentMode.set(agent, true)).toBe('cancelled')
    expect(ctx.persistentMode.runOf(agent)?.armed).toBe(true)
  })

  it('clears a pending selection that equals the logged state at the boundary', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'edges-null-boundary')
    openTurn(agent.session)
    ctx.persistentMode.set(agent, true)
    ctx.persistentMode.set(agent, false)
    await boundary(ctx, agent, 'pre-step', { source: { kind: 'persistent-mode', form: 'notice', summary: 'probe' } })
    expect(agent.session.snapshotEvents().some(event => event.type === 'persistent/mode')).toBe(false)
    expect(ctx.persistentMode.get(agent)).toEqual({ active: false })
  })

  it('ends the run when a queued exit commits at the boundary', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'edges-boundary-off')
    ctx.persistentMode.set(agent, true)
    await boundary(ctx, agent, 'pre-step')
    openTurn(agent.session)
    ctx.persistentMode.set(agent, false)
    await boundary(ctx, agent, 'pre-step', { source: { kind: 'persistent-mode', form: 'notice', summary: 'probe' } })
    expect(ctx.persistentMode.get(agent)).toEqual({ active: false })
    expect(ctx.persistentMode.runOf(agent)?.ended?.reason).toBe('mode-off')
  })

  it('starts a run for a human admission at a later step without tracking the turn', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'edges-step-two')
    ctx.persistentMode.set(agent, true)
    await boundary(ctx, agent, 'pre-step', { step: 2 })
    expect(ctx.persistentMode.runOf(agent)?.armed).toBe(true)
  })

  it('ends a run when the turn was aborted for disposal', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'edges-disposed-turn')
    ctx.persistentMode.set(agent, true)
    openTurn(agent.session, 1)
    await boundary(ctx, agent, 'pre-step')
    closeTurn(ctx, agent.session, 1, { kind: 'aborted', reason: { kind: 'disposed' } })
    expect(ctx.persistentMode.runOf(agent)?.ended?.reason).toBe('disposed')
  })

  it('fails a wait call without a calling agent', async () => {
    const ctx = await setup()
    const result = await executeToolFixture(ctx, {
      callId: brandString<ToolCallId>('edges-no-agent-wait'),
      name: PERSISTENT_WAIT,
      arguments: { seconds: 1 },
      signal: new AbortController().signal,
    })
    expect(result.isError).toBe(true)
    expect(failureCode(result)).toBe('TOOL_CONTEXT_UNAVAILABLE')
  })

  it('ignores a continuation message when no run is live', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'edges-no-run-continuation')
    const event = agent.session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'stale continuation' }],
      source: { kind: 'persistent', round: 1 },
    }), { surfaceOp: 'append' })
    expect(() => { ctx.emit('session/event', agent.session, event) }).not.toThrow()
    expect(ctx.persistentMode.runOf(agent)).toBeUndefined()
    ctx.persistentMode.set(agent, true)
    await boundary(ctx, agent, 'pre-step')
    const ended = agent.session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'late continuation' }],
      source: { kind: 'persistent', round: 2 },
    }), { surfaceOp: 'append' })
    await call(ctx, agent, PERSISTENT_DONE, {})
    expect(() => { ctx.emit('session/event', agent.session, ended) }).not.toThrow()
  })

  it('fails a completion call without a calling agent', async () => {
    const ctx = await setup()
    const result = await executeToolFixture(ctx, {
      callId: brandString<ToolCallId>('edges-no-agent-done'),
      name: PERSISTENT_DONE,
      arguments: {},
      signal: new AbortController().signal,
    })
    expect(result.isError).toBe(true)
    expect(failureCode(result)).toBe('TOOL_CONTEXT_UNAVAILABLE')
  })
})

describe('the model request context', () => {
  it('adds the policy, status and cache-safe budget during a run', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'prompt-active')
    ctx.persistentMode.set(agent, true)
    await boundary(ctx, agent, 'pre-step')
    const first = await assembleFor(ctx, agent)
    const policy = first.sections.find(section => section.name === 'persistent:policy')
    const status = first.sections.find(section => section.name === 'persistent:status')
    const budget = first.contexts.find(context => context.name === 'persistent:budget')
    expect(policy?.text).toContain(TEST_SECTION)
    expect(status?.text).toContain('Persistent mode is active')
    expect(budget?.text).toContain('Persistent run budget')
    expect(budget?.text).toContain('2026-12-14T09:00:00.000Z')
    expect(budget?.text).toContain('2026-12-14T10:00:00.000Z')
    expect(budget?.text).not.toMatch(/remaining|countdown|left/i)

    const second = await assembleFor(ctx, agent)
    expect(second.contexts.find(context => context.name === 'persistent:budget')?.text).toBe(budget?.text)
  })

  it('keeps the policy conditional and retires the status when the mode is off', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'prompt-off')
    const before = await assembleFor(ctx, agent)
    expect(before.sections.find(section => section.name === 'persistent:policy')?.text ?? '').toBe('')
    ctx.persistentMode.set(agent, true)
    const entered = await assembleFor(ctx, agent)
    expect(entered.sections.find(section => section.name === 'persistent:policy')?.text).toContain(TEST_SECTION)
    ctx.persistentMode.set(agent, false)
    const after = await assembleFor(ctx, agent)
    expect(after.sections.find(section => section.name === 'persistent:status')?.text).toContain('inactive')
    expect(after.contexts.find(context => context.name === 'persistent:budget')?.text ?? '').toBe('')
  })

  it('names a completed run as the pause reason', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'prompt-paused')
    ctx.persistentMode.set(agent, true)
    await boundary(ctx, agent, 'pre-step')
    await call(ctx, agent, PERSISTENT_DONE, {})
    const assembly = await assembleFor(ctx, agent)
    expect(assembly.sections.find(section => section.name === 'persistent:status')?.text)
      .toContain('the current run has ended')
  })
})
