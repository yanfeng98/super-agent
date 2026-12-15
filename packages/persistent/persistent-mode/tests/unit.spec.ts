import { describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { CommandId } from '@deepseek-ai/dsh-commands'
import { resolveConfig, DEFAULT_BUDGET_SECONDS, DEFAULT_MAX_WAIT_SECONDS, DEFAULT_REFRESH_INTERVAL_SECONDS } from '../src/config.ts'
import { resolvePause } from '../src/pause.ts'
import {
  budgetText, policyText, remainingMinutes, statusReport, statusText,
} from '../src/prompt.ts'
import type { PersistentRunView } from '../src/types.ts'
import { agentWithSession, foldPersistent, setup, TEST_SECTION, TEST_CONFIG } from './support.ts'
import { persistentProjectionDefinition } from '../src/projection.ts'

const NOW = Date.parse('2026-12-14T09:00:00.000Z')

function run(overrides: Partial<PersistentRunView> = {}): PersistentRunView {
  return {
    startedAt: NOW,
    deadline: NOW + 3_600_000,
    budgetSeconds: 3_600,
    refreshIntervalSeconds: 0,
    continuations: 0,
    maxContinuations: 4,
    armed: true,
    ...overrides,
  }
}

describe('resolveConfig', () => {
  it('materializes the documented defaults', () => {
    expect(resolveConfig({ section: TEST_SECTION })).toEqual({
      section: TEST_SECTION,
      budgetSeconds: DEFAULT_BUDGET_SECONDS,
      refreshIntervalSeconds: DEFAULT_REFRESH_INTERVAL_SECONDS,
      maxWaitSeconds: DEFAULT_MAX_WAIT_SECONDS,
    })
  })

  it('keeps explicit limits and returns a detached config', () => {
    const config = { section: TEST_SECTION, budgetSeconds: 60, refreshIntervalSeconds: 30, maxContinuations: 2, maxWaitSeconds: 5 }
    const resolved = resolveConfig(config)
    expect(resolved).toEqual(config)
    expect(resolved).not.toBe(config)
  })

  it('rejects a missing, non-string or blank section', () => {
    expect(() => resolveConfig({} as never)).toThrow('needs a string `section`')
    expect(() => resolveConfig({ section: 5 } as never)).toThrow('needs a string `section`')
    expect(() => resolveConfig({ section: '   ' })).toThrow('needs a non-empty `section`')
  })

  it.each(['budgetSeconds', 'maxContinuations', 'maxWaitSeconds'] as const)(
    'rejects a non-positive, fractional or non-numeric %s at load',
    (field) => {
      for (const value of [0, -1, 1.5, '60', Number.NaN, Number.POSITIVE_INFINITY]) {
        expect(() => resolveConfig({ section: TEST_SECTION, [field]: value }))
          .toThrow(`PersistentModeConfig.${field} must be a positive safe integer`)
      }
    },
  )

  it('accepts zero refresh interval and rejects negative or fractional values', () => {
    expect(resolveConfig({ section: TEST_SECTION, refreshIntervalSeconds: 0 }).refreshIntervalSeconds).toBe(0)
    for (const value of [-1, 1.5, '60', Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => resolveConfig({ section: TEST_SECTION, refreshIntervalSeconds: value } as never))
        .toThrow('PersistentModeConfig.refreshIntervalSeconds must be a non-negative safe integer')
    }
  })

  it('rejects unknown keys', () => {
    expect(() => resolveConfig({ section: TEST_SECTION, tools: ['read'] } as never))
      .toThrow('unknown key(s) tools')
  })
})

describe('persistent projection', () => {
  it('folds an empty log to inactive and the last mode otherwise', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'projection-fold')
    expect(foldPersistent(agent.session.snapshotEvents()).active).toBe(false)
    agent.session.append('persistent/mode', { active: true })
    agent.session.append('persistent/mode', { active: false })
    agent.session.append('persistent/mode', { active: true })
    const state = foldPersistent(agent.session.snapshotEvents())
    expect(state).toMatchObject({ active: true, entered: true })
  })

  it('tracks a command selection through its paired settlement', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'projection-command')
    agent.session.append('command/run', { commandId: brandString<CommandId>('c1'), name: 'persistent', args: '', source: { kind: 'user' } })
    expect(foldPersistent(agent.session.snapshotEvents())).toMatchObject({
      active: false, wanted: null, running: { commandId: 'c1', wanted: true },
    })
    agent.session.append('command/done', { commandId: brandString<CommandId>('c1'), kind: 'success' })
    expect(foldPersistent(agent.session.snapshotEvents())).toMatchObject({ active: false, wanted: true, running: null })
    agent.session.append('persistent/mode', { active: true })
    expect(foldPersistent(agent.session.snapshotEvents())).toMatchObject({ active: true, wanted: null })
  })

  it('clears pending on a failed or no-change settlement and on a mode event', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'projection-failed')
    agent.session.append('command/run', { commandId: brandString<CommandId>('c1'), name: 'persistent', args: 'off', source: { kind: 'user' } })
    agent.session.append('command/done', { commandId: brandString<CommandId>('c1'), kind: 'error' })
    expect(foldPersistent(agent.session.snapshotEvents())).toMatchObject({ active: false, wanted: null, running: null })
  })

  it('derives the wire view from the folded selection and validates its payload', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'projection-wire')
    const { wire, stateSchema } = persistentProjectionDefinition
    const init = persistentProjectionDefinition.init()
    expect(stateSchema.parse(init)).toEqual(init)
    expect(wire.view(init)).toEqual({ active: false, pending: false })
    agent.session.append('command/run', { commandId: brandString<CommandId>('c1'), name: 'persistent', args: '', source: { kind: 'user' } })
    const running = foldPersistent(agent.session.snapshotEvents())
    expect(wire.view(running)).toEqual({ active: false, pending: true })
    wire.viewSchema.parse(wire.view(running))
    // A target equal to the logged state is not pending.
    expect(wire.view({ ...running, active: true })).toEqual({ active: true, pending: false })
    // A settled selection with no target reads from the logged mode.
    expect(wire.view({ ...running, running: null, wanted: null })).toEqual({ active: false, pending: false })
  })

  it('ignores a command with no recorded input and unrelated commands', async () => {
    const ctx = await setup()
    const agent = await agentWithSession(ctx, 'projection-unrelated')
    agent.session.append('command/run', { commandId: brandString<CommandId>('c1'), name: 'persistent', source: { kind: 'user' } })
    agent.session.append('command/run', { commandId: brandString<CommandId>('c2'), name: 'plan', args: '', source: { kind: 'user' } })
    expect(foldPersistent(agent.session.snapshotEvents()).running).toBeNull()
  })
})

describe('prompt text', () => {
  it('wraps the deployment section with its conditional scope', () => {
    expect(policyText(TEST_SECTION)).toBe(`The following instructions apply only while persistent mode is active.\n\n${TEST_SECTION}`)
  })

  it('states active, paused and inactive modes', () => {
    expect(statusText(false, false, undefined)).toBe('')
    expect(statusText(true, false, undefined)).toContain('inactive')
    expect(statusText(true, true, undefined)).toContain('Persistent mode is active')
    expect(statusText(true, true, 'plan-mode')).toContain('paused: plan mode is active')
    expect(statusText(true, true, 'goal')).toContain('an active goal owns the next continuation')
    expect(statusText(true, true, 'run-ended')).toContain('next human request starts a new run')
    expect(statusText(true, true, 'mode-switch')).toContain('a mode switch is pending')
  })

  it('renders a cache-stable budget paragraph with anchor facts only', () => {
    const text = budgetText(run())
    expect(text).toContain('2026-12-14T09:00:00.000Z')
    expect(text).toContain('2026-12-14T10:00:00.000Z')
    expect(text).toContain('3600 seconds')
    expect(text).not.toMatch(/remaining|left|countdown|per second|seconds left/i)
    expect(budgetText(run({ continuations: 3 }))).toBe(text)
    expect(text).not.toContain('refreshes')
    expect(budgetText(run({ budgetSeconds: 86_400, refreshIntervalSeconds: 43_200 })))
      .toContain('the deadline refreshes every 43200 seconds while the run continues.')
    expect(budgetText(run({ budgetSeconds: 86_400, refreshIntervalSeconds: 0 })))
      .not.toContain('refreshes')
  })

  it('samples whole remaining minutes and floors at zero', () => {
    expect(remainingMinutes(run({ deadline: NOW + 90_000 }), NOW)).toBe(2)
    expect(remainingMinutes(run({ deadline: NOW - 1 }), NOW)).toBe(0)
  })

  it('reports mode, run, remaining minutes and continuation usage without ids', () => {
    const report = statusReport({
      active: true,
      pending: false,
      run: run({ continuations: 1 }),
      maxContinuations: 4,
    }, NOW)
    expect(report).toContain('Persistent mode: on')
    expect(report).toContain('Run: active until 2026-12-14T10:00:00.000Z (UTC)')
    expect(report).toContain('Time left: 60 minutes')
    expect(report).toContain('Continuations: 1/4')
    expect(report).not.toMatch(/goal_|commandId|revision/i)
  })

  it('reports a not-yet-started and an ended run', () => {
    expect(statusReport({ active: true, pending: false, maxContinuations: 4 }, NOW))
      .toContain('Run: not started')
    expect(statusReport({ active: true, pending: false, maxContinuations: 4 }, NOW))
      .not.toContain('Automatic continuation')
    expect(statusReport({
      active: true,
      pending: false,
      run: run({ ended: { reason: 'done', at: NOW }, armed: false }),
      pause: 'run-ended',
      maxContinuations: 4,
    }, NOW)).toContain('Run: ended (done)')
  })

  it('renders every pause reason in the command report', () => {
    const pauses = ['plan-mode', 'goal', 'run-ended', 'mode-switch'] as const
    for (const pause of pauses) {
      const report = statusReport({
        active: true, pending: false, run: run(), pause, maxContinuations: 4,
      }, NOW)
      expect(report).toContain('Automatic continuation: paused —')
    }
    const off = statusReport({
      active: false, pending: false, run: run({ ended: { reason: 'mode-off', at: NOW }, armed: false }), maxContinuations: 4,
    }, NOW)
    expect(off).toContain('Persistent mode: off')
    expect(off).toContain('Run: ended (mode-off)')
    expect(off).not.toContain('Automatic continuation')
    expect(statusReport({ active: false, pending: false, maxContinuations: 4 }, NOW))
      .toBe('Persistent mode: off')
  })

  it('keeps the configured cap visible before a run starts', () => {
    expect(statusReport({ active: true, pending: false, maxContinuations: 64 }, NOW))
      .toContain('Continuations: 0/64')
    expect(resolveConfig(TEST_CONFIG).maxContinuations).toBe(4)
  })

  it('reports continuation usage without a cap when none is configured', () => {
    expect(statusReport({ active: true, pending: false }, NOW)).toContain('Continuations: 0')
    const { maxContinuations: _cap, ...uncappedRun } = run({ continuations: 3 })
    const report = statusReport({ active: true, pending: false, run: uncappedRun }, NOW)
    expect(report).toContain('Continuations: 3')
    expect(report).not.toContain('Continuations: 3/')
  })
})


describe('pause decision', () => {
  const live = { armed: true, ended: false }

  it('prefers plan mode, then an armed goal', () => {
    expect(resolvePause({ planActive: true, goalArmed: true, run: live })).toBe('plan-mode')
    expect(resolvePause({ planActive: false, goalArmed: true, run: live })).toBe('goal')
  })

  it('treats a finished run and a pending switch as pauses', () => {
    expect(resolvePause({ planActive: false, goalArmed: false, run: undefined })).toBeUndefined()
    expect(resolvePause({ planActive: false, goalArmed: false, run: { armed: false, ended: true } })).toBe('run-ended')
    expect(resolvePause({ planActive: false, goalArmed: false, run: { armed: false, ended: false } })).toBe('mode-switch')
    expect(resolvePause({ planActive: false, goalArmed: false, run: { armed: false, ended: false, disarm: 'mode-switch' } })).toBe('mode-switch')
  })

  it('lets an armed run continue', () => {
    expect(resolvePause({ planActive: false, goalArmed: false, run: live })).toBeUndefined()
  })
})
