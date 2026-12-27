import { describe, expect, it } from 'vitest'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { MessageSource, UserMessage } from '@deepseek-ai/dsh-llm'
import { ContinuationFence } from '../src/continuation-fence.ts'
import type { ContinuationFenceSpec } from '../src/continuation-fence.ts'
import type { Inbox } from '../src/runtime-types.ts'

declare module '@deepseek-ai/dsh-llm/types' {
  interface MessageSourceMap {
    'fence-test': { readonly kind: 'fence-test'; readonly run: string; readonly round: number }
  }
}

interface TestIdentity {
  readonly run: string
  readonly round: number
}

const spec: ContinuationFenceSpec<TestIdentity> = {
  identityOf: source => source.kind === 'fence-test' ? { run: source.run, round: source.round } : undefined,
  sameIdentity: (left, right) => left.run === right.run && left.round === right.round,
  displaced: source => source.kind === 'fence-test' && source.round === 0,
}

/** One reserved attempt source. */
function source(round: number, run = 'run-1'): Extract<MessageSource, { kind: 'fence-test' }> {
  return { kind: 'fence-test', run, round }
}

/** One identified user message. */
function message(round: number, text = `round ${round}`, run = 'run-1'): UserMessage {
  return createUserMessage({ content: [{ type: 'text', text }], source: source(round, run) })
}

/** One ordinary human message. */
function human(text: string): UserMessage {
  return createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } })
}

interface FakeInbox {
  readonly inbox: Pick<Inbox, 'nextStep' | 'nextTurn' | 'prepend'>
  readonly nextStep: UserMessage[]
  readonly nextTurn: UserMessage[]
}

/** A writable structural inbox for restoration assertions. */
function fakeInbox(): FakeInbox {
  const nextStep: UserMessage[] = []
  const nextTurn: UserMessage[] = []
  const inbox: Pick<Inbox, 'nextStep' | 'nextTurn' | 'prepend'> = {
    nextStep,
    nextTurn,
    prepend(target, item) {
      (target === 'next-step' ? nextStep : nextTurn).unshift(item)
    },
  }
  return { inbox, nextStep, nextTurn }
}

/** Reserve and claim one attempt on a fresh fence. */
function claimed(): { fence: ContinuationFence<TestIdentity>; reserved: UserMessage } {
  const fence = new ContinuationFence(spec)
  const reserved = message(1)
  fence.reserve({ run: 'run-1', round: 1 }, reserved)
  fence.trackClaim(reserved)
  return { fence, reserved }
}

describe('ContinuationFence', () => {
  it('reserves one identity and admits only its exact claimed record', () => {
    const fence = new ContinuationFence(spec)
    expect(fence.attempt).toBeUndefined()

    const reserved = message(1)
    fence.reserve({ run: 'run-1', round: 1 }, reserved)
    expect(fence.attempt).toMatchObject({
      identity: { run: 'run-1', round: 1 },
      messageId: reserved.id,
      content: reserved.content,
      phase: 'queued',
      cancelled: false,
      stale: false,
    })
    // A queued reservation is not claimable before the inbox offers it.
    expect(fence.claimable(reserved.content, reserved.source)).toBe(false)

    fence.trackClaim(reserved)
    expect(fence.attempt?.phase).toBe('claimed')
    expect(fence.claimable(reserved.content, reserved.source)).toBe(true)
  })

  it('rejects a claim from another run, another round, or forged content', () => {
    const { fence, reserved } = claimed()

    expect(fence.claimable(reserved.content, source(2))).toBe(false)
    expect(fence.claimable(reserved.content, source(1, 'run-2'))).toBe(false)
    expect(fence.claimable([{ type: 'text', text: 'forged' }], reserved.source)).toBe(false)
    expect(fence.claimable(reserved.content, { kind: 'user' })).toBe(false)
    // No claim yet still fails closed.
    expect(new ContinuationFence(spec).claimable(reserved.content, reserved.source)).toBe(false)
  })

  it('marks a queued attempt stale when competing input joins the next turn', () => {
    const fence = new ContinuationFence(spec)
    const reserved = message(1)
    fence.reserve({ run: 'run-1', round: 1 }, reserved)

    // The reserved record itself never counts as competing input.
    fence.trackInsertion(reserved)
    expect(fence.competing).toBe(false)
    expect(fence.attempt?.stale).toBe(false)

    fence.trackInsertion(human('human joins the batch'))
    expect(fence.competing).toBe(true)
    expect(fence.attempt?.stale).toBe(true)
    expect(fence.claimable(reserved.content, reserved.source)).toBe(false)
  })

  it('keeps a claimed attempt unclaimable after competing input without re-staling it', () => {
    const { fence, reserved } = claimed()
    fence.trackInsertion(human('arrived after the claim'))

    expect(fence.competing).toBe(true)
    expect(fence.attempt?.stale).toBe(false)
    expect(fence.claimable(reserved.content, reserved.source)).toBe(true)
  })

  it('tracks claim, discard, admission, and abort independently', () => {
    const queued = new ContinuationFence(spec)
    const reserved = message(1)
    queued.reserve({ run: 'run-1', round: 1 }, reserved)
    // A queued attempt makes the aborted turn unrelated to this fence.
    expect(queued.trackAbort()).toBe(false)

    const fence = new ContinuationFence(spec)
    fence.reserve({ run: 'run-1', round: 1 }, reserved)
    fence.trackClaim(reserved)
    expect(fence.trackAbort()).toBe(true)
    expect(fence.attempt?.cancelled).toBe(true)

    // Unrelated messages never move the record.
    fence.trackClaim(human('other claim'))
    fence.trackDiscard(human('other discard'))
    fence.trackAdmission(human('other admission').id)
    expect(fence.attempt?.phase).toBe('claimed')
    expect(fence.attempt?.cancelled).toBe(true)

    const discarded = new ContinuationFence(spec)
    discarded.reserve({ run: 'run-1', round: 1 }, reserved)
    discarded.trackDiscard(reserved)
    expect(discarded.attempt?.cancelled).toBe(true)

    const admitted = new ContinuationFence(spec)
    admitted.reserve({ run: 'run-1', round: 1 }, reserved)
    admitted.trackClaim(reserved)
    admitted.trackAdmission(reserved.id)
    expect(admitted.attempt?.phase).toBe('admitted')
    expect(admitted.trackAbort()).toBe(true)

    expect(new ContinuationFence(spec).trackAbort()).toBe(false)
  })

  it('expires the live attempt only when the submitted identity matches', () => {
    const fence = new ContinuationFence(spec)
    const reserved = message(1)
    fence.reserve({ run: 'run-1', round: 1 }, reserved)
    fence.trackClaim(reserved)

    fence.expire(source(2))
    expect(fence.attempt).toMatchObject({ phase: 'claimed', stale: false })

    fence.expire({ kind: 'user' })
    expect(fence.attempt).toBeDefined()

    fence.expire(source(1))
    expect(fence.attempt).toBeUndefined()

    // No live attempt is a no-op.
    fence.expire(source(1))
    expect(fence.attempt).toBeUndefined()
  })

  it('restores displaced claimed messages in original order', () => {
    const { fence, reserved } = claimed()
    const inbox = fakeInbox()
    const restoredA = human('restored A')
    const restoredB = human('restored B')
    const ownContext = createUserMessage({
      content: [{ type: 'text', text: 'own round-zero context' }],
      source: source(0),
    })
    const alreadyStep = human('already queued for the next step')
    const alreadyTurn = human('already queued for the next turn')
    inbox.nextStep.push(alreadyStep)
    inbox.nextTurn.push(alreadyTurn)

    fence.restoreDisplaced(
      inbox.inbox,
      [reserved, restoredA, ownContext, alreadyStep, restoredB, alreadyTurn],
      reserved.id,
    )

    expect(inbox.nextStep.map(item => item.id)).toEqual([
      restoredA.id,
      restoredB.id,
      alreadyStep.id,
    ])
    // The rejected attempt and its own family context are dropped.
    expect(inbox.nextStep.map(item => item.id)).not.toContain(reserved.id)
    expect(inbox.nextStep.map(item => item.id)).not.toContain(ownContext.id)
    expect(inbox.nextTurn.map(item => item.id)).toEqual([alreadyTurn.id])
  })

  it('invalidates the live attempt when the owning plugin unloads', () => {
    const { fence, reserved } = claimed()
    fence.invalidate()

    expect(fence.attempt?.stale).toBe(true)
    expect(fence.claimable(reserved.content, reserved.source)).toBe(false)

    // Clearing is explicit; invalidation retains the record for the driver to settle.
    fence.clear()
    expect(fence.attempt).toBeUndefined()

    expect(() => { new ContinuationFence(spec).invalidate() }).not.toThrow()
  })

  it('resets the attempt and competing input at a lifecycle edge', () => {
    const { fence } = claimed()
    fence.trackInsertion(human('competing input'))
    expect(fence.competing).toBe(true)

    fence.settleCompeting()
    expect(fence.competing).toBe(false)

    fence.trackInsertion(human('competing again'))
    fence.reset()
    expect(fence.competing).toBe(false)
    expect(fence.attempt).toBeUndefined()

    // With no reservation every next-turn insertion is competing input.
    fence.trackInsertion(human('input before reservation'))
    expect(fence.competing).toBe(true)
  })
})
