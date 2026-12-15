import { describe, expect, it } from 'vitest'
import type { PersistentRunView } from '@deepseek-ai/dsh-persistent-mode'
import { DEFAULT_RECHECK_DELAY_MS, resolveConfig } from '../src/config.ts'
import { renderPersistentRoundPrompt } from '../src/prompt.ts'

function run(overrides: Partial<PersistentRunView> = {}): PersistentRunView {
  return {
    startedAt: Date.UTC(2026, 0, 1, 0, 0, 0),
    deadline: Date.UTC(2026, 0, 1, 1, 0, 0),
    budgetSeconds: 3_600,
    refreshIntervalSeconds: 0,
    continuations: 0,
    maxContinuations: 4,
    armed: true,
    ...overrides,
  }
}

describe('driver configuration', () => {
  it('defaults the re-check delay and accepts an explicit one', () => {
    expect(resolveConfig({})).toEqual({ recheckDelayMs: DEFAULT_RECHECK_DELAY_MS })
    expect(resolveConfig({ recheckDelayMs: 25 })).toEqual({ recheckDelayMs: 25 })
  })

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])('rejects the invalid delay %s', (delay) => {
    expect(() => resolveConfig({ recheckDelayMs: delay })).toThrow(/positive safe integer/)
  })

  it('rejects an unknown field instead of ignoring it', () => {
    expect(() => resolveConfig({ recheckDelayMs: 10, delayMs: 10 } as never))
      .toThrow(/unknown key\(s\) delayMs/)
  })
})

describe('continuation prompt', () => {
  it('states the round, remaining budget, deadline, policy pointer and stop protocol', () => {
    const [block] = renderPersistentRoundPrompt(run(), 2, Date.UTC(2026, 0, 1, 0, 30, 0))
    if (block?.type !== 'text') throw new Error('expected a text continuation prompt')
    expect(block.text).toContain('<persistent_round>')
    expect(block.text).toContain('Continuation: 2/4')
    expect(block.text).toContain('Time left before the run deadline: 30 minutes')
    expect(block.text).toContain('2026-01-01T01:00:00.000Z, UTC')
    expect(block.text).toContain('persistent-mode policy')
    expect(block.text).toContain('persistent_wait')
    expect(block.text).toContain('persistent_done')
    expect(block.text.match(/\n<\/persistent_round>/g)).toHaveLength(1)
  })

  it('omits the continuation cap denominator when none is configured', () => {
    const { maxContinuations: _cap, ...uncapped } = run()
    const [block] = renderPersistentRoundPrompt(uncapped, 2, Date.UTC(2026, 0, 1, 0, 30, 0))
    if (block?.type !== 'text') throw new Error('expected a text continuation prompt')
    expect(block.text).toContain('Continuation: 2\n')
    expect(block.text).not.toContain('Continuation: 2/')
  })

  it('never reports negative minutes after the deadline', () => {
    const [block] = renderPersistentRoundPrompt(run(), 1, Date.UTC(2026, 0, 2))
    if (block?.type !== 'text') throw new Error('expected a text continuation prompt')
    expect(block.text).toContain('0 minutes')
  })
})
