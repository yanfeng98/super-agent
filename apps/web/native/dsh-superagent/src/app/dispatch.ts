/**
 * Handoff dispatch: one person's authorization to start a manifest feature's Tickets serially by frontier.
 * The authorization covers every entry of one feature; it starts one Ticket at a time and stops taking new Tickets
 * when a worker asks a question, the same Ticket fails twice in a row, or a person revokes it. It never merges.
 */
import { liveTicket, type ActorRef, type Ticket } from '../core/index.ts'
import { UserError } from '../core/errors.ts'
import { KV } from '../kv.ts'
import type { Store } from './store.ts'

/** How many failed reports of one Ticket in a row make the authorization stop and hand back to a person. */
export const DISPATCH_FAILURE_LIMIT = 2

/** Why a handoff dispatch stopped taking new Tickets. */
export type DispatchStopReason = 'attention' | 'failed' | 'revoked'
/** A dispatch that may start Tickets, was stopped by the host, was revoked by a person, or started every entry. */
export type DispatchState = 'running' | 'stopped' | 'revoked' | 'completed'

/** A person's authorization to dispatch one handoff feature, and where the dispatch has got to. */
export interface HandoffDispatch {
  /** The manifest feature slug this authorization covers. */
  feature: string
  /** Every Ticket the feature's manifest maps to, in dependency order. */
  tickets: string[]
  /** How many of them may run at once. The frontier starts one at a time for now. */
  parallel: number
  /** Each time a person granted the authorization, oldest first: the import that created it, or a later explicit tool call. */
  authorizations: DispatchAuthorization[]
  state: DispatchState
  /** The Ticket this dispatch selected last; while it is open, no other entry starts. */
  current?: string
  /** The Tickets this dispatch started, oldest first. */
  started: { ticketId: string; at: string }[]
  /** Why it stopped taking new Tickets; absent while running, or once it started every entry. */
  stop?: DispatchStop
  /** When the dispatch started the feature's last entry. */
  completedAt?: string
  updatedAt: string
}

/** One grant of the authorization and who gave it. */
export interface DispatchAuthorization {
  /** The person, in their Source's own identity. */
  actor: ActorRef
  at: string
  /** Whether the person's manifest import granted it, or a later explicit tool call re-authorized a stopped dispatch. */
  via: 'import' | 'tool'
}

/** Why and when a dispatch stopped; `ticketId` names the Ticket that raised the question or kept failing. */
export interface DispatchStop {
  at: string
  reason: DispatchStopReason
  /** The host for a question or repeated failure, the person for a revocation. */
  by: 'host' | 'person'
  ticketId?: string
  /** The question that was asked, or how many failures the Ticket reported in a row. */
  detail?: string
}

/** A Ticket named in a dispatch view, with its display number and title. */
export interface DispatchTicketView {
  ticket_id: string
  number?: number
  title: string
}

/** One entry of the authorization scope, with where it stands in the dispatch. */
export interface DispatchScopeView extends DispatchTicketView {
  /** The entry's manifest key, when the Ticket records one. */
  key?: string
  /** Whether this dispatch has selected the Ticket. */
  started: boolean
  /** Whether the Ticket's branch merged, which makes it count as landed for Tickets that depend on it. */
  merged: boolean
  /** Whether the Ticket ended, however it ended. */
  ended: boolean
  /** Whether this is the Ticket the dispatch selected last. */
  current: boolean
}

/** What a person, the main Session or the management API reads about one dispatch. */
export interface HandoffDispatchView {
  feature: string
  state: DispatchState
  parallel: number
  authorizations: { by: string; at: string; via: 'import' | 'tool' }[]
  /** The authorization scope: every manifest entry mapped to its Ticket. */
  tickets: DispatchScopeView[]
  current?: DispatchTicketView
  /** Unstarted Tickets whose dependencies have all merged, in dependency order. */
  frontier: DispatchTicketView[]
  started: (DispatchTicketView & { at: string })[]
  stop?: DispatchStop
  completed_at?: string
}

/** The dispatch of one feature, when a person authorized one. */
export function handoffDispatch(store: Store, feature: string): HandoffDispatch | undefined {
  return store.get(KV.runtime.dispatch(feature))
}

/** Every handoff dispatch, oldest first. */
export function handoffDispatches(store: Store): HandoffDispatch[] {
  return store.keys(KV.runtime.dispatch).flatMap(key => store.get(key) ?? [])
    .sort((left, right) => (left.authorizations[0]?.at ?? left.updatedAt)
      .localeCompare(right.authorizations[0]?.at ?? right.updatedAt))
}

/**
 * Records a person's authorization for a feature's manifest entries. The first import creates the dispatch; a later
 * import extends its scope, and re-arms it when new entries were created, but never lifts a stop or a revocation: a
 * person who wants that asks for it explicitly through {@link authorizeHandoffDispatch}.
 * @param store - The store holding the dispatch.
 * @param input - The feature, its Tickets in dependency order, and the person granting the authorization.
 * @param via - The manifest import that created the authorization, or a later explicit tool call.
 * @returns The dispatch after the grant.
 */
export function grantHandoffDispatch(store: Store, input: { feature: string; tickets: readonly string[]; actor: ActorRef },
  via: DispatchAuthorization['via']): HandoffDispatch {
  return store.atomic(() => {
    const at = new Date().toISOString()
    const existing = handoffDispatch(store, input.feature)
    const run: HandoffDispatch = existing ?? { feature: input.feature, tickets: [], parallel: 1, authorizations: [], state: 'running',
      started: [], updatedAt: at }
    run.tickets = [...input.tickets]
    run.authorizations = [...run.authorizations, { actor: input.actor, at, via }]
    // A later import extends the scope but never lifts a stop; an explicit tool authorization does.
    if (via === 'tool' || run.state === 'completed') {
      delete run.completedAt
      delete run.stop
      run.state = 'running'
    }
    run.updatedAt = at
    store.set(KV.runtime.dispatch(input.feature), run)
    return run
  })
}

/**
 * A person explicitly authorizes a feature again, after a stop, a revocation, or a completed feature whose manifest grew.
 * Running Tickets keep running; the next frontier Ticket then starts.
 * @param store - The store holding the dispatch.
 * @param feature - The feature to re-authorize.
 * @param actor - The person authorizing it.
 * @returns The re-authorized dispatch.
 * @throws UserError when no dispatch covers the feature.
 */
export function authorizeHandoffDispatch(store: Store, feature: string, actor: ActorRef): HandoffDispatch {
  const run = handoffDispatch(store, feature)
  if (!run) throw new UserError('unknownHandoffDispatch', { feature })
  return grantHandoffDispatch(store, { feature, tickets: run.tickets, actor }, 'tool')
}

/**
 * Stops a dispatch from starting new Tickets on a person's explicit request. A Ticket that already runs is left alone.
 * @param store - The store holding the dispatch.
 * @param feature - The feature to revoke.
 * @param actor - The person revoking it.
 * @returns The revoked dispatch.
 * @throws UserError when no dispatch covers the feature.
 */
export function revokeHandoffDispatch(store: Store, feature: string, actor: ActorRef): HandoffDispatch {
  const run = handoffDispatch(store, feature)
  if (!run) throw new UserError('unknownHandoffDispatch', { feature })
  return store.atomic(() => {
    const current = handoffDispatch(store, feature)!
    if (current.state !== 'revoked') {
      current.state = 'revoked'
      current.stop = { at: new Date().toISOString(), reason: 'revoked', by: 'person', ...(actor.id ? { detail: actor.id } : {}) }
      current.updatedAt = current.stop.at
      store.set(KV.runtime.dispatch(feature), current)
    }
    return current
  })
}

/**
 * Records that a question or a repeated failure on a Ticket stops each running dispatch that covers it. The running
 * Ticket is not interrupted; the dispatch only stops selecting new ones.
 * @param store - The store holding the dispatch.
 * @param ticketId - The Ticket that raised the question or kept failing.
 * @param reason - `attention` for a question, `failed` for the same Ticket failing twice in a row.
 * @param detail - The question, or how many failed reports the Ticket made in a row.
 * @returns How many dispatches stopped.
 */
export function stopHandoffDispatchFor(store: Store, ticketId: string, reason: 'attention' | 'failed', detail: string): number {
  return store.atomic(() => {
    let stopped = 0
    for (const run of handoffDispatches(store)) {
      if (run.state !== 'running' || !run.tickets.includes(ticketId)) continue
      run.state = 'stopped'
      run.stop = { at: new Date().toISOString(), reason, by: 'host', ticketId, detail }
      run.updatedAt = run.stop.at
      store.set(KV.runtime.dispatch(run.feature), run)
      stopped++
    }
    return stopped
  })
}

/**
 * Whether an automatic start may begin this Ticket's first Assignment now: a Ticket covered by a dispatch starts only
 * when the dispatch selected it, and none starts while that dispatch is stopped or revoked. A Ticket no dispatch covers
 * is unaffected.
 * @param store - The store holding the dispatch.
 * @param ticket - The Ticket whose first Assignment is about to start.
 * @returns True when the start is allowed.
 */
export function dispatchAllowsStart(store: Store, ticket: Ticket): boolean {
  const feature = ticket.handoff?.feature
  if (!feature) return true
  const run = handoffDispatch(store, feature)
  if (!run) return true
  return run.state === 'running' && run.current === ticket.id
}

/**
 * How many of a Ticket's latest Assignments reported `failed` in a row, ignoring one that has not reported yet and
 * reports from before `since`, so a later authorization starts counting again.
 */
export function consecutiveFailures(ticket: Ticket, since = ''): number {
  let count = 0
  for (const assignment of [...ticket.assignments].reverse()) {
    const report = assignment.report
    if (report?.state === 'failed') {
      if (report.at < since) break
      count++
      continue
    }
    if (report === undefined) continue
    break
  }
  return count
}

/**
 * The first Ticket of a dispatch that may start: an open entry whose dependencies have all merged, that this dispatch
 * has not started, in dependency order. Tickets a dispatch started out of band, such as one a person retried after it
 * began, no longer wait here.
 */
export function frontierTicket(store: Store, run: HandoffDispatch): Ticket | undefined {
  const selected = new Set(run.started.map(item => item.ticketId))
  return run.tickets.flatMap(id => {
    if (selected.has(id)) return []
    const ticket = store.tickets.get(id)
    if (!ticket || !liveTicket(ticket)) return []
    if (ticket.assignments.some(assignment => assignment.startedAt)) return []
    // A dependency that was discarded never merges, so the dependent stays off the frontier instead of starting early.
    const landed = (ticket.startAfter ?? []).every(dependency => store.tickets.get(dependency)?.merged)
    return landed ? [ticket] : []
  })[0]
}

/**
 * Advances one dispatch: stop it when a worker asked a question or its current Ticket failed twice in a row, then select
 * the next frontier Ticket once the current one ended, and mark the dispatch complete once every entry started.
 * Selecting a Ticket is recorded in one transaction; the caller starts its pending Assignment.
 * @param store - The store holding the dispatch.
 * @param feature - The feature whose dispatch advances.
 * @returns The Ticket to start now, when the dispatch selected one.
 */
export function advanceHandoffDispatch(store: Store, feature: string): Ticket | undefined {
  return store.atomic(() => {
    const run = handoffDispatch(store, feature)
    if (!run || run.state !== 'running') return undefined
    const started = run.started.flatMap(item => store.tickets.get(item.ticketId) ?? []).filter(liveTicket)
    // A structured question on any Ticket this dispatch started stops it; the worker's own question reaches the person.
    const asked = started.find(ticket => ticket.attention)
    if (asked) {
      run.state = 'stopped'
      run.stop = { at: new Date().toISOString(), reason: 'attention', by: 'host', ticketId: asked.id,
        detail: asked.attention!.question }
      run.updatedAt = run.stop.at
      store.set(KV.runtime.dispatch(feature), run)
      return undefined
    }
    // A later authorization starts the count again, so fixing a repeated failure and authorizing the feature resumes it.
    const since = run.authorizations.at(-1)?.at ?? ''
    const failed = started.find(ticket => consecutiveFailures(ticket, since) >= DISPATCH_FAILURE_LIMIT)
    if (failed) {
      const count = consecutiveFailures(failed, since)
      run.state = 'stopped'
      run.stop = { at: new Date().toISOString(), reason: 'failed', by: 'host', ticketId: failed.id,
        detail: `${count} failed reports in a row` }
      run.updatedAt = run.stop.at
      store.set(KV.runtime.dispatch(feature), run)
      return undefined
    }
    const current = run.current ? store.tickets.get(run.current) : undefined
    if (current && liveTicket(current)) return undefined
    if (run.current) {
      delete run.current
      run.updatedAt = new Date().toISOString()
    }
    const next = frontierTicket(store, run)
    if (next) {
      const at = new Date().toISOString()
      run.current = next.id
      run.started = [...run.started, { ticketId: next.id, at }]
      run.updatedAt = at
      store.set(KV.runtime.dispatch(feature), run)
      return next
    }
    // Every entry started: the authorization has taken on the whole feature and has nothing left to dispatch.
    if (run.tickets.every(id => run.started.some(item => item.ticketId === id))) {
      run.state = 'completed'
      run.completedAt = new Date().toISOString()
      run.updatedAt = run.completedAt
      store.set(KV.runtime.dispatch(feature), run)
    }
    return undefined
  })
}

/**
 * The dispatch views a person, the main Session or the management API reads: the scope, who authorized it, its state,
 * and why it stopped.
 * @param store - The store holding the dispatch.
 * @param feature - One feature, or every dispatch when omitted.
 * @returns One view per dispatch, oldest first.
 */
export function handoffDispatchViews(store: Store, feature?: string): HandoffDispatchView[] {
  const runs = feature === undefined ? handoffDispatches(store) : [handoffDispatch(store, feature)].flatMap(run => run ?? [])
  return runs.map(run => dispatchView(store, run))
}

/** One dispatch as a view, naming its Tickets and the frontier it may start next. */
function dispatchView(store: Store, run: HandoffDispatch): HandoffDispatchView {
  const named = (id: string): DispatchTicketView => {
    const ticket = store.tickets.get(id)
    const number = store.tickets.number(id)
    return { ticket_id: id, ...number ? { number } : {}, title: ticket?.title ?? id }
  }
  const current = run.current ? store.tickets.get(run.current) : undefined
  return {
    feature: run.feature,
    state: run.state,
    parallel: run.parallel,
    authorizations: run.authorizations.map(item => ({ by: item.actor.id, at: item.at, via: item.via })),
    tickets: run.tickets.map(id => {
      const ticket = store.tickets.get(id)
      return { ...named(id), ...ticket?.handoff?.key ? { key: ticket.handoff.key } : {},
        started: run.started.some(item => item.ticketId === id), merged: !!ticket?.merged, ended: !!ticket?.ended,
        current: run.current === id }
    }),
    ...current ? { current: named(current.id) } : {},
    frontier: run.state === 'running' ? [frontierTicket(store, run)].flatMap(ticket => ticket ? [named(ticket.id)] : []) : [],
    started: run.started.map(item => ({ ...named(item.ticketId), at: item.at })),
    ...run.stop ? { stop: { at: run.stop.at, reason: run.stop.reason, by: run.stop.by,
      ...(run.stop.ticketId ? { ticket_id: run.stop.ticketId } : {}),
      ...(run.stop.detail ? { detail: run.stop.detail } : {}) } } : {},
    ...run.completedAt ? { completed_at: run.completedAt } : {},
  }
}
