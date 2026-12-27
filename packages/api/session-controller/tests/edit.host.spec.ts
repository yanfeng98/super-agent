/** Destructive in-place Session edit over the real AgentLoop, JSONL storage and SQLite search. */
import { dirname, join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { MessageId } from '@deepseek-ai/dsh-llm'
import SqliteSessionSearch from '@deepseek-ai/dsh-session-search-sqlite'
import { buildSessionHeader, type SessionId } from '@deepseek-ai/dsh-session'
import { SessionPersistenceBusyError, SessionPersistenceNotFoundError } from '@deepseek-ai/dsh-session-persistence'
import SessionStore from '@deepseek-ai/dsh-session-store'
import SqliteSessionQueryEngine from '@deepseek-ai/dsh-session-query-sqlite'
import { remoteErrorOf } from '@deepseek-ai/dsh-typert-protocol'
import { expect, it, onTestFinished, vi } from 'vitest'
import { MockAdapter, textResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'
import type { SessionEditRequest, SessionPromptRequest, SessionRequestId } from '../src/types.ts'
import { ApiSessionAgentController } from '../src/agent.ts'
import { SessionCommandController } from '../src/commands.ts'
import { SessionEditCommand } from '../src/edit.ts'
import { createSessionTestRemote, mountTestPersistence, storeSession, testSessionPersistence } from './test-remote.ts'

const sid = (id: string): SessionId => brandString<SessionId>(id)
const requestId = (id: string): SessionRequestId => brandString<SessionRequestId>(id)

interface SetupOptions {
  readonly script: ConstructorParameters<typeof MockAdapter>[0]
}

async function setup(options: SetupOptions) {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await mountAgentLoopTestDependencies(ctx)
  const sessionsRoot = await mountTestPersistence(ctx)
  await ctx.plugin(SqliteSessionQueryEngine, { path: ':memory:' })
  await ctx.plugin(SqliteSessionSearch, {
    warmup: false,
    indexPath: join(dirname(sessionsRoot), 'session-search.sqlite'),
  })
  ctx.provide('workspaceRegistry', { list: () => [], archivedSessionIds: [] } as never)
  // Let the optional-persistence fiber bind the JSONL backend mounted above.
  await Promise.resolve()
  await ctx.plugin(AgentLoop, {})
  const adapter = new MockAdapter(options.script)
  ctx.effect(() => ctx.llm.registerAdapter(['mock'], adapter))
  const remote = await createSessionTestRemote(ctx, {
    defaultModelSelection: () => ({ provider: 'mock', model: 'mock' }),
    cwd: '/workspace',
  })
  return { ctx, remote, adapter, search: ctx.sessionQuery }
}

function prompt(sessionId: SessionId, id: string, text: string): SessionPromptRequest {
  return {
    sessionId,
    requestId: requestId(id),
    mode: 'queue',
    content: [{ type: 'text', text }],
  }
}

function edit(sessionId: SessionId, messageId: string, id: string, text: string): SessionEditRequest {
  return { sessionId, messageId: brandString<MessageId>(messageId), requestId: requestId(id), text }
}

/** Create one ordinary Session through the Controller so it owns the Agent handle. */
async function searchHits(remote: Awaited<ReturnType<typeof createSessionTestRemote>>, query: string) {
  const items: { readonly sessionId: SessionId }[] = []
  for await (const frame of remote.searchStream({ query }, new AbortController().signal)) {
    if (frame.type === 'matches') items.push(...frame.items)
  }
  return items
}

async function open(remote: Awaited<ReturnType<typeof createSessionTestRemote>>, ctx: Context, id: SessionId) {
  const created = await remote.create({ sessionId: id, cwd: process.cwd() })
  expect(created).toEqual({ ok: true, value: { sessionId: id } })
  const agent = ctx.agents.get(id)
  expect(agent).toBeDefined()
  return agent as NonNullable<typeof agent>
}

async function userMessages(ctx: Context, sessionId: SessionId) {
  const events = await ctx.sessionQuery.readSession(sessionId)
  return events.events.flatMap(event => event.type === 'user/message' ? [event.data] : [])
}

async function storedText(ctx: Context, sessionId: SessionId): Promise<string> {
  await ctx.sessionPersistence.flush()
  const handle = await ctx.sessionPersistence.open(sessionId, 'read')
  try {
    const read = await handle.read()
    return JSON.stringify(read.events)
  } finally {
    await handle.close()
  }
}

async function storedSession(ctx: Context, sessionId: SessionId) {
  await ctx.sessionPersistence.flush()
  const handle = await ctx.sessionPersistence.open(sessionId, 'read')
  try {
    const read = await handle.read()
    return { header: handle.header, inheritedEventCount: handle.inheritedEventCount, events: read.events }
  } finally {
    await handle.close()
  }
}

it('replaces a middle message in place and admits exactly one corrected Turn', async () => {
  const { ctx, remote, adapter, search } = await setup({
    script: [
      textResponse('answer one'),
      textResponse('answer two'),
      textResponse('answer three'),
      textResponse('answer edited'),
    ],
  })
  const sessionId = sid('edit-middle')
  const agent = await open(remote, ctx, sessionId)
  for (const [id, text] of [['p1', 'first question'], ['p2', 'second question'], ['p3', 'third question']] as const) {
    expect((await remote.prompt(prompt(sessionId, id, text))).ok).toBe(true)
    await agent.whenIdle()
  }
  const original = await userMessages(ctx, sessionId)
  expect(original.map(message => message.content)).toEqual([
    [{ type: 'text', text: 'first question' }],
    [{ type: 'text', text: 'second question' }],
    [{ type: 'text', text: 'third question' }],
  ])
  const target = original[1] as (typeof original)[number]
  const searches = vi.spyOn(search, 'invalidateSession')
  const purge = vi.fn(() => Promise.resolve())
  const removed: SessionId[] = []
  ctx.on('api-session/removed', (id: SessionId) => { removed.push(id) })
  const rewritten: SessionId[] = []
  ctx.on('api-session/rewritten', (id: SessionId) => {
    // The re-opened Session is live when the notification reaches connected Clients.
    expect(ctx.sessions.get(id)).toBeDefined()
    rewritten.push(id)
  })
  ctx.provide('sessionProjectionCache', {
    purge,
    checkpointRowsFor: () => undefined,
    checkpointRowsForHeader: () => undefined,
  } as never)
  const rowsBefore = await remote.list({})
  expect(rowsBefore.ok && rowsBefore.value.items.map(item => item.sessionId)).toContain(sessionId)
  expect((await searchHits(remote, 'third question')).map(item => item.sessionId)).toContain(sessionId)

  const result = await remote.edit(edit(sessionId, target.id, 'edit-1', 'corrected question'))

  expect(result).toEqual({ ok: true, value: { accepted: true } })
  const reopened = ctx.agents.get(sessionId)
  expect(reopened).toBeDefined()
  await reopened?.whenIdle()
  expect(searches).toHaveBeenCalledWith(sessionId)
  expect(purge).toHaveBeenCalledWith(sessionId)
  // Releasing the Agent to re-open the rewritten Session is not a catalog removal.
  expect(removed).not.toContain(sessionId)
  expect(rewritten).toEqual([sessionId])
  const stored = await storedText(ctx, sessionId)
  expect(stored).toContain('first question')
  expect(stored).toContain('corrected question')
  expect(stored).not.toContain('second question')
  expect(stored).not.toContain('third question')
  expect(stored).not.toContain('answer two')
  expect(stored).not.toContain('answer three')
  const events = await ctx.sessionQuery.readSession(sessionId)
  const users = events.events.flatMap(event => event.type === 'user/message' ? [event.data] : [])
  expect(users.map(message => message.content)).toEqual([
    [{ type: 'text', text: 'first question' }],
    [{ type: 'text', text: 'corrected question' }],
  ])
  expect(users[1]?.source).toMatchObject({ kind: 'user', rpcId: 'edit-1' })
  const turns = events.events.flatMap(event => event.type === 'turn/start' ? [event.data.turn] : [])
  expect(turns).toEqual([1, 2])
  const assistants = events.events.flatMap(event =>
    event.type === 'assistant/message' ? event.data.message.content.flatMap(block => block.type === 'text' ? [block.text] : []) : [])
  expect(assistants).toEqual(['answer one', 'answer edited'])
  if (reopened === undefined) throw new Error('the edited Session was not re-opened')
  const inbox = ctx.sessionProjections.getProjections(reopened.session, ['inbox'])
  expect(inbox).toMatchObject({ values: { inbox: { 'next-turn': [], 'next-step': [] } } })
  const latest = adapter.requests.at(-1)
  expect(latest).toBeDefined()
  const latestUser = JSON.stringify(latest?.messages.filter(message => message.role === 'user'))
  expect(latestUser).toContain('corrected question')
  expect(latestUser).not.toContain('second question')
  expect(latestUser).not.toContain('third question')
  const rowsAfter = await remote.list({})
  expect(rowsAfter.ok && rowsAfter.value.items.map(item => item.sessionId)).toContain(sessionId)
  expect((await searchHits(remote, 'third question')).map(item => item.sessionId)).not.toContain(sessionId)
  expect((await searchHits(remote, 'corrected question')).map(item => item.sessionId)).toContain(sessionId)
})

it('restarts a Session from its edited first message', async () => {
  const { ctx, remote } = await setup({
    script: [textResponse('answer one'), textResponse('answer two'), textResponse('answer edited')],
  })
  const sessionId = sid('edit-first')
  await open(remote, ctx, sessionId)
  for (const [id, text] of [['p1', 'first question'], ['p2', 'second question']] as const) {
    expect((await remote.prompt(prompt(sessionId, id, text))).ok).toBe(true)
    await ctx.agents.get(sessionId)?.whenIdle()
  }
  const first = (await userMessages(ctx, sessionId))[0]
  expect(first).toBeDefined()

  const result = await remote.edit(edit(sessionId, first?.id ?? '', 'edit-first', 'edited first question'))

  expect(result.ok).toBe(true)
  await ctx.agents.get(sessionId)?.whenIdle()
  const stored = await storedText(ctx, sessionId)
  expect(stored).toContain('edited first question')
  expect(stored).not.toContain('"text":"first question"')
  expect(stored).not.toContain('"text":"second question"')
  expect(stored).not.toContain('answer one')
  expect(stored).not.toContain('answer two')
  const events = await ctx.sessionQuery.readSession(sessionId)
  expect(events.events.flatMap(event => event.type === 'turn/start' ? [event.data.turn] : [])).toEqual([1])
  const users = events.events.flatMap(event => event.type === 'user/message' ? [event.data] : [])
  expect(users).toHaveLength(1)
  expect(users[0]?.content).toEqual([{ type: 'text', text: 'edited first question' }])
})

it('cancels and settles a running Turn before rewriting its opening message', async () => {
  const { ctx, remote, adapter } = await setup({ script: ['hang', textResponse('answer edited')] })
  const sessionId = sid('edit-running')
  await open(remote, ctx, sessionId)
  expect((await remote.prompt(prompt(sessionId, 'p1', 'original question'))).ok).toBe(true)
  await vi.waitFor(() => { expect(adapter.requests).toHaveLength(1) })
  const target = (await userMessages(ctx, sessionId))[0]
  expect(target).toBeDefined()

  const result = await remote.edit(edit(sessionId, target?.id ?? '', 'edit-running', 'edited question'))

  expect(result.ok).toBe(true)
  const reopened = ctx.agents.get(sessionId)
  await reopened?.whenIdle()
  const stored = await storedText(ctx, sessionId)
  expect(stored).not.toContain('original question')
  expect(stored).toContain('edited question')
  expect(stored).not.toContain('partial')
  const events = await ctx.sessionQuery.readSession(sessionId)
  expect(events.events.flatMap(event => event.type === 'turn/start' ? [event.data.turn] : [])).toEqual([1])
  const userText = events.events.flatMap(event =>
    event.type === 'user/message' ? event.data.content.flatMap(block => block.type === 'text' ? [block.text] : []) : [])
  expect(userText).toEqual(['edited question'])
  const latest = adapter.requests.at(-1)
  const latestUser = JSON.stringify(latest?.messages.filter(message => message.role === 'user'))
  expect(latestUser).toContain('edited question')
  expect(latestUser).not.toContain('original question')
})

it('refuses a message that is not a durable Turn opener without touching the log', async () => {
  const { ctx, remote, adapter } = await setup({ script: [textResponse('answer one')] })
  const sessionId = sid('edit-invalid')
  const agent = await open(remote, ctx, sessionId)
  expect((await remote.prompt(prompt(sessionId, 'p1', 'only question'))).ok).toBe(true)
  await agent.whenIdle()
  const before = await storedText(ctx, sessionId)

  const result = await remote.edit(edit(sessionId, 'message-does-not-exist', 'edit-invalid', 'replacement'))

  expect(result.ok).toBe(false)
  expect(result.ok ? undefined : remoteErrorOf(result.error)).toMatchObject({
    code: 'session/edit-invalid',
    details: { sessionId, messageId: 'message-does-not-exist', reason: 'not-found' },
  })
  expect(await storedText(ctx, sessionId)).toBe(before)
  expect(adapter.requests).toHaveLength(1)
})

it('leaves the stored Session unchanged when the rewrite fails, and a retry succeeds', async () => {
  const { ctx, remote } = await setup({ script: [textResponse('answer one'), textResponse('answer two'), textResponse('answer retried')] })
  const sessionId = sid('edit-failure')
  const agent = await open(remote, ctx, sessionId)
  for (const [id, text] of [['p1', 'first question'], ['p2', 'second question']] as const) {
    expect((await remote.prompt(prompt(sessionId, id, text))).ok).toBe(true)
    await agent.whenIdle()
  }
  const target = (await userMessages(ctx, sessionId))[1]
  expect(target).toBeDefined()
  const before = await storedText(ctx, sessionId)
  const rewritten: SessionId[] = []
  ctx.on('api-session/rewritten', (id: SessionId) => { rewritten.push(id) })
  const rewrite = vi.spyOn(ctx.sessionPersistence, 'rewrite')
  rewrite.mockRejectedValueOnce(new Error('disk full'))

  const failed = await remote.edit(edit(sessionId, target?.id ?? '', 'edit-failed', 'corrected question'))

  expect(failed.ok).toBe(false)
  expect(failed.ok ? undefined : remoteErrorOf(failed.error)).toMatchObject({
    code: 'session/edit-failed',
    details: { sessionId, stage: 'rewrite' },
  })
  expect(await storedText(ctx, sessionId)).toBe(before)
  expect((await userMessages(ctx, sessionId)).map(message => message.content)).toEqual([
    [{ type: 'text', text: 'first question' }],
    [{ type: 'text', text: 'second question' }],
  ])
  expect(rewritten).toEqual([])

  const retried = await remote.edit(edit(sessionId, target?.id ?? '', 'edit-retried', 'corrected question'))
  expect(retried.ok).toBe(true)
  expect(rewritten).toEqual([sessionId])
  await ctx.agents.get(sessionId)?.whenIdle()
  const after = await storedText(ctx, sessionId)
  expect(after).toContain('corrected question')
  expect(after).not.toContain('second question')
  expect(rewrite).toHaveBeenCalledTimes(2)
})

it('refuses append-only storage without cancelling or rewriting anything', async () => {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(SessionStore)
  const sessionId = sid('edit-append-only')
  const header = buildSessionHeader(sessionId, { cwd: process.cwd() })
  const rewrite = vi.fn(() => Promise.reject(new Error('rewrite must not be attempted')))
  ctx.provide('sessionPersistence', testSessionPersistence(ctx, {
    list: async () => [header],
    canRewrite: false,
    rewrite,
  }) as never)
  const agents = new ApiSessionAgentController(ctx)
  const editor = new SessionEditCommand(ctx, agents, new SessionCommandController(ctx, agents, process.cwd()))

  const failure = await editor.edit({
    sessionId,
    messageId: brandString<MessageId>('message'),
    requestId: requestId('edit-append-only'),
    text: 'replacement',
  }, { kind: 'user', rpcId: requestId('edit-append-only') })
    .catch((error: unknown) => error)

  expect(remoteErrorOf(failure)).toMatchObject({
    code: 'session/edit-unsupported',
    details: { sessionId },
  })
  expect(rewrite).not.toHaveBeenCalled()
})

it('refuses blank replacement text before touching the Session', async () => {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  const agents = new ApiSessionAgentController(ctx)
  const editor = new SessionEditCommand(ctx, agents, new SessionCommandController(ctx, agents, process.cwd()))

  const failure = await editor.edit({
    sessionId: sid('edit-blank'),
    messageId: brandString<MessageId>('message'),
    requestId: requestId('edit-blank'),
    text: '   ',
  }, { kind: 'user', rpcId: requestId('edit-blank') }).catch((error: unknown) => error)

  expect(remoteErrorOf(failure)).toMatchObject({ code: 'gateway/bad-request' })
})

it('refuses an invalid target on a cold Session without writing a resume marker', async () => {
  const { ctx, remote } = await setup({ script: [textResponse('answer one')] })
  const templateId = sid('cold-invalid-template')
  const templateAgent = await open(remote, ctx, templateId)
  expect((await remote.prompt(prompt(templateId, 'template-p', 'template question'))).ok).toBe(true)
  await templateAgent.whenIdle()
  const template = await storedSession(ctx, templateId)
  const coldId = sid('cold-invalid-target')
  await storeSession(ctx, buildSessionHeader(coldId, { cwd: process.cwd() }), template.events)
  const before = await storedText(ctx, coldId)

  const result = await remote.edit(edit(coldId, 'missing-message', 'cold-invalid-edit', 'replacement'))

  expect(result.ok ? undefined : remoteErrorOf(result.error)).toMatchObject({
    code: 'session/edit-invalid',
    details: { sessionId: coldId, messageId: 'missing-message', reason: 'not-found' },
  })
  expect(await storedText(ctx, coldId)).toBe(before)
  expect(ctx.agents.get(coldId)).toBeUndefined()
})

it('returns the original acceptance for an already-admitted edit retry on a cold Session', async () => {
  const { ctx, remote } = await setup({ script: [textResponse('answer one')] })
  const templateId = sid('cold-retry-template')
  const templateAgent = await open(remote, ctx, templateId)
  expect((await remote.prompt(prompt(templateId, 'template-p', 'template question'))).ok).toBe(true)
  await templateAgent.whenIdle()
  const template = await storedSession(ctx, templateId)
  const coldId = sid('cold-retry')
  await storeSession(ctx, buildSessionHeader(coldId, { cwd: process.cwd() }), template.events)
  const before = await storedText(ctx, coldId)
  const rewrite = vi.spyOn(ctx.sessionPersistence, 'rewrite')

  const result = await remote.edit(edit(coldId, 'missing-message', 'template-p', 'replacement'))

  expect(result).toEqual({ ok: true, value: { accepted: true } })
  expect(rewrite).not.toHaveBeenCalled()
  expect(await storedText(ctx, coldId)).toBe(before)
  expect(ctx.agents.get(coldId)).toBeUndefined()
})

it('maps cold read failures for editing to stable wire errors', async () => {
  const { ctx, remote } = await setup({ script: [textResponse('answer one')] })
  const templateId = sid('cold-read-failure-template')
  const templateAgent = await open(remote, ctx, templateId)
  expect((await remote.prompt(prompt(templateId, 'template-p', 'template question'))).ok).toBe(true)
  await templateAgent.whenIdle()
  const template = await storedSession(ctx, templateId)
  const coldId = sid('cold-read-failure')
  await storeSession(ctx, buildSessionHeader(coldId, { cwd: process.cwd() }), template.events)
  const before = await storedText(ctx, coldId)
  const openSpy = vi.spyOn(ctx.sessionPersistence, 'open')
  const attempt = () => remote.edit(edit(coldId, 'missing-message', 'cold-read-edit', 'replacement'))

  openSpy.mockRejectedValueOnce(new SessionPersistenceNotFoundError(coldId))
  const missing = await attempt()
  expect(missing.ok ? undefined : remoteErrorOf(missing.error)).toMatchObject({ code: 'session/not-found' })
  openSpy.mockRejectedValueOnce(new SessionPersistenceBusyError(coldId))
  const busy = await attempt()
  expect(busy.ok ? undefined : remoteErrorOf(busy.error)).toMatchObject({ code: 'session/in-use' })
  openSpy.mockRejectedValueOnce(new Error('read broken'))
  const broken = await attempt()
  expect(broken.ok ? undefined : remoteErrorOf(broken.error)).toMatchObject({ code: 'gateway/internal' })
  const realOpen = ctx.sessionPersistence.open.bind(ctx.sessionPersistence)
  openSpy.mockImplementationOnce(async (sessionId, access, options) => {
    const real = await realOpen(sessionId, access, options)
    return {
      id: real.id,
      header: real.header,
      inheritedEventCount: real.inheritedEventCount,
      access: real.access,
      read: () => Promise.reject(new Error('read broken')),
      close: () => real.close(),
    } as never
  })
  const readFailed = await attempt()
  expect(readFailed.ok ? undefined : remoteErrorOf(readFailed.error)).toMatchObject({ code: 'gateway/internal' })
  expect(await storedText(ctx, coldId)).toBe(before)
})

it('leaves a cold Session unchanged when its rewrite fails', async () => {
  const { ctx, remote } = await setup({ script: [textResponse('answer one')] })
  const templateId = sid('cold-failure-template')
  const templateAgent = await open(remote, ctx, templateId)
  expect((await remote.prompt(prompt(templateId, 'template-p', 'template question'))).ok).toBe(true)
  await templateAgent.whenIdle()
  const template = await storedSession(ctx, templateId)
  const coldId = sid('cold-failure')
  await storeSession(ctx, buildSessionHeader(coldId, { cwd: process.cwd() }), template.events)
  const target = template.events.find(event => event.type === 'user/message')
  if (target?.type !== 'user/message') throw new Error('template has no user message')
  const before = await storedText(ctx, coldId)
  const rewrite = vi.spyOn(ctx.sessionPersistence, 'rewrite').mockRejectedValueOnce(new Error('disk full'))

  const result = await remote.edit(edit(coldId, target.data.id, 'cold-failed-edit', 'corrected cold question'))

  expect(result.ok ? undefined : remoteErrorOf(result.error)).toMatchObject({
    code: 'session/edit-failed',
    details: { sessionId: coldId, stage: 'rewrite' },
  })
  expect(await storedText(ctx, coldId)).toBe(before)
  expect(rewrite).toHaveBeenCalledOnce()
  expect(ctx.agents.get(coldId)).toBeUndefined()
})

it('edits a cold Session without resuming it before the rewrite', async () => {
  const { ctx, remote } = await setup({
    script: [textResponse('answer one'), textResponse('answer cold edited')],
  })
  const templateId = sid('cold-edit-template')
  const templateAgent = await open(remote, ctx, templateId)
  expect((await remote.prompt(prompt(templateId, 'template-p', 'template question'))).ok).toBe(true)
  await templateAgent.whenIdle()
  const template = await storedSession(ctx, templateId)
  const coldId = sid('cold-edit')
  await storeSession(ctx, buildSessionHeader(coldId, { cwd: process.cwd() }), template.events)
  const target = template.events.find(event => event.type === 'user/message')
  if (target?.type !== 'user/message') throw new Error('template has no user message')

  const result = await remote.edit(edit(coldId, target.data.id, 'cold-edit-request', 'corrected cold question'))

  expect(result).toEqual({ ok: true, value: { accepted: true } })
  const reopened = ctx.agents.get(coldId)
  expect(reopened).toBeDefined()
  await reopened?.whenIdle()
  const stored = await storedText(ctx, coldId)
  expect(stored).toContain('corrected cold question')
  expect(stored).not.toContain('template question')
  expect(stored).not.toContain('answer one')
})

it('reports a composition without a persistence backend as an internal error', async () => {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(SessionStore)
  const agents = new ApiSessionAgentController(ctx)
  const editor = new SessionEditCommand(ctx, agents, new SessionCommandController(ctx, agents, process.cwd()))

  const failure = await editor.edit({
    sessionId: sid('edit-no-backend'),
    messageId: brandString<MessageId>('message'),
    requestId: requestId('edit-no-backend'),
    text: 'replacement',
  }, { kind: 'user', rpcId: requestId('edit-no-backend') })
    .catch((error: unknown) => error)

  expect(remoteErrorOf(failure)).toMatchObject({ code: 'gateway/internal' })
})

it('edits a message inside a fork inherited prefix and continues from the corrected Turn', async () => {
  const { ctx, remote, adapter } = await setup({
    script: [
      textResponse('answer one'),
      textResponse('answer two'),
      textResponse('child own answer'),
      textResponse('answer corrected'),
      textResponse('own answer later'),
      textResponse('own answer edited'),
    ],
  })
  const parentId = sid('edit-inherited-parent')
  const parent = await open(remote, ctx, parentId)
  for (const [id, text] of [['p1', 'first question'], ['p2', 'second question']] as const) {
    expect((await remote.prompt(prompt(parentId, id, text))).ok).toBe(true)
    await parent.whenIdle()
  }
  const parentEvents = (await ctx.sessionQuery.readSession(parentId)).events
  const targetBoundary = parentEvents.find(event => event.type === 'turn/start' && event.data.turn === 2)
  if (targetBoundary === undefined) throw new Error('fixture parent has no second Turn')
  const boundarySeq = targetBoundary.seq
  const forked = await remote.fork({ sessionId: parentId })
  if (!forked.ok) throw forked.error
  const childId = forked.value.sessionId
  expect((await remote.prompt(prompt(childId, 'p3', 'third question'))).ok).toBe(true)
  await ctx.agents.get(childId)?.whenIdle()
  const inherited = (await userMessages(ctx, childId))[1]
  expect(inherited?.content).toEqual([{ type: 'text', text: 'second question' }])

  const result = await remote.edit(edit(childId, inherited?.id ?? '', 'edit-inherited', 'corrected question'))

  expect(result).toEqual({ ok: true, value: { accepted: true } })
  const reopened = ctx.agents.get(childId)
  expect(reopened).toBeDefined()
  await reopened?.whenIdle()
  expect(reopened?.session.inheritedEventCount).toBe(boundarySeq)
  const persisted = await storedSession(ctx, childId)
  expect(persisted.header).toMatchObject({ id: childId, isSeeded: true })
  expect(persisted.inheritedEventCount).toBe(boundarySeq)
  expect(persisted.events.map(event => event.seq)).toEqual(persisted.events.map((_, index) => index))
  expect(persisted.events[boundarySeq]).toMatchObject({
    type: 'session/end-seed', seq: boundarySeq, data: { inherited: true },
  })
  expect(persisted.events.filter(event =>
    event.type === 'session/end-seed' && event.data.inherited === true)).toEqual([
    expect.objectContaining({ seq: boundarySeq, data: { inherited: true } }),
  ])
  const stored = JSON.stringify(persisted.events)
  expect(stored).toContain('first question')
  expect(stored).toContain('corrected question')
  expect(stored).not.toContain('second question')
  expect(stored).not.toContain('answer two')
  expect(stored).not.toContain('third question')
  expect(stored).not.toContain('child own answer')
  const events = (await ctx.sessionQuery.readSession(childId)).events
  expect(events.flatMap(event => event.type === 'turn/start' ? [event.data.turn] : [])).toEqual([1, 2])
  const latestRequest = adapter.requests.at(-1)
  const latestUser = JSON.stringify(latestRequest?.messages.filter(message => message.role === 'user'))
  expect(latestUser).toContain('corrected question')
  expect(latestUser).not.toContain('second question')
  expect(latestUser).not.toContain('third question')
  expect((await searchHits(remote, 'second question')).map(item => item.sessionId)).not.toContain(childId)
  expect((await searchHits(remote, 'corrected question')).map(item => item.sessionId)).toContain(childId)

  // Own-history edits in the same fork keep the rewritten inherited cut intact.
  expect((await remote.prompt(prompt(childId, 'p4', 'later own question'))).ok).toBe(true)
  await ctx.agents.get(childId)?.whenIdle()
  const own = (await userMessages(ctx, childId)).at(-1)
  expect(own?.content).toEqual([{ type: 'text', text: 'later own question' }])
  const ownEdit = await remote.edit(edit(childId, own?.id ?? '', 'edit-own-in-fork', 'corrected own question'))
  expect(ownEdit).toEqual({ ok: true, value: { accepted: true } })
  await ctx.agents.get(childId)?.whenIdle()
  const afterOwn = await storedSession(ctx, childId)
  expect(afterOwn.inheritedEventCount).toBe(boundarySeq)
  expect(afterOwn.events[boundarySeq]).toMatchObject({
    type: 'session/end-seed', seq: boundarySeq, data: { inherited: true },
  })
  expect(JSON.stringify(afterOwn.events)).toContain('corrected own question')
  expect(JSON.stringify(afterOwn.events)).not.toContain('later own question')
  expect((await ctx.sessionQuery.readSession(childId)).events.flatMap(event =>
    event.type === 'turn/start' ? [event.data.turn] : [])).toEqual([1, 2, 3])
})

it('clears isSeeded when editing the first inherited message of a fork', async () => {
  const { ctx, remote, adapter } = await setup({
    script: [
      textResponse('answer one'),
      textResponse('answer two'),
      textResponse('answer first edited'),
    ],
  })
  const parentId = sid('edit-first-inherited-parent')
  const parent = await open(remote, ctx, parentId)
  for (const [id, text] of [['p1', 'first question'], ['p2', 'second question']] as const) {
    expect((await remote.prompt(prompt(parentId, id, text))).ok).toBe(true)
    await parent.whenIdle()
  }
  const forked = await remote.fork({ sessionId: parentId })
  if (!forked.ok) throw forked.error
  const childId = forked.value.sessionId
  const inherited = (await userMessages(ctx, childId))[0]
  expect(inherited?.content).toEqual([{ type: 'text', text: 'first question' }])

  const result = await remote.edit(edit(childId, inherited?.id ?? '', 'edit-first-inherited', 'edited first question'))

  expect(result).toEqual({ ok: true, value: { accepted: true } })
  const reopened = ctx.agents.get(childId)
  expect(reopened).toBeDefined()
  await reopened?.whenIdle()
  expect(reopened?.session.header.isSeeded).toBe(false)
  expect(reopened?.session.inheritedEventCount).toBe(0)
  const persisted = await storedSession(ctx, childId)
  expect(persisted.header).toMatchObject({ id: childId, isSeeded: false })
  expect(persisted.inheritedEventCount).toBe(0)
  expect(persisted.events.map(event => event.seq)).toEqual(persisted.events.map((_, index) => index))
  expect(persisted.events.some(event =>
    event.type === 'session/end-seed' && event.data.inherited === true)).toBe(false)
  const stored = JSON.stringify(persisted.events)
  expect(stored).toContain('edited first question')
  expect(stored).toContain('answer first edited')
  expect(stored).not.toContain('"text":"first question"')
  expect(stored).not.toContain('second question')
  expect(stored).not.toContain('answer one')
  expect(stored).not.toContain('answer two')
  const events = (await ctx.sessionQuery.readSession(childId)).events
  expect(events.flatMap(event => event.type === 'turn/start' ? [event.data.turn] : [])).toEqual([1])
  const users = events.flatMap(event => event.type === 'user/message' ? [event.data] : [])
  expect(users).toHaveLength(1)
  expect(users[0]?.content).toEqual([{ type: 'text', text: 'edited first question' }])
  const latestRequest = adapter.requests.at(-1)
  const latestUser = JSON.stringify(latestRequest?.messages.filter(message => message.role === 'user'))
  expect(latestUser).toContain('edited first question')
  expect(latestUser).not.toContain('"text":"first question"')
  expect(latestUser).not.toContain('second question')
})
