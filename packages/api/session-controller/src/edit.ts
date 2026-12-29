/**
 * Destructive in-place edit of one sent prompt: truncate the stored log at the
 * target Turn, shrink or clear a fork-inherited cut so its end-seed marker sits
 * at the new boundary, scrub the target inbox admission together with every
 * unsent queued input, rewrite the log, purge derived rows, re-open the Session
 * from the rewritten log, and admit the edited text as exactly one new Turn.
 * @module @deepseek-ai/dsh-api-session-controller/edit
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { MessageId, MessageSource } from '@deepseek-ai/dsh-llm'
import {
  SessionLogOffset,
  SessionSeq,
  type Session,
  type SessionEvent,
  type SessionEventMap,
  type SessionId,
  type SessionHeader,
  type UserMessage,
} from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-session-projection-cache'
import type {} from '@deepseek-ai/dsh-session-query'
import type { SessionHandle, SessionPersistence, SessionRewrite } from '@deepseek-ai/dsh-session-persistence'
import { RemoteError, remoteErrorOf } from '@deepseek-ai/dsh-typert-protocol'
import type { ApiSessionAgentController } from './agent.ts'
import { hasPromptContent, type SessionCommandController } from './commands.ts'
import type {
  SessionEditRejectionReason,
  SessionEditRequest,
  SessionEditValue,
  SessionPromptRequest,
} from './types.ts'

/** Pending queues of the durable inbox, in the order one Turn consumes them. */
interface InboxQueues {
  'next-turn': UserMessage[]
  'next-step': UserMessage[]
}

/** Claims one Turn took from the queues and has not settled. */
interface InboxClaims {
  pending: UserMessage[]
  interrupted: UserMessage[]
}

/** Inbox state folded from durable splices, without the wire view. */
interface InboxFoldState {
  queues: InboxQueues
  claim: InboxClaims
}

/** One applied `agent/inbox/spliced` event. */
interface SpliceFacts {
  /** Queue contents immediately before the splice. */
  readonly before: readonly UserMessage[]
  /** Messages the splice removed from that queue. */
  readonly removed: readonly UserMessage[]
}

/** Exact durable boundary of one editable Turn. */
export interface EditTarget {
  /** Sequence of the Turn's `turn/start`, the first removed event. */
  readonly turnStartSeq: number
}

/** A target refusal carrying the wire reason the Host reports. */
export class EditTargetError extends Error {
  /** @param reason - why the message cannot be edited in place. */
  constructor(readonly reason: SessionEditRejectionReason) {
    super(`message is not editable in place: ${reason}`)
  }
}

/** A rewritten log that cannot satisfy the inbox invariants; the edit stops before storage. */
export class EditLogError extends Error {}

function emptyFoldState(): InboxFoldState {
  return {
    queues: { 'next-turn': [], 'next-step': [] },
    claim: { pending: [], interrupted: [] },
  }
}

/**
 * Apply one splice with the projection's exact bounds and claim rules.
 * @param state - mutable fold state advanced by the splice.
 * @param splice - the committed splice payload.
 * @returns the queue before the splice and the messages it removed.
 */
function applySplice(state: InboxFoldState, splice: SessionEventMap['agent/inbox/spliced']): SpliceFacts {
  const queue = state.queues[splice.target]
  const removedCount = splice.removedCount ?? 0
  if (!Number.isSafeInteger(splice.start) || splice.start < 0 || splice.start > queue.length
    || !Number.isSafeInteger(removedCount) || removedCount < 0 || splice.start + removedCount > queue.length) {
    throw new EditLogError('stored inbox splice is out of bounds')
  }
  const before = queue.slice()
  const removed = queue.splice(splice.start, removedCount, ...splice.inserted)
  if (removed.length > 0) {
    if (splice.outcome !== 'canceled') {
      state.claim.pending.push(...removed)
    } else {
      const discarded = new Set(removed.map(message => message.id))
      for (const message of splice.inserted) discarded.delete(message.id)
      state.claim.pending = state.claim.pending.filter(message => !discarded.has(message.id))
      state.claim.interrupted = state.claim.interrupted.filter(message => !discarded.has(message.id))
    }
  }
  return { before, removed }
}

/**
 * Advance claim state for one non-splice event, as the inbox projection does.
 * @param state - mutable fold state.
 * @param event - the committed event.
 */
function applyClaimEvent(state: InboxFoldState, event: SessionEvent): void {
  switch (event.type) {
    case 'step/start':
      if (state.claim.pending.length > 0) state.claim.pending = []
      break
    case 'turn/end':
      state.claim.interrupted = event.data.reason.kind === 'interrupted' ? state.claim.pending : []
      state.claim.pending = []
      break
    case 'session/end-seed':
      if (event.data.inherited !== true) break
      state.claim.pending = []
      state.claim.interrupted = []
      break
    default:
      break
  }
}

/**
 * Fold the retained prefix's inbox state and record each splice's facts.
 * @param events - retained events in log order.
 * @param clearedClaims - when supplied, receives messages whose pending claim
 *   a later demoted inherited marker clears.
 * @returns the final fold state and facts keyed by event sequence.
 */
function foldRetained(
  events: readonly SessionEvent[],
  clearedClaims?: Set<MessageId>,
): {
  readonly state: InboxFoldState
  readonly splices: Map<number, SpliceFacts>
} {
  const state = emptyFoldState()
  const splices = new Map<number, SpliceFacts>()
  for (const event of events) {
    if (event.type === 'agent/inbox/spliced') {
      splices.set(event.seq, applySplice(state, event.data))
      continue
    }
    if (clearedClaims !== undefined && event.type === 'session/end-seed' && event.data.inherited === true) {
      // A retained turn/start would keep the seed; with none, an interrupted
      // claim cannot exist, so only the pending claim can be set here.
      for (const message of state.claim.pending) clearedClaims.add(message.id)
    }
    applyClaimEvent(state, event)
  }
  return { state, splices }
}

/**
 * Find which message opened each Turn, from the claim that took it from `next-turn`.
 * @param events - complete session log.
 * @returns opener message by Turn number.
 */
function turnOpeners(events: readonly SessionEvent[]): Map<number, UserMessage> {
  const state = emptyFoldState()
  const openers = new Map<number, UserMessage>()
  let turn: number | undefined
  for (const event of events) {
    if (event.type === 'turn/start') {
      turn = event.data.turn
      continue
    }
    if (event.type === 'turn/end') {
      turn = undefined
      continue
    }
    if (event.type !== 'agent/inbox/spliced') continue
    const { removed } = applySplice(state, event.data)
    const opener = removed.at(0)
    if (turn !== undefined
      && opener !== undefined
      && event.data.target === 'next-turn'
      && event.data.outcome !== 'canceled'
      && !openers.has(turn)) {
      openers.set(turn, opener)
    }
  }
  return openers
}

/**
 * Whether the stored log already admitted a prompt carrying this request identity.
 * @param events - stored events in log order.
 * @param requestId - client-minted prompt identity to look up.
 * @param inheritedEventCount - fork-inherited prefix length whose copied ids are not this Session's requests.
 * @returns whether this Session already admitted the request.
 */
export function eventsContainPromptRequest(
  events: readonly SessionEvent[],
  requestId: SessionEditRequest['requestId'],
  inheritedEventCount: number,
): boolean {
  const seen = new Set<MessageId>()
  for (const event of events) {
    const messages = event.type === 'agent/inbox/spliced' ? event.data.inserted
      : event.type === 'user/message' ? [event.data] : undefined
    if (messages === undefined) continue
    for (const message of messages) {
      if (seen.has(message.id)) continue
      seen.add(message.id)
      if (event.seq < inheritedEventCount) continue
      const source = message.source
      if ((source.kind === 'user' || source.kind === 'retry') && 'rpcId' in source
        && source.rpcId === requestId) return true
    }
  }
  return false
}

/**
 * Locate and validate one editable message, resolving the Turn it opened.
 * @param events - complete session log.
 * @param messageId - durable message identity the caller asked to edit.
 * @returns the Turn boundary the rewrite truncates at.
 * @throws {EditTargetError} naming why the message is not editable.
 */
export function locateEditTarget(
  events: readonly SessionEvent[],
  messageId: MessageId,
): EditTarget {
  const targetIndex = events.findIndex(event => event.type === 'user/message' && event.data.id === messageId)
  if (targetIndex < 0) throw new EditTargetError('not-found')
  const target = events[targetIndex]
  if (target === undefined) throw new EditTargetError('not-found')
  if (target.type !== 'user/message') throw new EditTargetError('not-user-message')
  if (target.surfaceOp !== 'append') throw new EditTargetError('replaced')
  if (target.data.source.kind !== 'user') throw new EditTargetError('not-user-message')
  if (target.data.content.length === 0) throw new EditTargetError('empty-content')
  if (target.data.content.some(block => block.type !== 'text')) throw new EditTargetError('non-text-content')
  let turnStart: SessionEvent<'turn/start'> | undefined
  for (let index = targetIndex - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event?.type === 'turn/start') {
      turnStart = event
      break
    }
  }
  if (turnStart === undefined) throw new EditTargetError('not-turn-opener')
  if (turnOpeners(events).get(turnStart.data.turn)?.id !== messageId) throw new EditTargetError('not-turn-opener')
  return { turnStartSeq: turnStart.seq }
}

/**
 * Build the replacement log for one edit: every retained inbox admission drops
 * the messages the truncation would otherwise leave pending, with its position
 * and removal count recomputed so no sequence number is renumbered. A target
 * inside a fork's inherited prefix shrinks the inherited cut to the new
 * boundary and places the tagged end-seed marker there. Editing the first
 * inherited Turn leaves no inherited history to preserve: the retained
 * records become this Session's own history, the header is no longer seeded,
 * and any earlier inherited marker loses its tag.
 * @param events - complete session log.
 * @param target - validated Turn boundary.
 * @param session - live Session supplying the preserved header and inherited cut.
 * @returns the complete atomic replacement for the persistence rewrite.
 * @throws {EditLogError} when the rewritten admissions cannot fold consistently.
 */
export function buildEditReplacement(
  events: readonly SessionEvent[],
  target: EditTarget,
  session: Pick<Session, 'header' | 'inheritedEventCount'>,
): SessionRewrite {
  const retained = events.filter(event => event.seq < target.turnStartSeq)
  const insideInherited = target.turnStartSeq < session.inheritedEventCount
  // Retained records before the first Turn are setup scaffolding with no
  // inherited message; the edited Turn restarts the conversation as unseeded.
  const clearsSeed = insideInherited && !retained.some(event => event.type === 'turn/start')
  const inheritedEventCount = clearsSeed
    ? 0
    : insideInherited ? target.turnStartSeq : session.inheritedEventCount
  const clonedHeader = structuredClone(session.header)
  const header = clearsSeed ? { ...clonedHeader, isSeeded: false } : clonedHeader
  // Demoting an earlier inherited marker drops its claim-clearing effect, so
  // messages that marker discarded from an unopened claim must leave the log too.
  const clearedByMarker = new Set<MessageId>()
  const { state, splices } = foldRetained(retained, clearsSeed ? clearedByMarker : undefined)
  // Everything still queued, or still claimed for an unopened step, is content
  // the edit discards: the target message, unsent queued input, and a claim an
  // interrupted earlier Turn would restore on the next open.
  const discarded = new Set<MessageId>([
    ...clearedByMarker,
    ...state.queues['next-turn'].map(message => message.id),
    ...state.queues['next-step'].map(message => message.id),
    ...state.claim.pending.map(message => message.id),
    ...state.claim.interrupted.map(message => message.id),
  ])
  const rewrittenState = emptyFoldState()
  const rewritten: SessionEvent[] = []
  for (const event of retained) {
    if (event.type !== 'agent/inbox/spliced') {
      if (clearsSeed && event.type === 'session/end-seed' && event.data.inherited === true) {
        const demoted: SessionEvent<'session/end-seed'> = { ...event, data: {} }
        applyClaimEvent(rewrittenState, demoted)
        rewritten.push(demoted)
        continue
      }
      applyClaimEvent(rewrittenState, event)
      rewritten.push(event)
      continue
    }
    const facts = splices.get(event.seq)
    if (facts === undefined) throw new EditLogError('retained inbox splice was not folded')
    const survivingBefore = facts.before
      .slice(0, event.data.start)
      .filter(message => !discarded.has(message.id)).length
    const survivingRemoved = facts.removed.filter(message => !discarded.has(message.id))
    const inserted = event.data.inserted.filter(message => !discarded.has(message.id))
    const data: SessionEventMap['agent/inbox/spliced'] = {
      target: event.data.target,
      start: survivingBefore,
      ...(survivingRemoved.length === 0 ? {} : { removedCount: survivingRemoved.length }),
      inserted,
      ...(event.data.outcome === undefined ? {} : { outcome: event.data.outcome }),
    }
    applySplice(rewrittenState, data)
    rewritten.push({ ...event, data })
  }
  if (rewrittenState.queues['next-turn'].length > 0
    || rewrittenState.queues['next-step'].length > 0
    || rewrittenState.claim.pending.length > 0
    || rewrittenState.claim.interrupted.length > 0) {
    throw new EditLogError('rewritten inbox admissions still leave discarded input')
  }
  if (insideInherited && !clearsSeed) {
    // A retained Turn start before the boundary guarantees the prefix is not empty.
    // oxlint-disable-next-line typescript/no-non-null-assertion
    const boundary = rewritten.at(-1)!
    rewritten.push({
      type: 'session/end-seed',
      seq: SessionSeq(inheritedEventCount),
      time: boundary.time,
      data: { inherited: true },
    })
  }
  return {
    header,
    inheritedEventCount: SessionLogOffset(inheritedEventCount),
    events: rewritten,
  }
}

/** Implements the destructive `session/edit` Host command over Agent, storage, and query services. */
export class SessionEditCommand {
  /**
   * @param ctx - Host context carrying Session storage, query, and optional projection-cache services.
   * @param agents - sole owner of the Agent handles an edit releases and re-opens.
   * @param commands - prompt admission reused so an edit sends exactly as a prompt does.
   */
  constructor(
    private readonly ctx: Context,
    private readonly agents: ApiSessionAgentController,
    private readonly commands: SessionCommandController,
  ) {}

  /**
   * Replace one sent prompt in place and resend it. Edits and deletion of the
   * same Session run one at a time; a running Turn is cancelled and settled
   * before storage is touched.
   * @param request - Session, durable target message, new text, and prompt identity.
   * @param source - caller metadata recorded on the admitted replacement message.
   * @param signal - cancellation before the command takes exclusive control.
   * @returns acknowledgement after the edited text is admitted as the next Turn.
   * @throws {RemoteError} `session/not-found`, `session/subagent`,
   *   `session/edit-unsupported`, `session/edit-invalid`, `session/writer-held`,
   *   `session/in-use`, `session/edit-failed`, or the prompt admission failure.
   */
  async edit(
    request: SessionEditRequest,
    source: MessageSource,
    signal?: AbortSignal,
  ): Promise<SessionEditValue> {
    signal?.throwIfAborted()
    if (!hasPromptContent([{ type: 'text', text: request.text }])) {
      throw new RemoteError('gateway/bad-request', 'edited text must include non-whitespace text', {})
    }
    const state = { rewritten: false }
    try {
      return await this.agents.runExclusive(
        request.sessionId,
        () => this.perform(request, source, signal, state),
      )
    } finally {
      // Publish only after the exclusive operation releases its fence, so a
      // connected Client's reload can resolve the Session immediately.
      if (state.rewritten) this.ctx.emit('api-session/rewritten', request.sessionId)
    }
  }

  private async perform(
    request: SessionEditRequest,
    source: MessageSource,
    signal: AbortSignal | undefined,
    state: { rewritten: boolean },
  ): Promise<SessionEditValue> {
    const sessionId = request.sessionId
    signal?.throwIfAborted()
    const header = await this.requireHeader(sessionId)
    if (header.origin === 'subagent') {
      throw new RemoteError(
        'session/subagent',
        `session "${sessionId}" is a subagent conversation and cannot be edited in place`,
        { sessionId },
      )
    }
    // A backend that cannot replace a committed log can never satisfy this
    // request, so the refusal precedes the cancellation it would otherwise cause.
    const persistence = this.persistence()
    if (!persistence.canRewrite) throw this.unsupportedEdit(sessionId)
    const token = this.agents.beginEdit(sessionId)
    try {
      const replacement = await this.prepareReplacement(request, persistence, token)
      if (replacement === null) return { accepted: true }
      try {
        await persistence.rewrite(sessionId, replacement)
      } catch (error: unknown) {
        throw await this.rewriteFailure(sessionId, error)
      }
      state.rewritten = true
      await this.purgeDerived(sessionId)
      const reopened = await this.agents.resolveAgentForEdit(sessionId, token)
      if ('error' in reopened) {
        throw new RemoteError(
          'session/edit-failed',
          `session "${sessionId}" was rewritten but could not be re-opened: ${reopened.error.message}`,
          { sessionId, stage: 'reopen' },
          { cause: reopened.error },
        )
      }
      const prompt: SessionPromptRequest = {
        sessionId,
        requestId: request.requestId,
        mode: 'queue',
        content: [{ type: 'text', text: request.text }],
      }
      try {
        await this.commands.admitPrompt(reopened.agent, prompt, source)
        return { accepted: true }
      } catch (error: unknown) {
        if (remoteErrorOf(error) !== undefined) throw error
        throw new RemoteError(
          'session/edit-failed',
          `session "${sessionId}" was rewritten but the edited message was not admitted: ${String(error)}`,
          { sessionId, stage: 'admission' },
          { cause: error },
        )
      }
    } finally {
      this.agents.endEdit(sessionId, token)
    }
  }

  /**
   * Prepare the replacement log and release any live Agent. A cold Session is
   * read without resuming it, so an invalid target or failed rewrite never
   * writes the resume marker into its stored log.
   * @param request - validated edit request.
   * @param persistence - mounted storage backend.
   * @param token - exclusive edit fence token for the post-rewrite reopen.
   * @returns the replacement, or null when the request was already admitted.
   */
  private async prepareReplacement(
    request: SessionEditRequest,
    persistence: SessionPersistence,
    token: symbol,
  ): Promise<SessionRewrite | null> {
    const sessionId = request.sessionId
    if (this.ctx.sessions.get(sessionId) === undefined && this.ctx.agents.get(sessionId) === undefined) {
      const stored = await this.readStoredLog(sessionId, persistence)
      if (eventsContainPromptRequest(stored.events, request.requestId, stored.inheritedEventCount)) return null
      const target = this.locate(stored.events, request)
      try {
        return buildEditReplacement(stored.events, target, stored)
      } catch (error: unknown) {
        throw this.rewritePreparationFailure(sessionId, error)
      }
    }
    const opened = await this.agents.resolveAgentForEdit(sessionId, token)
    if ('error' in opened) throw opened.error
    const agent = opened.agent
    // A transport retry of a committed edit observes its admitted message.
    if (this.commands.hasPromptRequest(agent.session, request.requestId)) return null
    const target = this.locate(await agent.session.readEvents(), request)
    if (agent.status === 'running' || agent.inbox.nextTurn.length > 0 || agent.inbox.nextStep.length > 0) {
      agent.cancel({ kind: 'user' })
      await agent.whenIdle()
    }
    const events = await agent.session.readEvents()
    const settled = this.locate(events, request)
    if (settled.turnStartSeq !== target.turnStartSeq) {
      throw new RemoteError(
        'session/edit-failed',
        `session "${sessionId}" changed while its message was being edited`,
        { sessionId, stage: 'rewrite' },
      )
    }
    let replacement: SessionRewrite
    try {
      replacement = buildEditReplacement(events, settled, agent.session)
    } catch (error: unknown) {
      throw this.rewritePreparationFailure(sessionId, error)
    }
    await this.release(agent)
    return replacement
  }

  /**
   * Read one cold stored log for an edit without resuming its Agent.
   * @param sessionId - stored Session identity.
   * @param persistence - mounted storage backend.
   * @returns the stored header, inherited cut, and events.
   */
  private async readStoredLog(
    sessionId: SessionId,
    persistence: SessionPersistence,
  ): Promise<{ header: SessionHeader; inheritedEventCount: SessionLogOffset; events: readonly SessionEvent[] }> {
    let handle: SessionHandle | undefined
    try {
      handle = await persistence.open(sessionId, 'read')
      const read = await handle.read()
      return { header: handle.header, inheritedEventCount: handle.inheritedEventCount, events: read.events }
    } catch (error: unknown) {
      throw await this.readFailure(sessionId, error)
    } finally {
      await handle?.close()
    }
  }

  /** Map one cold read failure to the edit's stable failure. */
  private async readFailure(sessionId: SessionId, error: unknown): Promise<RemoteError> {
    const { SessionPersistenceBusyError, SessionPersistenceNotFoundError } =
      await import('@deepseek-ai/dsh-session-persistence')
    if (error instanceof SessionPersistenceBusyError) {
      return new RemoteError(
        'session/in-use',
        `session "${sessionId}" is still held by an open storage handle`,
        { sessionId },
        { cause: error },
      )
    }
    if (error instanceof SessionPersistenceNotFoundError) {
      return new RemoteError('session/not-found', `session "${sessionId}" not found`, { sessionId }, { cause: error })
    }
    return new RemoteError(
      'gateway/internal',
      `failed to read stored session "${sessionId}" for editing: ${String(error)}`,
      { sessionId },
      { cause: error },
    )
  }

  /** Read the target from the log, mapping one refusal to the wire failure. */
  private locate(events: readonly SessionEvent[], request: SessionEditRequest): EditTarget {
    try {
      return locateEditTarget(events, request.messageId)
    } catch (error: unknown) {
      if (error instanceof EditTargetError) {
        throw new RemoteError(
          'session/edit-invalid',
          `message "${request.messageId}" in session "${request.sessionId}" cannot be edited in place: ${error.reason}`,
          { sessionId: request.sessionId, messageId: request.messageId, reason: error.reason },
          { cause: error },
        )
      }
      throw error
    }
  }

  /** Classify a replacement that failed to build, before anything is released. */
  private rewritePreparationFailure(sessionId: SessionId, error: unknown): RemoteError {
    return new RemoteError(
      'session/edit-failed',
      `session "${sessionId}" cannot be rewritten in place: ${String(error)}`,
      { sessionId, stage: 'rewrite' },
      { cause: error },
    )
  }

  /** Release the live Agent and confirm no Agent or store entry outlives its rewritten log. */
  private async release(agent: Agent): Promise<void> {
    const sessionId = agent.id
    const disposed = await this.agents.disposeAgent(sessionId)
    if (!disposed && (this.ctx.agents.get(sessionId) !== undefined || this.ctx.sessions.get(sessionId) !== undefined)) {
      throw new RemoteError(
        'session/in-use',
        `session "${sessionId}" is still attached to the Host`,
        { sessionId },
      )
    }
  }

  /**
   * Delete the derived rows that still encode the discarded events: the
   * projection checkpoint, which must never outlive its log, and the search
   * index rows. A backend failure is logged because both rebuild from the
   * rewritten log and the edit itself is already committed.
   */
  private async purgeDerived(sessionId: SessionId): Promise<void> {
    const cache = this.ctx.get('sessionProjectionCache')
    if (cache !== undefined) {
      try {
        await cache.purge(sessionId)
      } catch (error: unknown) {
        this.ctx.logger.warn(`session edit: projection cache purge for "${sessionId}" failed: ${String(error)}`)
      }
    }
    try {
      await this.ctx.sessionQuery.invalidateSession(sessionId)
    } catch (error: unknown) {
      this.ctx.logger.warn(`session edit: search index purge for "${sessionId}" failed: ${String(error)}`)
    }
    const sessionSearch = this.ctx.get('sessionSearch')
    if (sessionSearch !== undefined) {
      try {
        await sessionSearch.invalidateSession(sessionId)
      } catch (error: unknown) {
        this.ctx.logger.warn(`session edit: full-text search index refresh for "${sessionId}" failed: ${String(error)}`)
      }
    }
  }

  /**
   * Read the identity witness before releasing anything.
   * @param sessionId - Session being edited.
   * @returns the live or stored header.
   */
  private async requireHeader(sessionId: SessionId): Promise<SessionHeader> {
    const live = this.ctx.sessions.get(sessionId)
    if (live !== undefined) return live.header
    let snapshot
    try {
      snapshot = await this.persistence().stat(sessionId)
    } catch (error: unknown) {
      throw new RemoteError(
        'gateway/internal',
        `failed to inspect session "${sessionId}" before editing it: ${String(error)}`,
        { sessionId },
        { cause: error },
      )
    }
    if (snapshot === undefined) {
      throw new RemoteError('session/not-found', `session "${sessionId}" not found`, { sessionId })
    }
    return snapshot.header
  }

  /** Map the persistence refusal of an unsupported backend into the edit's stable failure. */
  private unsupportedEdit(sessionId: SessionId, cause?: unknown): RemoteError {
    return new RemoteError(
      'session/edit-unsupported',
      `session "${sessionId}" cannot be edited in place: the configured session storage keeps committed sessions`
      + ' append-only and cannot rewrite them; switch the profile to dsh-session-persistence-jsonl to edit',
      { sessionId },
      cause === undefined ? undefined : { cause },
    )
  }

  /** Classify one persistence rewrite failure without claiming the stored Session changed. */
  private async rewriteFailure(sessionId: SessionId, error: unknown): Promise<RemoteError> {
    // The optional peer stays off this module's scope: only a rewrite failure needs its classes.
    const { SessionPersistenceBusyError, SessionPersistenceNotFoundError, SessionPersistenceRewriteUnsupportedError }
      = await import('@deepseek-ai/dsh-session-persistence')
    if (error instanceof SessionPersistenceBusyError) {
      return new RemoteError(
        'session/in-use',
        `session "${sessionId}" is still held by an open storage handle`,
        { sessionId },
        { cause: error },
      )
    }
    if (error instanceof SessionPersistenceNotFoundError) {
      return new RemoteError('session/not-found', `session "${sessionId}" not found`, { sessionId }, { cause: error })
    }
    if (error instanceof SessionPersistenceRewriteUnsupportedError) return this.unsupportedEdit(sessionId, error)
    return new RemoteError(
      'session/edit-failed',
      `failed to rewrite stored session "${sessionId}": ${String(error)}`,
      { sessionId, stage: 'rewrite' },
      { cause: error },
    )
  }

  /**
   * Resolve the mandatory persistence backend explicitly so a composition
   * without one reports a business failure instead of a property error.
   * @returns the session-persistence service.
   */
  private persistence(): SessionPersistence {
    const persistence = this.ctx.get('sessionPersistence')
    if (persistence === undefined) {
      throw new RemoteError(
        'gateway/internal',
        'session editing is unavailable: this deployment mounts no session-persistence backend',
        {},
      )
    }
    return persistence
  }
}
