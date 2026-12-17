/**
 * Host-only session projection of the recall shown-path ledger and delivery
 * cadence derived from committed memory reminder messages.
 *
 * @module @deepseek-ai/dsh-memory-automation/recall/ledger
 */

import { z as zod } from 'zod'
import type { ZodType } from 'zod'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'

/** One committed recall reminder recorded in the shown ledger. */
export interface RecallLedgerEntry {
  /** Identity-qualified note key (`identity\0path`). */
  readonly key: string
  /** Workspace memory identity id that owns the note. */
  readonly identity: string
  /** Repository-relative source note path. */
  readonly path: string
  /** Session event time in Unix epoch milliseconds. */
  readonly time: number
  /** Committed session event sequence of the reminder message. */
  readonly seq: number
}

/** Host-only recall ledger state folded from committed session events. */
export interface MemoryRecallLedgerState {
  /** Reminder messages delivered in session order. */
  readonly entries: readonly RecallLedgerEntry[]
}

const ledgerEntrySchema: ZodType<RecallLedgerEntry> = zod.object({
  key: zod.string().min(1),
  identity: zod.string().min(1),
  path: zod.string().min(1),
  time: zod.number().int().nonnegative(),
  seq: zod.number().int().nonnegative(),
}).strict()

const memoryRecallLedgerStateSchema: ZodType<MemoryRecallLedgerState> = zod.object({
  entries: zod.array(ledgerEntrySchema),
}).strict()

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Identity-qualified ledger key for one committed memory note.
 * @param identity - workspace memory identity id.
 * @param path - repository-relative note path.
 * @returns the ledger key.
 */
export function recallLedgerKey(identity: string, path: string): string {
  return `${identity}\0${path}`
}

/**
 * Derive shown identity-qualified note keys from the ledger state.
 * @param state - current host-only ledger state.
 * @returns set of shown keys.
 */
export function recallShownKeys(state: MemoryRecallLedgerState): Set<string> {
  return new Set(state.entries.map(entry => entry.key))
}

/**
 * Derive delivery times of committed reminders from the ledger state.
 * @param state - current host-only ledger state.
 * @returns reminder delivery timestamps in toast order.
 */
export function recallDeliveredTimes(state: MemoryRecallLedgerState): number[] {
  return state.entries.map(entry => entry.time)
}

/** Host-only projection definition folding committed recall reminder messages. */
export const memoryRecallLedgerProjectionDefinition = {
  key: 'memoryRecallLedger',
  stateSchema: memoryRecallLedgerStateSchema,
  init: (): MemoryRecallLedgerState => ({ entries: [] }),
  apply: (state: MemoryRecallLedgerState, event): MemoryRecallLedgerState => {
    if (event.type !== 'user/message') return state
    const source: unknown = event.data.source
    if (!isRecord(source) || source['kind'] !== 'memory' || source['phase'] !== 'reminder') return state
    const identity = source['identity']
    const path = source['path']
    if (typeof identity !== 'string' || identity === ''
      || typeof path !== 'string' || path === '') {
      return state
    }
    return {
      entries: [
        ...state.entries,
        {
          key: recallLedgerKey(identity, path),
          identity,
          path,
          time: event.time,
          seq: event.seq,
        },
      ],
    }
  },
  stateVersion: 1,
} satisfies ProjectionDefinition<'memoryRecallLedger', MemoryRecallLedgerState>
