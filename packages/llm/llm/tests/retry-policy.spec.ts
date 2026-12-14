import { describe, expect, it } from 'vitest'
import Schema from '@deepseek-ai/schemastery'
import {
  LLM_FAILURE_CODES,
  resolveRetryPolicy,
  RETRY_CODE_CHOICES,
  RetryPolicySchema,
} from '@deepseek-ai/dsh-llm'
import type { RetryPolicyConfig } from '@deepseek-ai/dsh-llm'
import { MAX_TIMER_DELAY_MS } from '@deepseek-ai/dsh-timeout'

describe('provider retry policy', () => {
  it('resolves immutable normal defaults', () => {
    const policy = resolveRetryPolicy(undefined, 'provider.retryPolicy')

    expect(policy).toEqual({
      mode: 'normal',
      maxRetries: 5,
      retryableCodes: ['EMPTY_RESPONSE', 'INVALID_TOOL_ARGUMENTS', 'RATE_LIMIT', 'SERVER', 'TIMEOUT', 'TRANSPORT', 'STREAM_CLOSED'],
      initialDelayMs: 500,
      maxDelayMs: 10_000,
      jitterRatio: 0.1,
      connection: {
        unbounded: true,
        maxRetries: 5,
        initialDelayMs: 5_000,
        maxDelayMs: 60_000,
        jitterRatio: 0.1,
      },
    })
    expect(Object.isFrozen(policy)).toBe(true)
    if (policy.mode !== 'normal') throw new Error('expected normal policy')
    expect(Object.isFrozen(policy.retryableCodes)).toBe(true)
    expect(Object.isFrozen(policy.connection)).toBe(true)
  })

  it('resolves and detaches a configured normal policy', () => {
    const retryableCodes = ['BUSY']
    const config: RetryPolicyConfig = {
      mode: 'normal',
      maxRetries: 4,
      retryableCodes,
      backoff: {
        initialDelayMs: 25,
        maxDelayMs: 100,
        jitterRatio: 0,
      },
    }

    const policy = resolveRetryPolicy(config, 'provider.retryPolicy')
    retryableCodes.push('LATE')

    expect(policy).toEqual({
      mode: 'normal',
      maxRetries: 4,
      retryableCodes: ['BUSY'],
      initialDelayMs: 25,
      maxDelayMs: 100,
      jitterRatio: 0,
      connection: {
        unbounded: true,
        maxRetries: 5,
        initialDelayMs: 5_000,
        maxDelayMs: 60_000,
        jitterRatio: 0.1,
      },
    })
  })

  it('resolves a bounded connection policy without touching the transient budget', () => {
    const policy = resolveRetryPolicy({
      mode: 'normal',
      maxRetries: 2,
      retryableCodes: ['TRANSPORT'],
      connection: {
        unbounded: false,
        maxRetries: 4,
        backoff: { initialDelayMs: 50, maxDelayMs: 500, jitterRatio: 0.2 },
      },
    }, 'provider.retryPolicy')

    expect(policy).toMatchObject({
      maxRetries: 2,
      retryableCodes: ['TRANSPORT'],
      initialDelayMs: 500,
      maxDelayMs: 10_000,
      connection: {
        unbounded: false,
        maxRetries: 4,
        initialDelayMs: 50,
        maxDelayMs: 500,
        jitterRatio: 0.2,
      },
    })
  })

  it('resolves always mode with default backoff', () => {
    expect(resolveRetryPolicy({ mode: 'always' }, 'provider.retryPolicy')).toEqual({
      mode: 'always',
      initialDelayMs: 500,
      maxDelayMs: 10_000,
      jitterRatio: 0.1,
    })
    expect(RetryPolicySchema).toBeDefined()
  })

  it('ignores normal-only fields retained after switching to always mode', () => {
    const layered = {
      mode: 'always',
      maxRetries: 5,
      retryableCodes: ['SERVER'],
      connection: { unbounded: false },
    } as unknown as RetryPolicyConfig

    expect(resolveRetryPolicy(layered, 'provider.retryPolicy')).toEqual({
      mode: 'always',
      initialDelayMs: 500,
      maxDelayMs: 10_000,
      jitterRatio: 0.1,
    })
  })

  it.each([
    [{ mode: 'normal', maxRetries: -1 }, /maxRetries/],
    [{ mode: 'normal', maxRetries: 1.5 }, /maxRetries/],
    [{ mode: 'normal', maxRetries: Number.MAX_SAFE_INTEGER + 1 }, /maxRetries/],
    [{ mode: 'always', backoff: { initialDelayMs: 0 } }, /initialDelayMs/],
    [{ mode: 'normal', backoff: { maxDelayMs: Number.POSITIVE_INFINITY } }, /maxDelayMs/],
    [{ mode: 'normal', backoff: { initialDelayMs: MAX_TIMER_DELAY_MS + 1 } }, /initialDelayMs/],
    [{ mode: 'always', backoff: { maxDelayMs: MAX_TIMER_DELAY_MS + 1 } }, /maxDelayMs/],
    [{ mode: 'normal', backoff: { initialDelayMs: 20, maxDelayMs: 10 } }, /less than or equal/],
    [{ mode: 'always', backoff: { jitterRatio: 1.1 } }, /jitterRatio/],
    [{ mode: 'normal', retryableCodes: [] }, /must not be empty/],
    [{ mode: 'normal', retryableCodes: ['SERVER', 'SERVER'] }, /duplicates/],
    [{ mode: 'normal', retryableCodes: [''] }, /non-empty strings/],
    [{ mode: 'normal', retryableCodes: [429] }, /non-empty strings/],
    [{ mode: 'normal', maxRetires: 1 }, /unknown key "maxRetires"/],
    [{ mode: 'always', backoff: { initialDelay: 1 } }, /unknown key "initialDelay"/],
    [{ mode: 'normal', connection: { unbounded: 'yes' } }, /connection.unbounded must be a boolean/],
    [{ mode: 'normal', connection: { maxRetries: -1 } }, /connection.maxRetries must be a non-negative safe integer/],
    [{ mode: 'normal', connection: { maxRetries: 1.5 } }, /connection.maxRetries must be a non-negative safe integer/],
    [{ mode: 'normal', connection: { backoff: { initialDelayMs: 20, maxDelayMs: 10 } } }, /less than or equal/],
    [{ mode: 'normal', connection: { backoff: { jitterRatio: 2 } } }, /jitterRatio/],
    [{ mode: 'normal', connection: { retries: 2 } }, /unknown key "retries"/],
    [{ mode: 'sometimes' }, /mode must be "normal" or "always"/],
  ] as const)('rejects invalid policy %#', (config, message) => {
    expect(() => {
      resolveRetryPolicy(config as unknown as RetryPolicyConfig, 'provider.retryPolicy')
    }).toThrow(message)
  })

  it.each<[string, RetryPolicyConfig]>([
    ['a zero delay', { mode: 'always', backoff: { initialDelayMs: 0 } }],
    ['an empty code list', { mode: 'normal', retryableCodes: [] }],
    ['a blank code', { mode: 'normal', retryableCodes: [''] }],
  ])('declares the resolver bound on %s in the schema', (_name, config) => {
    expect(() => RetryPolicySchema(config)).toThrow()
  })

  it('accepts the smallest values inside the schema bounds and still defaults the codes', () => {
    expect(RetryPolicySchema({ mode: 'normal', retryableCodes: ['X'], backoff: { initialDelayMs: Number.MIN_VALUE } }))
      .toMatchObject({ retryableCodes: ['X'], backoff: { initialDelayMs: Number.MIN_VALUE } })
    expect(RetryPolicySchema({ mode: 'normal' })).toMatchObject({
      retryableCodes: ['EMPTY_RESPONSE', 'INVALID_TOOL_ARGUMENTS', 'RATE_LIMIT', 'SERVER', 'TIMEOUT', 'TRANSPORT', 'STREAM_CLOSED'],
      connection: { unbounded: true, maxRetries: 5 },
    })
  })

  it('publishes the retry choices through the serialized schema and still admits other codes', () => {
    const restored = new Schema(JSON.parse(JSON.stringify(RetryPolicySchema.toJSON())) as Schema<RetryPolicyConfig>)
    const normal = restored.list?.find(branch => branch.dict?.['mode']?.value === 'normal')
    const item = normal?.dict?.['retryableCodes']?.inner
    const choices = item?.list?.flatMap((branch): unknown[] => {
      const value: unknown = branch.value
      return branch.type === 'const' ? [value] : []
    })
    expect(choices).toEqual([...RETRY_CODE_CHOICES])
    expect(RETRY_CODE_CHOICES).toEqual(
      Object.keys(LLM_FAILURE_CODES).filter(code => 'retryChoice' in LLM_FAILURE_CODES[code as keyof typeof LLM_FAILURE_CODES]),
    )
    expect(restored({ mode: 'normal', retryableCodes: ['SERVER', 'Overloaded_529'] }))
      .toMatchObject({ retryableCodes: ['SERVER', 'Overloaded_529'] })
    expect(() => restored({ mode: 'normal', retryableCodes: [''] })).toThrow()
    // A connection-loss code joins the default retried set because the same
    // request can reconnect after a weak network drops its stream.
    expect(RETRY_CODE_CHOICES).toContain('STREAM_CLOSED')
    const defaults = resolveRetryPolicy(undefined, 'provider.retryPolicy')
    expect(defaults.mode === 'normal' ? defaults.retryableCodes : []).toContain('STREAM_CLOSED')
  })
})
