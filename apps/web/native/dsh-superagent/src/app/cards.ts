/** Compact, bounded model-facing projections of triggers, tickets, threads, and decisions; full texts stay behind readable resources. */
import { designSessionPhase, handoffSourceOf, latestReport, noteOutdated, reasonText, threadKey, ticketStage, type Decision, type Mandate,
  type Thread, type Ticket, type TicketInput, type Trigger, type TriggerDisposition } from '../core/index.ts'
import { batchLine, inputResource } from '../executor/dsh.ts'

/** Collapses whitespace and truncates text for display previews while keeping code, angle brackets, and links intact for model readers. */
export function preview(text: string): string { return text.replace(/\s+/g, ' ').slice(0, 160) }
export function triggerCard(trigger: Trigger, disposition?: TriggerDisposition) {
  return { trigger_id: trigger.id, source: trigger.source, ...(trigger.url ? { source_url: trigger.url } : {}), actor: trigger.actor.id, thread: threadKey(trigger.threads[0]!), human: trigger.human,
    ...trigger.unverified ? { unverified: true } : {}, at: trigger.at,
    preview: preview(trigger.text), chars: trigger.text.length, read: `trigger/${trigger.id}`,
    ...(disposition ? { disposition: { ...(disposition.filtered ? { filtered: reasonText(disposition.filtered) } : {}),
      ...(disposition.decisionId ? { decision_id: disposition.decisionId } : {}),
      delivered_to: disposition.fanout } } : {}) }
}
/** The states a ticket card shows: an open ticket's stage (docs/003), and an ended ticket's outcome. */
export const TICKET_STATES = ['person/approval', 'person/delivery', 'person/answer', 'person/review', 'person/blocked', 'person/failed',
  'working', 'working/queued', 'idle',
  'completed', 'merged', 'closed', 'dropped', 'stopped'] as const
export type TicketCardState = typeof TICKET_STATES[number]
function cardState(ticket: Ticket): TicketCardState {
  if (ticket.ended) return ticket.ended.outcome
  const stage = ticketStage(ticket)
  if (stage.stage === 'person') return `person/${stage.action}`
  return stage.stage === 'idle' ? 'idle' : stage.stage === 'working' && stage.action ? 'working/queued' : 'working'
}
/** The design facts a card carries; `full` adds every merged file, which the agent resource needs for its audit. */
function designCard(ticket: Ticket, full: boolean) {
  const handoff = ticket.design?.handoff
  return { opened_at: ticket.design!.at, phase: designSessionPhase(ticket),
    ...(ticket.design!.abandoned ? { abandoned_at: ticket.design!.abandoned.at } : {}),
    // The engineering skills the session actually loaded, with the catalog entry each name resolved to.
    ...(ticket.design!.skillLoads?.length ? { skills: ticket.design!.skillLoads.map(load => ({ phase: load.phase, name: load.name,
      provider: load.provider, source: load.source, ...(load.upstream === undefined ? {} : { upstream: load.upstream }),
      ...(load.path === undefined ? {} : { path: load.path }), ...(load.personal ? { personal: true } : {}),
      ...(load.allowedBy === undefined ? {} : { allowed_by: load.allowedBy }),
      ...(load.allowedVia === undefined ? {} : { allowed_via: load.allowedVia }), at: load.at })) } : {}),
    ...(handoff ? { handoff: { feature: handoff.feature, manifest: handoff.manifest, slices: handoff.slices.length,
      frontier: handoff.frontier, concluded_at: handoff.concludedAt,
      ...(handoff.merged ? { merged: { at: handoff.merged.at, by: `${handoff.merged.by.source}:${handoff.merged.by.id}`,
        branch: handoff.merged.branch, target: handoff.merged.target, ...(handoff.merged.head ? { head: handoff.merged.head } : {}),
        files: full ? handoff.merged.files : handoff.merged.files.length } } : {}),
      ...(handoff.imported ? { imported: { at: handoff.imported.at, by: `${handoff.imported.by.source}:${handoff.imported.by.id}`,
        feature: handoff.imported.feature, created: handoff.imported.created, reused: handoff.imported.reused,
        tickets: handoff.imported.tickets } } : {}) } } : {}) }
}
export function ticketCard(ticket: Ticket) {
  const ended = ticket.ended && { at: ticket.ended.at, by: ticket.ended.by, reason: ticket.ended.reason ?? ticket.ended.outcome }
  const { attention } = ticket
  return { ticket_id: ticket.id, title: ticket.title, state: cardState(ticket), strength: ticket.mandate.strength,
    ...(ticket.design ? { design: designCard(ticket, false) } : {}),
    ...(ended ? { ended } : {}),
    ...(attention ? { attention: { question: attention.question, ...attention.at ? { asked_at: attention.at } : {},
      ...attention.triggerId ? { trigger_id: attention.triggerId } : {} } } : {}),
    preview: preview(latestReport(ticket)?.summary ?? ''), read: `ticket/${ticket.id}` }
}
/** Strips `policyVersion`, an internal hash that callers never query by. */
const mandateOf = ({ policyVersion: _version, ...mandate }: Mandate) => mandate
export const INPUTS = 10, ASSIGNMENTS = 3
const INPUT_TEXT = 80
/** Summarizes a ticket input inline for short text or as a resource reference, omitting decision IDs for worker Sessions. */
export function inputLine(ticket: Ticket, input: TicketInput, worker = false) {
  const read = { read: inputResource(ticket.id, input.id) }
  const names = input.kind === 'trigger' || input.kind === 'resumed' ? { trigger_id: input.triggerId }
    : input.kind === 'reopen' && !worker ? { decision_id: input.decisionId }
    : input.kind !== 'text' ? read
    : input.text.length <= INPUT_TEXT ? { text: input.text }
    : { preview: preview(input.text).slice(0, INPUT_TEXT), chars: input.text.length, ...read }
  return { kind: input.kind, at: input.at, ...names, ...input.kind === 'trigger' && input.unverified ? { unverified: true } : {},
    ...ticket.undelivered.includes(input.id) ? { undelivered: true } : {} }
}
export function assignmentLine(ticket: Ticket, item: Ticket['assignments'][number]) {
  return { id: item.id, state: item.state, at: item.createdAt, ...(item.endedReason ? { ended_reason: reasonText({ code: item.endedReason }) } : {}),
    ...(item.report ? { report: { state: item.report.state, at: item.report.at, preview: preview(item.report.summary).slice(0, 100),
      chars: item.report.summary.length, read: `ticket/${ticket.id}/report/${item.id}` } } : {}) }
}
export function newestPage<T, L>(items: readonly T[], offset: number, size: number, line: (item: T) => L, next: string) {
  const newest = items.slice().reverse()
  const more = offset + size < newest.length
  return { items: newest.slice(offset, offset + size).map(line), ...more ? { next_resource: next, next_offset: offset + size } : {} }
}
export interface TicketThread { thread: string; context?: true; bound?: true }
/** Projects a ticket with its linked triggers, threads, and first pages of assignments and inputs, omitting decision IDs for workers. */
export function ticketDetails(ticket: Ticket, threads: TicketThread[], batch: readonly Trigger[], worker = false) {
  // Drop card preview because the latest report's preview is already shown on the first assignment entry.
  const { preview: _preview, ...card } = ticketCard(ticket)
  const review = ticket.review
  // A check from before the current ending belongs to work that was resumed and must not be shown as this ending's.
  const checks = ticket.checks && (!ticket.ended || ticket.checks.at >= ticket.ended.at) ? ticket.checks : undefined
  const notes = ticket.notes ?? []
  const shown = notes.slice(-10).reverse()
  // The full design handoff carries every merged file and every imported Ticket for the audit an agent reads.
  const design = ticket.design ? { design: designCard(ticket, true) } : {}
  return { ...card, ...design, ...ticket.origin.triggerId ? { trigger_id: ticket.origin.triggerId } : {}, ...batch.length ? { batch: batch.map(batchLine) } : {},
    ...worker || !ticket.decisionId ? {} : { decision_id: ticket.decisionId }, threads, directory: ticket.execution?.directory,
    scope: ticket.mandate.scope, requested_by: ticket.mandate.actor.id,
    ...ticket.handoff ? { handoff: { feature: ticket.handoff.feature, key: ticket.handoff.key,
      source: handoffSourceOf(ticket.handoff), spec: ticket.handoff.spec,
      ...ticket.handoff.path ? { path: ticket.handoff.path } : {}, depends_on: ticket.handoff.dependsOn } } : {},
    assignments: newestPage(ticket.assignments, 0, ASSIGNMENTS, item => assignmentLine(ticket, item), `ticket/${ticket.id}/assignments`),
    inputs: newestPage(ticket.inputs, 0, INPUTS, input => inputLine(ticket, input, worker), `ticket/${ticket.id}/inputs`),
    // The body itself stays behind `ticket/<id>/pr`; a card carries where it sits and how long it is.
    ...ticket.pr ? { pr: { at: ticket.pr.at, chars: ticket.pr.body.length, ...ticket.pr.path ? { path: ticket.pr.path } : {},
      ...ticket.pr.commit ? { commit: ticket.pr.commit } : {}, ...ticket.pr.ui === undefined ? {} : { ui: ticket.pr.ui },
      ...ticket.pr.derived ? { derived: true } : {}, ...ticket.pr.error ? { error: ticket.pr.error } : {},
      read: `ticket/${ticket.id}/pr` } } : {},
    ...review ? { review: { ...review.branch ? { branch: review.branch } : {}, ...review.base ? { base: review.base } : {},
      ...review.head ? { head: review.head } : {}, commits: review.commits.length, files: review.files.length,
      dirty: review.dirty.length, ...review.stat ? { stat: review.stat } : {}, ...review.error ? { error: review.error } : {} } } : {},
    ...ticket.reviewed ? { reviewed: { decision: ticket.reviewed.decision, at: ticket.reviewed.at,
      ...ticket.reviewed.by ? { by: ticket.reviewed.by } : {}, ...ticket.reviewed.note ? { note: ticket.reviewed.note } : {} } } : {},
    ...worker ? {} : { notes: { total: notes.length, open: notes.filter(note => !note.resolved).length,
      items: shown.map(note => ({ id: note.id, file: note.file, ...note.line ? { line: note.line } : {},
        ...note.endLine ? { endLine: note.endLine } : {}, text: preview(note.text), chars: note.text.length,
        resolved: !!note.resolved, outdated: noteOutdated(note, review?.head), ...note.sent ? { sent: note.sent.at } : {},
        replies: note.replies?.length ?? 0 })),
      ...notes.length > shown.length ? { more: notes.length - shown.length } : {}, read: `ticket/${ticket.id}/notes` } },
    ...checks ? { checks } : {},
    ...ticket.checkRuns?.length ? { checkRuns: ticket.checkRuns.map(run => ({ name: run.name, ok: run.ok, at: run.at,
      exitCode: run.exitCode, truncated: !!run.truncated })) } : {},
    ...ticket.targetCheck ? { targetCheck: ticket.targetCheck } : {},
    ...ticket.mergeError ? { mergeError: ticket.mergeError } : {},
    assignment: `ticket/${ticket.id}/assignment`, result: `ticket/${ticket.id}/result`, transcript: `ticket/${ticket.id}/transcript` }
}

export function threadCard(thread: Thread, label: string) {
  return { thread: thread.key, label, source: thread.ref.source, tickets: thread.subscriptions,
    ...(thread.evaluating ? { evaluating: { since: thread.evaluating.startedAt, deadline: thread.evaluating.deadline } } : {}),
    pending: thread.pending.length,
    ...(thread.meta.pollError ? { error: preview(String(thread.meta.pollError)) } : {}), ...(thread.meta.url ? { url: thread.meta.url } : {}),
    read: `thread/${thread.key}` }
}
export function decisionCard(decision: Decision) {
  return { decision_id: decision.id, kind: decision.kind, reason: reasonText(decision.reason), strength: decision.strength,
    thread: decision.threadKey,
    trigger_ids: decision.triggerIds, ...(decision.ticketId ? { ticket_id: decision.ticketId } : {}), at: decision.at,
    read: `decision/${decision.id}` }
}
export function decisionDetails(decision: Decision) {
  return { ...decisionCard(decision), ...(decision.mandate ? { mandate: mandateOf(decision.mandate) } : {}),
    ...(decision.audit ? { audit: decision.audit } : {}) }
}
/** Slices text by UTF-16 code units so concatenated pages reconstruct the exact string. */
export function textPage(resource: string, text: string, offset: number, limit: number) {
  const end = Math.min(text.length, offset + limit)
  return { resource, offset, total_chars: text.length, next_offset: end < text.length ? end : null, text: text.slice(offset, end) }
}
export function relatedTickets(tickets: readonly Ticket[]) {
  const order = [...tickets].sort((a, b) => Number(!a.ended) === Number(!b.ended) ? b.createdAt.localeCompare(a.createdAt) : a.ended ? 1 : -1)
  return { related_tickets: order.slice(0, 8).map(ticketCard), tickets_total: tickets.length }
}
