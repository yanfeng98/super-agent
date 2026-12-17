/**
 * Durable message-source metadata for workspace memory projection messages.
 *
 * @module @deepseek-ai/dsh-memory-session/source
 */

import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import type { MemoryBaselineReason, MemoryProjectionPlan } from '@deepseek-ai/dsh-memory'

/** Source of a baseline memory projection pinned to one committed revision. */
export interface MemoryBaselineSource {
  /** Producer identity. */
  readonly kind: 'memory'
  /** Reference-context presentation form. */
  readonly form: 'recall'
  /** Projection phase. */
  readonly phase: 'baseline'
  /** Workspace memory identity id the baseline belongs to. */
  readonly identity: string
  /** Committed revision the baseline pins. */
  readonly revision: string
  /** Present when the previous pin was unavailable and a reset baseline was sent. */
  readonly reset?: true
  /** Why this baseline was emitted. */
  readonly reason: MemoryBaselineReason
}

/** Source of a coalesced update from one pinned revision to current `HEAD`. */
export interface MemoryUpdateSource {
  /** Producer identity. */
  readonly kind: 'memory'
  /** Reference-context presentation form. */
  readonly form: 'recall'
  /** Projection phase. */
  readonly phase: 'update'
  /** Workspace memory identity id the update belongs to. */
  readonly identity: string
  /** Previously pinned revision the update starts from. */
  readonly fromRevision: string
  /** Current committed revision the update advances the pin to. */
  readonly revision: string
}

/** Source carried by a durable memory projection `user/message`. */
export type MemoryMessageSource = MemoryBaselineSource | MemoryUpdateSource

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    /** Committed workspace memory baseline or coalesced update projection. */
    memory: MemoryMessageSource
  }
}

/**
 * Build the durable user-role message for one memory projection plan.
 * @param plan - compiled baseline or update plan.
 * @returns the sourced user message to enter the step with.
 */
export function memoryProjectionMessage(
  plan: Extract<MemoryProjectionPlan, { kind: 'baseline' | 'update' }>,
): UserMessage {
  let source: MemoryMessageSource
  if (plan.kind === 'baseline') {
    const baseline: MemoryBaselineSource = {
      kind: 'memory',
      form: 'recall',
      phase: 'baseline',
      identity: plan.identity.id,
      revision: plan.revision,
      reason: plan.reason,
    }
    source = plan.reset ? { ...baseline, reset: true } : baseline
  } else {
    source = {
      kind: 'memory',
      form: 'recall',
      phase: 'update',
      identity: plan.identity.id,
      fromRevision: plan.fromRevision,
      revision: plan.revision,
    }
  }
  return createUserMessage({
    content: [{ type: 'text', text: plan.text }],
    source,
  })
}
