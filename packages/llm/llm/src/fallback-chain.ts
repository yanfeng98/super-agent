/**
 * Fallback-chain configuration values, validation, and resolved catalog views.
 *
 * Chains are stored in the LLM plugin's `fallbackChains` settings field. Every
 * stored chain carries a stable identifier, a display name, at least two
 * distinct provider/model entries, and an optional per-entry retry limit.
 * Runtime and model pickers read resolved chains from the same catalog.
 *
 * @module @deepseek-ai/dsh-llm/fallback-chain
 */

import { FallbackChainId, ReasoningEffortId } from './brand.ts'

/** One configured fallback entry before validation and resolution. */
export interface FallbackChainEntrySpec {
  /** Registered provider route. */
  provider: string
  /** Provider-owned model id. */
  model: string
  /** Optional adapter-owned reasoning effort; omission uses the destination default. */
  reasoningEffort?: string | undefined
}

/** One configured fallback chain before validation and resolution. */
export interface FallbackChainSpec {
  /** Stable chain identifier; a rename keeps it unchanged. */
  id: string
  /** Display name shown in settings and selectors. */
  name: string
  /** Ordered entries, first choice first. */
  entries: readonly FallbackChainEntrySpec[]
  /** Optional per-entry retry limit before switching to the next entry. */
  retryLimit?: number | undefined
}

/** Machine-readable reason one configured fallback field is refused. */
export type FallbackChainIssueCode =
  | 'id-required'
  | 'id-duplicate'
  | 'name-required'
  | 'name-duplicate'
  | 'retry-limit-invalid'
  | 'entries-minimum'
  | 'provider-required'
  | 'model-required'
  | 'reasoning-effort-blank'
  | 'entry-duplicate'

/** One refused fallback-chain field with its location in the configured list. */
export interface FallbackChainIssue {
  /** Zero-based chain position in the configured list. */
  readonly chainIndex: number
  /** Refused field of the chain. */
  readonly field: 'id' | 'name' | 'retryLimit' | 'entries' | 'entry'
  /** Zero-based entry position for an entry field issue. */
  readonly entryIndex?: number
  /** Refused field inside the entry for an entry field issue. */
  readonly entryField?: 'provider' | 'model' | 'reasoningEffort'
  /** Stable issue code for surfaces that localize their own copy. */
  readonly code: FallbackChainIssueCode
  /** English diagnostic naming the refused value for logs and Host errors. */
  readonly message: string
}

/** One resolved fallback entry ready for runtime and selectors. */
export interface FallbackChainEntry {
  /** Registered provider route. */
  readonly provider: string
  /** Provider-owned model id. */
  readonly model: string
  /** Adapter-owned reasoning effort; omission uses the destination default. */
  readonly reasoningEffort?: ReasoningEffortId
}

/** One resolved fallback chain exposed by the shared chain catalog. */
export interface FallbackChain {
  /** Stable chain identifier. */
  readonly id: FallbackChainId
  /** Display name shown to the user. */
  readonly name: string
  /** Ordered entries, first choice first. */
  readonly entries: readonly FallbackChainEntry[]
  /** Optional per-entry retry limit before switching to the next entry. */
  readonly retryLimit?: number
}

/**
 * A durable model choice that selects one named fallback chain instead of an
 * ordinary provider/model route. The discriminant keeps chain selections
 * distinct from ordinary model selections in durable records and wire values.
 */
export interface FallbackChainChoice {
  /** Discriminant separating a chain choice from an ordinary model selection. */
  readonly kind: 'fallback-chain'
  /** Stable identifier of the selected fallback chain. */
  readonly chainId: FallbackChainId
}

/**
 * Whether a model choice or wire value names a fallback chain.
 * @param value - candidate model choice or untyped wire value.
 * @returns whether the value carries the fallback-chain discriminant.
 */
export function isFallbackChainChoice(value: unknown): value is FallbackChainChoice {
  return typeof value === 'object' && value !== null && Reflect.get(value, 'kind') === 'fallback-chain'
}

function trimmed(value: string): string {
  return value.trim()
}

/**
 * Validate configured fallback chains at write and load boundaries.
 * @param chains - configured chains in display order.
 * @returns every refused field, in chain and entry order; empty when valid.
 */
export function validateFallbackChains(chains: readonly FallbackChainSpec[]): FallbackChainIssue[] {
  const issues: FallbackChainIssue[] = []
  const seenIds = new Map<string, number>()
  const seenNames = new Map<string, number>()
  chains.forEach((chain, chainIndex) => {
    const id = trimmed(chain.id)
    if (id.length === 0) {
      issues.push({
        chainIndex, field: 'id', code: 'id-required',
        message: `chain ${String(chainIndex + 1)} identifier must not be blank`,
      })
    } else {
      const duplicate = seenIds.get(id)
      if (duplicate !== undefined) {
        issues.push({
          chainIndex, field: 'id', code: 'id-duplicate',
          message: `chain ${String(chainIndex + 1)} identifier "${id}" is already used by chain ${String(duplicate + 1)}`,
        })
      } else {
        seenIds.set(id, chainIndex)
      }
    }
    const name = trimmed(chain.name)
    if (name.length === 0) {
      issues.push({
        chainIndex, field: 'name', code: 'name-required',
        message: `chain ${String(chainIndex + 1)} name must not be blank`,
      })
    } else {
      const duplicate = seenNames.get(name)
      if (duplicate !== undefined) {
        issues.push({
          chainIndex, field: 'name', code: 'name-duplicate',
          message: `chain ${String(chainIndex + 1)} name "${name}" is already used by chain ${String(duplicate + 1)}`,
        })
      } else {
        seenNames.set(name, chainIndex)
      }
    }
    if (chain.retryLimit !== undefined
      && (!Number.isSafeInteger(chain.retryLimit) || chain.retryLimit < 0)) {
      issues.push({
        chainIndex, field: 'retryLimit', code: 'retry-limit-invalid',
        message: `chain ${String(chainIndex + 1)} retry limit must be a non-negative integer`,
      })
    }
    if (chain.entries.length < 2) {
      issues.push({
        chainIndex, field: 'entries', code: 'entries-minimum',
        message: `chain ${String(chainIndex + 1)} needs at least two distinct provider/model entries`,
      })
    }
    const seenEntries = new Map<string, number>()
    chain.entries.forEach((entry, entryIndex) => {
      const provider = trimmed(entry.provider)
      const model = trimmed(entry.model)
      if (provider.length === 0) {
        issues.push({
          chainIndex, field: 'entry', entryIndex, entryField: 'provider', code: 'provider-required',
          message: `chain ${String(chainIndex + 1)} entry ${String(entryIndex + 1)} provider must not be blank`,
        })
      }
      if (model.length === 0) {
        issues.push({
          chainIndex, field: 'entry', entryIndex, entryField: 'model', code: 'model-required',
          message: `chain ${String(chainIndex + 1)} entry ${String(entryIndex + 1)} model must not be blank`,
        })
      }
      if (entry.reasoningEffort !== undefined && trimmed(entry.reasoningEffort).length === 0) {
        issues.push({
          chainIndex, field: 'entry', entryIndex, entryField: 'reasoningEffort', code: 'reasoning-effort-blank',
          message: `chain ${String(chainIndex + 1)} entry ${String(entryIndex + 1)} reasoning effort must not be blank when set`,
        })
      }
      if (provider.length > 0 && model.length > 0) {
        const key = JSON.stringify([provider, model])
        const duplicate = seenEntries.get(key)
        if (duplicate !== undefined) {
          issues.push({
            chainIndex, field: 'entry', entryIndex, entryField: 'model', code: 'entry-duplicate',
            message: `chain ${String(chainIndex + 1)} entry ${String(entryIndex + 1)} repeats the provider/model pair of entry ${String(duplicate + 1)}`,
          })
        } else {
          seenEntries.set(key, entryIndex)
        }
      }
    })
  })
  return issues
}

/**
 * Render validation issues as one Host diagnostic string.
 * @param issues - validation issues to describe.
 * @returns a single-line diagnostic naming every refused field.
 */
export function formatFallbackChainIssues(issues: readonly FallbackChainIssue[]): string {
  return issues.map((issue) => {
    const where = issue.field === 'entry'
      ? `chain ${String(issue.chainIndex + 1)} entry ${String((issue.entryIndex ?? 0) + 1)} ${issue.entryField ?? ''}`.trimEnd()
      : `chain ${String(issue.chainIndex + 1)} ${issue.field}`
    return `${where}: ${issue.message}`
  }).join('; ')
}

/**
 * Validate and resolve configured chains into detached catalog values.
 * @param chains - configured chains in display order.
 * @returns detached resolved chains; throws when any field is invalid.
 */
export function resolveFallbackChains(chains: readonly FallbackChainSpec[]): FallbackChain[] {
  const issues = validateFallbackChains(chains)
  if (issues.length > 0) {
    throw new Error(`invalid fallback chains: ${formatFallbackChainIssues(issues)}`)
  }
  return chains.map(chain => ({
    id: FallbackChainId(trimmed(chain.id)),
    name: trimmed(chain.name),
    entries: chain.entries.map((entry) => {
      const effort = entry.reasoningEffort === undefined ? undefined : trimmed(entry.reasoningEffort)
      return {
        provider: trimmed(entry.provider),
        model: trimmed(entry.model),
        ...effort === undefined ? {} : { reasoningEffort: ReasoningEffortId(effort) },
      }
    }),
    ...chain.retryLimit === undefined ? {} : { retryLimit: chain.retryLimit },
  }))
}
