/**
 * Durable message-source metadata for workspace memory projection messages.
 *
 * @module @deepseek-ai/dsh-memory-session/source
 */

import { boundContextSummary, createUserMessage } from '@deepseek-ai/dsh-llm'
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

/** Source of a durable workspace memory write-nudge advisory message. */
export interface MemoryNudgeSource {
  /** Producer identity. */
  readonly kind: 'memory'
  /** Advisory context form with a one-line summary. */
  readonly form: 'notice'
  /** Write-nudge phase. */
  readonly phase: 'nudge'
  /** One-line presentation summary. */
  readonly summary: string
  /** Workspace memory identity id the nudge belongs to. */
  readonly identity: string
  /** Accepted top-level user turns counted since the last attributed commit or nudge. */
  readonly turns: number
}

/** Source of a durable read-only recall reminder for one committed memory note. */
export interface MemoryReminderSource {
  /** Producer identity. */
  readonly kind: 'memory'
  /** Reference-context presentation form. */
  readonly form: 'recall'
  /** Recall-reminder phase. */
  readonly phase: 'reminder'
  /** Owning workspace memory identity id of the source note. */
  readonly identity: string
  /** Repository-relative source note path inside that memory identity. */
  readonly path: string
}

/** Source carried by a durable memory projection, write-nudge, or recall-reminder `user/message`. */
export type MemoryMessageSource = MemoryBaselineSource | MemoryUpdateSource | MemoryNudgeSource | MemoryReminderSource

declare module '@deepseek-ai/dsh-llm/types' {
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

/**
 * Build the durable user-role write-nudge advisory for one top-level session.
 * @param input - workspace identity and correlated user-turn count.
 * @returns the sourced user message to enter the step with.
 */
export function memoryNudgeMessage(input: {
  readonly identity: string
  readonly turns: number
}): UserMessage {
  const source: MemoryNudgeSource = {
    kind: 'memory',
    form: 'notice',
    phase: 'nudge',
    summary: boundContextSummary('Memory write reminder'),
    identity: input.identity,
    turns: input.turns,
  }
  const text = [
    '<system-reminder>',
    '<memory-write-reminder>',
    `You have had ${input.turns} accepted user turns without committing workspace memory. `
    + 'If this session produced durable conventions, corrections, decisions, preferences, or reusable lessons, '
    + 'save them now with the memory tool so later sessions can reuse them. Only commit genuine durable knowledge; '
    + 'never store credentials, secrets, or transient task state.',
    '</memory-write-reminder>',
    '</system-reminder>',
  ].join('\n')
  return createUserMessage({
    content: [{ type: 'text', text }],
    source,
  })
}
