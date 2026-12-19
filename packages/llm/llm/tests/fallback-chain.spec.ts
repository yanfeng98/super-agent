/** Fallback-chain validation, resolved catalog views, and settings persistence. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime, {
  FallbackChainId, ReasoningEffortId,
  formatFallbackChainIssues, isAvailabilityFailureCode, isQuotaFailureCode,
  resolveFallbackChains, validateFallbackChains,
} from '@deepseek-ai/dsh-llm'
import type { FallbackChainSpec } from '@deepseek-ai/dsh-llm'

function llmOptions(chains: readonly FallbackChainSpec[]) {
  return {
    fallbackChains: chains.map(chain => ({
      id: chain.id,
      name: chain.name,
      entries: chain.entries.map(entry => ({
        provider: entry.provider,
        model: entry.model,
        ...entry.reasoningEffort === undefined ? {} : { reasoningEffort: entry.reasoningEffort },
      })),
      ...chain.retryLimit === undefined ? {} : { retryLimit: chain.retryLimit },
    })),
  }
}
import { configurationFixture } from '../../../settings/settings/tests/configuration-fixture.ts'

function chain(overrides: Partial<FallbackChainSpec> = {}): FallbackChainSpec {
  return {
    id: 'primary',
    name: 'Primary',
    entries: [
      { provider: 'deepseek-official', model: 'deepseek-chat' },
      { provider: 'openai', model: 'gpt-5', reasoningEffort: 'high' },
    ],
    ...overrides,
  }
}

describe('fallback failure classification', () => {
  it.each([
    'RATE_LIMIT',
    'QUOTA',
    'ACCOUNT_QUOTA',
    'HTTP_402',
    'SERVER',
    'TIMEOUT',
    'TRANSPORT',
    'STREAM_CLOSED',
    'HTTP_429',
    'HTTP_500',
    'HTTP_503',
    'HTTP_599',
    'SERVICE_UNAVAILABLE',
  ])('treats %s as an availability failure', (code) => {
    expect(isAvailabilityFailureCode(code)).toBe(true)
  })

  it.each([
    'ABORTED',
    'AUTH',
    'CONTENT_REFUSED',
    'CONTEXT_WINDOW_EXCEEDED',
    'EMPTY_RESPONSE',
    'HTTP_400',
    'HTTP_401',
    'HTTP_403',
    'HTTP_404',
    'HTTP_408',
    'INVALID_CREDENTIAL',
    'INVALID_REQUEST',
    'INVALID_RESPONSE',
    'INVALID_TOOL_ARGUMENTS',
    'MALFORMED_RESPONSE',
    'MODEL_SWITCH_COMPACTION_FAILED',
    'MODEL_UNSUPPORTED',
    'MISSING_CREDENTIAL',
    'NO_ADAPTER',
    'PI_AI_ERROR',
    'UNKNOWN_MODEL',
  ])('does not treat %s as an availability failure', (code) => {
    expect(isAvailabilityFailureCode(code)).toBe(false)
  })

  it.each(['QUOTA', 'ACCOUNT_QUOTA', 'HTTP_402'])('treats %s as quota exhaustion', (code) => {
    expect(isQuotaFailureCode(code)).toBe(true)
  })

  it.each(['RATE_LIMIT', 'HTTP_429', 'SERVER', 'HTTP_503', 'TIMEOUT', 'TRANSPORT', 'STREAM_CLOSED', 'AUTH'])(
    'does not treat %s as quota exhaustion', (code) => {
      expect(isQuotaFailureCode(code)).toBe(false)
    },
  )
})

describe('fallback-chain validation', () => {
  it('accepts distinct ordered entries with optional effort and retry limit', () => {
    expect(validateFallbackChains([chain({ retryLimit: 2 })])).toEqual([])
  })

  it('refuses fewer than two entries and duplicate provider/model pairs', () => {
    expect(validateFallbackChains([chain({ entries: [{ provider: 'a', model: 'm' }] })])).toMatchObject([
      { chainIndex: 0, field: 'entries', code: 'entries-minimum' },
    ])
    expect(validateFallbackChains([chain({
      entries: [
        { provider: 'a', model: 'm' },
        { provider: ' a ', model: ' m ' },
      ],
    })])).toMatchObject([
      { chainIndex: 0, field: 'entry', entryIndex: 1, entryField: 'model', code: 'entry-duplicate' },
    ])
  })

  it('allows the same model on two different providers', () => {
    expect(validateFallbackChains([chain({
      entries: [
        { provider: 'a', model: 'same' },
        { provider: 'b', model: 'same' },
      ],
    })])).toEqual([])
  })

  it('refuses blank identifiers, names, providers, models, and efforts', () => {
    const issues = validateFallbackChains([
      chain({ id: '  ', name: '', entries: [{ provider: ' ', model: '' }, { provider: 'b', model: 'm', reasoningEffort: ' ' }] }),
    ])
    expect(issues.map(issue => issue.code)).toEqual([
      'id-required',
      'name-required',
      'provider-required',
      'model-required',
      'reasoning-effort-blank',
    ])
    expect(formatFallbackChainIssues(issues)).toContain('chain 1 entry 1 provider')
  })

  it('requires unique chain identifiers and display names', () => {
    const issues = validateFallbackChains([
      chain(),
      chain({ id: ' primary ', entries: [{ provider: 'other', model: 'one' }, { provider: 'other', model: 'two' }] }),
    ])
    expect(issues).toMatchObject([
      { chainIndex: 1, field: 'id', code: 'id-duplicate' },
      { chainIndex: 1, field: 'name', code: 'name-duplicate' },
    ])
  })

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])('refuses invalid retry limit %s', (retryLimit) => {
    expect(validateFallbackChains([chain({ retryLimit })])).toMatchObject([
      { chainIndex: 0, field: 'retryLimit', code: 'retry-limit-invalid' },
    ])
  })

  it('accepts a zero retry limit', () => {
    expect(validateFallbackChains([chain({ retryLimit: 0 })])).toEqual([])
  })
})

describe('resolveFallbackChains', () => {
  it('returns detached branded chains with trimmed fields and omitted optional values', () => {
    const input = [chain({
      id: ' primary ',
      name: ' Primary chain ',
      retryLimit: 3,
      entries: [
        { provider: ' deepseek-official ', model: ' deepseek-chat ' },
        { provider: ' openai ', model: ' gpt-5 ', reasoningEffort: ' high ' },
      ],
    })]
    const resolved = resolveFallbackChains(input)
    expect(resolved).toEqual([{
      id: FallbackChainId('primary'),
      name: 'Primary chain',
      retryLimit: 3,
      entries: [
        { provider: 'deepseek-official', model: 'deepseek-chat' },
        { provider: 'openai', model: 'gpt-5', reasoningEffort: ReasoningEffortId('high') },
      ],
    }])
    input[0]!.entries[0]!.model = 'changed'
    expect(resolved[0]!.entries[0]!.model).toBe('deepseek-chat')
  })

  it('omits an absent retry limit', () => {
    expect(resolveFallbackChains([chain()])[0]).not.toHaveProperty('retryLimit')
  })

  it('throws with field diagnostics for an invalid chain', () => {
    expect(() => resolveFallbackChains([chain({ id: '' })])).toThrow('chain 1 id: chain 1 identifier must not be blank')
  })
})

describe('LlmRuntime fallback-chain configuration', () => {
  it('loads stored chains into the shared catalog and reads them by stable id', async () => {
    const ctx = new Context()
    try {
      await ctx.plugin(LlmRuntime, llmOptions([chain({ retryLimit: 1 })]))
      const chains = ctx.llm.listFallbackChains()
      expect(chains).toEqual([{
        id: FallbackChainId('primary'),
        name: 'Primary',
        retryLimit: 1,
        entries: [
          { provider: 'deepseek-official', model: 'deepseek-chat' },
          { provider: 'openai', model: 'gpt-5', reasoningEffort: ReasoningEffortId('high') },
        ],
      }])
      expect(ctx.llm.getFallbackChain('primary')).toEqual(chains[0])
      expect(ctx.llm.getFallbackChain('missing')).toBeUndefined()
      // Every read returns a detached copy.
      expect(ctx.llm.listFallbackChains()).not.toBe(chains)
      expect(ctx.llm.getFallbackChain('primary')).toEqual(chains[0])
      expect(ctx.llm.getFallbackChain('primary')).not.toBe(chains[0])
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('fails activation loud when the stored configuration is invalid', async () => {
    const ctx = new Context()
    try {
      await expect(ctx.plugin(LlmRuntime, llmOptions([chain({ entries: [] })])))
        .rejects.toThrow('needs at least two distinct provider/model entries')
    } finally {
      await ctx.fiber.dispose()
    }
  })
})

describe('fallback-chain settings persistence', () => {
  it('persists live edits through the settings document and rejects invalid writes', async () => {
    const { ctx, profile } = await configurationFixture({
      hmr: false,
      rows: [{ id: 'llm-chains', name: 'cordis:llm', config: { fallbackChains: [chain()] } }],
      builtins: { llm: LlmRuntime },
    })
    const entry = [...ctx.loader.entries()].find(row => row.options.id === 'llm-chains')!
    const fiber = entry.fiber
    const edited = [chain({ id: 'primary', name: 'Renamed', retryLimit: 0 })]
    await ctx.settings.mutate('llm-chains', [{ op: 'set', path: ['fallbackChains'], value: edited }], undefined)
    expect(entry.fiber).toBe(fiber)
    expect(ctx.llm.getFallbackChain('primary')).toMatchObject({ name: 'Renamed', retryLimit: 0 })
    expect(ctx.settings.describe().find(row => row.ns === 'llm-chains')).toMatchObject({
      ns: 'llm-chains',
      value: { fallbackChains: edited },
    })

    const before = readFileSync(profile.patchPath, 'utf8')
    const invalid = [chain({ retryLimit: -1 })]
    await expect(ctx.settings.mutate('llm-chains', [{ op: 'set', path: ['fallbackChains'], value: invalid }], undefined))
      .rejects.toThrow('retry limit must be a non-negative integer')
    expect(readFileSync(profile.patchPath, 'utf8')).toBe(before)
    expect(ctx.llm.getFallbackChain('primary')).toMatchObject({ name: 'Renamed', retryLimit: 0 })

    const duplicate = [
      chain({ id: 'first', entries: [{ provider: 'a', model: 'one' }, { provider: 'a', model: 'two' }] }),
      chain({ id: 'first', name: 'Other', entries: [{ provider: 'b', model: 'one' }, { provider: 'b', model: 'two' }] }),
    ]
    await expect(ctx.settings.mutate('llm-chains', [{ op: 'set', path: ['fallbackChains'], value: duplicate }], undefined))
      .rejects.toThrow('already used by chain 1')
  })
})
