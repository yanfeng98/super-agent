/** In-place edit target validation and inbox-preserving log rewrite. */
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { AttachmentId } from '@deepseek-ai/dsh-attachment/types'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { MessageId } from '@deepseek-ai/dsh-llm'
import {
  SessionLogOffset,
  SessionSeq,
  checkSessionLog,
  type Session,
  type SessionEvent,
  type SessionId,
  type UserMessage,
} from '@deepseek-ai/dsh-session'
import { MemorySessionDataService, createLiveSession } from '@deepseek-ai/dsh-agent-loop-testkit'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SessionStore from '@deepseek-ai/dsh-session-store'
import { afterEach, describe, expect, it } from 'vitest'
import { buildEditReplacement, eventsContainPromptRequest, locateEditTarget } from '../src/edit.ts'
import type { SessionEditRequest } from '../src/types.ts'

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

    const target = locateEditTarget(events, opener.id)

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

    expect(() => locateEditTarget(events, brandString<MessageId>('missing'))).toThrow('not-found')
    expect(() => locateEditTarget(events, steering.id)).toThrow('not-turn-opener')
    expect(() => locateEditTarget(events, replacement.id)).toThrow('replaced')
    expect(() => locateEditTarget(events, empty.id)).toThrow('empty-content')
    expect(() => locateEditTarget(events, picture.id)).toThrow('non-text-content')
  })

  it('locates a message inside a fork-inherited prefix', async () => {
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

    expect(locateEditTarget(events, inherited.id).turnStartSeq).toBe(1)
    expect(locateEditTarget(events, own.id).turnStartSeq).toBeGreaterThan(seed.length)
  })
})

describe('eventsContainPromptRequest', () => {
  it('finds a request only among own admitted messages', () => {
    const ownId = brandString<SessionEditRequest['requestId']>('request-own')
    const retryId = brandString<SessionEditRequest['requestId']>('request-retry')
    const inherited = createUserMessage({ content: [{ type: 'text', text: 'inherited' }], source: { kind: 'user', rpcId: ownId } })
    const context = createUserMessage({ content: [{ type: 'text', text: 'context' }], source: { kind: 'model', provider: 'p', model: 'm' } })
    const own = createUserMessage({ content: [{ type: 'text', text: 'own' }], source: { kind: 'user', rpcId: ownId } })
    const withoutRpc = text('no request id')
    const retry = createUserMessage({ content: [], source: { kind: 'retry', rpcId: retryId } })
    const events: SessionEvent[] = [
      { type: 'turn/start', seq: SessionSeq(0), time: 0, data: { turn: 1 } },
      { type: 'agent/inbox/spliced', seq: SessionSeq(1), time: 1, data: { target: 'next-turn', start: 0, inserted: [inherited] } },
      { type: 'user/message', seq: SessionSeq(2), time: 2, surfaceOp: 'append', data: inherited },
      { type: 'agent/inbox/spliced', seq: SessionSeq(3), time: 3, data: { target: 'next-turn', start: 0, inserted: [context] } },
      { type: 'user/message', seq: SessionSeq(4), time: 4, surfaceOp: 'append', data: context },
      { type: 'user/message', seq: SessionSeq(5), time: 5, surfaceOp: 'append', data: own },
      { type: 'agent/inbox/spliced', seq: SessionSeq(6), time: 6, data: { target: 'next-turn', start: 0, inserted: [own] } },
      { type: 'agent/inbox/spliced', seq: SessionSeq(7), time: 7, data: { target: 'next-turn', start: 0, inserted: [retry] } },
      { type: 'user/message', seq: SessionSeq(8), time: 8, surfaceOp: 'append', data: retry },
      { type: 'user/message', seq: SessionSeq(9), time: 9, surfaceOp: 'append', data: withoutRpc },
    ]

    expect(eventsContainPromptRequest(events, ownId, 3)).toBe(true)
    expect(eventsContainPromptRequest(events, retryId, 3)).toBe(true)
    expect(eventsContainPromptRequest(events, brandString<SessionEditRequest['requestId']>('other'), 3)).toBe(false)
    expect(eventsContainPromptRequest(events, retryId, 8)).toBe(false)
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
    const boundary = locateEditTarget(events, target.id)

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

    const replacement = buildEditReplacement(events, locateEditTarget(events, first.id), session)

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

    const replacement = buildEditReplacement(events, locateEditTarget(events, third.id), session)

    const retained = replacement.events.flatMap(event => event.type === 'user/message'
      ? event.data.content.flatMap(block => block.type === 'text' ? [block.text] : [])
      : [])
    expect(retained).toEqual(['first question', 'second question'])
    expect(openerOf(replacement.events).content).toEqual([{ type: 'text', text: 'first question' }])
  })

  it('shrinks the inherited cut and places the inherited marker at the new boundary', async () => {
    const ctx = await context()
    const parent = await createLiveSession(ctx, { id: sid('fork-parent') })
    turn(parent, 1, text('parent first'))
    const inherited = text('parent second')
    turn(parent, 2, inherited)
    const seed = await parent.readEvents()
    const child = await createLiveSession(ctx, {
      id: sid('fork-child'),
      seed,
      inheritedEventCount: SessionLogOffset(seed.length),
      meta: { isSeeded: true, parentSession: parent.id },
    })
    const own = text('child own')
    turn(child, 3, own)
    const events = await child.readEvents()
    const boundary = locateEditTarget(events, inherited.id)

    const replacement = buildEditReplacement(events, boundary, child)

    expect(replacement.header).toMatchObject({ id: 'fork-child', isSeeded: true, parentSession: 'fork-parent' })
    expect(replacement.inheritedEventCount).toBe(boundary.turnStartSeq)
    expect(replacement.events).toHaveLength(boundary.turnStartSeq + 1)
    const marker = replacement.events.at(-1)
    expect(marker).toMatchObject({
      type: 'session/end-seed', seq: boundary.turnStartSeq, data: { inherited: true },
    })
    expect(marker?.time).toBe(replacement.events[boundary.turnStartSeq - 1]?.time)
    // The discarded inherited Turn's admission is emptied in place; no later event survives.
    expect(replacement.events[boundary.turnStartSeq - 1]).toMatchObject({
      type: 'agent/inbox/spliced', seq: boundary.turnStartSeq - 1, data: { target: 'next-turn', start: 0, inserted: [] },
    })
    expect(JSON.stringify(replacement.events)).not.toContain('parent second')
    expect(JSON.stringify(replacement.events)).not.toContain('child own')
    const checked = checkSessionLog(
      child.id, replacement.header, replacement.events, replacement.inheritedEventCount, 'snapshot',
    )
    expect(checked.inheritedEventCount).toBe(boundary.turnStartSeq)
  })

  it('clears isSeeded when the first inherited message is edited', async () => {
    const ctx = await context()
    const parent = await createLiveSession(ctx, { id: sid('first-fork-parent') })
    const inherited = text('parent only')
    turn(parent, 1, inherited)
    const seed = await parent.readEvents()
    const child = await createLiveSession(ctx, {
      id: sid('first-fork-child'),
      seed,
      inheritedEventCount: SessionLogOffset(seed.length),
      meta: { isSeeded: true, parentSession: parent.id },
    })
    const events = await child.readEvents()

    const replacement = buildEditReplacement(events, locateEditTarget(events, inherited.id), child)

    expect(replacement.header).toMatchObject({ id: 'first-fork-child', isSeeded: false, parentSession: 'first-fork-parent' })
    expect(replacement.inheritedEventCount).toBe(0)
    expect(replacement.events).toEqual([
      expect.objectContaining({
        type: 'agent/inbox/spliced', seq: 0, data: { target: 'next-turn', start: 0, inserted: [] },
      }),
    ])
    const checked = checkSessionLog(
      child.id, replacement.header, replacement.events, replacement.inheritedEventCount, 'snapshot',
    )
    expect(checked.inheritedEventCount).toBe(0)
    expect(checked.events.map(event => event.seq)).toEqual([0])
  })

  it('demotes an earlier inherited marker when restarting from the first inherited message', async () => {
    const ctx = await context()
    const parent = await createLiveSession(ctx, { id: sid('nested-parent') })
    turn(parent, 1, text('grandparent question'))
    const parentEvents = await parent.readEvents()
    const childSeed = [
      parentEvents[0],
      { type: 'session/end-seed' as const, seq: SessionSeq(1), time: 1, data: { inherited: true as const } },
    ]
    const child = await createLiveSession(ctx, {
      id: sid('nested-child'),
      seed: childSeed.filter((event): event is SessionEvent => event !== undefined),
      inheritedEventCount: SessionLogOffset(1),
      meta: { isSeeded: true, parentSession: parent.id },
    })
    const inherited = text('child first message')
    turn(child, 1, inherited)
    const seed = await child.readEvents()
    const grandchild = await createLiveSession(ctx, {
      id: sid('nested-grandchild'),
      seed,
      inheritedEventCount: SessionLogOffset(seed.length),
      meta: { isSeeded: true, parentSession: child.id },
    })
    const events = await grandchild.readEvents()

    const replacement = buildEditReplacement(events, locateEditTarget(events, inherited.id), grandchild)

    expect(replacement.header.isSeeded).toBe(false)
    expect(replacement.inheritedEventCount).toBe(0)
    expect(replacement.events[1]).toMatchObject({ type: 'session/end-seed', seq: 1, data: {} })
    expect(replacement.events.some(event =>
      event.type === 'session/end-seed' && event.data.inherited === true)).toBe(false)
    const checked = checkSessionLog(
      grandchild.id, replacement.header, replacement.events, replacement.inheritedEventCount, 'snapshot',
    )
    expect(checked.events.map(event => event.seq)).toEqual([0, 1, 2])
  })

  it('drops claims an earlier inherited marker cleared when restarting from the first inherited message', async () => {
    const ctx = await context()
    const parent = await createLiveSession(ctx, { id: sid('cleared-claims-parent') })
    const stale = text('claimed before the marker')
    const target = text('inherited target')
    const events: SessionEvent[] = [
      { type: 'agent/inbox/spliced', seq: SessionSeq(0), time: 0, data: { target: 'next-turn', start: 0, inserted: [stale] } },
      { type: 'agent/inbox/spliced', seq: SessionSeq(1), time: 1, data: { target: 'next-turn', start: 0, removedCount: 1, inserted: [] } },
      { type: 'session/end-seed', seq: SessionSeq(2), time: 2, data: { inherited: true } },
      { type: 'agent/inbox/spliced', seq: SessionSeq(3), time: 3, data: { target: 'next-turn', start: 0, inserted: [target] } },
      { type: 'turn/start', seq: SessionSeq(4), time: 4, data: { turn: 1 } },
      { type: 'agent/inbox/spliced', seq: SessionSeq(5), time: 5, data: { target: 'next-turn', start: 0, removedCount: 1, inserted: [] } },
      { type: 'step/start', seq: SessionSeq(6), time: 6, data: { turn: 1, step: 1 } },
      { type: 'user/message', seq: SessionSeq(7), time: 7, surfaceOp: 'append', data: target },
      { type: 'turn/end', seq: SessionSeq(8), time: 8, data: { turn: 1, reason: { kind: 'completed' } } },
      { type: 'session/end-seed', seq: SessionSeq(9), time: 9, data: { inherited: true } },
    ]
    const header = { ...parent.header, id: sid('cleared-claims-child'), isSeeded: true, parentSession: parent.id }

    const replacement = buildEditReplacement(events, locateEditTarget(events, target.id), {
      header, inheritedEventCount: SessionLogOffset(9),
    })

    expect(replacement.header.isSeeded).toBe(false)
    expect(replacement.inheritedEventCount).toBe(0)
    expect(JSON.stringify(replacement.events)).not.toContain('claimed before the marker')
    expect(JSON.stringify(replacement.events)).not.toContain('inherited target')
    const checked = checkSessionLog(
      header.id, replacement.header, replacement.events, replacement.inheritedEventCount, 'snapshot',
    )
    expect(checked.events.map(event => event.seq)).toEqual([0, 1, 2, 3])
  })

  it('keeps the inherited cut and marker unchanged when editing own history in a fork', async () => {
    const ctx = await context()
    const parent = await createLiveSession(ctx, { id: sid('own-fork-parent') })
    turn(parent, 1, text('parent question'))
    const seed = await parent.readEvents()
    const child = await createLiveSession(ctx, {
      id: sid('own-fork-child'),
      seed,
      inheritedEventCount: SessionLogOffset(seed.length),
      meta: { isSeeded: true, parentSession: parent.id },
    })
    const own = text('own question')
    turn(child, 2, own)
    const events = await child.readEvents()
    const markers = events.filter(event => event.type === 'session/end-seed')
    expect(markers).toHaveLength(1)

    const replacement = buildEditReplacement(events, locateEditTarget(events, own.id), child)

    expect(replacement.header).toEqual(child.header)
    expect(replacement.inheritedEventCount).toBe(seed.length)
    expect(replacement.events.filter(event => event.type === 'session/end-seed')).toEqual(markers)
    expect(JSON.stringify(replacement.events)).toContain('parent question')
    expect(JSON.stringify(replacement.events)).not.toContain('own question')
  })
})
