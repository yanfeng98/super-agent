/** In-place edit target validation and inbox-preserving log rewrite. */
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { AttachmentId } from '@deepseek-ai/dsh-attachment/types'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { MessageId } from '@deepseek-ai/dsh-llm'
import {
  SessionLogOffset,
  type Session,
  type SessionEvent,
  type SessionId,
  type UserMessage,
} from '@deepseek-ai/dsh-session'
import { MemorySessionDataService, createLiveSession } from '@deepseek-ai/dsh-agent-loop-testkit'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SessionStore from '@deepseek-ai/dsh-session-store'
import { afterEach, describe, expect, it } from 'vitest'
import { buildEditReplacement, locateEditTarget } from '../src/edit.ts'

const contexts: Context[] = []

afterEach(async () => {
  await Promise.all(contexts.splice(0).map(ctx => ctx.fiber.dispose()))
})

async function context(): Promise<Context> {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(SessionStore)
  await ctx.plugin(MemorySessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  return ctx
}

const sid = (id: string): SessionId => brandString<SessionId>(id)

function text(content: string): UserMessage {
  return createUserMessage({ content: [{ type: 'text', text: content }], source: { kind: 'user' } })
}

function image(): UserMessage {
  return createUserMessage({
    content: [{
      type: 'image',
      attachment: { attachmentId: brandString<AttachmentId>('att-1'), mediaType: 'image/png', bytes: 1, width: 1, height: 1 },
    }],
    source: { kind: 'user' },
  })
}

/** Append one planned Turn whose opener was queued and then claimed after `turn/start`. */
function turn(session: Session, turnNumber: number, message: UserMessage): void {
  session.append('agent/inbox/spliced', { target: 'next-turn', start: 0, inserted: [message] })
  session.append('turn/start', { turn: turnNumber })
  session.append('agent/inbox/spliced', { target: 'next-turn', start: 0, removedCount: 1, inserted: [] })
  session.append('step/start', { turn: turnNumber, step: 1 })
  session.append('user/message', message, { surfaceOp: 'append' })
  session.append('turn/end', { turn: turnNumber, reason: { kind: 'completed' } })
}

/** The first user message a log records. */
function openerOf(events: readonly SessionEvent[]): UserMessage {
  const event = events.find(entry => entry.type === 'user/message')
  if (event === undefined || event.type !== 'user/message') throw new Error('fixture log has no user message')
  return event.data
}

describe('locateEditTarget', () => {
  it('accepts the plain-text user message that opened its Turn and returns that Turn start', async () => {
    const ctx = await context()
    const session = await createLiveSession(ctx, { id: sid('target') })
    const opener = text('first question')
    turn(session, 1, opener)
    const events = await session.readEvents()

    const target = locateEditTarget(events, opener.id, 0)

    expect(events[target.turnStartSeq]?.type).toBe('turn/start')
    expect(events[target.turnStartSeq]?.seq).toBe(1)
  })

  it('refuses unknown, non-opening, replaced, empty and image-bearing messages', async () => {
    const ctx = await context()
    const session = await createLiveSession(ctx, { id: sid('refusals') })
    const first = text('first question')
    turn(session, 1, first)
    const opener = text('second opener')
    const steering = text('steering context')
    session.append('agent/inbox/spliced', { target: 'next-turn', start: 0, inserted: [opener] })
    session.append('agent/inbox/spliced', { target: 'next-step', start: 0, inserted: [steering] })
    session.append('turn/start', { turn: 2 })
    session.append('agent/inbox/spliced', { target: 'next-step', start: 0, removedCount: 1, inserted: [] })
    session.append('agent/inbox/spliced', { target: 'next-turn', start: 0, removedCount: 1, inserted: [] })
    session.append('step/start', { turn: 2, step: 1 })
    const steeringEvent = session.append('user/message', steering, { surfaceOp: 'append' })
    session.append('user/message', opener, { surfaceOp: 'append' })
    const replacement = text('compacted replacement')
    session.append('user/message', replacement, {
      surfaceOp: { op: 'replace', startSeq: steeringEvent.seq, endSeq: steeringEvent.seq },
      sourceEventSeqs: [steeringEvent.seq],
    })
    session.append('turn/end', { turn: 2, reason: { kind: 'completed' } })
    const empty = createUserMessage({ content: [], source: { kind: 'user' } })
    session.append('turn/start', { turn: 3 })
    session.append('step/start', { turn: 3, step: 1 })
    session.append('user/message', empty, { surfaceOp: 'append' })
    session.append('turn/end', { turn: 3, reason: { kind: 'completed' } })
    const picture = image()
    session.append('turn/start', { turn: 4 })
    session.append('step/start', { turn: 4, step: 1 })
    session.append('user/message', picture, { surfaceOp: 'append' })
    session.append('turn/end', { turn: 4, reason: { kind: 'completed' } })
    const events = await session.readEvents()

    expect(() => locateEditTarget(events, brandString<MessageId>('missing'), 0)).toThrow('not-found')
    expect(() => locateEditTarget(events, steering.id, 0)).toThrow('not-turn-opener')
    expect(() => locateEditTarget(events, replacement.id, 0)).toThrow('replaced')
    expect(() => locateEditTarget(events, empty.id, 0)).toThrow('empty-content')
    expect(() => locateEditTarget(events, picture.id, 0)).toThrow('non-text-content')
  })

  it('refuses a message inside a fork-inherited prefix', async () => {
    const ctx = await context()
    const parent = await createLiveSession(ctx, { id: sid('parent') })
    const inherited = text('parent question')
    turn(parent, 1, inherited)
    const seed = await parent.readEvents()
    const child = await createLiveSession(ctx, {
      id: sid('child'),
      seed,
      inheritedEventCount: SessionLogOffset(seed.length),
      meta: { isSeeded: true, parentSession: parent.id },
    })
    const own = text('own question')
    child.append('turn/start', { turn: 2 })
    child.append('agent/inbox/spliced', { target: 'next-turn', start: 0, inserted: [own] })
    child.append('agent/inbox/spliced', { target: 'next-turn', start: 0, removedCount: 1, inserted: [] })
    child.append('step/start', { turn: 2, step: 1 })
    child.append('user/message', own, { surfaceOp: 'append' })
    child.append('turn/end', { turn: 2, reason: { kind: 'completed' } })
    const events = await child.readEvents()

    expect(() => locateEditTarget(events, inherited.id, child.inheritedEventCount)).toThrow('inherited')
    expect(locateEditTarget(events, own.id, child.inheritedEventCount).turnStartSeq).toBeGreaterThan(seed.length)
    expect(locateEditTarget(events, inherited.id, 0).turnStartSeq).toBeGreaterThan(0)
  })
})

describe('buildEditReplacement', () => {
  it('truncates at the target Turn and empties the retained admissions of the target and queued input', async () => {
    const ctx = await context()
    const session = await createLiveSession(ctx, { id: sid('rewrite') })
    turn(session, 1, text('first question'))
    const target = text('second question')
    const kept = text('kept then removed')
    const queued = text('queued third')
    const steering = text('steering context')
    session.append('agent/inbox/spliced', { target: 'next-turn', start: 0, inserted: [target] })
    session.append('agent/inbox/spliced', { target: 'next-turn', start: 1, inserted: [kept] })
    session.append('agent/inbox/spliced', { target: 'next-turn', start: 1, removedCount: 1, inserted: [], outcome: 'canceled' })
    session.append('agent/inbox/spliced', { target: 'next-turn', start: 1, inserted: [queued] })
    session.append('agent/inbox/spliced', { target: 'next-step', start: 0, inserted: [steering] })
    session.append('turn/start', { turn: 2 })
    session.append('agent/inbox/spliced', { target: 'next-step', start: 0, removedCount: 1, inserted: [] })
    session.append('agent/inbox/spliced', { target: 'next-turn', start: 0, removedCount: 1, inserted: [] })
    session.append('step/start', { turn: 2, step: 1 })
    session.append('user/message', steering, { surfaceOp: 'append' })
    session.append('user/message', target, { surfaceOp: 'append' })
    session.append('turn/end', { turn: 2, reason: { kind: 'completed' } })
    const events = await session.readEvents()
    const boundary = locateEditTarget(events, target.id, 0)

    const replacement = buildEditReplacement(events, boundary, session)

    expect(replacement.header).toEqual(session.header)
    expect(replacement.inheritedEventCount).toBe(0)
    expect(replacement.events).toHaveLength(boundary.turnStartSeq)
    expect(replacement.events.every(event => event.seq < boundary.turnStartSeq)).toBe(true)
    const inserted = replacement.events.flatMap(event =>
      event.type === 'agent/inbox/spliced' ? event.data.inserted.map(message => message.id) : [])
    expect(inserted).not.toContain(target.id)
    expect(inserted).not.toContain(queued.id)
    expect(inserted).not.toContain(steering.id)
    // A retained admission that survived the target's removal keeps its message
    // at the position the emptied earlier admission would have occupied.
    const keptAdmission = replacement.events.find(event =>
      event.type === 'agent/inbox/spliced' && event.data.inserted.some(message => message.id === kept.id))
    expect(keptAdmission).toMatchObject({ data: { target: 'next-turn', start: 0 } })
  })

  it('rewrites the first message to an empty log while preserving identity and header', async () => {
    const ctx = await context()
    const session = await createLiveSession(ctx, { id: sid('first') })
    const first = text('only question')
    turn(session, 1, first)
    const events = await session.readEvents()

    const replacement = buildEditReplacement(events, locateEditTarget(events, first.id, 0), session)

    // The event stays in place with an empty insertion, so no sequence number is renumbered.
    expect(replacement.events).toHaveLength(1)
    expect(replacement.events[0]).toMatchObject({
      type: 'agent/inbox/spliced', seq: 0, data: { target: 'next-turn', start: 0, inserted: [] },
    })
    expect(replacement.header.id).toBe('first')
    expect(replacement.inheritedEventCount).toBe(0)
  })

  it('keeps every completed Turn before the edited one', async () => {
    const ctx = await context()
    const session = await createLiveSession(ctx, { id: sid('prefix') })
    turn(session, 1, text('first question'))
    turn(session, 2, text('second question'))
    const third = text('third question')
    turn(session, 3, third)
    const events = await session.readEvents()

    const replacement = buildEditReplacement(events, locateEditTarget(events, third.id, 0), session)

    const retained = replacement.events.flatMap(event => event.type === 'user/message'
      ? event.data.content.flatMap(block => block.type === 'text' ? [block.text] : [])
      : [])
    expect(retained).toEqual(['first question', 'second question'])
    expect(openerOf(replacement.events).content).toEqual([{ type: 'text', text: 'first question' }])
  })
})
