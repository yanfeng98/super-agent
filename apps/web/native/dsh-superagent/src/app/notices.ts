/** Formats background notices and steering relays delivered to the main Session via the effect queue. */
import { randomUUID } from 'node:crypto'
import { followupOwners, key, liveTicket, type DomainEvent, type Ticket, type WorkerReport } from '../core/index.ts'
import { triggerMessage } from '../executor/dsh.ts'
import type { SourceRegistry } from '../sources/registry.ts'
import { repliedTo } from './links.ts'
import type { Store } from './store.ts'
import { ticketCard } from './cards.ts'

/**
 * A background notice tuple for the main Session: `[name, value, summary]`, where `name` is the coalescing key in
 * `Effects` (a newer notice with the same `name` overwrites an unsent waiting one, rather than permanently deduplicating future notices).
 */
export type Notice = readonly [name: string, value: Record<string, unknown>, summary: string]
/** Builds a notice for a saved prompt configuration revision, coalescing under `'prompts'`. */
export const promptsNotice = (revision: number): Notice =>
  ['prompts', { prompt_config_saved: revision, effect: 'next-request', read: `prompts/${revision}` }, `Prompt configuration saved (revision ${revision})`]
/**
 * Builds a notice for a saved settings block with the changed dot-separated paths (coalescing per block under
 * `settings:<block>`), or for the whole settings on legacy saves that recorded no block.
 */
export const settingsNotice = (block?: string, changed: string[] = []): Notice => block
  ? [`settings:${block}`, { settings_saved: block, changed, read: `settings/${block}` }, `Settings saved: ${block}`]
  : ['settings', { settings_saved: true, read: 'settings' }, 'Settings saved']
/** Returns up to 20 dot-separated paths where two values differ (e.g. `eval.mode` or `policy.rules.1.enabled`). */
export function changedPaths(before: unknown, after: unknown, path = ''): string[] {
  if (JSON.stringify(before) === JSON.stringify(after)) return []
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return [path]
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])]
  const at = (value: object, name: string) => (value as Record<string, unknown>)[name]
  return keys.flatMap(name => changedPaths(at(before, name), at(after, name), path ? `${path}.${name}` : name)).slice(0, 20)
}
/** Strips the latest report preview from a ticket card when the relay already carries or does not need the summary. */
function brief(ticket: Ticket) {
  const { preview: _preview, ...card } = ticketCard(ticket)
  return card
}
/** Creates a one-off receipt notice with a unique `name` key so repeated occurrences of the same event are each delivered instead of coalescing. */
export const receiptNotice = (value: Record<string, unknown>, summary: string): Notice => [key('receipt', randomUUID()), value, summary]
/** Builds a notice that a person removed a thread's subscriptions at `at`; a later removal of the same thread replaces an unsent waiting notice. */
export const subscriptionNotice = (thread: string, at?: string): Notice => [`subscription:${thread}`,
  { subscription_changes: [{ thread, removed: true }], ...at ? { at } : {} }, `Removed the subscriptions on thread ${thread}`]

/**
 * What a design Ticket's receipt tells the main Session, in whichever form the receipt reaches it: the Ticket produces
 * design documents and the request must not be recorded or implemented a second time.
 */
const DESIGN_NOTE = 'The host opened this design Ticket from the person\'s 设计： request: it produces design documents only and '
  + 'implements no product code. Its questions reach you as worker_attention; send a local Ticket\'s answer with '
  + 'orchestrator_answer, while a Feishu Ticket\'s answer goes in its own conversation. Do not record the request '
  + 'again or open an implementation Ticket for it.'
/** The model-facing receipt body for a design Ticket, shared by its notice and its relay. */
const designReceipt = (created: Ticket) => ({ design_ticket: brief(created), read: `ticket/${created.id}`, note: DESIGN_NOTE })
/** The Source of a design Ticket's request when a person sent it somewhere other than the panel's own conversation. */
const designOrigin = (ticket: Ticket): string | undefined =>
  ticket.design === undefined ? undefined : ticket.channels.find(channel => channel.source !== 'local')?.source

/**
 * Converts an unsolicited domain event into a main-Session notice (`ticket.ended`, `trigger.requeued`, or
 * `thread.unsubscribed` by a person or executor), and tells the main Session when the host opened a design Ticket from a
 * `设计：` request; returns `undefined` for events that require no notice.
 */
export function eventNotice(event: DomainEvent, ticket: (id: string) => Ticket | undefined = () => undefined): Notice | undefined {
  const { at } = event
  if (event.type === 'ticket.created') {
    const created = ticket(event.data.ticketId)
    if (!created?.design) return undefined
    // A request a person sent from another Source reaches the conversation as their own message (see `designRelay`), so a
    // notice as well would say the same thing to the model twice.
    if (designOrigin(created) !== undefined) return undefined
    return receiptNotice(designReceipt(created), `Design Ticket ${created.id} opened`)
  }
  if (event.type === 'ticket.ended') {
    const { ticketId, by, outcome, reason = outcome } = event.data
    const ended = ticket(ticketId)
    return receiptNotice(ended ? { ticket_ended: brief(ended) } : { ticket_ended: ticketId, by, outcome, reason, at }, `Ticket ${ticketId} ended (${reason})`)
  }
  if (event.type === 'trigger.requeued') {
    const id = event.data.triggerId
    return receiptNotice({ trigger_requeued: id, read: `trigger/${id}`, at }, `Trigger ${id} queued for a fresh assessment`)
  }
  if (event.type === 'thread.unsubscribed' && event.data.by === 'person') return subscriptionNotice(event.data.threadKey, at)
  if (event.type === 'thread.unsubscribed') {
    const { ticketId, threadKey: thread, reason } = event.data
    const note = 'Its Executor found this thread unrelated after reading it; attach later triggers there to this ticket only when they '
      + 'point at it explicitly.'
    return receiptNotice({ thread_unrelated: { ticket_id: ticketId, thread, reason }, at, note },
      `Ticket ${ticketId} no longer follows thread ${thread}: ${reason}`)
  }
  return undefined
}

/** Builds a background notice when a ticket's worker subscribes to a related thread for context only. */
export const threadFollowedNotice = (ticketId: string, thread: string, reason: string): Notice =>
  receiptNotice({ thread_followed: { ticket_id: ticketId, thread, reason },
    note: 'For context only: its messages reach this ticket and grant nothing.' },
    `Ticket ${ticketId} follows thread ${thread} for context: ${reason}`)

/** Steering relay payload for the main Session: `id` is the request ID that makes delivery idempotent, and `text` is the message body. */
export interface Relay {
  readonly id: string
  readonly text: string
  /** Plain text and source system for the Web UI; the model still reads `text`. */
  readonly display?: { readonly origin: string; readonly summary: string }
}
/** What a follow-up asks of the main Session: nothing but a stop the person asks for, since its ticket's worker decides it. */
const FOLLOWUP_NOTE = 'Its ticket\'s worker has it and decides; act only if the person asks to stop the work '
  + '(orchestrator_route kind stop with this trigger_id).'
/**
 * Builds the relay that carries a design Ticket opened for a request from another Source into the conversation, so that the
 * message a person sent in Feishu appears there as their own message with a source label; returns `undefined` for a design
 * Ticket the panel's own conversation opened, whose receipt stays a notice.
 * @param store - The store holding the design Ticket, whose originating Trigger is the person's message.
 * @param sources - Source registry, for the replied-to message the person's request answered.
 * @param ticketId - The design Ticket the host just opened.
 * @returns The steering relay, or `undefined` when the request came from the panel.
 */
export function designRelay(store: Store, sources: SourceRegistry, ticketId: string): Relay | undefined {
  const ticket = store.tickets.get(ticketId)
  const origin = ticket === undefined ? undefined : designOrigin(ticket)
  const trigger = origin === undefined ? undefined : store.triggers.get(ticket!.origin.triggerId)
  if (!ticket || !origin || !trigger) return undefined
  return { id: `design:${ticket.id}`,
    text: JSON.stringify({ kind: 'design_request', ...designReceipt(ticket),
      request: triggerMessage(trigger, {}, undefined, repliedTo({ store, sources }, trigger)) }),
    // The person's own words, labelled with the Source they wrote in, as an ordinary message in this conversation.
    display: { origin, summary: trigger.text } }
}
/**
 * Builds a steering relay for a human follow-up trigger that reached at least one live ticket (including an ended ticket
 * that resumed on the follow-up), with the trigger rendered as workers read it, the replied-to message, and the open
 * tickets it reached; returns `undefined` while no ticket's worker decides it (see `followupOwners`) or it reached no live ticket.
 */
export function followupNotice(store: Store, sources: SourceRegistry, triggerId: string): Relay | undefined {
  const trigger = store.triggers.get(triggerId)
  const disposition = store.triggers.disposition(triggerId)
  // A message the main Session recorded through its own local-answer tool: it already knows, so no self-notification.
  if (!trigger || trigger.meta.mainSession === true || !followupOwners(trigger, store).length) return undefined
  const tickets = disposition!.fanout.flatMap(id => {
    const ticket = store.tickets.get(id)
    const context = disposition!.context?.includes(id) ? { context: true } : {}
    return ticket && liveTicket(ticket) ? [{ ticket_id: id, title: ticket.title, state: ticketCard(ticket).state, ...context }] : []
  })
  if (!tickets.length) return undefined
  const message = triggerMessage(trigger, {}, undefined, repliedTo({ store, sources }, trigger))
  return followupRelay(message, tickets, typeof message.text === 'string' ? { origin: trigger.source, summary: message.text } : undefined)
}
/**
 * A person's message that reached tickets, as the main Session hears of it: the message as their workers read it, and the
 * tickets it reached with their state. Their workers decide it; the main Session may only stop the work on it.
 */
export function followupRelay(message: { trigger_id: string },
  tickets: readonly { ticket_id: string; title: string; state: string; context?: boolean }[],
  display?: Relay['display']): Relay {
  return { id: `followup:${message.trigger_id}`, text: JSON.stringify({ kind: 'follow_up', ...message, delivered_to: tickets,
    note: FOLLOWUP_NOTE }), ...display ? { display } : {} }
}
/**
 * The artifact summary a finished design Ticket adds to its delivered result, drawn from the host-written manifest and
 * handoff: the spec path, the spec's key points, the slices in dependency order, the frontier, and the exact next steps.
 * @param ticket - The finished design Ticket, whose handoff the host derived from the manifest it wrote.
 * @returns The summary text, or `undefined` for a Ticket with no completed design handoff.
 */
function designArtifactSummary(ticket: Ticket): string | undefined {
  const design = ticket.design
  const handoff = design?.handoff
  if (!handoff) return undefined
  const manifest = design?.manifest
  const entries = new Map(manifest?.tickets.map(entry => [entry.key, entry]) ?? [])
  const keyPoints = manifest?.tickets.flatMap(entry => entry.acceptance) ?? []
  const sections = [
    `Design artifacts · feature \`${handoff.feature}\`:`,
    `Spec: ${design?.spec?.path ?? `docs/specs/${handoff.feature}/spec.md`}`,
  ]
  if (keyPoints.length) {
    sections.push('Key points:', ...keyPoints.map(point => `- ${point}`))
  }
  sections.push('Slices in dependency order:')
  handoff.slices.forEach((slice, index) => {
    const entry = entries.get(slice)
    sections.push(`${index + 1}. ${slice}${entry ? ` — ${entry.title}` : ''}`)
  })
  sections.push(`Frontier: \`${handoff.frontier}\``, `Next steps: ${handoff.conclusion}`)
  return sections.join('\n')
}
/**
 * The change summary an ending implementation Ticket adds to its delivered result, drawn from the workspace review the host
 * captures at the end: the diff stat and each changed file with its short git status.
 * @param ticket - The ending Ticket, whose recorded workspace review the relay extends.
 * @returns The summary text, or `undefined` for a design Ticket or one with no readable changes.
 */
function implementationDiffSummary(ticket: Ticket): string | undefined {
  if (ticket.design) return undefined
  const review = ticket.review
  if (!review || (!review.files.length && !review.stat)) return undefined
  const sections = ['Implementation changes:']
  if (review.stat) sections.push(`Diff: ${review.stat.replace(/\s+/g, ' ').trim()}`)
  if (review.files.length) sections.push('Changed files:', ...review.files.map(file => `- ${file.status} ${file.path}`))
  return sections.join('\n')
}
/**
 * Formats a worker report relay for the main Session: the complete result text, and, on a report that ends the Ticket
 * (`ready` or `dropped`), a finished design Ticket's artifact summary or an implementation Ticket's changed files and
 * diff summary, plus a pointer to the Ticket's stored result. Non-ending relays carry the complete result text alone.
 * @param ticket - The reporting Ticket, with the design or workspace facts the ending relay extends.
 * @param state - The report state, which decides whether the summaries are appended.
 * @param text - The worker's complete result text.
 * @param replyTo - The human question trigger this report answers, when there is one.
 * @returns The steering relay, whose id names the emitted body so delivery stays idempotent.
 */
export function resultRelay(ticket: Ticket, state: string, text: string, replyTo?: string): Relay {
  const ending = state === 'ready' || state === 'dropped'
  const artifacts = ending ? designArtifactSummary(ticket) : undefined
  const diff = ending ? implementationDiffSummary(ticket) : undefined
  const body = [text, artifacts, diff].filter(Boolean).join('\n\n')
  const id = key('worker-result', ticket.id, ticket.updatedAt, body)
  const report = { kind: 'worker_report', ticket: brief(ticket), ...ticket.origin.triggerId ? { trigger_id: ticket.origin.triggerId } : {},
    state, ...replyTo ? { answer_to: replyTo } : {}, summary: body, read: `ticket/${ticket.id}/result` }
  return { id: `report:${id}`, text: JSON.stringify(report) }
}
/**
 * Converts a worker report recorded on `ticket` into a main-Session relay: a question for a person produces a
 * `worker_attention` relay, and a result, blocker, end, or answer to a question produces a `worker_report` relay, while
 * routine `progress` reports without `answers` stay internal. Every question carries its full text as display
 * provenance with the Ticket's source as origin, so the Web conversation shows what the person is being asked even
 * when the same question was posted to the Ticket's IM chat. An ending design Ticket's result body also carries its
 * artifact summary built from the host-written manifest, and an ending implementation Ticket's body carries its changed
 * files and diff summary from the host-captured workspace review, beside the complete report.
 * @param ticket - The reporting Ticket, with the attention or result facts the relay draws from.
 * @param report - The worker's recorded report, whose question, answers and state decide the relay.
 * @returns The steering `Relay`, or `undefined` when the report is not relayed to the main Session.
 */
export function reportRelay(ticket: Ticket, report: Pick<WorkerReport, 'state' | 'summary' | 'question' | 'answers'>): Relay | undefined {
  const asked = report.question ? ticket.attention : undefined
  if (asked) {
    const origin = ticket.channels.find(channel => channel.source !== 'local')?.source ?? 'local'
    return { id: `attention:${ticket.id}:${asked.id}`,
      text: JSON.stringify({ kind: 'worker_attention', ticket: brief(ticket), state: report.state, read: `ticket/${ticket.id}/result` }),
      display: { origin, summary: asked.question } }
  }
  if (report.state === 'progress' && !report.answers) return undefined
  return resultRelay(ticket, report.state, report.summary, report.answers)
}
