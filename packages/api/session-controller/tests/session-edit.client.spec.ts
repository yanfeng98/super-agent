/**
 * In-place edit over the assembled Client Session: the Host call carries the
 * durable message and replacement identity, the accepted echo survives until
 * the rewritten history observes it, and the local journal, projections, and
 * superseded echoes reset before the fresh follow baseline arrives.
 */

import { afterEach, describe, expect, onTestFinished, vi } from 'vitest'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { MessageId } from '@deepseek-ai/dsh-llm/types'
import { SessionSeq, type SessionEvent, type SessionId } from '@deepseek-ai/dsh-session/types'
import { brandString } from '@deepseek-ai/dsh-brand'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import { ok } from '@deepseek-ai/dsh-remote-mock'
import type { SessionRequestId } from '../src/types.ts'
import { createClientTest, webApp } from '@deepseek-ai/dsh-client-test-runtime/src/assembly/index.ts'
import { Session } from '../src/client/sessions/session.ts'
import { sessionBench } from './remote/bench.client.ts'
import { FOLLOW, err, followScript, history, pushEvent, sessionWorld } from './remote/session.client.ts'
import { ev, historyValue, plainTurn } from './event-script.client.ts'

const API_ROSTER = webApp.closure(['@deepseek-ai/dsh-api-gateway'])
const it = createClientTest({ roster: API_ROSTER })
const SID = 'edit-session-1' as SessionId
const MESSAGE = brandString<MessageId>('edit-target')
const COLD_BOOT_TIMEOUT_MS = 60_000

afterEach(() => {
  vi.unstubAllGlobals()
})

function correctedUserEvent(seq: SessionSeq, requestId: SessionRequestId, text: string): SessionEvent {
  return {
    seq,
    time: 1_700_000_000_000 + seq,
    type: 'user/message',
    surfaceOp: 'append',
    data: createUserMessage({
      content: [{ type: 'text', text }],
      source: { kind: 'user', rpcId: requestId },
    }),
  }
}

/** Let the frame-delayed retirement (setTimeout fallback in this node environment) run. */
async function settleFrames(): Promise<void> {
  await Promise.resolve()
  await new Promise(resolve => setTimeout(resolve, 0))
}

describe('Session.edit', () => {
  it('calls session/edit, clears the old journal and projections, and reloads the rewritten history', async ({ mock, start }) => {
    const session = await sessionBench(mock, start, SID)
    const old = plainTurn(SessionSeq(0), 0, 'old question', 'old answer')
    mock.stream(FOLLOW, followScript(history(old)))
    await session.open()
    session.projections.apply('title', 'Old title', SessionSeq(2))
    session.projections.apply('inbox', { 'next-turn': [], 'next-step': [] }, SessionSeq(5))
    const oldAcceptedRetire = vi.fn()
    const oldAccepted = session.beginSubmission({
      mode: 'queue', text: 'old accepted echo', attachments: [], onRetire: oldAcceptedRetire,
    })
    await session.prompt([{ type: 'text', text: 'old accepted echo' }], 'queue', undefined, oldAccepted.requestId)
    session.beginSubmission({ mode: 'queue', text: 'old unaccepted echo', attachments: [] })
    expect(session.getSnapshot().inbox.queue).toHaveLength(1)

    let requestId: SessionRequestId | undefined
    mock.remote.session.edit.mockImplementationOnce(async (request) => {
      requestId = request.requestId
      return ok({ accepted: true })
    })
    const follow = Promise.withResolvers<Awaited<ReturnType<typeof history>>>()
    mock.stream(FOLLOW, followScript(follow.promise))
    const correctedAt = SessionSeq(10)
    const editing = session.edit(MESSAGE, 'corrected question')
    await vi.waitFor(() => { expect(mock.log.requests('session/edit')).toHaveLength(1) })
    const captured = requestId
    if (captured === undefined) throw new Error('session/edit did not reach the Host')
    expect(mock.log.requests('session/edit')).toMatchObject([{
      sessionId: SID,
      messageId: MESSAGE,
      requestId: captured,
      text: 'corrected question',
      clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }])
    await vi.waitFor(() => { expect(mock.log.requests(FOLLOW)).toHaveLength(2) })
    // The old journal and derived projections are gone while the refetch is in flight.
    expect(session.eventSource.getSnapshot().entries).toEqual([])
    expect(session.projections.get('title')).toBeUndefined()
    expect(session.projections.get('inbox')).toBeUndefined()
    expect(session.getSnapshot()).toMatchObject({
      openState: 'loading',
      hasMore: false,
      historyWasPartial: false,
      promptError: null,
      lastAgentError: null,
    })
    // Only the replacement echo remains, placed in the transcript it replaces.
    const pending = session.getSnapshot().inbox.admitting
    expect(pending).toHaveLength(1)
    const replacement = pending[0]
    if (replacement === undefined || !('requestId' in replacement)) {
      throw new Error('expected the replacement echo in the admitting list')
    }
    expect(replacement).toMatchObject({
      requestId: captured,
      placement: 'transcript',
      text: 'corrected question',
      attachments: [],
    })
    expect(typeof replacement.time).toBe('number')
    expect(oldAcceptedRetire).toHaveBeenCalledExactlyOnceWith({ reason: 'failed' })
    // The Host's rewrite notification for this edit can arrive before the RPC
    // response; the edit's own reload answers it without another follow.
    expect(session.handleRewritten()).toBe(true)

    const corrected = [
      ev.turnStart(correctedAt, 0),
      correctedUserEvent(SessionSeq(correctedAt + 1), captured, 'corrected question'),
      ev.stepStart(SessionSeq(correctedAt + 2), 0),
      ev.assistant(SessionSeq(correctedAt + 3), 0, 'corrected answer'),
      ev.stepEnd(SessionSeq(correctedAt + 4), 0),
      ev.turnEnd(SessionSeq(correctedAt + 5), 0),
    ]
    follow.resolve(ok({
      ...historyValue(corrected),
      projections: {
        asOfSeq: SessionSeq(correctedAt + 5),
        values: {
          title: 'Corrected title',
          inbox: { 'next-turn': [], 'next-step': [] },
        },
      },
    }))
    await expect(editing).resolves.toEqual({ ok: true, value: { accepted: true } })
    expect(session.eventSource.getSnapshot().entries.map(entry => entry.event.seq))
      .toEqual(corrected.map(event => event.seq))
    expect(session.projections.get('title')).toBe('Corrected title')
    expect(session.projections.get('inbox')).toEqual({ 'next-turn': [], 'next-step': [] })
    expect(session.getSnapshot().openState).toBe('open')
    await settleFrames()
    expect(session.getSnapshot().inbox).toMatchObject({ queue: [], admitting: [], steering: [], hasUnsettled: false })

    // A live event after the reload appends to the rewritten window.
    const live = ev.turnStart(SessionSeq(correctedAt + 6), 1)
    await pushEvent(mock, live)
    expect(session.eventSource.getSnapshot().entries.at(-1)?.event.seq).toBe(correctedAt + 6)
  }, COLD_BOOT_TIMEOUT_MS)

  it('returns an unsupported edit failure without dropping the local journal', async ({ mock, start }) => {
    const session = await sessionBench(mock, start, SID)
    const old = plainTurn(SessionSeq(0), 0, 'keep me', 'keep answer')
    mock.stream(FOLLOW, followScript(history(old)))
    await session.open()
    const before = session.eventSource.getSnapshot()
    session.projections.apply('title', 'Kept title', SessionSeq(2))
    mock.remote.session.edit.mockResolvedValueOnce(
      err(new RemoteError('session/edit-unsupported', 'cannot rewrite', { sessionId: SID })),
    )

    const result = await session.edit(MESSAGE, 'corrected')

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'session/edit-unsupported', message: 'cannot rewrite' },
    })
    expect(session.eventSource.getSnapshot()).toBe(before)
    expect(session.getSnapshot().inbox).toMatchObject({ queue: [], admitting: [], steering: [], hasUnsettled: false })
    expect(session.projections.get('title')).toBe('Kept title')
    expect(mock.log.requests(FOLLOW)).toHaveLength(1)
  }, COLD_BOOT_TIMEOUT_MS)

  it('abandons the edit echo when the Host transport throws', async ({ mock, start }) => {
    const session = await sessionBench(mock, start, SID)
    mock.remote.session.edit.mockRejectedValueOnce(new Error('edit wire down'))

    const result = await session.edit(MESSAGE, 'corrected')

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'gateway/internal', message: 'client api: session/edit failed: edit wire down' },
    })
    expect(session.getSnapshot().inbox).toMatchObject({ queue: [], admitting: [], steering: [], hasUnsettled: false })
    expect(mock.log.requests(FOLLOW)).toEqual([])
  }, COLD_BOOT_TIMEOUT_MS)

  it('reloads another client viewing the rewritten Session and drops its discarded echoes', async ({ mock, start }) => {
    const client = await start()
    mock.load(sessionWorld)
    const sessionA = new Session(SID, client.ctx.remote)
    const sessionB = new Session(SID, client.ctx.remote)
    onTestFinished(() => sessionA.dispose())
    onTestFinished(() => sessionB.dispose())
    const old = plainTurn(SessionSeq(0), 0, 'old question', 'old answer')
    mock.stream(FOLLOW, followScript(history(old)))
    await sessionA.open()
    mock.stream(FOLLOW, followScript(history(old)))
    await sessionB.open()
    sessionB.projections.apply('title', 'Old title', SessionSeq(2))
    const staleRetire = vi.fn()
    const stale = sessionB.beginSubmission({
      mode: 'queue', text: 'queued stale input', attachments: [], onRetire: staleRetire,
    })
    await sessionB.prompt([{ type: 'text', text: 'queued stale input' }], 'queue', undefined, stale.requestId)
    expect(sessionB.getSnapshot().inbox.queue).toHaveLength(1)
    const promptRequestsBefore = mock.log.requests('session/prompt').length

    let editRequestId: SessionRequestId | undefined
    mock.remote.session.edit.mockImplementationOnce(async (request) => {
      editRequestId = request.requestId
      return ok({ accepted: true })
    })
    const followA = Promise.withResolvers<Awaited<ReturnType<typeof history>>>()
    mock.stream(FOLLOW, followScript(followA.promise))
    const correctedAt = SessionSeq(10)
    const editing = sessionA.edit(MESSAGE, 'corrected question')
    await vi.waitFor(() => { expect(mock.log.requests('session/edit')).toHaveLength(1) })
    const requestId = editRequestId
    if (requestId === undefined) throw new Error('session/edit did not reach the Host')
    const corrected = [
      ev.turnStart(correctedAt, 0),
      correctedUserEvent(SessionSeq(correctedAt + 1), requestId, 'corrected question'),
      ev.stepStart(SessionSeq(correctedAt + 2), 0),
      ev.assistant(SessionSeq(correctedAt + 3), 0, 'corrected answer'),
      ev.stepEnd(SessionSeq(correctedAt + 4), 0),
      ev.turnEnd(SessionSeq(correctedAt + 5), 0),
    ]
    followA.resolve(ok({
      ...historyValue(corrected),
      projections: {
        asOfSeq: SessionSeq(correctedAt + 5),
        values: { title: 'Corrected title', inbox: { 'next-turn': [], 'next-step': [] } },
      },
    }))
    await expect(editing).resolves.toEqual({ ok: true, value: { accepted: true } })
    // The editor's own late notification still belongs to the reload it performed.
    expect(sessionA.handleRewritten()).toBe(true)
    expect(mock.log.requests(FOLLOW)).toHaveLength(3)

    mock.stream(FOLLOW, followScript(ok({
      ...historyValue(corrected),
      projections: {
        asOfSeq: SessionSeq(correctedAt + 5),
        values: { title: 'Corrected title', inbox: { 'next-turn': [], 'next-step': [] } },
      },
    })))
    expect(sessionB.handleRewritten()).toBe(true)
    await vi.waitFor(() => {
      expect(sessionB.eventSource.getSnapshot().entries.map(entry => entry.event.seq))
        .toEqual(corrected.map(event => event.seq))
    })
    expect(sessionB.projections.get('title')).toBe('Corrected title')
    expect(sessionB.getSnapshot().inbox).toMatchObject({ queue: [], admitting: [], steering: [], hasUnsettled: false })
    expect(staleRetire).toHaveBeenCalledExactlyOnceWith({ reason: 'failed' })
    // The reload never submits the other client's stale input.
    expect(mock.log.requests('session/prompt')).toHaveLength(promptRequestsBefore)
    expect(mock.log.requests(FOLLOW)).toHaveLength(4)
  }, COLD_BOOT_TIMEOUT_MS)

  it('reloads again when a second rewrite notification arrives during the edit reload', async ({ mock, start }) => {
    const session = await sessionBench(mock, start, SID)
    const old = plainTurn(SessionSeq(0), 0, 'old question', 'old answer')
    mock.stream(FOLLOW, followScript(history(old)))
    await session.open()
    mock.remote.session.edit.mockResolvedValueOnce(ok({ accepted: true }))
    const first = Promise.withResolvers<Awaited<ReturnType<typeof history>>>()
    const second = Promise.withResolvers<Awaited<ReturnType<typeof history>>>()
    const answers = [first.promise, second.promise]
    mock.stream(FOLLOW, followScript(() => answers.shift() ?? history([])))

    const editing = session.edit(MESSAGE, 'corrected question')
    await vi.waitFor(() => { expect(mock.log.requests(FOLLOW)).toHaveLength(2) })
    // One notification belongs to this edit; a second one announces another
    // rewrite and must queue a fresh reload behind the one in flight.
    expect(session.handleRewritten()).toBe(true)
    expect(session.handleRewritten()).toBe(true)
    first.resolve(history([ev.turnStart(SessionSeq(10), 0)]))
    await vi.waitFor(() => { expect(mock.log.requests(FOLLOW)).toHaveLength(3) })
    second.resolve(history([ev.turnStart(SessionSeq(20), 1)]))

    await expect(editing).resolves.toEqual({ ok: true, value: { accepted: true } })
    await vi.waitFor(() => {
      expect(session.eventSource.getSnapshot().entries.map(entry => entry.event.seq)).toEqual([20])
    })
  }, COLD_BOOT_TIMEOUT_MS)

  it('reloads after a committed rewrite reports admission failure and absorbs its late notification', async ({ mock, start }) => {
    const session = await sessionBench(mock, start, SID)
    const old = plainTurn(SessionSeq(0), 0, 'old question', 'old answer')
    mock.stream(FOLLOW, followScript(history(old)))
    await session.open()
    mock.remote.session.edit.mockResolvedValueOnce(err(new RemoteError(
      'session/edit-failed', 'rewritten but not admitted', { sessionId: SID, stage: 'admission' },
    )))
    const correctedAt = SessionSeq(10)
    mock.stream(FOLLOW, followScript(history([
      ev.turnStart(correctedAt, 0),
    ])))

    const result = await session.edit(MESSAGE, 'corrected question')

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'session/edit-failed', details: { stage: 'admission' } },
    })
    expect(session.eventSource.getSnapshot().entries.map(entry => entry.event.seq))
      .toEqual([correctedAt])
    expect(session.getSnapshot().inbox).toMatchObject({ queue: [], admitting: [], steering: [], hasUnsettled: false })
    expect(mock.log.requests(FOLLOW)).toHaveLength(2)
    // The Host's notification for this committed rewrite arrives after the
    // RPC error and must not reload the same log twice.
    expect(session.handleRewritten()).toBe(true)
    expect(mock.log.requests(FOLLOW)).toHaveLength(2)
  }, COLD_BOOT_TIMEOUT_MS)

  it('reloads when a rewrite notification arrives before a refused edit response', async ({ mock, start }) => {
    const session = await sessionBench(mock, start, SID)
    const old = plainTurn(SessionSeq(0), 0, 'old question', 'old answer')
    mock.stream(FOLLOW, followScript(history(old)))
    await session.open()
    const edited = Promise.withResolvers<Awaited<ReturnType<typeof mock.remote.session.edit>>>()
    mock.remote.session.edit.mockReturnValueOnce(edited.promise)
    const editing = session.edit(MESSAGE, 'corrected question')
    await vi.waitFor(() => { expect(mock.log.requests('session/edit')).toHaveLength(1) })
    expect(session.handleRewritten()).toBe(true)
    const correctedAt = SessionSeq(10)
    mock.stream(FOLLOW, followScript(history([ev.turnStart(correctedAt, 0)])))
    edited.resolve(err(new RemoteError(
      'session/edit-invalid', 'target was rewritten', { sessionId: SID, messageId: MESSAGE, reason: 'not-found' },
    )))

    const result = await editing

    expect(result).toMatchObject({ ok: false, error: { code: 'session/edit-invalid' } })
    expect(session.eventSource.getSnapshot().entries.map(entry => entry.event.seq)).toEqual([correctedAt])
    expect(mock.log.requests(FOLLOW)).toHaveLength(2)
  }, COLD_BOOT_TIMEOUT_MS)

  it('leaves a cold Session cold on a rewrite notification', async ({ mock, start }) => {
    const session = await sessionBench(mock, start, SID)

    expect(session.handleRewritten()).toBe(false)

    expect(session.getSnapshot().openState).toBe('cold')
    expect(mock.log.requests(FOLLOW)).toEqual([])
  }, COLD_BOOT_TIMEOUT_MS)

  it('queues overlapping rewrite reloads behind the one in flight', async ({ mock, start }) => {
    const session = await sessionBench(mock, start, SID)
    const old = plainTurn(SessionSeq(0), 0, 'old question', 'old answer')
    mock.stream(FOLLOW, followScript(history(old)))
    await session.open()
    const first = Promise.withResolvers<Awaited<ReturnType<typeof history>>>()
    const second = Promise.withResolvers<Awaited<ReturnType<typeof history>>>()
    const answers = [first.promise, second.promise]
    mock.stream(FOLLOW, followScript(() => answers.shift() ?? history([])))

    expect(session.handleRewritten()).toBe(true)
    await vi.waitFor(() => { expect(mock.log.requests(FOLLOW)).toHaveLength(2) })
    expect(session.handleRewritten()).toBe(true)
    expect(mock.log.requests(FOLLOW)).toHaveLength(2)
    first.resolve(history([ev.turnStart(SessionSeq(10), 0)]))
    await vi.waitFor(() => { expect(mock.log.requests(FOLLOW)).toHaveLength(3) })
    second.resolve(history([ev.turnStart(SessionSeq(4), 0), ev.turnStart(SessionSeq(5), 1)]))

    await vi.waitFor(() => {
      expect(session.eventSource.getSnapshot().entries.map(entry => entry.event.seq)).toEqual([4, 5])
    })
    expect(session.getSnapshot().openState).toBe('open')
  }, COLD_BOOT_TIMEOUT_MS)

  it('keeps the explicit placement independent of running state', async ({ mock, start }) => {
    const session = await sessionBench(mock, start, SID)
    session.handleRunning(true)
    const submitted = session.beginSubmission({
      mode: 'queue', text: 'explicit', attachments: [], placement: 'transcript',
    })
    await session.prompt([{ type: 'text', text: 'explicit' }], 'queue', undefined, submitted.requestId)
    expect(session.getSnapshot().inbox.admitting).toMatchObject([{
      requestId: submitted.requestId,
      placement: 'transcript',
    }])
  }, COLD_BOOT_TIMEOUT_MS)
})
