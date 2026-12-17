/**
 * Host-only session projection of the recorded memory pin and accepted
 * compaction position derived from committed session events.
 *
 * @module @deepseek-ai/dsh-memory-session/context-projection
 */

import { z as zod } from 'zod'
import type { ZodType } from 'zod'
import type {} from '@deepseek-ai/dsh-compaction'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import type { MemoryPinnedRevision } from '@deepseek-ai/dsh-memory'
import type {} from './source.ts'

/** Host-only projection state tracking the recorded memory pin and compaction mark. */
export interface MemoryContextProjectionState {
  /** Memory identity id recorded by the latest baseline or update, or null before one. */
  readonly identity: string | null
  /** Committed revision recorded by the latest baseline or update, or null before one. */
  readonly revision: string | null
  /** Session sequence of the latest baseline or update message, or null before one. */
  readonly pinnedSeq: number | null
  /** Session sequence of the latest accepted compaction end, or null before one. */
  readonly acceptedCompactionSeq: number | null
}

const memoryContextStateSchema: ZodType<MemoryContextProjectionState> = zod.object({
  identity: zod.string().nullable(),
  revision: zod.string().nullable(),
  pinnedSeq: zod.number().int().nonnegative().nullable(),
  acceptedCompactionSeq: zod.number().int().nonnegative().nullable(),
}).strict()

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function memoryPinFromSource(source: unknown): MemoryPinnedRevision | undefined {
  if (!isRecord(source) || source['kind'] !== 'memory') return undefined
  const phase = source['phase']
  if (phase !== 'baseline' && phase !== 'update') return undefined
  const identity = source['identity']
  const revision = source['revision']
  if (typeof identity !== 'string' || identity === '' || typeof revision !== 'string' || revision === '') {
    return undefined
  }
  return { identity, revision }
}

/**
 * Derive the recorded pin from a projection state.
 * @param state - current host-only projection state.
 * @returns the recorded identity and revision, or null before any projection message.
 */
export function pinnedOf(state: MemoryContextProjectionState): MemoryPinnedRevision | null {
  if (state.identity === null || state.revision === null) return null
  return { identity: state.identity, revision: state.revision }
}

/**
 * Whether an accepted compaction followed the latest recorded projection pin.
 * @param state - current host-only projection state.
 * @returns true when the next request needs a fresh baseline at current `HEAD`.
 */
export function needsFreshBaseline(state: MemoryContextProjectionState): boolean {
  return state.acceptedCompactionSeq !== null
    && (state.pinnedSeq === null || state.acceptedCompactionSeq > state.pinnedSeq)
}

/** Host-only projection definition folded over committed session events. */
export const memoryContextProjectionDefinition = {
  key: 'memoryContext',
  stateSchema: memoryContextStateSchema,
  init: (): MemoryContextProjectionState => ({
    identity: null,
    revision: null,
    pinnedSeq: null,
    acceptedCompactionSeq: null,
  }),
  apply: (state: MemoryContextProjectionState, event): MemoryContextProjectionState => {
    if (event.type === 'user/message') {
      const pin = memoryPinFromSource(event.data.source)
      if (pin === undefined) return state
      return {
        identity: pin.identity,
        revision: pin.revision,
        pinnedSeq: event.seq,
        acceptedCompactionSeq: state.acceptedCompactionSeq,
      }
    }
    if (event.type === 'compaction/end' && event.data.error === undefined) {
      return { ...state, acceptedCompactionSeq: event.seq }
    }
    return state
  },
  stateVersion: 1,
} satisfies ProjectionDefinition<'memoryContext', MemoryContextProjectionState>
