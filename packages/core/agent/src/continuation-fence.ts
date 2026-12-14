/**
 * Race fence shared by same-session continuation drivers.
 *
 * A continuation driver reserves at most one automatic user message per agent
 * and must prove at every admission point that the message it is about to
 * admit is still that exact reservation. This module owns the reservation
 * record, its inbox claim lifecycle, stale rejection and restoration of the
 * claimed messages a rejection displaced. Drivers supply only their source
 * vocabulary and their own eligibility policy.
 *
 * @module @deepseek-ai/dsh-agent/src/continuation-fence
 */

import { isDeepStrictEqual } from 'node:util'
import type { ContentBlock, MessageId, MessageSource } from '@deepseek-ai/dsh-llm'
import type { UserMessage } from '@deepseek-ai/dsh-session'
import type { Inbox } from './runtime-types.ts'

/** Where one reserved continuation currently is in its agent's inbox. */
export type ContinuationPhase = 'queued' | 'claimed' | 'admitted'

/** One reserved automatic continuation retained until it settles or the agent unloads. */
export interface ContinuationAttempt<Identity> {
  /** The reservation identity this message was queued for. */
  readonly identity: Identity
  /** Identity of the reserved message. */
  readonly messageId: MessageId
  /** Exact reserved content, compared by value at every admission point. */
  readonly content: readonly ContentBlock[]
  /** Where the message currently is in the inbox lifecycle. */
  phase: ContinuationPhase
  /** The owning turn was discarded or aborted. */
  cancelled: boolean
  /** Competing input, a rejected step, or driver teardown invalidated the attempt. */
  stale: boolean
}

/** The driver-owned source vocabulary a {@link ContinuationFence} compares against. */
export interface ContinuationFenceSpec<Identity> {
  /**
   * Return the reservation identity a source names.
   * @param source - a candidate message source.
   * @returns the identity for one of this fence's automatic attempts, or undefined for every other source.
   */
  identityOf(source: MessageSource): Identity | undefined

  /**
   * Compare two reservation identities.
   * @param left - a candidate identity, such as one carried by a claimed message.
   * @param right - the identity currently reserved by the fence.
   * @returns whether both name the same automatic attempt.
   */
  sameIdentity(left: Identity, right: Identity): boolean

  /**
   * Whether a claimed message is this fence's own non-attempt context.
   * @param source - a claimed message source.
   * @returns whether a rejected attempt drops it instead of restoring it to the inbox.
   */
  displaced(source: MessageSource): boolean
}

/**
 * Track one reserved automatic continuation through its agent's inbox.
 *
 * A driver reserves an identity and message before asking the agent to
 * follow up, feeds every inbox and session notification to the matching
 * tracker, and asks {@link claimable} before admitting the claimed message.
 * The fence compares the complete reserved record, so a forged or replaced
 * message with the same identity is rejected, and it keeps a rejection from
 * stranding other claimed input.
 */
export class ContinuationFence<Identity> {
  readonly #spec: ContinuationFenceSpec<Identity>
  #attempt: ContinuationAttempt<Identity> | undefined
  #competing = false

  /**
   * Create an empty fence for one agent lifecycle.
   * @param spec - source vocabulary and identity comparison for this driver's attempts.
   */
  constructor(spec: ContinuationFenceSpec<Identity>) {
    this.#spec = spec
  }

  /** The live reservation, if any. */
  get attempt(): Readonly<ContinuationAttempt<Identity>> | undefined {
    return this.#attempt
  }

  /** Whether unrelated input was inserted while this fence was scheduling. */
  get competing(): boolean {
    return this.#competing
  }

  /**
   * Reserve the single automatic continuation for one identity.
   * @param identity - the reservation identity the queued message carries.
   * @param message - the exact message queued through the agent inbox.
   */
  reserve(identity: Identity, message: UserMessage): void {
    this.#attempt = {
      identity,
      messageId: message.id,
      content: message.content,
      phase: 'queued',
      cancelled: false,
      stale: false,
    }
  }

  /** Drop the live reservation without changing the inbox. */
  clear(): void {
    this.#attempt = undefined
  }

  /** Forget the live reservation and competing input at a lifecycle edge. */
  reset(): void {
    this.#attempt = undefined
    this.#competing = false
  }

  /** Clear the competing-input flag at a quiescence boundary. */
  settleCompeting(): void {
    this.#competing = false
  }

  /**
   * Track one next-turn insertion.
   *
   * The reserved record itself is not competing input. Every other insertion
   * marks this fence as competing and invalidates a reservation that has not
   * been claimed yet, so a mixed batch cannot admit automatic work ahead of
   * the person's message.
   * @param message - the inserted message.
   */
  trackInsertion(message: UserMessage): void {
    if (this.matches(message.content, message.source)) return
    this.#competing = true
    if (this.#attempt?.phase === 'queued') this.#attempt.stale = true
  }

  /**
   * Track the inbox claim of the reserved message.
   * @param message - the claimed message.
   */
  trackClaim(message: UserMessage): void {
    const attempt = this.#attempt
    if (attempt !== undefined && this.matches(message.content, message.source)) attempt.phase = 'claimed'
  }

  /**
   * Track the discard of the reserved message.
   * @param message - the discarded message.
   */
  trackDiscard(message: UserMessage): void {
    const attempt = this.#attempt
    if (attempt !== undefined && this.matches(message.content, message.source)) attempt.cancelled = true
  }

  /**
   * Track the durable admission of the reserved message.
   * @param messageId - identity of the admitted message.
   */
  trackAdmission(messageId: MessageId): void {
    if (this.#attempt?.messageId === messageId) this.#attempt.phase = 'admitted'
  }

  /**
   * Settle an aborted turn.
   * @returns whether a claimed or admitted attempt was cancelled, which the
   * driver must settle; false when this fence owns no work in the turn.
   */
  trackAbort(): boolean {
    const attempt = this.#attempt
    if (attempt === undefined || attempt.phase === 'queued') return false
    attempt.cancelled = true
    return true
  }

  /**
   * Whether one claimed message may enter its step as this fence's attempt.
   *
   * The check is fail-closed: the reservation must still be the claimed
   * attempt, not stale, and carry exactly the reserved content.
   * @param content - claimed message content.
   * @param source - claimed message source.
   * @returns whether the claim is still this fence's exact reservation.
   */
  claimable(content: readonly ContentBlock[], source: MessageSource): boolean {
    const attempt = this.#attempt
    return attempt !== undefined
      && attempt.phase === 'claimed'
      && !attempt.stale
      && this.matches(content, source)
  }

  /**
   * Reject one submitted source as stale.
   *
   * When the source names the live attempt, the fence marks it stale before
   * dropping it so the owning driver can distinguish staleness from an
   * unrelated rejection.
   * @param source - submitted message source.
   */
  expire(source: MessageSource): void {
    const attempt = this.#attempt
    const identity = this.#spec.identityOf(source)
    if (attempt !== undefined && identity !== undefined && this.#spec.sameIdentity(identity, attempt.identity)) {
      attempt.stale = true
      this.#attempt = undefined
    }
  }

  /**
   * Invalidate the live reservation at teardown.
   *
   * The record is retained so the driver can settle a queued or claimed
   * message, but no later admission can accept it.
   */
  invalidate(): void {
    if (this.#attempt !== undefined) this.#attempt.stale = true
  }

  /**
   * Restore claimed messages a rejected attempt displaced.
   *
   * Messages of this fence's own family are dropped with the attempt; every
   * other claimed message is prepended in original order unless it is already
   * queued again.
   * @param inbox - the owning agent's inbox.
   * @param messages - complete claimed batch for the rejected step.
   * @param submittedId - identity of the rejected attempt's message.
   */
  restoreDisplaced(
    inbox: Pick<Inbox, 'nextStep' | 'nextTurn' | 'prepend'>,
    messages: readonly UserMessage[],
    submittedId: MessageId,
  ): void {
    const retained = messages.filter(message => message.id !== submittedId
      && !this.#spec.displaced(message.source))
    for (const message of retained.toReversed()) {
      if (inbox.nextStep.some(candidate => candidate.id === message.id)
        || inbox.nextTurn.some(candidate => candidate.id === message.id)) continue
      inbox.prepend('next-step', message)
    }
  }

  /** Whether a message is exactly the live reserved attempt. */
  private matches(content: readonly ContentBlock[], source: MessageSource): boolean {
    const attempt = this.#attempt
    if (attempt === undefined) return false
    const identity = this.#spec.identityOf(source)
    return identity !== undefined
      && this.#spec.sameIdentity(identity, attempt.identity)
      && isDeepStrictEqual(content, attempt.content)
  }
}
