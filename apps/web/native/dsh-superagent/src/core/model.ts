/** Domain model of a proactive agent: the concepts and their invariants, independent of any source, policy, or executor. */
import type { Reason } from './reasons.ts'

/** Actor identity in the source's own vocabulary; Policy decides which actors may originate work on that Source. */
export interface ActorRef { source: string; id: string }
/** Thread identity; the rule that derives `id` from a native event belongs to the source. */
export interface ThreadRef { source: string; id: string }
/** Write-only address on a thread; the address format belongs to the source. */
export interface ChannelRef { source: string; thread: string; address: Record<string, string> }

/** Stable key of a thread across the whole domain. */
export const threadKey = (ref: ThreadRef): string => `${ref.source}:${ref.id}`
/**
 * Normalizes valid timestamps to `Date#toISOString` form so stored timestamps compare lexicographically in memory and SQL;
 * values that do not parse as a timestamp are returned unchanged.
 */
export function isoTime(value: string): string {
  const time = Date.parse(value)
  return Number.isFinite(time) ? new Date(time).toISOString() : value
}

/** One immutable event produced by a source. `text` and `meta` are untrusted external data. */
export interface Trigger {
  id: string
  source: string
  /** Every thread the trigger belongs to; the first (`threads[0]`) is the primary thread that hosts its evaluation. */
  threads: ThreadRef[]
  actor: ActorRef
  /** Source-declared: the event was written by a person rather than a bot or this agent. */
  human: boolean
  /**
   * Source-declared: the event relays a person's message through this agent, so the Source cannot verify who wrote it.
   * A relay is not `human`; it still counts as a person-originated message for the Ticket lifecycle and is an explicit,
   * auditable exemption where a verified human answer is required.
   */
  unverified?: true
  /** Source-declared: the sender addressed the agent, by mentioning it or in a direct message to it. */
  addressed?: 'mention' | 'direct'
  at: string
  text: string
  channel?: ChannelRef
  url?: string
  /** Source-native details for adapters; the core never interprets them. */
  meta: Record<string, unknown>
}

/**
 * Whether a Trigger is a person-originated message: a person's own event or a relay whose authorship the Source cannot
 * verify. The distinction remains on the Trigger (`human` vs `unverified`) wherever an answer needs verification.
 * @param trigger - The Trigger to classify.
 * @returns True for a person's event and for an unverified relay.
 */
export const personTrigger = (trigger: Pick<Trigger, 'human' | 'unverified'>): boolean => trigger.human || trigger.unverified === true
/**
 * Whether a Ticket Input is a person-originated message: a trigger from a person or an unverified relay, unless it reached
 * the Ticket only as context. A direct text input, such as a status request, counts because the host wrote it.
 * @param input - The Input to classify.
 * @returns True for a person's message, a relay, or a host text input.
 */
export const personInput = (input: TicketInput | undefined): boolean =>
  input?.kind === 'trigger' ? !!(input.human || input.unverified) && !input.context : input?.kind === 'text'

/** Where a trigger went after intake; it grants nothing, but decides who decides a person's follow-up (see `followupOwners`). */
export interface TriggerDisposition {
  /** Rejected by the source scope filter before entering the domain, for the Source's reason. */
  filtered?: Reason
  evalId?: string
  decisionId?: string
  /**
   * The tickets it reached, by subscription fan-out or attached by the main Session; a ticket that ended or could not resume
   * without its worker taking it up no longer counts.
   */
  fanout: string[]
  /** The tickets of `fanout` it reached only on a Thread their Executor follows for context, which makes it none of theirs. */
  context?: string[]
  /** A person, or the main Session for a message no ticket decides, sent it to Eval again; a hand-back does not set it. */
  requeued?: true
  /** The tickets whose Executor handed it back as beyond the ticket, each once, with why; it goes to Eval once none decides it. */
  handbacks?: { ticketId: string; reason: string; at: string }[]
  /** The tickets whose Executor acknowledged it or answered it, taking it up as within the ticket. */
  acked?: string[]
  at: string
}
/** What deciding a follow-up's owners reads: the stored tickets, Threads and dispositions, as the Store and the core keep them. */
export interface FollowupRecords {
  tickets: { get(id: string): Ticket | undefined }
  threads: { get(key: string): Thread | undefined }
  triggers: { disposition(id: string): TriggerDisposition | undefined }
}
/**
 * The tickets whose worker decides a person's follow-up: those it reached on their own Threads that can still decide it
 * and did not hand it back. A ticket can while it is live, also once a person dropped its Subscription to the Thread, and
 * while it is ended, not by a person, with the Trigger waiting to resume it. None once a person sent it to Eval, or while
 * an Eval holds it, which an earlier version may have queued. While a ticket owns it, the message goes to no Eval, and the
 * main Session may only stop the work on it.
 */
export function followupOwners(trigger: Pick<Trigger, 'id' | 'human' | 'unverified' | 'threads'>, records: FollowupRecords): string[] {
  if (!personTrigger(trigger)) return []
  const disposition = records.triggers.disposition(trigger.id)
  if (!disposition || disposition.requeued) return []
  // The disposition alone rules most messages out, so a Thread or a ticket is read only for one that may have an owner.
  const returned = new Set(disposition.handbacks?.map(item => item.ticketId))
  const reached = disposition.fanout.filter(id => !returned.has(id) && !disposition.context?.includes(id))
  if (!reached.length || records.threads.get(threadKey(trigger.threads[0]!))?.evaluating?.triggerIds.includes(trigger.id)) return []
  return reached.filter(id => {
    const ticket = records.tickets.get(id)
    return !!ticket && (liveTicket(ticket) || (ticket.ended?.by !== 'human'
      && ticket.inputs.some(input => input.kind === 'trigger' && input.triggerId === trigger.id && ticket.undelivered.includes(input.id))))
  })
}
/**
 * Whether a Decision settled what a person's message asks for: a stop on it, taken or refused, decides only that ticket's
 * work, routing it to a ticket leaves it to that ticket's worker, and an unavailable one decided nothing.
 */
export const settled = (decision: Pick<Decision, 'kind' | 'reason'>): boolean => !['stop', 'unavailable'].includes(decision.kind)
  && !decision.reason.some(reason => ['stopNotExplicit', 'stopUnknown', 'routed'].includes(reason.code))

export type Strength = 'explicit' | 'inferred'
/** The cells of a receiving scope's row in the admission table, by whether the sender is listed and addresses the agent. */
export type AdmissionCell = 'listedUnaddressed' | 'unlistedAddressed' | 'unlistedUnaddressed'
/**
 * Whether proactive candidates are assessed and accepted (`auto`), still assessed so Decisions record what they would accept
 * (`would_accept`) without accepting (`observe`), or not admitted (`off`).
 */
export type AcceptMode = 'off' | 'observe' | 'auto'
/** Where a Mandate's Trigger was received: its Source, its receiving scope as the Source recorded it, and its admission row. */
interface Received { source?: string; scope?: Record<string, unknown>; row?: string }
/**
 * How the gate admitted the Trigger a Mandate came from, which `revalidate` re-checks (see `docs/002`):
 * - `addressed`: a sender on the Source's list addressed the agent;
 * - `followup`: a message on a Thread that has tickets;
 * - `admission`: the cell of the receiving scope's admission row; `observation` when it made an inferred candidate under
 *   an accept mode;
 * - `listed`: accepted before Mandates recorded their basis, from a sender who must still be on the list; `authority` is
 *   what an earlier version recorded instead.
 * - `import`: a person's explicit handoff manifest import, which has no Trigger, Source sender or admission row;
 * `sender` names the allowed sender at acceptance time, and `rules` the rules an assessment matched.
 * - `design`: a person's explicit `设计：` request in the orchestration session, which opens a design Ticket rather than
 * an implementation one.
 */
export type MandateBasis = Received & { sender?: string; rules?: string[] } & (
  | { via: 'addressed'; addressed: 'mention' | 'direct' }
  | { via: 'followup'; authority?: string }
  | { via: 'admission'; cell: AdmissionCell; addressed?: 'mention' | 'direct'; observation?: { mode: AcceptMode } }
  | { via: 'listed'; addressed?: 'mention' | 'direct'; observation?: { mode?: AcceptMode }; authority?: string }
  /** A person's explicit import of a handoff manifest, which authorizes one ticket per entry; it has no Trigger. */
  | { via: 'import'; authority?: string }
  /** A person's explicit design request in the orchestration session, opened by the `设计：` prefix; the gate's basis stays. */
  | { via: 'design'; addressed?: 'mention' | 'direct' }
  /** A message of a bot on its Source's bot list: an inferred candidate at most, never an explicit request or a stop. */
  | { via: 'bot'; addressed?: 'mention' | 'direct'; observation: { mode: AcceptMode } }
)

/** Immutable authorization produced by an accept decision; execution is bounded by it and it never changes. */
export interface Mandate {
  strength: Strength
  policyVersion: string
  /** How the gate admitted it, for re-validation and audit. */
  basis: MandateBasis
  actor: ActorRef
  scope: string
}

/** Active trigger evaluation on a thread; at most one exists per thread. */
export interface Evaluation {
  id: string
  threadKey: string
  triggerIds: string[]
  /** The admissible Trigger that gave the batch its strength, which a ticket the Eval starts takes as its origin. */
  primary?: string
  strength: Strength
  /** Actor and gate basis of the strongest admissible trigger; they seed the mandate on accept. */
  actor: ActorRef
  basis: MandateBasis
  policyVersion: string
  startedAt: string
  /** Timestamp when the candidate reached the assessor's Session; it cannot expire before, and its deadline counts from then. */
  delivered?: string
  /** Expiration timestamp, counted from delivery (or from start until delivered); a processing pause shifts it forward by the pause duration. */
  deadline: string
  /** Timestamp when processing pause began; resuming shifts `deadline` forward by the pause duration; cleared on resume. */
  pausedAt?: string
}

/** Whether a Thread may be deleted: it has no Tickets, no Eval in progress, and no Trigger waiting for one. */
export const canDeleteThread = (thread: Thread): boolean =>
  thread.subscriptions.length === 0 && !thread.evaluating && thread.pending.length === 0

/** Thread aggregate: consistency boundary of eval, holder of subscriptions and decision history. */
export interface Thread {
  key: string
  ref: ThreadRef
  createdAt: string
  /** Time of the newest trigger on the thread. */
  lastAt?: string
  /** Tickets subscribed to this thread; live ones receive every trigger as context through fan-out. */
  subscriptions: string[]
  /**
   * The subscribed tickets whose Executor follows the thread for read-only context, such as another thread
   * it found: its messages reach them, but grant nothing, and a person's message there resumes none of them that ended.
   */
  context?: string[]
  /** Keys of threads that shared a trigger with this one; context only. */
  correlated: string[]
  /** Triggers waiting for the next eval (debounce buffer). */
  pending: string[]
  evaluating?: Evaluation
  /** How many Evals of its queued Triggers expired in a row, each of which queued them again; a Decision clears it. */
  expired?: number
  /**
   * Source-native attributes needed by channels or readers (for example a Feishu thread id). Its Source may also describe
   * the thread for people: `label`, a display name, and `facts`, a {@link ThreadFacts} map.
   */
  meta: Record<string, unknown>
}
/** Text in both interface languages, or the same text in both. */
export type Text = string | { zh: string; en: string }
/** One fact a Source states about its thread, such as an issue number or a check result; `problem` marks one that needs a person. */
export interface ThreadFact { label?: Text; value: Text; problem?: true }
/** A thread's facts by id, ordered for display; each writer owns its fact ids. */
export type ThreadFacts = Record<string, ThreadFact>

export type DecisionKind = 'ignore' | 'accept' | 'reopen' | 'stop' | 'unavailable'
/** Outcome of one eval, recorded on the thread. */
export interface Decision {
  id: string
  evalId: string
  threadKey: string
  triggerIds: string[]
  policyVersion: string
  at: string
  kind: DecisionKind
  /** Why, by code: one reason, or one for each Trigger of the batch it concerns. */
  reason: Reason[]
  strength: Strength
  ticketId?: string
  mandate?: Mandate
  /** Assessor-supplied audit data (rule assessments, direction, evidence). */
  audit?: Record<string, unknown>
  /** A person dismissed the problem an unavailable Decision shows. */
  dismissed?: true
}

export type AssignmentState = 'pending' | 'running' | 'ended'
/**
 * What an Assignment reports: work is in progress (`progress`), its worker waits for a Trigger (`waiting`), a result is
 * ready (`ready`), a person must act to unblock or recover it (`blocked` or `failed`), or nothing is left to do (`dropped`).
 */
export type ReportState = 'progress' | 'waiting' | 'ready' | 'blocked' | 'failed' | 'dropped'
/** Binding between a ticket and one executor instance. */
export interface Assignment {
  id: string
  state: AssignmentState
  createdAt: string
  startedAt?: string
  endedAt?: string
  endedReason?: string
  report?: { state: ReportState; summary: string; at: string; pr?: TicketPrBody }

  /** When Inputs last reached the worker; one at or after `report.at` means the worker has been busy with Inputs since that report. */
  deliveredAt?: string
  /**
   * When a turn of its worker last ended with nothing left to run for it and nothing waiting for it: what its Session took
   * into a step before, the worker read.
   */
  idleAt?: string
}

export type TicketInput =
  /** A Trigger on one of its Threads, or attached to it; `human` when a person wrote it, `unverified` for a relay. */
  | { id: string; kind: 'trigger'; triggerId: string; at: string; note?: string; human?: true; unverified?: true
    /** It reached the ticket only on a Thread its Executor follows for context. */
    context?: true
    /**
     * When the worker's Session took the message that carried it into a step, from which its model reads it; `null` while
     * it waits in the Session. One delivered before reads were recorded has none, and counts as read from `deliveredAt`.
     */
    readAt?: string | null
    /** The Assignment it was last delivered to. */
    deliveredTo?: string
    /** When an earlier version handed it to the worker. */
    deliveredAt?: string }
  /** The Policy changed in a way that bears on the ticket, as `effect` says; Inputs written before effects have none. */
  | { id: string; kind: 'policy-changed'; from: string; to: string; at: string; effect?: PolicyEffect }
  /** A Decision reopened the ticket; written before ended tickets resumed on their own. */
  | { id: string; kind: 'reopen'; decisionId: string; at: string }
  /** A human's message on one of its Threads resumed the ended ticket under its unchanged Mandate. */
  | { id: string; kind: 'resumed'; triggerId: string; at: string }
  | { id: string; kind: 'text'; text: string; at: string }
  /** A fact the main Session gave the ticket from other work: context, which asks for nothing and grants nothing. */
  | { id: string; kind: 'note'; text: string; at: string }

/**
 * How a Policy change bears on a ticket: the rules it was accepted under that changed, with their instruction now, or no
 * longer apply; `proactive: false` once inferred work is no longer accepted, as when the accept mode leaves `auto`; and
 * `requesterAllowed: false` once the sender it is for, `requester`, a person or a bot, may no longer start work there.
 */
export interface PolicyEffect {
  rules?: { id: string; name: string; change: 'changed' | 'disabled'; instruction?: string }[]
  proactive?: false
  requesterAllowed?: false
  requester?: ActorRef
}

export type TicketEndBy = 'executor' | 'human'
/** How a ticket ended: with its result, with a followed thread merged or closed unmerged, with nothing to do, or stopped by a person. */
export type TicketOutcome = 'completed' | 'merged' | 'closed' | 'dropped' | 'stopped'
/** A question for a person; `triggerId` is the human message that raised it, whose conversation it goes back to. */
export interface Attention {
  id: string
  question: string
  triggerId?: string
  /** When the worker asked it, so a waiting question can say since when; absent on questions asked before this was recorded. */
  at?: string
}
/** The sources a handoff manifest may name, in reporting order; a manifest without one restates a feature spec. */
export const HANDOFF_SOURCES = ['spec', 'retro'] as const
/**
 * Which confirmed source a handoff manifest restates: `spec` is a feature spec's issue entries, and `retro` is a
 * retrospective's environment changes, kept apart so a person can tell the two kinds of Ticket apart.
 */
export type HandoffSource = (typeof HANDOFF_SOURCES)[number]
/**
 * The handoff manifest entry a Ticket was imported from, kept so one feature's manifest maps to its Tickets and a repeated
 * import can recognize what is already in place without creating a second Ticket.
 */
export interface TicketHandoff {
  /** The manifest's feature slug, which together with `key` identifies the entry. */
  feature: string
  /** The entry's key within that manifest. */
  key: string
  /**
   * The manifest's source; a `retro` entry changes the agent environment (AGENTS.md, an automated check, a coding
   * standard or a navigation pointer). Absent on an entry imported before the marker existed, which is a `spec` entry.
   */
  source?: HandoffSource
  /** The repository-relative spec path or URL the manifest named. */
  spec: string
  /** The manifest file's path, repository-relative when it sits in the ticket repository, else absolute. */
  path?: string
  /** The entry's title, as imported. */
  title: string
  /** The entry's worktree name, as imported. */
  worktreeName: string
  /** The keys of the entries that must finish first. */
  dependsOn: string[]
  /** The entry's acceptance criteria, as imported. */
  acceptance: string[]
  /** When the manifest was imported for this Ticket. */
  importedAt: string
}

/**
 * The source an imported Ticket's handoff entry records.
 * @param handoff - The entry's recorded handoff fields.
 * @returns The recorded source, or `spec` for an entry imported before the source marker existed.
 */
export const handoffSourceOf = (handoff: Pick<TicketHandoff, 'source'>): HandoffSource => handoff.source ?? 'spec'

/** One entry of a handoff manifest import: the Ticket id it maps to, its dependencies, and the entry for a new Ticket. */
export interface HandoffTicketInput {
  /** The Ticket id, already recorded when `handoff` is absent. */
  id: string
  /** The manifest entry when this import creates the Ticket; absent when it was imported before. */
  handoff?: TicketHandoff
  /** The request text a new Ticket shows and its worker receives. */
  request: string
  /** Tickets whose branches must merge before this one merges. */
  blockedBy: readonly string[]
  /** Tickets whose branches must merge before this one's first Assignment starts. */
  startAfter: readonly string[]
  /**
   * Whether this import starts the Ticket's first Assignment; the caller that holds its launches, such as a handoff
   * dispatch, passes false and starts the Ticket later. Absent starts it as before.
   */
  start?: boolean
}

/** A person's import of a whole handoff manifest, in dependency order, under one explicit mandate. */
export interface HandoffImport {
  /** The person whose explicit request authorizes the import. */
  actor: ActorRef
  /** The authorization scope the Tickets record, such as the feature slug. */
  scope: string
  /** The git working tree the manifest's specs and Tickets belong to, when configured. */
  repository?: string
  /** Every entry, dependencies before dependents. */
  tickets: readonly HandoffTicketInput[]
}

/**
 * The design phase an engineering workflow skill serves: the interview, after which glossary terms and an ADR are
 * submitted; the confirmed spec; or the slicing that produces the handoff manifest.
 */
export type DesignSkillPhase = 'interview' | 'spec' | 'slicing'

/**
 * One engineering workflow skill a design session loaded, with the catalog entry it actually resolved to. A personal copy
 * that shadows the shipped skill is recorded with its own provider and source, so a design report shows the drift.
 */
export interface DesignSkillLoad {
  phase: DesignSkillPhase
  /** The skill name the host resolved, such as `eng-to-spec`. */
  name: string
  /** The provider that owns the loaded body. */
  provider: string
  /** The discovery source of the winning entry: `bundled` for the shipped engineering skill, else the nearer layer. */
  source: string
  /** The project the shipped text came from, when its provider records one. */
  upstream?: string
  /** The instruction file the loaded body came from, for a filesystem copy. */
  path?: string
  /** A non-shipped copy won the name and the requester's exact answer allowed its use. */
  personal?: true
  /** The requester whose answer allowed the personal copy. */
  allowedBy?: ActorRef
  /** How that answer reached the host, so a local relay's authorship limit is visible in the record. */
  allowedVia?: DesignSkillAnswerVia
  /** When the host recorded the load. */
  at: string
}

/**
 * How a requester's permission answer reached the host. A Feishu answer is the requester's own message on the Ticket
 * Thread. A local answer arrives through the main Session's `orchestrator_answer`, which cannot prove that the requester
 * typed it, so the record names that relay as a limitation.
 */
export type DesignSkillAnswerVia = 'requester-channel' | 'local-relay'

/**
 * A host question that asks the design request's requester whether a same-name copy of a required skill may be used.
 * The question is answered through the ordinary Attention and Input path; only the requester's exact reply allows the
 * copy, so the design session cannot authorize its own use.
 */
export interface DesignSkillPermission {
  /** The skill name whose shipped text is shadowed. */
  name: string
  /** The provider of the winning copy. */
  provider: string
  /** The discovery source of the winning copy. */
  source: string
  /** The instruction file of a filesystem copy. */
  path?: string
  /** When the host first asked the requester. */
  askedAt: string
  /** The exact reply that allows this copy, such as `允许使用副本：eng-to-spec`. */
  phrase: string
  /** When the requester's exact reply arrived; absent while the question waits or after a refusal. */
  allowedAt?: string
  /** The human Trigger whose exact reply allowed the copy. */
  triggerId?: string
  /** The requester who answered. */
  by?: ActorRef
  /** How the answer reached the host; see {@link DesignSkillAnswerVia}. */
  via?: DesignSkillAnswerVia
}

/**
 * The design request a Ticket was opened from: a person's `设计：` message in the orchestration session. The Ticket runs a
 * design session that submits structured design content, and the host writes and commits the documents; it implements no
 * product code and expects no implementation merge, and a person may abandon it, which keeps whatever the host wrote.
 */
export interface TicketDesign {
  /** The question after the `设计：` prefix, as the person wrote it. */
  question: string
  /** When the design Ticket was opened. */
  at: string
  /**
   * When a person abandoned the design work, with the reason they gave. Abandoning ends the Ticket as a person's stop and
   * leaves its worktree and branch, so the documents the host wrote so far stay; a later `设计：` request opens a new Ticket.
   */
  abandoned?: { at: string; reason?: string }
  /** The kebab-case feature slug the host accepted with the spec; one design Ticket settles one feature. */
  feature?: string
  /** The spec the host wrote at `docs/specs/<feature>/spec.md`, with the commit that carries it. */
  spec?: DesignDocument
  /**
   * The engineering workflow skills the design session loaded, one record per phase and skill, in the order the session
   * loaded them; the report and the design are observable from these facts.
   */
  skillLoads?: DesignSkillLoad[]
  /**
   * The questions the host asked the requester about a shadowing skill copy, and the exact answers that allowed one.
   * A question waits until the requester answers through the ordinary Input path; the design session never holds the
   * permission as a tool argument.
   */
  skillPermissions?: DesignSkillPermission[]
  /** The glossary terms the host appended, one record per submission. */
  glossary?: DesignGlossaryRecord[]
  /** The Agent Note triplets the host wrote under `.agents/notes/implemented/process/`. */
  adrs?: DesignAdrRecord[]
  /** The handoff manifest the host wrote at `docs/specs/<feature>/superagent.yml`, its entries and commit. */
  manifest?: DesignManifestRecord
  /**
   * The handoff the host derived from the manifest it wrote: the slice count and frontier the person is given, then the
   * design-artifact merge and the manifest import their exact replies asked for.
   */
  handoff?: DesignHandoff
}

/** One design document the host wrote on the Ticket branch. */
export interface DesignDocument {
  /** The repository-relative path the host wrote. */
  path: string
  /** When the host wrote it, as an ISO timestamp. */
  at: string
  /** The commit the branch holds for it, when git accepted the commit. */
  commit?: string
}

/** One glossary submission the host appended to `GLOSSARY.md`. */
export interface DesignGlossaryRecord extends DesignDocument {
  /** The canonical terms of this submission, in the order the host wrote them. */
  terms: string[]
}

/** One Agent Note triplet the host wrote under `.agents/notes/implemented/process/`. */
export interface DesignAdrRecord extends DesignDocument {
  /** The filename slug without the date prefix. */
  slug: string
}

/** One entry of the handoff manifest, as the host validated and wrote it. */
export interface DesignManifestTicket {
  key: string
  title: string
  worktreeName: string
  dependsOn: string[]
  acceptance: string[]
}

/** The handoff manifest the host wrote, kept in the Ticket so the conclusion and import read the same facts. */
export interface DesignManifestRecord extends DesignDocument {
  /** The manifest's feature slug, which its directory and spec path carry. */
  feature: string
  /** Every entry, in manifest order. */
  tickets: DesignManifestTicket[]
}

/**
 * The handoff of a completed design Ticket, derived from the manifest the host wrote rather than from the session's
 * report, so the slice count and frontier cannot disagree with the manifest.
 */
export interface DesignHandoff {
  /** The manifest's feature slug. */
  feature: string
  /** The manifest's repository-relative path, which the import reads once it is in the target branch. */
  manifest: string
  /** Every manifest key in dependency order, for the audit record. */
  slices: string[]
  /** The first slice whose dependencies are all empty, which can start as soon as the import creates the Tickets. */
  frontier: string
  /** The one-line conclusion the person is given. */
  conclusion: string
  /** When the host derived the handoff and stated the conclusion. */
  concludedAt: string
  /** The merge of the design branch into the target that the person's `合并` asked for. */
  merged?: DesignArtifactMerge
  /** The manifest import that the person's `按清单做` asked for. */
  imported?: DesignArtifactImport
}

/** A design-artifact merge, recorded with the person who asked and the files it carried, so it is auditable. */
export interface DesignArtifactMerge {
  at: string
  /** The person whose exact `合并` asked for the merge. */
  by: ActorRef
  branch: string
  target: string
  /** The commit the target holds after the merge. */
  head?: string
  /** The files the branch changed, as the host read them for the record. */
  files: string[]
}

/** The import a person's exact `按清单做` asked for after the design artifacts landed. */
export interface DesignArtifactImport {
  at: string
  by: ActorRef
  feature: string
  /** The manifest path the import read. */
  manifest: string
  /** The Tickets the import created or reused, in dependency order. */
  tickets: { key: string; ticket_id: string }[]
  created: number
  reused: number
}

/** Ticket aggregate: an authorized work item with its assignments, channels, thread bindings, and inputs. */
export interface Ticket {
  id: string
  title: string
  /**
   * Labels a person put on the request, such as a component or priority; they grant nothing, are not sent to the worker,
   * and are editable from the panel. Absent on tickets created before labels were editable, whose labels stay on their
   * originating Trigger's `meta.tags`.
   */
  tags?: string[]
  /**
   * A person's latest replacement of the request text, for the page and search; the originating Trigger keeps what the
   * Source delivered, and a worker that already read the request does not receive the edit by itself. An imported Ticket
   * carries its manifest-derived request here because it has no originating Trigger.
   */
  request?: { text: string; at: string }
  /** The Decision that accepted the Ticket; empty for a Ticket imported from a handoff manifest, which no Eval decided. */
  decisionId: string
  mandate: Mandate
  /** The Channels of the messages it was accepted from, which its replies go to. */
  channels: ChannelRef[]
  /** When, by whom, and how the ticket ended, with a person's or the host's reason beyond the outcome; an open ticket has none. */
  ended?: { at: string; by: TicketEndBy; outcome: TicketOutcome; reason?: string }
  /** Open question for a person; cleared by the executor or when the ticket ends. */
  attention?: Attention
  assignments: Assignment[]
  inputs: TicketInput[]
  /** Inputs not yet handed to a running assignment. */
  undelivered: string[]
  /**
   * Threads a Source made the ticket follow, such as a thread it opened: a `ready` report ends the ticket only once
   * `followsDone` holds; the close that makes it hold ends the ticket with that outcome unless its work has not finished (see
   * `Tickets.unfinished`), and then its next `ready` or `dropped` report ends it.
   */
  follows?: Follow[]
  /** People's questions the worker answered, whose answers the main Session may send. */
  answers?: string[]
  createdAt: string
  updatedAt: string
  /**
   * The Triggers it was accepted from: the one that started it, and the batch its Eval held. An imported Ticket has neither:
   * both ids are empty, because its authority is the person's explicit manifest import.
   */
  origin: { triggerId: string; triggerIds: string[] }
  /** The handoff manifest entry the Ticket was imported from, absent on a Ticket an Eval accepted. */
  handoff?: TicketHandoff
  /** The design request the Ticket was opened from, absent on every Ticket that is not a design one. */
  design?: TicketDesign
  /** What its Executor chose: its short name, directory and assignment text. */
  execution?: Execution
  /** Git facts captured when the ticket ended, so its page shows what changed without opening the worktree. */
  review?: TicketReview
  /** The PR body committed on the ticket branch and kept in the report, recorded at the ending. */
  pr?: TicketPr
  /** Outcome of the configured workspace check, run in the worktree when the ticket ended. */
  checks?: TicketCheck
  /** Outcome of the configured check run on the target branch after the ticket's merge landed. */
  targetCheck?: TicketCheck
  /** Earlier runs of the check, oldest first and capped, so a person sees how a failure was repaired. */
  checkHistory?: TicketCheck[]
  /** The latest run of each configured check, when the deployment names more than one. */
  checkRuns?: TicketCheckRun[]
  /** Other tickets this one relates to, such as the work it builds on or depends on. */
  related?: string[]
  /** Tickets whose branch must merge first; while one is not merged, this ticket does not merge. */
  blockedBy?: string[]
  /** Tickets whose branch must merge first before this ticket's first Assignment starts; always a subset of `blockedBy`. */
  startAfter?: string[]
  /** A person's notes on files and lines of this ticket's changes, kept until they send them to the Executor. */
  notes?: TicketNote[]
  /** Set when the request asked to wait for a person's approval before its first Assignment runs. */
  hold?: { at: string }
  /** When a person approved a held ticket. */
  approved?: { at: string }
  /** The latest title a person gave the ticket, so a crash can complete its archive section. */
  renamed?: { at: string; title: string }
  /** When a person last replaced the ticket's labels, so a crash can complete its archive section. */
  tagged?: { at: string }
  /** A person's review of the ending's changes: approving them, or asking for changes; cleared when work resumes or the branch is rebased. */
  reviewed?: TicketReviewRound
  /** Every review the ticket received, oldest first and capped; a resume or a rebase keeps it where `reviewed` is cleared. */
  reviews?: TicketReviewRound[]
  /** When a person rebased the ticket's branch, and the target commit it now starts from. */
  rebased?: { at: string; branch: string; target: string; base: string; via?: ActionOrigin }
  /** When the ticket's branch was merged into the repository, where, how, which commit it left, and the interface that asked. */
  merged?: TicketMerge
  /** When a person undid that merge with a reverting commit, and the merge it undoes. */
  reverted?: TicketRevert
  /** Why the latest merge attempt did not land, kept after the chat that asked has scrolled away. */
  mergeError?: { at: string; error: string; via?: ActionOrigin }
  /** When a person discarded the ticket's worktree and branch. */
  discarded?: { at: string }
  /** When a person removed the worktree and branch of a merged ticket, keeping its commits on the target branch. */
  cleaned?: { at: string; via?: ActionOrigin }
  /**
   * A person's standing request to merge as soon as the gates pass, recorded when they asked to merge once the check or a
   * gates pass rather than now; the host carries it out and clears it.
   */
  autoMerge?: AutoMerge
  /** The latest failed delivery of an Input to its worker, until a delivery succeeds. */
  delivery?: { error: string; at: string }
}
/** Which interface carried out a person's action: their conversation with the main Session, the panel, or a standing request the host carried out. */
export type ActionOrigin = 'chat' | 'panel' | 'auto'
/** How a merge combines the ticket branch with its target. */
export type MergeStrategy = 'ff' | 'squash' | 'merge'
/** How a ticket's branch landed on its target, and the remote's answer when pushing was part of the request. */
export interface TicketMerge {
  at: string
  branch: string
  target: string
  strategy?: MergeStrategy
  /** The interface that asked for the merge. */
  via?: ActionOrigin
  /** The commit the target branch holds after the merge. */
  head?: string
  /** The commit the target branch was on before the merge, so a fast-forward merge can be undone commit by commit. */
  base?: string
  /** The push that followed the merge, when one was asked for; a failed push leaves the merge recorded. */
  push?: { at: string; ok: boolean; error?: string; via?: ActionOrigin }
  /**
   * Why the merged worktree was left in place, when removing it would have discarded work or git refused; absent when the
   * merge removed the checkout, kept it at a person's request, or was recorded before cleanup followed a merge.
   */
  kept?: string
  /** The repository the merge moved, so a revert needs no worktree that cleanup may have removed. */
  root?: string
}
/** The commit that undid a merge, on which branch, and the merge commit it undoes. */
export interface TicketRevert {
  at: string
  /** The reverting commit the branch holds afterwards. */
  commit: string
  target: string
  /** The merge commit that was reverted. */
  merge: string
  /** The repository the revert ran in, which a later push of the reverting commit needs after the worktree is gone. */
  root?: string
  /** The remote's answer when the person asked to push the reverting commit, which a later retry replaces. */
  push?: { at: string; ok: boolean; error?: string; via?: ActionOrigin }
  via?: ActionOrigin
}
/** One review of a ticket's ending changes: the decision, its note, the commit it covered, and who made it. */
export interface TicketReviewRound {
  at: string
  decision: 'approved' | 'changes-requested'
  note?: string
  /** The commit the review covered, so an approval of a later commit is not mistaken for this one. */
  head?: string
  /** The interface that made the review. */
  via?: ActionOrigin
  /** The reviewer, as the deployment names the person: its operator today, a person's own name once one is known. */
  by?: string
}
/**
 * Whether a Ticket's review lets it merge: a captured review the approval names, approved, with the approval covering
 * that same commit. An absent review or approval is never a pass, and an approval of a commit the branch has replaced
 * does not cover the changes now.
 * @param ticket - The Ticket's captured review and its latest review decision.
 * @returns True only when an approval covers the current review head.
 */
export const reviewApproved = (ticket: Pick<Ticket, 'review' | 'reviewed'>): boolean =>
  !!ticket.review?.head && ticket.reviewed?.decision === 'approved' && ticket.reviewed.head === ticket.review.head
/**
 * A person's standing request to merge a ticket once its gates pass: the strategy and follow-up the merge will use, and how
 * many attempts the host made, why the latest failed, and when the next one is due.
 */
export interface AutoMerge {
  at: string
  strategy?: MergeStrategy
  cleanup?: boolean
  push?: boolean
  attempts: number
  last?: { at: string; error: string }
  /** The earliest time the next attempt may run, so a closed gate is retried with a growing wait. */
  next?: string
}
/** One named check the executor runs, such as `lint: pnpm lint`. */
export interface NamedCheck { name: string; command: string }
/** One named check's latest run, so the page can say which part of the suite failed. */
export type TicketCheckRun = TicketCheck & { name: string }
/** Outcome of one run of the executor's check command in a ticket workspace. */
export interface TicketCheck {
  command: string
  ok: boolean
  exitCode: number | null
  at: string
  /** Captured output, keeping the end of a long run where failures usually appear. */
  output: string
  /** Set when `output` keeps only the end of the command's output. */
  truncated?: boolean
}
/** One reply in a review note's discussion. */
export interface TicketNoteReply {
  id: string
  text: string
  at: string
}
/** A person's note on a file and optional line of a ticket's changes. */
export interface TicketNote {
  id: string
  file: string
  line?: number
  /** The last line of a range the note covers, when it covers more than one. */
  endLine?: number
  text: string
  at: string
  /** The reviewer who raised the note, so a merge refusal can name who a pending note belongs to. */
  by?: string
  /** The commit the note's line is anchored to; a later review moves it with the code, and a changed line marks the note stale. */
  commit?: string
  /** When a person handed the note to the worker, so the page can say so and not send it twice. */
  sent?: { at: string }
  /** The commit at which the note's lines were last checked for changes; absent when that check never ran. */
  checkedHead?: string
  /** Set when the lines the note covers changed after it was written, so the page can mark it outdated. */
  stale?: { at: string; head: string }
  /** When a person marked the note resolved; an open note keeps its ticket from merging. */
  resolved?: { at: string }
  /** Replies in the note's discussion, oldest first. */
  replies?: TicketNoteReply[]
}
/**
 * Whether a note's lines changed after it was written: its recorded check, or, for a note checked before that record
 * existed, any movement of the head it was written on.
 * @param note - The review note.
 * @param head - The ticket's current review head, if it has one.
 * @returns True when the note may no longer describe the current lines.
 */
export const noteOutdated = (note: Pick<TicketNote, 'commit' | 'checkedHead' | 'stale'>, head?: string): boolean => {
  if (note.stale) return true
  if (!note.commit) return false
  // An anchored note with no current review head cannot be trusted to describe the lines now.
  if (!head) return true
  if (note.checkedHead === head) return false
  return note.commit !== head
}
/** One file git reports as changed or uncommitted, with its short status (`M`, `A`, `D`, `??`). */
export interface ReviewFile { status: string; path: string }
/**
 * What a ticket's workspace contained when the ticket ended: its branch and head, the commits added since the workspace
 * started, the files those commits changed, and work left uncommitted. `error` says why git could not describe it.
 */
export interface TicketReview {
  capturedAt: string
  branch?: string
  /** The commit the workspace started from, recorded when the first Assignment launched. */
  base?: string
  head?: string
  commits: { sha: string; subject: string }[]
  files: ReviewFile[]
  dirty: ReviewFile[]
  /** `git diff --shortstat` of the commits since `base`. */
  stat?: string
  error?: string
}
/**
 * The eng-pr body a `ready` Report carries: one Markdown document that describes the change, its smallest view, its
 * before/after evidence, and whether merging it is a one-way or a two-way door. The same text is committed on the Ticket
 * branch and kept in the Ticket report, so a reviewer reads it in either place.
 */
export interface TicketPrBody {
  /** The complete Markdown body, without a trailing newline. */
  body: string
  /** Whether the Ticket changed UI; false requires the body to say the before/after comparison does not apply. */
  ui?: boolean
  /** Set when the worker supplied no body and this one names its missing sections instead. */
  derived?: true
}
/** Where an ended Ticket's PR body landed: the branch file and commit, or why neither holds it. */
export interface TicketPr extends TicketPrBody {
  at: string
  /** The file within the Ticket workspace, when the branch holds the body. */
  path?: string
  /** The commit that holds the file, when the branch holds it. */
  commit?: string
  /** Why the body is not on the branch, when it is not; the Ticket report keeps the text either way. */
  error?: string
}
/**
 * A Thread a ticket follows, by its key: `own` when the ticket opened it, such as a thread it opened, and when and how it
 * closed. `followsDone` holds once no Thread of its own is open, or, when the ticket has no `own` Thread, once every followed
 * Thread closed; the ticket then ends unless its work has not finished (see `Tickets.unfinished`).
 */
export interface Follow { thread: string; own: boolean; closed?: { at: string; outcome: 'merged' | 'closed' } }
export interface Execution {
  name: string
  directory: string
  assignment: string
  /** Background and user intent from the orchestrator, carried into the worker's prompt as context only. */
  context?: string
  /** Commit the workspace started from, captured at the first launch so a review lists the commits the ticket added. */
  base?: string
  /** Git root this checkout belongs to, captured at the first launch so its Session keeps its sidebar group after the checkout goes. */
  root?: string
  /** Branch checked out in the main working tree at the first launch; a merge or rebase refuses if it changed since. */
  target?: string
  /**
   * Git working tree the automatic worktree is taken from, recorded from the project row or the Execution settings at
   * acceptance. Absent when neither named one, which uses the repository this installation runs from.
   */
  repository?: string
  /** A per-project prepare command that replaces the global one for this ticket. */
  prepare?: string
}

/** Whether a ticket is open: it has not ended. */
export const liveTicket = (ticket: Pick<Ticket, 'ended'>): boolean => !ticket.ended
/** How a ticket ended. */
export const ticketOutcome = (ticket: Pick<Ticket, 'ended'>): TicketOutcome | undefined => ticket.ended?.outcome
export const runningAssignment = (ticket: Ticket): Assignment | undefined => ticket.assignments.find(assignment => assignment.state === 'running')
/**
 * Whether a Trigger reached a ticket: it started the ticket, came to it as an Input, or is on a Thread the ticket subscribes
 * to; with `context` false, not a Thread the ticket follows only for context, where its worker may read but not write.
 */
export function reached(ticket: Ticket, trigger: Trigger, thread: (key: string) => Thread | undefined, context = true): boolean {
  if (ticket.origin.triggerId === trigger.id) return true
  const input = ticket.inputs.some(item => item.kind === 'trigger' && item.triggerId === trigger.id)
  return trigger.threads.some(ref => {
    const current = thread(threadKey(ref))
    return current?.subscriptions.includes(ticket.id) === true && (context || !current.context?.includes(ticket.id))
  }) || (input && (context || !trigger.threads.every(ref => thread(threadKey(ref))?.context?.includes(ticket.id))))
}
export const latestAssignment = (ticket: Ticket): Assignment | undefined => ticket.assignments.at(-1)
/** The latest report any of a ticket's Assignments made, which is what the ticket last said. */
export const latestReport = (ticket: Pick<Ticket, 'assignments'>): Assignment['report'] => ticket.assignments.findLast(assignment => assignment.report)?.report
/**
 * Until when a ticket's worker had a turn to read what reached it: its latest report, but a progress report when `progress`
 * is false, or the end of its latest turn, whichever is later.
 */
export function readUntil(ticket: Pick<Ticket, 'assignments'>, progress = true): string {
  const report = ticket.assignments.findLast(assignment => assignment.report && (progress || assignment.report.state !== 'progress'))?.report
  return [report?.at ?? '', ...ticket.assignments.map(assignment => assignment.idleAt ?? '')].reduce((a, b) => a > b ? a : b)
}
/**
 * Whether a ticket waits for a person: its latest Assignment reported blocked or failed, and no person's message reached it
 * since. A later report that is neither, a person's message, or a retry, which starts a new Assignment, lifts it.
 */
export function waitsForPerson(ticket: Ticket): boolean {
  const report = latestAssignment(ticket)?.report
  if (report?.state !== 'blocked' && report?.state !== 'failed') return false
  return !ticket.inputs.some(input => input.kind === 'trigger' && (input.human || input.unverified) && !input.context && input.at > report.at)
}
