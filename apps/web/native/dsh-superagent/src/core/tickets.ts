/** Tickets: their lifecycle from an accept to their end, their Subscriptions and their Inputs. */
import { key } from './ids.ts'
import { UserError } from './errors.ts'
import { latestAssignment, latestReport, liveTicket, readUntil, runningAssignment, settled, threadKey, waitsForPerson } from './model.ts'
import type { ActionOrigin, Assignment, ChannelRef, Evaluation, Follow, HandoffImport, HandoffTicketInput, Mandate, MergeStrategy, PolicyEffect, ThreadRef, Ticket, TicketEndBy, TicketInput,
  TicketOutcome, TicketReviewRound, Trigger, TriggerDisposition } from './model.ts'
import type { AssessmentOutcome } from './ports.ts'
import { EnginePart, type EngineOptions } from './part.ts'
import type { Replies } from './replies.ts'
import { canRetry } from './stage.ts'

/** Reviews a ticket keeps in its history; older ones fall off so the record stays bounded. */
const REVIEW_HISTORY = 50
/** Waits before retrying an auto-merge whose gates are still closed; the last one repeats. */
const AUTO_MERGE_WAITS = [60_000, 120_000, 240_000, 480_000, 900_000] as const

const sameChannel = (a: ChannelRef, b: ChannelRef): boolean => JSON.stringify(a) === JSON.stringify(b)
/** Whether an Input is a message no person wrote, such as a bot's or the main Session's note. */
export const automatic = (input: TicketInput | undefined): boolean => input?.kind === 'note'
  || (input?.kind === 'trigger' && !input.human && !input.unverified)
/**
 * Whether a ticket's worker read a Trigger Input before `until`, its latest report or turn end: its Session took the message
 * into a step before then. One delivered before reads were recorded counts as read once it reached the worker by then.
 */
const readBefore = (input: Extract<TicketInput, { kind: 'trigger' }>, until: string): boolean => input.readAt === undefined
  ? (input.deliveredAt && input.deliveredAt > input.at ? input.deliveredAt : input.at) <= until : !!input.readAt && input.readAt < until
const STATUS_REQUEST = 'Report the current ticket status with orchestrator_report. This is a status-only request: do not resume implementation or perform external actions.'

/**
 * Manages each ticket's lifecycle: creates the ticket for an accept decision with its Mandate, Subscriptions, and first
 * Assignment, binds and attaches Threads, adds Inputs, resumes, retries, restarts, and ends tickets, and drops Subscriptions.
 * Coordinates with Replies for the acknowledgement an accept carries and with Executor to start, deliver to, and stop assignments.
 * Intake, Evals, Assignments, and Engine delegate ticket and subscription mutations here.
 */
export class Tickets extends EnginePart {
  constructor(options: EngineOptions, private readonly replies: Replies) { super(options) }

  /**
   * Create the ticket an accept decided, under `mandate`, with the Channels and Threads of the Eval's Triggers, its first
   * Assignment, and the acknowledgement the accept carries, and queue its launch. Its origin is the admissible Trigger that
   * gave the Eval its strength, or the Eval's last Trigger for an Eval recorded before `primary` existed.
   */
  create(id: string, decisionId: string, mandate: Mandate, evaluation: Pick<Evaluation, 'triggerIds' | 'primary'>,
    outcome: Extract<AssessmentOutcome, { kind: 'accept' }>, at: string): void {
    const { triggerIds } = evaluation
    // Fall back to the last trigger for Evals recorded before `primary` existed.
    const primary = this.repo.triggers.get(evaluation.primary ?? triggerIds.at(-1)!)
    const origin = { triggerId: primary?.id ?? triggerIds[0]!, triggerIds }
    let ticket: Ticket = { id, title: outcome.title, decisionId, mandate, channels: [], assignments: [], inputs: [], undelivered: [],
      createdAt: at, updatedAt: at, origin,
      // A design Ticket keeps the question in its design record; its page shows that question instead of pretending the
      // request was edited, and the originating Trigger stays the person's original message.
      ...outcome.design ? { design: { question: outcome.design.question, at } } : {} }
    for (const triggerId of triggerIds) {
      const channel = this.repo.triggers.get(triggerId)?.channel
      if (channel && !ticket.channels.some(item => sameChannel(item, channel))) ticket.channels.push(channel)
    }
    ticket = this.options.prepareTicket?.(ticket, outcome) ?? ticket
    const assignment = this.newAssignment(ticket)
    this.repo.tickets.save(ticket)
    for (const triggerId of triggerIds) for (const ref of this.repo.triggers.get(triggerId)?.threads ?? []) this.subscribe(id, ref)
    if (outcome.acknowledgement && primary) this.replies.acknowledgeAccepted(id, primary, outcome.acknowledgement)
    this.options.executor.start(this.require(id), assignment)
    this.emit('ticket.created', { ticketId: id, decisionId, strength: mandate.strength })
  }
  /**
   * Create one Ticket a handoff manifest imported, with the entry's title, worktree name and acceptance, its dependency
   * Tickets already recorded, and the person's explicit import as its Mandate; no Trigger or Decision started it. Its
   * first Assignment launches unless the caller holds it (`start: false`), as a handoff dispatch does.
   * @param item - The manifest entry mapped to this Ticket id, with the dependencies that must land first.
   * @param input - The import's actor, scope and repository, which the Ticket's Mandate and execution record use.
   * @returns The stored Ticket with its first Assignment.
   */
  createHandoff(item: HandoffTicketInput, input: HandoffImport): Ticket {
    const handoff = item.handoff
    if (!handoff) throw new Error(`Ticket ${item.id} has no handoff entry to import`)
    const at = this.now()
    const mandate: Mandate = { strength: 'explicit', policyVersion: this.policy().version,
      basis: { via: 'import', authority: 'handoff manifest' }, actor: input.actor, scope: input.scope }
    let ticket: Ticket = { id: item.id, title: handoff.title, decisionId: '', mandate, channels: [], assignments: [], inputs: [],
      undelivered: [], createdAt: at, updatedAt: at, origin: { triggerId: '', triggerIds: [] }, request: { text: item.request, at },
      handoff: { ...handoff, importedAt: at }, ...item.blockedBy.length ? { blockedBy: [...item.blockedBy] } : {},
      ...item.startAfter.length ? { startAfter: [...item.startAfter] } : {} }
    ticket = this.options.prepareHandoffTicket?.(ticket, handoff, input.repository) ?? ticket
    const assignment = this.newAssignment(ticket)
    this.repo.tickets.save(ticket)
    // A caller that holds the import's launches, such as a handoff dispatch, starts the selected Ticket itself.
    if (item.start !== false) this.options.executor.start(this.require(item.id), assignment)
    this.emit('ticket.created', { ticketId: item.id, decisionId: '', strength: mandate.strength })
    return this.require(item.id)
  }
  /**
   * Subscribes an open ticket to `thread` and records it in `ticket.follows` (`own` when opened by the ticket).
   * @throws UserError when the ticket is unknown or has ended.
   */
  bind(ticketId: string, thread: ThreadRef, own: boolean): Ticket {
    if (!liveTicket(this.require(ticketId))) throw new UserError('ticketEnded')
    this.subscribe(ticketId, thread)
    const ticket = this.require(ticketId)
    const followed = threadKey(thread)
    const follow = ticket.follows?.find(item => item.thread === followed)
    // Re-binding a thread reopens it if previously closed; `own` remains true once set.
    if (follow) { follow.own ||= own; delete follow.closed } else ticket.follows = [...ticket.follows ?? [], { thread: followed, own }]
    ticket.updatedAt = this.now()
    this.repo.tickets.save(ticket)
    return ticket
  }
  /**
   * Record that a Thread open tickets follow closed, and end each one done with its Threads (see `followsDone`), unless its
   * work has not finished (see `unfinished`); such work ends the ticket once it reports ready.
   */
  threadClosed(thread: ThreadRef, outcome: 'merged' | 'closed', at: string): void {
    const closed = threadKey(thread)
    for (const ticket of this.repo.tickets.open()) {
      const follow = ticket.follows?.find(item => item.thread === closed && !item.closed)
      if (!follow) continue
      follow.closed = { at, outcome }
      this.repo.tickets.save(ticket)
      const done = this.followsDone(ticket)
      if (!done || this.unfinished(ticket, at)) continue
      // Work resumed after the close and finished ends now.
      const resumed = Date.parse(latestAssignment(ticket)?.createdAt ?? '') > Date.parse(at)
      this.end(ticket.id, 'executor', done.outcome, resumed ? this.now() : done.at)
    }
  }
  /**
   * How a ticket that follows Threads is done with them: once no Thread it opened (`own`) is still open, or, when it opened none,
   * once every one it follows closed. It ends as the latest close among those Threads did; undefined while it is not done.
   */
  followsDone(ticket: Ticket): Follow['closed'] {
    const follows = ticket.follows ?? []
    const own = follows.filter(item => item.own)
    const counted = own.length ? own : follows
    if (!counted.length || counted.some(item => !item.closed)) return undefined
    return counted.map(item => item.closed!).sort((a, b) => a.at.localeCompare(b.at)).at(-1)
  }
  /**
   * The Trigger to attach to a ticket, once the ticket may take it.
   * @throws UserError when the trigger or ticket is unknown, a ticket's worker still decides the trigger, a person stopped the ticket, or an ended ticket's Mandate no longer revalidates.
   */
  attachable(ticketId: string, triggerId: string): Trigger {
    const trigger = this.repo.triggers.get(triggerId)
    if (!trigger) throw new UserError('unknownTrigger')
    // A follow-up that reached a ticket goes elsewhere only once the workers that decide it hand it back.
    this.leftToWorkers(trigger)
    const current = this.require(ticketId)
    if (current.ended?.by === 'human') throw new UserError('ticketStopped')
    if (!liveTicket(current) && !this.policy().revalidate(current.mandate)) throw new UserError('mandateRevoked')
    return trigger
  }
  /**
   * Subscribe a ticket to an attached Trigger's Threads and add the Trigger as an Input, with its note. The ticket's worker
   * then decides it, as it decides a message that reached the ticket on its own Thread; a worker that does not hold the
   * message as its ticket's takes it as a new Input, which wakes an ended ticket as any attached message does.
   */
  attach(ticketId: string, trigger: Trigger, note?: string): void {
    for (const ref of trigger.threads) this.subscribe(ticketId, ref)
    // A person's sending it to Eval, which routed it here, is over, and so is the ticket's reading it for context only.
    const current: TriggerDisposition = this.repo.triggers.disposition(trigger.id) ?? { fanout: [], at: this.now() }
    const { context, requeued, ...disposition } = current
    const followed = context?.filter(id => id !== ticketId)
    this.repo.triggers.saveDisposition(trigger.id, { ...disposition, fanout: [...new Set([...disposition.fanout, ticketId])],
      ...followed?.length ? { context: followed } : {} })
    const ticket = this.require(ticketId)
    const id = key('input', ticketId, 'trigger', trigger.id)
    const existing = ticket.inputs.find(input => input.id === id)
    const at = this.now()
    const input = (inputId: string): TicketInput => ({ id: inputId, kind: 'trigger', triggerId: trigger.id, at, ...(note ? { note } : {}),
      ...trigger.human ? { human: true } : {}, ...trigger.unverified ? { unverified: true } : {} })
    if (existing?.kind !== 'trigger') this.addInput(ticket, input(id))
    else if (note && ticket.undelivered.includes(id)) { existing.note = note; ticket.updatedAt = at; this.repo.tickets.save(ticket) }
    // A person sent it to Eval, or the ticket let it go before its worker took it up, read it for context only, or ended after
    // its worker had it, so the worker gets it again.
    else if (requeued || !current.fanout.includes(ticketId) || context?.includes(ticketId) || !liveTicket(ticket)) {
      this.addInput(ticket, input(key('input', ticketId, 'trigger', trigger.id, 'attached', at)))
    }
    // The worker has the message already, so the note comes with it again.
    else if (note) this.addInput(ticket, input(key('input', ticketId, 'trigger', trigger.id, 'note', note)))
  }
  /**
   * Ask a running worker whose latest report is `waiting` for a status report; leaves any other ticket alone.
   * @returns whether the status request input was queued.
   * @throws UserError when the ticket is unknown.
   */
  requestStatus(ticketId: string): boolean {
    const ticket = this.require(ticketId)
    if (!liveTicket(ticket) || runningAssignment(ticket)?.report?.state !== 'waiting') return false
    this.addInput(ticket, { id: `status:${ticketId}:${ticket.updatedAt}`, kind: 'text', text: STATUS_REQUEST, at: this.now() })
    return true
  }
  /**
   * Stops a ticket on behalf of a human, ending any active assignments.
   * @throws UserError when the ticket is unknown.
   */
  stop(ticketId: string, reason?: string): Ticket {
    this.end(ticketId, 'human', 'stopped', this.now(), reason)
    const ticket = this.require(ticketId)
    // A design Ticket a person stops is abandoned: its produced documents stay in the worktree and branch, and no manifest
    // is generated. The mark keeps that distinct from ending a design Ticket for another reason.
    if (ticket.design) {
      ticket.design = { ...ticket.design, abandoned: { at: this.now(), ...(reason ? { reason } : {}) } }
      this.repo.tickets.save(ticket)
    }
    // A person's stop withdraws their standing merge request along with the ticket's mandate.
    if (ticket.autoMerge) {
      delete ticket.autoMerge
      this.repo.tickets.save(ticket)
    }
    return ticket
  }
  /**
   * Approves a ticket that waits for approval, so its pending Assignment may launch.
   * @throws UserError when the ticket is unknown, has ended, does not wait for approval, or has no pending Assignment.
   */
  approve(ticketId: string): Ticket {
    const ticket = this.require(ticketId)
    if (!liveTicket(ticket)) throw new UserError('ticketEnded')
    if (!ticket.hold) throw new UserError('notHeld')
    if (!this.policy().revalidate(ticket.mandate)) throw new UserError('mandateRevoked')
    const assignment = latestAssignment(ticket)
    if (!assignment || assignment.state !== 'pending') throw new UserError('notPending')
    const at = this.now()
    delete ticket.hold
    ticket.approved = { at }
    ticket.updatedAt = at
    this.repo.tickets.save(ticket)
    this.emit('ticket.approved', { ticketId: ticket.id })
    this.options.executor.start(ticket, assignment)
    return this.require(ticketId)
  }
  /**
   * Renames a ticket; its threads, channels and inputs keep their recorded text.
   * @throws UserError when the ticket is unknown or the title is blank.
   */
  rename(ticketId: string, title: string): Ticket {
    const ticket = this.require(ticketId)
    const next = title.replace(/\s+/g, ' ').trim()
    if (!next) throw new UserError('emptyTitle')
    const at = this.now()
    ticket.title = next
    ticket.renamed = { at, title: next }
    ticket.updatedAt = at
    this.repo.tickets.save(ticket)
    return ticket
  }
  /**
   * Replaces the request text the ticket shows, leaving the originating Trigger as the Source delivered it.
   * @returns The ticket with the replacement.
   * @throws UserError when the ticket is unknown or the text is blank.
   */
  editRequest(ticketId: string, text: string): Ticket {
    const ticket = this.require(ticketId)
    const next = text.trim()
    if (!next) throw new UserError('emptyRequest')
    const at = this.now()
    ticket.request = { text: next, at }
    ticket.updatedAt = at
    this.repo.tickets.save(ticket)
    return ticket
  }
  /**
   * Replaces a ticket's labels, which only describe it to people.
   * @returns The ticket with its labels.
   * @throws UserError when the ticket is unknown, or more than 8 labels remain or one is over 24 characters.
   */
  setTags(ticketId: string, tags: string[]): Ticket {
    const ticket = this.require(ticketId)
    const next = [...new Set(tags.map(tag => tag.trim()).filter(Boolean))]
    if (next.length > 8 || next.some(tag => tag.length > 24)) throw new UserError('invalidTags')
    if (next.length) ticket.tags = next
    else delete ticket.tags
    const at = this.now()
    ticket.tagged = { at }
    ticket.updatedAt = at
    this.repo.tickets.save(ticket)
    return ticket
  }
  /**
   * Links or unlinks two tickets, so each page lists the other as related work.
   * @returns The ticket that was linked or unlinked.
   * @throws UserError when either ticket is unknown or both are the same.
   */
  link(ticketId: string, otherId: string, linked: boolean): Ticket {
    if (ticketId === otherId) throw new UserError('selfLink')
    const ticket = this.require(ticketId)
    const other = this.require(otherId)
    const at = this.now()
    for (const [value, id] of [[ticket, otherId], [other, ticketId]] as const) {
      const ids = new Set(value.related ?? [])
      if (linked) ids.add(id)
      else ids.delete(id)
      if (ids.size) value.related = [...ids]
      else delete value.related
      value.updatedAt = at
      this.repo.tickets.save(value)
    }
    return ticket
  }
  /**
   * Records or clears that a ticket waits for another ticket's branch to merge first, and optionally that it also waits
   * to begin its first Assignment until then.
   * @param start - Whether the dependency also holds the first Assignment until the other merges.
   * @returns The blocked ticket after the change.
   * @throws UserError when either ticket is unknown, they are the same, or the dependency would close a cycle.
   */
  block(ticketId: string, otherId: string, blocked: boolean, start = false): Ticket {
    if (ticketId === otherId) throw new UserError('selfBlock')
    const ticket = this.require(ticketId)
    const other = this.require(otherId)
    // A design Ticket expects no merge, so it can neither wait for an implementation Ticket nor hold one forever.
    if (ticket.design || other.design) throw new UserError('designDependency')
    const ids = new Set(ticket.blockedBy ?? [])
    const starts = new Set(ticket.startAfter ?? [])
    if (blocked) {
      // A cycle would keep both tickets from ever merging, so it is refused instead of recorded.
      const seen = new Set<string>()
      const open = [otherId]
      while (open.length) {
        const current = open.pop()!
        if (current === ticketId) throw new UserError('blockCycle')
        if (seen.has(current)) continue
        seen.add(current)
        open.push(...this.repo.tickets.get(current)?.blockedBy ?? [])
      }
      ids.add(otherId)
      if (start) starts.add(otherId)
      else starts.delete(otherId)
    } else {
      ids.delete(otherId)
      starts.delete(otherId)
    }
    if (ids.size) ticket.blockedBy = [...ids]
    else delete ticket.blockedBy
    if (starts.size) ticket.startAfter = [...starts]
    else delete ticket.startAfter
    ticket.updatedAt = this.now()
    this.repo.tickets.save(ticket)
    return ticket
  }
  /**
   * Adds a person's note on a file and an optional line or range of the ticket's changes.
   * @param input - The note's file, line or range and text, plus the reviewer who raised it so a merge refusal can name
   * its author.
   * @returns The ticket with the note.
   * @throws UserError when the ticket is unknown, the file or text is empty, or a range has no start or runs backwards.
   */
  addNote(ticketId: string, input: { file: string; line?: number; endLine?: number; text: string; by?: string }): Ticket {
    const ticket = this.require(ticketId)
    const file = input.file.trim()
    const text = input.text.trim()
    if (!file || !text) throw new UserError('emptyNote')
    if (input.endLine !== undefined && (input.line === undefined || input.endLine < input.line)) throw new UserError('invalidNoteRange')
    const at = this.now()
    const id = key('note', ticketId, at, String((ticket.notes ?? []).length))
    const note = { id, file, text, at, ...input.by ? { by: input.by } : {}, ...ticket.review?.head ? { commit: ticket.review.head } : {},
      ...input.line ? { line: input.line } : {}, ...input.endLine ? { endLine: input.endLine } : {} }
    ticket.notes = [...(ticket.notes ?? []), note]
    ticket.updatedAt = at
    this.repo.tickets.save(ticket)
    return ticket
  }
  /**
   * Removes a note from a ticket.
   * @returns The ticket without the note.
   * @throws UserError when the ticket or the note is unknown.
   */
  removeNote(ticketId: string, noteId: string): Ticket {
    const ticket = this.require(ticketId)
    if (!ticket.notes?.some(note => note.id === noteId)) throw new UserError('unknownNote')
    ticket.notes = ticket.notes.filter(note => note.id !== noteId)
    if (!ticket.notes.length) delete ticket.notes
    this.repo.tickets.save(ticket)
    return ticket
  }
  /**
   * Adds a reply to a review note's discussion.
   * @returns The ticket with the reply.
   * @throws UserError when the ticket or note is unknown, or the reply is blank.
   */
  replyToNote(ticketId: string, noteId: string, text: string): Ticket {
    const ticket = this.require(ticketId)
    const note = ticket.notes?.find(item => item.id === noteId)
    if (!note) throw new UserError('unknownNote')
    const next = text.trim()
    if (!next) throw new UserError('emptyNoteReply')
    const at = this.now()
    note.replies = [...(note.replies ?? []), { id: key('note-reply', ticketId, noteId, at, String(note.replies?.length ?? 0)),
      text: next, at }]
    // A reply is new input for the worker, so a note already handed over is due again.
    delete note.sent
    ticket.updatedAt = at
    this.repo.tickets.save(ticket)
    return ticket
  }
  /**
   * Marks a review note resolved, or open again.
   * @returns The ticket with the note's new state.
   * @throws UserError when the ticket or the note is unknown.
   */
  resolveNote(ticketId: string, noteId: string, resolved: boolean): Ticket {
    const ticket = this.require(ticketId)
    const note = ticket.notes?.find(item => item.id === noteId)
    if (!note) throw new UserError('unknownNote')
    if (resolved) note.resolved = { at: this.now() }
    else {
      delete note.resolved
      // A reopened note is a fresh request for the worker, not one already handed over.
      delete note.sent
    }
    ticket.updatedAt = this.now()
    this.repo.tickets.save(ticket)
    return ticket
  }
  /**
   * Marks review notes as handed to the worker, so the page can show it and a later hand-back does not repeat them.
   * @returns The ticket with the notes marked.
   * @throws UserError when the ticket is unknown.
   */
  markNotesSent(ticketId: string, ids: readonly string[]): Ticket {
    const ticket = this.require(ticketId)
    const wanted = new Set(ids)
    let changed = false
    for (const note of ticket.notes ?? []) {
      if (!wanted.has(note.id) || note.sent) continue
      note.sent = { at: this.now() }
      changed = true
    }
    if (changed) {
      ticket.updatedAt = this.now()
      this.repo.tickets.save(ticket)
    }
    return ticket
  }
  /**
   * Marks every review note resolved, or opens every resolved one again.
   * @returns The ticket with the notes' new state.
   * @throws UserError when the ticket is unknown.
   */
  resolveAllNotes(ticketId: string, resolved: boolean): Ticket {
    const ticket = this.require(ticketId)
    const at = this.now()
    let changed = false
    for (const note of ticket.notes ?? []) {
      if (resolved && !note.resolved) {
        note.resolved = { at }
        changed = true
      } else if (!resolved && note.resolved) {
        delete note.resolved
        // Reopening makes the note a fresh request, so it is due for the worker again.
        delete note.sent
        changed = true
      }
    }
    if (changed) {
      ticket.updatedAt = at
      this.repo.tickets.save(ticket)
    }
    return ticket
  }
  /**
   * Records a person's review of an ended ticket's changes: the latest decision gates merging, while the review stays in the
   * ticket's history once a resume or a rebase clears that gate.
   * @param origin - The interface that made the review.
   * @param by - The reviewer's name, as the deployment names the person.
   * @returns The ticket with the review.
   * @throws UserError when the ticket is unknown, still open, or its workspace is gone or merged.
   */
  review(ticketId: string, decision: 'approved' | 'changes-requested', note?: string, origin: ActionOrigin = 'panel',
    by?: string): Ticket {
    const ticket = this.require(ticketId)
    if (!ticket.ended) throw new UserError('reviewNeedsEnded')
    if (ticket.merged) throw new UserError('ticketMerged')
    if (ticket.discarded) throw new UserError('ticketDiscarded')
    if (ticket.cleaned) throw new UserError('ticketCleaned')
    const text = note?.trim()
    const round: TicketReviewRound = { at: this.now(), decision, ...text ? { note: text.slice(0, 2000) } : {},
      ...ticket.review?.head ? { head: ticket.review.head } : {}, via: origin, ...by ? { by } : {} }
    // A ticket that recorded a review before this history existed keeps that round when the next one arrives.
    const earlier = ticket.reviews ?? (ticket.reviewed ? [ticket.reviewed] : [])
    ticket.reviewed = round
    // The history keeps its own copy, so re-pointing the current approval at a rebased commit leaves it as it was.
    ticket.reviews = [...earlier, { ...round }].slice(-REVIEW_HISTORY)
    ticket.updatedAt = round.at
    this.repo.tickets.save(ticket)
    return ticket
  }
  /**
   * Records a person's standing request to merge the ticket as soon as its gates pass, which the host carries out.
   * @returns The ticket with the request.
   * @throws UserError when the ticket is unknown, still open, or its branch was already merged, discarded, or cleaned.
   */
  autoMerge(ticketId: string, request: { strategy?: MergeStrategy; cleanup?: boolean; push?: boolean }): Ticket {
    const ticket = this.require(ticketId)
    if (!ticket.ended) throw new UserError('autoMergeNeedsEnded')
    if (ticket.merged) throw new UserError('ticketMerged')
    if (ticket.discarded) throw new UserError('ticketDiscarded')
    if (ticket.cleaned) throw new UserError('ticketCleaned')
    const at = this.now()
    ticket.autoMerge = { at, ...request, attempts: 0 }
    ticket.updatedAt = at
    this.repo.tickets.save(ticket)
    return ticket
  }
  /**
   * Clears a ticket's standing merge request, such as when a person cancels it; a ticket without one is left as it is.
   * @returns The ticket without the request.
   */
  cancelAutoMerge(ticketId: string): Ticket {
    const ticket = this.require(ticketId)
    if (ticket.autoMerge) {
      delete ticket.autoMerge
      ticket.updatedAt = this.now()
      this.repo.tickets.save(ticket)
    }
    return ticket
  }
  /**
   * The tickets whose standing merge request is due, oldest first: ended, not merged, discarded, or cleaned, and past the
   * wait its last failed attempt set.
   */
  dueAutoMerge(): Ticket[] {
    const now = Date.parse(this.now())
    return this.repo.tickets.list().filter(ticket => ticket.autoMerge && ticket.ended && !ticket.merged
      && !ticket.discarded && !ticket.cleaned
      && (!ticket.autoMerge.next || Date.parse(ticket.autoMerge.next) <= now))
  }
  /**
   * Records that an attempt at a ticket's standing merge request met a gate that is closed now, and when to try again: the
   * wait doubles up to `AUTO_MERGE_WAITS`'s last entry, so a check that keeps failing is not run on every pass.
   * `counts` adds to the attempts that end the request; a gate that waits for another Ticket or for the person passes false,
   * so a long dependency does not use the request up and is rechecked within a minute.
   */
  autoMergeBlocked(ticketId: string, error: string, counts = true): void {
    const ticket = this.repo.tickets.get(ticketId)
    if (!ticket?.autoMerge) return
    const at = this.now()
    const attempts = counts ? ticket.autoMerge.attempts + 1 : ticket.autoMerge.attempts
    const wait = counts
      ? AUTO_MERGE_WAITS[Math.min(Math.max(attempts, 1), AUTO_MERGE_WAITS.length) - 1]!
      : AUTO_MERGE_WAITS[0]!
    ticket.autoMerge = { ...ticket.autoMerge, attempts, last: { at, error },
      next: new Date(Date.parse(at) + wait).toISOString() }
    this.repo.tickets.save(ticket)
  }
  /**
   * Clears a ticket's standing merge request because it ran, or because the request can no longer be carried out.
   * @returns The ticket without the request.
   */
  autoMergeDone(ticketId: string): Ticket | undefined {
    const ticket = this.repo.tickets.get(ticketId)
    if (!ticket?.autoMerge) return ticket
    delete ticket.autoMerge
    this.repo.tickets.save(ticket)
    return ticket
  }
  /**
   * Reopens an ended ticket under its unchanged Mandate with a fresh Assignment and a note telling its worker why.
   * @throws UserError when the ticket is unknown, still open, or the current Policy no longer holds its Mandate.
   */
  reopen(ticketId: string): Ticket {
    const ticket = this.require(ticketId)
    if (liveTicket(ticket)) throw new UserError('ticketOpen')
    if (ticket.design) throw new UserError('designReopened')
    if (ticket.discarded) throw new UserError('ticketDiscarded')
    if (ticket.cleaned) throw new UserError('ticketCleaned')
    if (ticket.merged) throw new UserError('ticketMerged')
    if (!this.policy().revalidate(ticket.mandate)) throw new UserError('mandateRevoked')
    const at = this.now()
    delete ticket.ended; delete ticket.attention; delete ticket.delivery; delete ticket.review; delete ticket.checks
    delete ticket.reviewed; delete ticket.pr
    const assignment = this.newAssignment(ticket)
    const note: TicketInput = { id: key('input', ticket.id, 'reopened', at), kind: 'text', at,
      text: 'The operator reopened this ended ticket under its original mandate. Continue the assignment from the current '
        + 'worktree and git history; report ready when it is done.' }
    ticket.inputs.push(note); ticket.undelivered.push(note.id); ticket.updatedAt = at
    this.repo.tickets.save(ticket)
    this.emit('ticket.reopened', { ticketId: ticket.id })
    this.options.executor.start(ticket, assignment)
    return this.require(ticketId)
  }
  /**
   * Resumes an ended ticket under its unchanged Mandate with `note` as the Input its worker reads first, for work the host
   * found while carrying out a person's request, such as a conflict their merge met. The person's request is the request for
   * that work; unlike `wake`, no person's message is needed, and unlike `reopen`, the note says what happened.
   * @returns whether the ticket resumed; `false` for a stopped, merged, discarded or cleaned ticket, a paused Policy, or one
   * whose Mandate the Policy no longer holds.
   */
  resumeWithNote(ticketId: string, note: string): boolean {
    const ticket = this.repo.tickets.get(ticketId)
    if (!ticket || liveTicket(ticket) || ticket.ended?.by === 'human') return false
    if (ticket.merged || ticket.discarded || ticket.cleaned) return false
    const policy = this.policy()
    if (policy.paused || !policy.revalidate(ticket.mandate)) return false
    const at = this.now()
    delete ticket.ended; delete ticket.attention; delete ticket.delivery; delete ticket.review; delete ticket.checks
    delete ticket.reviewed; delete ticket.pr
    const assignment = this.newAssignment(ticket)
    const input: TicketInput = { id: key('input', ticket.id, 'resume', at), kind: 'text', text: note, at }
    // The note says why the worker is running again, so it is delivered ahead of what waited for the ticket.
    ticket.inputs.push(input); ticket.undelivered.unshift(input.id); ticket.updatedAt = at
    this.repo.tickets.save(ticket)
    this.options.executor.start(ticket, assignment)
    return true
  }
  /**
   * Ends the stalled assignment of a retryable open ticket (`failed`, `blocked`, or failed input delivery) and starts a new one.
   * @throws UserError when the ticket is unknown or not retryable.
   */
  retry(ticketId: string): Ticket {
    const ticket = this.require(ticketId)
    const latest = latestAssignment(ticket)
    if (!canRetry(ticket) || !latest) throw new UserError('notRetryable')
    this.endAssignment(ticket, latest, 'retried')
    this.requeueUntaken(ticket, latest)
    const assignment = this.newAssignment(ticket)
    ticket.updatedAt = this.now()
    this.repo.tickets.save(ticket)
    this.options.executor.stop(ticket, latest, 'retried')
    this.options.executor.start(ticket, assignment)
    return ticket
  }
  /**
   * Drops a ticket's Subscription to a Thread its worker found unrelated, and hands back, with `reason`, the person's messages there that the ticket decides.
   * @throws UserError when the ticket is unknown, or `thread` is an origin thread, a bound `follows` thread, or not subscribed.
   */
  markUnrelated(ticketId: string, thread: string, reason: string): void {
    const ticket = this.require(ticketId)
    if (this.source(ticket)?.threads.some(ref => threadKey(ref) === thread)) throw new UserError('sourceThread')
    if (ticket.follows?.some(item => item.thread === thread)) throw new UserError('followedThread')
    if (!this.repo.threads.get(thread)?.subscriptions.includes(ticketId)) throw new UserError('notFollowing')
    this.dropSubscriptions(thread, 'executor', ticketId, reason)
    // Its worker found the Thread is not its ticket's: it hands back, with its reason, the person's messages there it decides.
    for (const trigger of this.triggersOf(ticket)) {
      if (trigger.threads.some(ref => threadKey(ref) === thread) && this.owners(trigger).includes(ticketId)) this.handBack(ticketId, trigger, reason)
    }
  }
  /**
   * Tell each open ticket a Policy change bears on how it does, oldest first, so their deliveries queue in the order they
   * were accepted; the others are left alone.
   */
  policyChanged(from: string, to: string, effects: ReadonlyMap<string, PolicyEffect>): void {
    const at = this.now()
    // Iterate tickets oldest first so deliveries queue in acceptance order.
    for (const ticket of this.repo.tickets.open().sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
      const effect = effects.get(ticket.id)
      // Include `at` in the input key so repeated transitions between the same policy versions still record a new input.
      if (effect) this.addInput(ticket, { id: key('input', ticket.id, 'policy', from, to, at), kind: 'policy-changed', from, to, at, effect })
    }
  }
  /**
   * Drop a Thread's Subscriptions, every ticket's or only `ticketId`'s, and say so; false when none dropped. A ticket that
   * followed the Thread follows it no more, so its close no longer ends the ticket. Each ticket keeps deciding the messages
   * it received from the Thread.
   */
  dropSubscriptions(thread: string, by: 'person' | 'executor', ticketId?: string, reason?: string): boolean {
    const current = this.repo.threads.get(thread)
    const tickets = current?.subscriptions.filter(id => ticketId === undefined || id === ticketId) ?? []
    if (!current || !tickets.length) return false
    current.subscriptions = current.subscriptions.filter(id => !tickets.includes(id))
    this.repo.threads.save(current)
    for (const id of tickets) {
      const ticket = this.repo.tickets.get(id)
      if (!ticket?.follows?.some(item => item.thread === thread)) continue
      const { follows: before, ...rest } = ticket
      const follows = before.filter(item => item.thread !== thread)
      this.repo.tickets.save(follows.length ? { ...rest, follows } : rest)
    }
    for (const id of tickets) this.emit('thread.unsubscribed', { threadKey: current.key, ticketId: id, by, ...(reason ? { reason } : {}) })
    return true
  }
  /**
   * Add an Input once (idempotently) and ask the Executor to deliver it, or to launch again a pending Assignment whose launch
   * failed once no person is waited for: a Policy change alone does not launch it again.
   */
  addInput(ticket: Ticket, input: TicketInput): void {
    if (ticket.inputs.some(existing => existing.id === input.id)) return
    // A person's message is the answer the worker waited for: the question stops counting as open, and an unsent copy of it
    // is withdrawn so the person is not asked again after answering. The worker reads the message and asks again if needed.
    if (liveTicket(ticket) && input.kind === 'trigger' && (input.human || input.unverified) && !input.context) this.answered(ticket)
    ticket.inputs.push(input); ticket.updatedAt = this.now()
    // Hold back automated inputs while the worker is waiting on a person.
    const held = liveTicket(ticket) && automatic(input) && waitsForPerson(ticket)
    if (!held) ticket.undelivered.push(input.id)
    this.repo.tickets.save(ticket)
    if (!liveTicket(ticket) || held) return
    const running = runningAssignment(ticket), latest = latestAssignment(ticket)
    if (running) this.options.executor.deliver(ticket, running)
    else if (latest?.state === 'pending' && !waitsForPerson(ticket) && this.options.startAllowed?.(ticket) !== false) {
      this.options.executor.start(ticket, latest)
    }
  }
  /**
   * Resume an ended ticket under its unchanged Mandate when a person's message on one of its Threads waits for it: no Eval
   * and no Decision, since nothing new is authorized. One whose Mandate the current Policy no longer holds stays ended and
   * takes nothing (see `refuse`). While processing is paused the message waits, and the first pass after the pause resumes
   * the ticket under the Policy then. Reads the ticket afresh, so it is idempotent and leaves an already-resumed ticket alone.
   */
  wake(ticketId: string): void {
    const ticket = this.repo.tickets.get(ticketId)
    if (!ticket || liveTicket(ticket) || ticket.ended?.by === 'human' || !ticket.undelivered.length) return
    // A merged, discarded or cleaned Ticket cannot take new work under its Mandate; its messages go back to Eval instead.
    // One with a standing merge request is waiting to land too: resuming it would clear `ended`, which is the precondition
    // of a merge, so a person's message about that work goes to Eval as its own request rather than reopening the Ticket.
    if (ticket.merged || ticket.discarded || ticket.cleaned || ticket.autoMerge) { this.refuse(ticket); return }
    const policy = this.policy()
    if (policy.paused) return
    if (!policy.revalidate(ticket.mandate)) { this.refuse(ticket); return }
    // A human's message is what resumes an ended ticket through `wake`; bot triggers wait alongside inputs from before the ticket ended. A host finding of its own resumes one through `resumeWithNote`.
    const first = ticket.undelivered.map(id => ticket.inputs.find(input => input.id === id)).find(input => input?.kind === 'trigger' && (input.human || input.unverified))
    if (first?.kind !== 'trigger') return
    const at = this.now()
    delete ticket.ended; delete ticket.review; delete ticket.checks; delete ticket.reviewed; delete ticket.pr
    ticket.updatedAt = at
    const assignment = this.newAssignment(ticket)
    // Prepend the resumed marker so it is delivered ahead of the waiting messages.
    const resumed: TicketInput = { id: key('input', ticket.id, 'resumed', first.triggerId), kind: 'resumed', triggerId: first.triggerId, at }
    ticket.inputs.push(resumed); ticket.undelivered.unshift(resumed.id)
    this.repo.tickets.save(ticket)
    this.options.executor.start(ticket, assignment)
    this.emit('ticket.resumed', { ticketId, triggerId: first.triggerId })
  }
  /** Clear the question a person's message answers, withdrawing an unsent question from the outbox. */
  private answered(ticket: Ticket): void {
    if (!ticket.attention) return
    this.replies.withdrawAttention(ticket.attention.id)
    delete ticket.attention
  }
  /** The Triggers of a ticket's trigger Inputs, or of those of them whose Input ids are `ids`. */
  private triggersOf(ticket: Ticket, ids?: readonly string[]): Trigger[] {
    return ticket.inputs.flatMap(input => input.kind === 'trigger' && (!ids || ids.includes(input.id))
      ? this.repo.triggers.get(input.triggerId) ?? [] : [])
  }
  /**
   * Whether a ticket's worker took a person's message up, by acknowledging or answering it. A message acknowledged before
   * acknowledgements were recorded on it has only the acknowledgement's message in the outbox.
   */
  private takenUp(ticket: Ticket, trigger: Trigger): boolean {
    const acked = this.repo.triggers.disposition(trigger.id)?.acked
    return acked ? acked.includes(ticket.id) : this.options.outbox.status(key('ack', trigger.id)) !== undefined
  }
  /** The person's messages among a ticket's Inputs `ids` that it decides and its worker did not take up. */
  private untaken(ticket: Ticket, ids: readonly string[]): Trigger[] {
    return this.triggersOf(ticket, ids).filter(trigger => this.owners(trigger).includes(ticket.id) && !this.takenUp(ticket, trigger))
  }
  /**
   * A ticket that ended, or cannot resume, lets go of the messages its worker never received, `waiting`, and of the person's
   * messages it decided but may not have taken up, `left`: it no longer counts as having reached them, and each of `left`
   * that no other ticket decides goes to Eval, as a person's message that reached no ticket does, unless a ticket took it
   * up, a Decision settled it, or it is the message a stop ended this ticket on.
   */
  private letGo(ticketId: string, waiting: readonly Trigger[], left: readonly Trigger[]): void {
    for (const trigger of [...waiting, ...left]) {
      const disposition = this.repo.triggers.disposition(trigger.id)
      if (disposition?.fanout.includes(ticketId)) {
        this.repo.triggers.saveDisposition(trigger.id, { ...disposition, fanout: disposition.fanout.filter(id => id !== ticketId) })
      }
    }
    for (const trigger of left) {
      const disposition = this.repo.triggers.disposition(trigger.id)
      const decision = disposition?.decisionId ? this.repo.decisions.get(disposition.decisionId) : undefined
      // The main Session that stopped this ticket on the message decides the rest of it itself, unless a ticket handed it back.
      const stopped = decision?.kind === 'stop' && decision.ticketId === ticketId && !disposition?.handbacks?.length
      const decided = !!decision && (settled(decision) || stopped)
      if (!this.owners(trigger).length && !disposition?.acked?.length && !decided) this.queueForEval(trigger)
    }
  }
  /** An ended ticket that cannot resume takes none of the messages that waited for it (see `letGo`). */
  private refuse(ticket: Ticket): void {
    const waiting = this.triggersOf(ticket, ticket.undelivered), left = this.untaken(ticket, ticket.undelivered)
    ticket.undelivered = []
    this.repo.tickets.save(ticket)
    this.letGo(ticket.id, waiting, left)
  }
  /** Replace a ticket's running Assignment with a new one that receives `note` first, and queue it for launch. */
  restart(ticket: Ticket, running: Assignment, reason: string, note: string): void {
    this.endAssignment(ticket, running, reason)
    this.requeueUntaken(ticket, running)
    const assignment = this.newAssignment(ticket)
    const at = this.now()
    const input: TicketInput = { id: key('input', ticket.id, 'restart', assignment.id), kind: 'text', text: note, at }
    ticket.inputs.push(input); ticket.undelivered.push(input.id); ticket.updatedAt = at
    this.repo.tickets.save(ticket)
    this.options.executor.start(ticket, assignment)
  }
  /**
   * Put back, ahead of what waits, the Trigger Inputs delivered to `replaced` that no step of its worker took: a cancel may
   * have dropped them, or a step that claimed them was cut off, and the new Assignment's launch takes a copy still waiting
   * in the Session out, so its delivery is the only one. An earlier end let go of what earlier Assignments left.
   */
  private requeueUntaken(ticket: Ticket, replaced: Assignment): void {
    const untaken = ticket.inputs.filter(input => input.kind === 'trigger' && input.readAt === null && input.deliveredTo === replaced.id
      && !ticket.undelivered.includes(input.id))
    ticket.undelivered.unshift(...untaken.map(input => input.id))
  }
  /**
   * End a ticket with its outcome. `at` records when the ending fact happened, such as a close, and `reason` says
   * why in words, by default the outcome. The ticket lets go (see `letGo`) of the messages its worker never received, and of
   * the person's messages it decides that its worker did not read before its latest report or turn end, the report that
   * ends the ticket included (see `readBefore`), and neither acknowledged, answered nor handed back: one may have come while
   * the worker wrote the report that ends the ticket, or after its turn ended, and either way it can no longer hand it back.
   */
  end(ticketId: string, by: TicketEndBy, outcome: TicketOutcome, at = this.now(), reason?: string): void {
    const ticket = this.require(ticketId)
    if (!liveTicket(ticket)) return
    const stopping = ticket.assignments.filter(assignment => assignment.state !== 'ended')
    const why = reason && reason !== outcome ? { reason } : {}
    const until = readUntil(ticket)
    const waiting = this.triggersOf(ticket, ticket.undelivered)
    const left = this.untaken(ticket, ticket.inputs.flatMap(input => input.kind === 'trigger'
      && (!readBefore(input, until) || ticket.undelivered.includes(input.id)) ? [input.id] : []))
    // An end dated earlier, such as a close, does not move the ticket's last change back.
    ticket.ended = { at, by, outcome, ...why }; ticket.undelivered = []; ticket.updatedAt = this.now()
    // A ticket that ends again after resuming starts its standing merge request over, so the next attempt is immediate.
    if (ticket.autoMerge) {
      delete ticket.autoMerge.last
      delete ticket.autoMerge.next
      ticket.autoMerge.attempts = 0
    }
    // An ended Ticket asks nothing more: a question still waiting for its person is withdrawn before the record drops it.
    if (ticket.attention) this.replies.withdrawAttention(ticket.attention.id)
    delete ticket.attention; delete ticket.delivery
    // The Assignments the end stops end with it; the ticket's end says why.
    for (const assignment of stopping) { assignment.state = 'ended'; assignment.endedAt = at }
    this.repo.tickets.save(ticket)
    this.letGo(ticketId, waiting, left)
    this.emit('ticket.ended', { ticketId, by, outcome, ...why })
    for (const assignment of stopping) this.options.executor.stop(ticket, assignment, reason ?? outcome)
  }
  /**
   * Whether a ticket's work has not finished at a close at `at`: its worker took up a person's message the ticket decides and
   * has not reported other than progress, or ended a turn, since its Session took that message into a step, or work resumed
   * after the close, whose Assignment started after it, has no ready report or Input arrived after that report; a Policy
   * change asks for no work.
   */
  private unfinished(ticket: Ticket, at: string): boolean {
    const until = readUntil(ticket, false)
    const taken = this.triggersOf(ticket, ticket.inputs.flatMap(input => input.kind === 'trigger' && !readBefore(input, until) ? [input.id] : []))
      .some(trigger => this.owners(trigger).includes(ticket.id) && this.takenUp(ticket, trigger))
    const latest = latestAssignment(ticket)
    if (taken || !(Date.parse(latest?.createdAt ?? '') > Date.parse(at))) return taken
    const report = latest?.report
    const later = ticket.inputs.some(input => input.kind !== 'policy-changed' && Date.parse(input.at) > Date.parse(report?.at ?? ''))
    return report?.state !== 'ready' || ticket.undelivered.length > 0 || later
  }
  /** Add a pending Assignment; a failed delivery to the one before it no longer concerns the ticket. */
  private newAssignment(ticket: Ticket): Assignment {
    const assignment: Assignment = { id: key('assignment', ticket.id, String(ticket.assignments.length)), state: 'pending', createdAt: this.now() }
    ticket.assignments.push(assignment)
    delete ticket.delivery
    return assignment
  }
  private endAssignment(ticket: Ticket, assignment: Assignment, reason: string): void {
    assignment.state = 'ended'; assignment.endedAt = this.now(); assignment.endedReason = reason
    this.emit('assignment.ended', { ticketId: ticket.id, assignmentId: assignment.id, reason })
  }
  /**
   * Give an open ticket's Executor a fact as a note Input, such as what another ticket found; it grants nothing (see `TicketInput`).
   * @throws UserError when the ticket is unknown or has ended.
   */
  note(ticketId: string, text: string): Ticket {
    const ticket = this.require(ticketId)
    if (!liveTicket(ticket)) throw new UserError('ticketEnded')
    const at = this.now()
    this.addInput(ticket, { id: key('input', ticketId, 'note', at, text), kind: 'note', text, at })
    return this.require(ticketId)
  }
  /**
   * Subscribe an open ticket to a Thread its Executor found related, for context: see `Thread.context`.
   * @returns false when the ticket follows the Thread already.
   * @throws UserError when the ticket is unknown or has ended.
   */
  followForContext(ticketId: string, ref: ThreadRef): boolean {
    if (!liveTicket(this.require(ticketId))) throw new UserError('ticketEnded')
    if (this.thread(ref).subscriptions.includes(ticketId)) return false
    this.subscribe(ticketId, ref)
    const thread = this.thread(ref)
    thread.context = [...thread.context ?? [], ticketId]
    this.repo.threads.save(thread)
    return true
  }
  /** Subscribe a ticket to a Thread; later Triggers on it reach the ticket as Inputs, as the ticket's own once it was for context. */
  private subscribe(ticketId: string, ref: ThreadRef): void {
    const thread = this.thread(ref)
    if (!thread.subscriptions.includes(ticketId)) { thread.subscriptions.push(ticketId); this.emit('thread.subscribed', { threadKey: thread.key, ticketId }) }
    if (thread.context?.includes(ticketId)) thread.context = thread.context.filter(id => id !== ticketId)
    this.repo.threads.save(thread)
  }
}
