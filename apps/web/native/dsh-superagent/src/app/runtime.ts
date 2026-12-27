/** Application composition root and lifecycle manager for dsh-superagent. */
import { Service, type Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-settings-controller'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-working-directory'
import type { Session, SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import type { SessionWorkspaceGroup } from '@deepseek-ai/dsh-api-session-controller'
import type {} from '@deepseek-ai/dsh-session-persistence'
import type {} from '@deepseek-ai/dsh-workspace'
import type {} from '@deepseek-ai/dsh-permission-presets'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-skill'
import type {} from '@deepseek-ai/dsh-subprocess'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { readFile, realpath } from 'node:fs/promises'
import { isAbsolute, join, relative } from 'node:path'
import { lockSync } from 'proper-lockfile'
import { canDeleteThread, Engine, key, latestAssignment, latestReport, liveTicket, reasonText, reviewApproved, threadKey, UserError, type ActionOrigin, type ActorRef, type DesignArtifactImport, type DesignArtifactMerge, type DesignHandoff, type DomainEvent, type EngineForSettings, type ReceiveResult, type Ticket,
  type TicketCheck, type TicketCheckRun, type DesignManifestTicket, type DesignSkillPermission, type DesignSkillPhase, type TicketNote, type TicketReview,
  type Trigger } from '../core/index.ts'
import { allowedSender, settingsPolicy } from '../policy.ts'
import { SourceRegistry } from '../sources/registry.ts'
import { Commands } from '../infra/commands.ts'
import type { Deployment, Machine } from '../deployment.ts'
import { environmentOf, ticketEnvironment, type Variable } from './execution-environment.ts'
import type { SetupProblem } from '../setup.ts'
import { DshExecutor, sourceTrigger, triggerMessage, workerSessionId } from '../executor/dsh.ts'
import { ticketCard } from './cards.ts'
import { notifications as listNotifications, readAllNotifications, readNotification, recordNotification,
  type Notification } from './notifications.ts'
import { dequeueMerges, enqueueMerges, markMergeFailed, mergeQueuePaused, mergeQueueView, nextQueuedMerge, queuedMerges,
  recoverableMerges, retryMerges, setMergeQueuePaused, type MergeFailureCode, type MergeQueueView, type QueuedMerge } from './merge-queue.ts'
import { MasterAssessor } from './assessment.ts'
import { KV } from '../kv.ts'
import { Store } from './store.ts'
import { rekeyFeishuTopicThreads } from './repair.ts'
import { evalsHealth } from './views/overview.ts'
import { TextCache } from './cache.ts'
import { Effects } from './effects.ts'
import { Prompts } from './prompts.ts'
import { registerHttp, type HttpHost } from './http.ts'
import { newestFirst, type LinkTarget } from './views/records.ts'
import { candidateCard, repliedTo, sourceLink, type LinkHost } from './links.ts'
import { mergeBlockedByCheck, parseChecks, workspaceChecks } from './check.ts'
import { captureReview, committedChanges, discardWorkspace, gitToplevel, mergeWorkspace, patchFingerprint, pushLanded, pushWorkspace, RebaseConflictError, rebaseWorkspace, remapNoteAnchors, RevertConflictError, revertWorkspace, targetContained, uncommittedPaths, workingBase, workspaceDiff, workspaceFacts, workspaceHead, workspaceRepo, type DiffFile, type MergeStrategy, type NoteAnchor } from './review.ts'
import { sendWebhook, type WebhookPayload } from './webhook.ts'
import { adoptWorktrees, groupTicketSession, presentWorktree, removeWorktree, retitleWorktree, sessionGroupWorkspace, ticketSessionGroup } from './worktrees.ts'
import { designRelay, eventNotice, followupNotice, receiptNotice } from './notices.ts'
import { DesignIntake } from './design.ts'
import { cloneDesignRepository, operatorGitConfig } from './design-repos.ts'
import { designHandoffFacts, waitingDesignHandoffs, type DesignHandoffAction, type DesignHandoffOutcome } from './design-handoff.ts'
import { DESIGN_PHASES, designSkillPhrase, designSkillRecords, designSkillReply, loadDesignSkills, requireDesignSkills, submissionPhases,
  DesignSkillError, type DesignSkillCatalog, type DesignSkillOrigin, type LoadedDesignSkill } from './design-skills.ts'
import { appendGlossary, adrSlug, commitDesignFiles, designFileExists, DesignSubmissionError, GLOSSARY_PATH, KEBAB, manifestPath, renderAdr,
  renderManifest, renderSpec, specPath, type DesignSubmission } from './design-artifacts.ts'
import { parseHandoffManifest } from './handoff.ts'
import { commitPrBody, derivedPrBody, prBodyCommit, prBodyPath, removePrBody } from './pr.ts'
import { HandoffImportError, handoffRequest, planHandoffImport, type HandoffImportView } from './handoff-import.ts'
import { advanceHandoffDispatch, authorizeHandoffDispatch as authorizeDispatch, dispatchAllowsStart, grantHandoffDispatch,
  handoffDispatch, handoffDispatches as listHandoffDispatches, handoffDispatchViews, revokeHandoffDispatch as revokeDispatch,
  stopHandoffDispatchFor, type DispatchStop, type HandoffDispatchView } from './dispatch.ts'
import { archiveNeedsClose, closeArchive, createLocalFollowup, createLocalRequest, OPERATOR, recordApproval, recordCleanup, recordDiscard,
  recordHandback, recordMerge, recordPush, recordRebase, recordRename, recordRequestEdit, recordReview, recordRevert, recordTags, reopenArchive, seedPolicy, ticketArchive, webhookFor,
  type LocalDesignRequest, type LocalRequest, type LocalRequestResult } from '../sources/local.ts'
import { HealthBoard } from '../infra/health.ts'
import { Outbox } from './outbox.ts'
import { Passes } from './passes.ts'
import { Setup } from './setup.ts'
import { health, type Health, type SourceContext, type SourceHost } from '../sources/host.ts'
import { Sessions } from './sessions.ts'
import { Settings } from './settings.ts'
import { sourceContextOf, type SourceContextDeps } from './source-context.ts'
import { dshIm, dshImOf } from '../sources/dsh-im.ts'
import { feishuImConfig } from '../sources/feishu-im.ts'
import type { ResourceHost } from './resources.ts'
import { mainTools, type MainToolsHost } from './tools/main.ts'
import { executorTools, type ExecutorToolsHost } from './tools/executor.ts'

// Source plugins interact with dsh-superagent exclusively through the `SourceHost` service interface.
declare module '@deepseek-ai/cordis' { interface Context { orchestrator: SourceHost } }
const now = (): string => new Date().toISOString()
/** Whether two catalog origins name the same winning skill, so a recorded permission covers exactly that copy. */
const sameDesignSkillOrigin = (left: DesignSkillOrigin, right: DesignSkillOrigin): boolean =>
  left.name === right.name && left.provider === right.provider && left.source === right.source && left.path === right.path
/** Attempts a standing merge request gets before the host gives up and tells the person which gate stayed closed. */
const AUTO_MERGE_ATTEMPTS = 8
/** How long an automatic attempt trusts a check that already failed for the same ending, instead of running it again. */
const CHECK_REUSE_MS = 10 * 60_000
/** Longest reviewer text a merge refusal quotes, so the reason stays one readable line on the page and in the chat. */
const GATE_TEXT = 160
/** Whether `path` names an existing directory, checked before a Host operation moves a Session there. */
const isDirectory = (path: string): boolean => { try { return statSync(path).isDirectory() } catch { return false } }
/** A quoted reviewer text, shortened to `GATE_TEXT` with an ellipsis when it does not fit. */
const textPreview = (text: string): string => text.length > GATE_TEXT ? `${text.slice(0, GATE_TEXT - 1)}…` : text
/** What keeps an ended Ticket from merging, as a standing request and the chat's status report read it. */
type MergeGate = { code: 'merge' } | { code: 'dependency' | 'review' | 'notes'; message: string; counts: boolean }
/** The merge or revert a push acted on, so an outcome written after another action cannot land on the wrong record. */
type PushTarget = { merge: string } | { revert: string }

/**
 * Composition root of dsh-superagent that connects `Store`, `Setup`, `Engine`, `SourceRegistry`, `Effects`, `Outbox`, `Passes`, `Sessions`, `Settings`, `Prompts`, `DshExecutor`, and `MasterAssessor`.
 * Exposes the `SourceHost` service on the Cordis context for source plugins and coordinates startup, setup checks, HTTP route registration, and graceful shutdown.
 * Locks the state directory before opening SQLite so concurrent processes cannot corrupt state.
 */
export class Runtime extends Service implements SourceHost {
  readonly store: Store
  readonly setup: Setup
  readonly prompts: Prompts
  readonly effects: Effects
  readonly sources: SourceRegistry
  readonly commands: Commands
  readonly sessions: Sessions
  readonly settings: Settings
  readonly executor: DshExecutor
  readonly assessor: MasterAssessor
  readonly outbox: Outbox
  readonly engine: Engine
  readonly passes: Passes
  readonly design: DesignIntake
  readonly ready: Promise<void>
  private readonly board = new HealthBoard()
  private readonly runtimeHealth = this.board.claim('runtime', { state: 'starting', detail: '' })
  readonly masterId: string
  /** Workspace and title the main Session was created with, reused when it is recreated. */
  private readonly master: { cwd: string; title: string }
  private readonly sourceLinks = new TextCache(200_000)
  private readonly stopped = new AbortController()
  private readonly disposers: (() => void)[] = []
  private releaseLock?: () => Promise<void>
  private closingFlag = false
  private stopping?: Promise<void>
  private readonly sourceDeps: SourceContextDeps
  private readonly toolHost: MainToolsHost & ExecutorToolsHost
  /** Non-zero while a main-Session tool is executing an Engine command, suppressing self-triggered domain event notices. */
  private quiet = 0
  /** Tickets whose merge is running, so a standing request and a person's cannot move one branch at the same time. */
  private readonly merging = new Set<string>()
  /** Tickets whose revert is running, so a second request cannot revert the same merge twice. */
  private readonly reverting = new Set<string>()
  /** Durable sidebar-group writes still running, which {@link idle} waits for. */
  private readonly groupWrites = new Set<Promise<unknown>>()
  /** PR body cleanups still running, so two Assignment starts do not race on one branch. */
  private readonly clearing = new Map<string, Promise<void>>()
  /** Ending captures still running, so a discard does not remove the worktree a capture reads. */
  private readonly finishing = new Map<string, Promise<void>>()
  /** Operations that move a repository run one at a time, so two merges never share the git index of one checkout. */
  private repoLock: Promise<unknown> = Promise.resolve()
  /** The auto-merge attempt in flight, so passes do not start a second one over the same repository. */
  private autoMerging?: Promise<void>
  /** The merge-queue item in flight, so passes do not start a second one over the same repository. */
  private queueMerging?: Promise<void>
  constructor(ctx: Context, readonly machine: Machine, restart: () => void) {
    super(ctx, 'orchestrator')
    const runtime = this
    // Lock the state directory before opening the database so another process cannot write concurrently.
    mkdirSync(machine.stateDir, { recursive: true, mode: 0o700 })
    const compromised = (error: Error) => { this.runtimeHealth.set({ state: 'error', detail: error.message }); this.stopped.abort() }
    const release = lockSync(machine.stateDir, { stale: 30_000, onCompromised: compromised })
    this.releaseLock = async () => { release() }
    let opened: Store | undefined
    try {
      const report = (error: unknown) => { ctx.logger.warn('dsh-superagent: %s', String(error)) }
      const store = opened = this.store = new Store(join(machine.stateDir, 'orchestrator.sqlite'), report)
      // A Feishu Topic Thread an earlier build keyed by its Topic id is re-keyed to the message that opened the Topic.
      const rekeyed = rekeyFeishuTopicThreads(store, (error, thread) =>
        ctx.logger.warn('dsh-superagent: re-keying Feishu Topic Thread %s failed: %s', thread.key, String(error)))
      if (rekeyed) ctx.logger.info('dsh-superagent: re-keyed %d Feishu Topic Thread(s) to the messages that opened them', rekeyed)
      const setup = this.setup = new Setup({ machine, restart })
      const deployed = () => setup.configured()
        ? environmentOf({ deployment: setup.deployment, sources: this.sources, settings: store.settings() }) : undefined
      const feishu = () => setup.configured() && !!this.sources?.instance<{ botId?: string }>('feishu')?.config.botId
      const prompts = this.prompts = new Prompts(store, () => machine.promptMaxChars.get(), deployed, feishu)
      const masterId = this.masterId = store.get(KV.runtime.masterId) ?? `orchestrator-${key(machine.stateDir)}`
      store.set(KV.runtime.masterId, masterId)
      const commands = this.commands = new Commands(setup.commandEnvironment, this.lifetime)
      const board = this.board
      const effects = this.effects = new Effects(store, board)
      const sources = this.sources = new SourceRegistry(() => store.settings(), board, kind => {
        // Sync source member lists once startup completes when a source plugin loads dynamically.
        if (kind.policy?.sync) void this.ready?.then(() => this.settings.syncable().includes(kind.kind) ? this.settings.sync(kind.kind) : undefined)
          .catch(() => { /* sync() records its failure in health. */ })
        // A Feishu Source that loads after startup still backfills the orchestrator's Workspace group.
        if (kind.kind === 'feishu') void this.ready.then(() => { this.queueOrchestratorGroup() })
        return () => {}
      })
      const links: LinkHost = { store, links: this.sourceLinks, sources, lifetime: this.lifetime }
      const link = (trigger: Trigger, signal?: AbortSignal) => sourceLink(links, trigger, signal)
      const environment = (ticket: Ticket) => this.ticketEnvironment(ticket)
      const resources: ResourceHost = { store, pages: new TextCache(4_000_000), prompts, commands, masterId, context: ctx,
        promptVersion: id => this.sessions.promptVersion(id), mayRead: (id, revision) => this.sessions.mayRead(id, revision),
        sourceLink: link, ticketDiff: id => this.ticketDiff(id) }
      // The main Session works in the directory a person recorded, as long as it still exists; the state directory owns
      // the database and the lock, so a vanished choice falls back to it instead of failing startup.
      const chosenDirectory = store.settings().workspace.directory
      const masterDirectory = chosenDirectory !== '' && isDirectory(chosenDirectory) ? chosenDirectory : machine.stateDir
      if (chosenDirectory !== '' && masterDirectory !== chosenDirectory) {
        ctx.logger.warn('dsh-superagent: the recorded main Session directory %s is missing; the main Session uses %s', chosenDirectory, masterDirectory)
      }
      const master = this.master = { cwd: masterDirectory, title: 'dsh-superagent orchestrator' }
      const sessions = this.sessions = new Sessions({ context: ctx, store, prompts, effects, health: board.claim('models'), masterId, master,
        onMasterReady: () => this.queueOrchestratorGroup(), lifetime: this.lifetime,
        closing: () => this.closing(), environment,
        tools: (agent, ticket) => ticket ? executorTools(this.toolHost, ticket, agent) : mainTools(this.toolHost, agent) })
      const policyChanged: EngineForSettings['policyChanged'] = (from, to, effects) => { this.engine.policyChanged(from, to, effects) }
      this.settings = new Settings({ store, sources, engine: { policyChanged }, health: board, context: ctx, lifetime: this.lifetime, sessions,
        sourceHost: this, setup, requestPass: () => { this.passes.request() } })
      this.executor = new DshExecutor({ context: ctx, get engine() { return runtime.engine }, store, effects, health: board.claim('worker'), machine,
        lifetime: this.lifetime, sessions, closing: () => this.closing(), paused: () => this.paused(), environment, sourceLink: link,
        startAllowed: ticket => dispatchAllowsStart(store, ticket), repliedTo: trigger => repliedTo({ store, sources }, trigger) })
      this.assessor = new MasterAssessor({ get engine() { return runtime.engine }, commands, get deployment() { return setup.deployment }, effects,
        settings: () => store.settings(), paused: () => this.paused(), threadContext: trigger => sources.threadContext(trigger),
        deliver: (id, text, display) => sessions.prompt(masterId, id, text, 'steer', undefined, undefined, display), candidateCard: candidate => candidateCard(links, candidate) })
      const outbox = this.outbox = new Outbox({ store, effects, sources, commands, paused: () => this.paused() })
      const { assessor, executor } = this
      const policy = () => settingsPolicy(store.settings(), sources)
      const engine = this.engine = new Engine({ repo: store, scope: sources, policy, assessor, executor,
        outbox, prepareTicket: (ticket, outcome) => executor.prepare(ticket, outcome),
        prepareHandoffTicket: (ticket, handoff, repository) => executor.prepareHandoff(ticket, handoff, repository),
        // A handoff dispatch holds each entry it did not select; a person's retry or reopen starts its Assignment directly.
        startAllowed: ticket => dispatchAllowsStart(store, ticket), emit: event => {
          // Notify the main Session only about domain events it did not initiate itself.
          const notice = this.quiet ? undefined : eventNotice(event, id => store.tickets.get(id))
          if (notice) sessions.notify(...notice)
          // A person's message that reached an open ticket is the ticket's; the main Session hears of it in the same transaction,
          // and of one for an ended ticket once it resumes, unless it routed the message there itself.
          const followed = !this.quiet && (event.type === 'trigger.received' || event.type === 'ticket.resumed' || event.type === 'trigger.followup')
          const followup = followed ? followupNotice(store, sources, event.data.triggerId) : undefined
          if (followup) sessions.relay(followup.id, followup.text, followup.display)
          // A design Ticket opened for a request from another Source carries the person's own message here, so the
          // conversation shows what they sent instead of only the model-facing receipt.
          const design = this.quiet || event.type !== 'ticket.created' ? undefined
            : designRelay(store, sources, event.data.ticketId)
          if (design) sessions.relay(design.id, design.text, design.display)
          // A question on a Ticket a handoff authorization started stops it from taking the next entry, and hands the
          // feature back to the person who must answer.
          if (event.type === 'ticket.attention') {
            const feature = store.tickets.get(event.data.ticketId)?.handoff?.feature
            if (feature && stopHandoffDispatchFor(store, event.data.ticketId, 'attention', event.data.question)) {
              const stopped = handoffDispatch(store, feature)
              if (stopped?.stop) this.announceDispatchStop(feature, stopped.stop)
            }
          }
          // Side effects outside the database wait for the transaction to commit, so a rolled-back question or
          // ending sends no webhook and writes no archive section.
          if (event.type === 'ticket.attention' || event.type === 'ticket.ended') {
            const notified = store.tickets.get(event.data.ticketId)
            const kind = event.type === 'ticket.attention' ? 'attention' as const : 'ended' as const
            const text = event.type === 'ticket.attention' ? event.data.question
              : [event.data.outcome, event.data.reason].filter(Boolean).join(': ')
            // The fields let the panel word the ending in its own language; `text` keeps records and clients that read one.
            const detail = event.type === 'ticket.ended'
              ? { ending: { outcome: event.data.outcome, ...event.data.reason ? { reason: event.data.reason } : {} } } : {}
            this.store.afterCommit(() => {
              // An inbox write must not roll back the Ticket change it reports, so it fails alone.
              try {
                if (notified) recordNotification(store, { at: event.at, kind, ticketId: notified.id, title: notified.title, text, ...detail })
              } catch (error) { ctx.logger.warn('dsh-superagent: recording a notification failed: %s', String(error)) }
              this.notifyWebhook(event)
              // A structured request reaches the person without waiting for the main Session to relay it.
              if (event.type === 'ticket.attention' && notified) this.askInChannel(notified)
            })
          }
          // Record the ending in the archive and the workspace review, and a reopening the operator made afterwards.
          const ended = event.type === 'ticket.ended' ? store.tickets.get(event.data.ticketId) : undefined
          if (ended) this.store.afterCommit(() => {
            // The sidebar row reads the ending from the durable group, so a completed or abandoned Ticket
            // shows its outcome without waiting for a merge or the next Assignment.
            this.queueTicketSession(ended)
            const task = this.finishTicket(ended, ctx).catch((error: unknown) => {
              ctx.logger.warn('dsh-superagent: completing the ending of ticket %s failed: %s', ended.id, String(error))
            })
            this.finishing.set(ended.id, task)
            void task.finally(() => { if (this.finishing.get(ended.id) === task) this.finishing.delete(ended.id) })
            void presentWorktree(ctx, ended, false).catch((error: unknown) => {
              ctx.logger.warn('dsh-superagent: finishing ticket %s\'s worktree entry failed: %s', ended.id, String(error))
            })
          })
          // A new Assignment starts after a reopen, a resume, a retry or an ordinary input. No body belongs to it yet, so
          // a file left by an earlier ending is stale; a Ticket that still holds a ready body keeps it.
          if (event.type === 'assignment.started') {
            const started = store.tickets.get(event.data.ticketId)
            if (started && liveTicket(started) && !started.pr) {
              this.store.afterCommit(() => {
                void this.clearPrBody(started).catch((error: unknown) => {
                  ctx.logger.warn('dsh-superagent: clearing ticket %s\'s PR body failed: %s', started.id, String(error))
                })
              })
            }
          }
          if (event.type === 'ticket.reopened') {
            const reopened = store.tickets.get(event.data.ticketId)
            if (reopened) this.store.afterCommit(() => {
              // A reopen clears the ending, so the sidebar row drops the outcome marker.
              this.queueTicketSession(reopened)
              void reopenArchive(reopened, event.at).catch((error: unknown) => {
                ctx.logger.warn('dsh-superagent: recording a reopening in the archive failed: %s', String(error))
              })
              void presentWorktree(ctx, reopened, true).catch((error: unknown) => {
                ctx.logger.warn('dsh-superagent: reopening ticket %s\'s worktree entry failed: %s', reopened.id, String(error))
              })
            })
          }
          if (event.type === 'ticket.resumed') {
            const resumed = store.tickets.get(event.data.ticketId)
            if (resumed) this.store.afterCommit(() => {
              void presentWorktree(ctx, resumed, true).catch((error: unknown) => {
                ctx.logger.warn('dsh-superagent: resuming ticket %s\'s worktree entry failed: %s', resumed.id, String(error))
              })
            })
          }
        } })
      // Update the `evals` health entry on every pass if an evaluation failed as unavailable within the last hour.
      const evals = board.claim('evals', { state: 'ready', detail: 'No unavailable Eval in the last hour' })
      const evaluateDue = () => { engine.evaluateDue(); evals.set(evalsHealth(store)) }
      const passes = this.passes = new Passes({ engine: { receive: trigger => engine.receive(trigger), evaluateDue }, effects,
        health: this.runtimeHealth, lifetime: this.lifetime, configured: () => setup.configured(), closing: () => this.closing(),
        automerge: () => { void this.runAutoMerge() }, mergeQueue: () => { void this.runMergeQueue() },
        dispatch: () => { this.advanceDispatches() },
        })
      this.sourceDeps = { store, engine, outbox, commands, sources, get ready() { return runtime.ready },
        stopThreadWork: trigger => runtime.stopThreadWork(trigger),
        designHandoff: (trigger, action) => runtime.designHandoffOnThread(trigger, action),
        get deployment() { return setup.deployment }, configured: () => setup.configured(),
        receive: trigger => passes.receive(trigger) }
      this.design = new DesignIntake({ context: ctx, orchestrates: session => runtime.orchestrates(session),
        closing: () => this.closing(), configured: () => setup.configured(),
        localRequest: (input, options) => this.localRequest(input, options), requestPass: () => { this.passes.request() },
        deliver: (sessionId, name, value, summary) => { void this.sessions.injectInto(sessionId, name, value, summary) },
        designHandoff: action => runtime.designHandoffFromMain(action) })
      this.toolHost = { context: ctx, engine, store, prompts, sessions, settings: this.settings, assessor, resources,
        localRequest: input => this.localRequest(input),
        designSubmit: (id, input) => runtime.submitDesignArtifact(id, input),
        designSkill: (id, phase, agent, signal) => runtime.loadDesignSkill(id, phase, agent, signal),
        designClone: (id, input, signal) => cloneDesignRepository({ stateDir: machine.stateDir, subprocess: ctx.subprocess,
          path: setup.commandEnvironment.PATH ?? '', gitConfig: operatorGitConfig() }, id, input, signal),
        designHandoff: id => runtime.designHandoff(id),
        implementationReview: id => runtime.implementationReview(id),
        localFollowup: (input, options) => createLocalFollowup(runtime, input, options),
        handbackTicket: (id, input, origin) => runtime.handbackTicket(id, input, origin),
        mergeTicket: (id, strategy, options) => runtime.mergeTicket(id, strategy, options, 'chat'),
        autoMergeTicket: (id, options) => runtime.autoMergeTicket(id, options),
        cancelAutoMerge: id => runtime.cancelAutoMerge(id),
        revertTicket: (id, options) => runtime.revertTicket(id, 'chat', options),
        queueMerges: (ids, options) => runtime.queueMerges(ids, options),
        dequeueMerges: ids => runtime.dequeueMerges(ids), retryMerges: ids => runtime.retryMerges(ids),
        pauseMergeQueue: paused => runtime.pauseMergeQueue(paused),
        pendingMerges: () => runtime.pendingMerges(),
        ticketId: reference => runtime.ticketId(reference),
        stopTicket: (id, options) => runtime.stopTicket(id, options),
        pushTicket: id => runtime.pushTicket(id, 'chat'),
        cleanupTicket: id => runtime.cleanupTicket(id, 'chat'),
        reviewTicket: (id, decision, note) => runtime.reviewTicket(id, decision, note, 'chat'),
        resolveNotes: (id, resolved) => runtime.resolveAllNotes(id, resolved),
        checkTicket: id => runtime.checkTicket(id),
        blockTicket: (id, reference, blocked, start) => runtime.blockTicket(id, reference, blocked, start),
        importHandoff: input => runtime.importHandoff(input),
        handoffDispatches: feature => runtime.handoffDispatches(feature),
        revokeHandoffDispatch: feature => runtime.revokeHandoffDispatch(feature),
        authorizeHandoffDispatch: feature => runtime.authorizeHandoffDispatch(feature),
        requestPass: () => { passes.request() }, sendReplies: () => outbox.sent(),
        quietly: run => { this.quiet++; try { return run() } finally { this.quiet-- } } }
      this.ready = this.initialize()
    } catch (error) {
      // Release the database and state lock if initialization fails so an in-process restart can reacquire them.
      try { opened?.close() } finally { release() }
      throw error
    }
  }
  get health(): Readonly<Record<string, Health>> { return this.board.all }
  /** Aborted when dsh-superagent stops or loses its state directory lock, cancelling running reads and subprocesses. */
  get lifetime(): AbortSignal { return this.stopped.signal }
  context(kind: { kind: string; health: readonly string[] }): SourceContext { return sourceContextOf(this.sourceDeps, kind) }
  /** Resolved deployment; throws while waiting for setup (`!configured()`). */
  get deployment(): Deployment { return this.setup.deployment }
  configured(): boolean { return this.setup.configured() }
  get setupProblem(): SetupProblem | undefined { return this.setup.problem }
  /**
   * The directory the main Session works in, as the panel shows it: the live Session's committed directory when that
   * directory still exists, else the state directory. `fallback` names the directory that could not be used, so the panel
   * can say the main Session fell back instead of quietly moving.
   */
  /**
   * Whether a Session carries orchestration: the recorded main Session, or a conversation a person forked from it, which keeps
   * the orchestrator hint. Design requests typed in either belong to the person who wrote them.
   */
  orchestrates(session: Session): boolean {
    if (session.id === this.masterId) return true
    return this.ctx.sessionController.workspaceGroupOf(session)?.role === 'orchestrator'
  }
  orchestratorDirectory(): { current: string; default: string; fallback?: string } {
    const chosen = this.store.settings().workspace.directory
    const agent = this.ctx.agents.get(this.masterId as SessionId)
    // The live Session's committed directory is authoritative; without the service, or before the Session exists, the
    // recorded choice stands in.
    const recorded = (agent && this.ctx.workingDirectory?.get(agent.session)) || (chosen !== '' ? chosen : this.machine.stateDir)
    const current = isDirectory(recorded) ? recorded : this.machine.stateDir
    return { current, default: this.machine.stateDir, ...current === recorded ? {} : { fallback: recorded } }
  }
  /**
   * Records the directory the main Session should work in and moves the live main Session into it, as the panel's
   * Main Session directory control asks. An empty path, or the state directory itself, restores the default.
   * @param path - Absolute directory to move the main Session into, or empty for the state directory.
   * @returns the directory now in use.
   * @throws UserError `sessionDirectoryAbsolute` for a relative path and `sessionDirectoryMissing` for a path that is not
   * an existing directory; nothing is recorded or moved then.
   */
  async setOrchestratorDirectory(path: string): Promise<{ current: string }> {
    const requested = path.trim()
    const chosen = requested === '' || requested === this.machine.stateDir ? '' : requested
    if (chosen !== '' && !isAbsolute(chosen)) throw new UserError('sessionDirectoryAbsolute')
    if (chosen !== '' && !isDirectory(chosen)) throw new UserError('sessionDirectoryMissing', { path: chosen })
    if (this.store.settings().workspace.directory !== chosen) {
      await this.settings.save('workspace', { directory: chosen }, this.store.blockRevision('workspace'), 'panel')
    }
    const directory = chosen === '' ? this.machine.stateDir : chosen
    this.master.cwd = directory
    const agent = this.ctx.agents.get(this.masterId as SessionId)
    if (agent !== undefined) await this.ctx.workingDirectory?.set(agent, directory)
    return { current: directory }
  }
  links(): LinkTarget {
    return channel => this.sources.link(channel)
  }
  ticketEnvironment(ticket: Ticket): Variable[] {
    const trigger = sourceTrigger(this, ticket)
    const { setup: { deployment }, sources } = this
    return ticketEnvironment({ deployment, sources, settings: this.store.settings(), ticket, ...trigger ? { trigger } : {} })
  }
  /** Gives named checks immutable revision inputs in addition to their normal execution environment. */
  private workspaceCheckEnvironment(ticket: Ticket, base = ticket.execution?.base,
    head = ticket.review?.head): Record<string, string> {
    return {
      ...Object.fromEntries(this.ticketEnvironment(ticket).map(variable => [variable.key, variable.value])),
      DSH_SUPERAGENT_CHECK_BASE: base ?? '',
      DSH_SUPERAGENT_CHECK_HEAD: head ?? '',
    }
  }
  /**
   * Reads a ticket workspace's committed diff since its recorded base, on demand from the panel.
   * @returns The diff, whether it was truncated, and why git could not provide it, if it could not.
   */
  /**
   * The committed diff of a ticket's changes.
   * @param id - The ticket, by id or display number.
   * @param since - A commit to diff from instead of the ticket's base, such as the one a review covered, so the panel
   * shows only what changed after that review.
   * @returns The diff, whether it was truncated, one entry per file, and why it could not be read.
   */
  async ticketDiff(id: string, since?: string):
    Promise<{ diff: string; truncated: boolean; files: DiffFile[]; base?: string; error?: string }> {
    const ticket = this.store.tickets.get(id)
    const directory = ticket?.execution?.directory
    const gone = !!ticket?.cleaned || !directory || !existsSync(directory)
    // A merge that removed the checkout recorded the repository it moved and the commit range it landed there, which holds
    // exactly this Ticket's changes for every strategy, so the Changes section still reads from the repository.
    const landed = ticket?.merged
    if (gone && landed?.root && landed.base && !ticket?.discarded) {
      const head = landed.head ?? landed.base
      try { return { ...await workspaceDiff(this.ctx.subprocess, landed.root, landed.base, this.stopped.signal, head), base: landed.base } }
      catch (error) { return { diff: '', truncated: false, files: [], base: landed.base, error: String(error) } }
    }
    const base = since ?? ticket?.execution?.base
    if (!directory) return { diff: '', truncated: false, files: [], error: 'This ticket has no workspace' }
    if (!base) return { diff: '', truncated: false, files: [], error: 'No base commit was recorded for this ticket' }
    try { return { ...await workspaceDiff(this.ctx.subprocess, directory, base, this.stopped.signal), base } }
    catch (error) { return { diff: '', truncated: false, files: [], base, error: String(error) } }
  }
  /**
   * Posts a ticket's open question in the conversation that raised it, so the person is asked without waiting for the main
   * Session. The message ID is the one an attention reply uses, so that reply reuses this message instead of queueing the
   * question twice.
   */
  private askInChannel(ticket: Ticket): void {
    const attention = ticket.attention
    if (!attention) return
    const asker = attention.triggerId ? this.store.triggers.get(attention.triggerId) : undefined
    const channel = asker?.channel ?? ticket.channels[0]
    if (!channel) return
    try {
      this.outbox.send({ id: key('attention-reply', attention.id), channel, text: attention.question, kind: 'reply', ticketId: ticket.id })
    } catch (error) {
      // A question the IM text limit refuses stays for the main Session to deliver in its own words.
      this.ctx.logger.warn('dsh-superagent: asking ticket %s\'s question in its conversation failed: %s', ticket.id, String(error))
    }
  }
  /**
   * POSTs a local ticket's question or ending to the local Source's webhook, when one is configured. Best effort: a
   * failure is logged and the ticket is unaffected.
   */
  private notifyWebhook(event: Extract<DomainEvent, { type: 'ticket.attention' } | { type: 'ticket.ended' }>): void {
    const ticket = this.store.tickets.get(event.data.ticketId)
    if (!ticket) return
    const base = { at: event.at, ticket: { id: ticket.id, number: this.store.tickets.number(ticket.id) ?? 0, title: ticket.title } }
    this.postWebhook(ticket, event.type === 'ticket.ended'
      ? { event: 'ended', ...base, outcome: event.data.outcome, reason: event.data.reason ?? event.data.outcome }
      : { event: 'attention', ...base, question: event.data.question })
  }
  /** POSTs one event about a local ticket, the Source with a webhook configured; a failure is logged and changes nothing. */
  private postWebhook(ticket: Ticket, payload: WebhookPayload): void {
    if (!ticket.channels.some(channel => channel.source === 'local')) return
    const url = webhookFor(this.store.settings())
    if (!url) return
    void sendWebhook(url, payload, this.stopped.signal).catch((error: unknown) => {
      this.ctx.logger.warn('dsh-superagent: webhook notification failed: %s', String(error))
    })
  }
  /** The label a person reads for a ticket: its display number, such as `T-0007`, or its id when it has none yet. */
  private ticketLabel(ticket: Pick<Ticket, 'id'>): string {
    const number = this.store.tickets.number(ticket.id)
    return number ? `T-${String(number).padStart(4, '0')}` : ticket.id
  }
  /**
   * Records a panel notification for an event a person may need to act on, and posts it to a local Source's webhook.
   * @param kind - The event a person should see, by the same name in both interfaces.
   * @param text - One sentence stating what happened.
   * @param detail - Merge facts the panel words itself, so the sentence `text` stays readable to webhooks.
   */
  private ticketNotice(ticket: Ticket, kind: 'merged' | 'reverted' | 'review' | 'automerge' | 'check' | 'push', text: string,
    detail: Pick<Notification, 'merge'> = {}): void {
    const at = now()
    try { recordNotification(this.store, { at, kind, ticketId: ticket.id, title: ticket.title, text, ...detail }) }
    catch (error) { this.ctx.logger.warn('dsh-superagent: recording a notification failed: %s', String(error)) }
    this.postWebhook(ticket, { event: kind, at, text,
      ticket: { id: ticket.id, number: this.store.tickets.number(ticket.id) ?? 0, title: ticket.title } })
  }
  /**
   * Approves a held ticket, letting its pending Assignment launch, and records the approval in its local archive.
   * @throws UserError when the ticket is unknown, ended, not held, or has no pending Assignment.
   */
  approveTicket(id: string): Ticket {
    const ticket = this.engine.approveTicket(id)
    const at = ticket.approved?.at ?? now()
    void recordApproval(ticket, at).catch((error: unknown) => {
      this.ctx.logger.warn('dsh-superagent: recording an approval in the archive failed: %s', String(error))
    })
    return ticket
  }
  /**
   * Renames an ended or open ticket, updates the label of its local origin Thread, and appends the new title to its local
   * archive without rewriting the original request.
   * @throws UserError when the ticket is unknown or the title is blank.
   */
  renameTicket(id: string, title: string): Ticket {
    const ticket = this.engine.renameTicket(id, title)
    const ref = this.store.triggers.get(ticket.origin.triggerId)?.threads[0]
    if (ref?.source === 'local') this.store.threads.describe(`${ref.source}:${ref.id}`, { label: ticket.title })
    const at = ticket.renamed?.at ?? now()
    void recordRename(ticket, at, ticket.title).catch((error: unknown) => {
      this.ctx.logger.warn('dsh-superagent: recording a rename in the archive failed: %s', String(error))
    })
    void retitleWorktree(this.ctx, ticket).catch((error: unknown) => {
      this.ctx.logger.warn('dsh-superagent: renaming ticket %s\'s worktree entry failed: %s', ticket.id, String(error))
    })
    return ticket
  }
  /**
   * Replaces a ticket's labels and appends them to its local archive without rewriting the request's front matter.
   * @returns The ticket with its labels.
   * @throws UserError when the ticket is unknown, or the labels are too many or too long.
   */
  setTags(id: string, tags: string[]): Ticket {
    const ticket = this.engine.setTags(id, tags)
    if (ticket.tagged) void recordTags(ticket, ticket.tagged.at, ticket.tags ?? []).catch((error: unknown) => {
      this.ctx.logger.warn('dsh-superagent: recording labels in the archive failed: %s', String(error))
    })
    return ticket
  }
  /**
   * Imports a handoff manifest as real Tickets on a person's explicit request: one Ticket per entry, in dependency order,
   * with the entry's title and worktree name, every `depends_on` recorded as a merge and start gate, and the feature/key
   * marker that makes a repeated import reuse the same Tickets instead of creating new ones.
   * @param input - The manifest file's path, or its YAML text.
   * @returns The feature, spec and one-to-one entry-to-Ticket mapping with what was created or reused.
   * @throws HandoffManifestError when the manifest is malformed, HandoffImportError when it conflicts with what is imported
   * or its spec is missing, and UserError when a relative path has no configured repository or the file cannot be read.
   */
  async importHandoff(input: { path?: string; manifest?: string; actor?: ActorRef; design?: string }): Promise<HandoffImportView> {
    if ((input.path === undefined) === (input.manifest === undefined)) throw new Error('Give exactly one of path or manifest')
    const settings = this.store.settings()
    // The Ticket repository is the configured checkout, which may itself be one directory inside a git working tree.
    const repository = settings.executor.repository.trim() || this.machine.repository
    // A versioned manifest lives at `docs/specs/<feature>/` in the working tree, so resolve and compare paths from its root
    // rather than from the configured subdirectory that would report a legal manifest or spec as outside the repository.
    const importRoot = repository
      ? await gitToplevel(this.ctx.subprocess, repository, this.stopped.signal) ?? repository
      : undefined
    let source: string
    let path: string | undefined
    if (input.path !== undefined) {
      const absolute = isAbsolute(input.path) ? input.path : importRoot ? join(importRoot, input.path) : undefined
      if (!absolute) throw new UserError('handoffPath')
      source = await readFile(absolute, 'utf8').catch((error: unknown) => {
        throw new UserError('handoffUnreadable', { path: absolute, error: error instanceof Error ? error.message : String(error) })
      })
      const inside = importRoot ? relative(importRoot, absolute) : ''
      path = inside && !inside.startsWith('..') && !isAbsolute(inside) ? inside : absolute
    } else {
      source = input.manifest!
    }
    const plan = parseHandoffManifest(source)
    // A design Ticket's manifest is imported only by its requester's exact `按清单做`, which records the import on the
    // design Ticket. Any other import of it would create the Tickets without that record, or before the artifacts landed.
    if (input.design === undefined) {
      // The manifest record exists from its submission, before a ready report derives the handoff, so both name the owner.
      const owner = this.store.tickets.list().find(ticket =>
        (ticket.design?.handoff?.feature ?? ticket.design?.manifest?.feature) === plan.feature)
      if (owner) {
        throw new Error(`The handoff manifest of "${plan.feature}" belongs to design Ticket ${this.ticketLabel(owner)}; `
          + 'its requester\'s exact 按清单做 imports it after 合并')
      }
    }
    const planned = planHandoffImport(plan, this.store.tickets.list(), { ...path ? { path } : {}, ...importRoot ? { repository: importRoot } : {} })
    if (planned.conflicts.length) throw new HandoffImportError(planned.conflicts)
    const ids = new Map(planned.order.map(item => [item.entry.key, item.ticketId]))
    const at = now()
    const tickets = planned.order.map(item => ({
      id: item.ticketId,
      ...item.existing ? {} : { handoff: { feature: plan.feature, key: item.entry.key, source: plan.source, spec: plan.spec,
        ...path ? { path } : {}, title: item.entry.title, worktreeName: item.entry.worktreeName,
        dependsOn: [...item.entry.dependsOn], acceptance: [...item.entry.acceptance], importedAt: at } },
      request: handoffRequest(plan.feature, plan.spec, item.entry,
        item.entry.dependsOn.map(dependency => ({ key: dependency, ticketId: ids.get(dependency)! }))),
      blockedBy: item.entry.dependsOn.map(dependency => ids.get(dependency)!),
      startAfter: item.entry.dependsOn.map(dependency => ids.get(dependency)!),
    }))
    const actor = input.actor ?? { source: 'local', id: OPERATOR }
    const stored = this.store.atomic(() => {
      // The dispatch starts each entry after the frontier allows it, so this import only records the Tickets.
      const imported = this.engine.importHandoff({ actor, scope: `Handoff feature "${plan.feature}"`,
        ...repository ? { repository } : {}, tickets: tickets.map(ticket => ({ ...ticket, start: false })) })
      // An import is the person's authorization for the whole feature; a later import extends its scope.
      if (planned.create.length) {
        grantHandoffDispatch(this.store, { feature: plan.feature, tickets: planned.order.map(item => item.ticketId), actor }, 'import')
      }
      return imported
    })
    const numbers = this.store.tickets.numbering()
    this.startWaiting()
    this.advanceDispatches()
    this.passes.request()
    const dispatch = handoffDispatchViews(this.store, plan.feature)[0]
    return { feature: plan.feature, spec: plan.spec, source: plan.source, ...path ? { path } : {}, ...dispatch ? { dispatch } : {},
      tickets: planned.order.map((item, index) => {
        const number = numbers.get(stored[index]!.id)
        return { key: item.entry.key, ticket_id: stored[index]!.id, ...number ? { number } : {}, title: item.entry.title,
          worktree_name: item.entry.worktreeName, depends_on: [...item.entry.dependsOn], existing: item.existing }
      }),
      created: planned.create.length, reused: planned.reuse.length, order_notes: planned.orderNotes }
  }
  /**
   * Loads one design phase's engineering skills from the Session's own skill catalog and records what resolved with the
   * Ticket, so the design report and the panel show which skill and source governed each phase. The session reads the
   * returned bodies; a missing skill, a same-name personal copy that won, or a load failure is reported instead of falling
   * back to a design without it.
   *
   * A shadowing copy is never loaded on the session's word: the host records the question and the exact reply that allows
   * it, and the load succeeds only after that reply arrives from the design request's requester as a person-originated
   * Input. A local relay is accepted only as the documented unverified exemption and is recorded as such.
   * @param id - The design Ticket, by id or display number.
   * @param phase - The phase to load: the interview, the spec, or the slicing.
   * @param agent - The design Session, whose skill layers the lookup reads.
   * @param signal - Cancels the catalog read with the tool call.
   * @returns The phase's skills, with their catalog origin and the bodies the session reads.
   * @throws DesignSkillError when a required skill is missing, shadowed without the requester's answer, or unreadable.
   */
  async loadDesignSkill(id: string, phase: DesignSkillPhase, agent: Agent, signal: AbortSignal): Promise<Record<string, unknown>> {
    const ticketId = this.ticketReference(id) ?? id
    const ticket = this.store.tickets.get(ticketId)
    if (!ticket) throw new Error('Unknown ticket')
    if (!ticket.design) throw new Error('Design skills belong to a design Ticket')
    if (!liveTicket(ticket)) throw new Error('Ticket ended; do not resume it')
    const directory = ticket.execution?.directory
    if (!directory) throw new DesignSkillError('missing', 'The design Ticket has no workspace to read its skills from', phase)
    const catalog = agent.ctx.get('skills') as DesignSkillCatalog | undefined
    if (!catalog) throw new DesignSkillError('missing', 'This Session has no skill catalog', phase)
    const at = now()
    const granted: DesignSkillPermission[] = []
    const allowedPersonal = (origin: DesignSkillOrigin): boolean => {
      const permission = (ticket.design?.skillPermissions ?? []).find(item => sameDesignSkillOrigin(item, origin))
      if (!permission) return false
      if (permission.allowedAt) return true
      const answer = this.designSkillAnswer(ticket, permission)
      if (!answer) return false
      granted.push({ ...permission, allowedAt: at, triggerId: answer.triggerId, by: answer.by, via: answer.via })
      return true
    }
    let loaded: LoadedDesignSkill[]
    try {
      loaded = await loadDesignSkills(ticket, phase, { catalog, cwd: directory, scope: agent, allowedPersonal, signal })
    } catch (error) {
      // A failed load clears that phase's recorded loads, so its submissions and questions stay refused until a later load
      // succeeds. Without this, a skill that loaded earlier would keep authorizing the phase after a copy started winning
      // the name. The question is recorded at the time it is asked, so an earlier reply cannot allow the copy.
      const askedAt = now()
      const names = new Set(DESIGN_PHASES[phase])
      const shadowed = error instanceof DesignSkillError && error.code === 'shadowed' && error.origin && error.skill
        ? { origin: error.origin, name: error.skill } : undefined
      this.store.atomic(() => {
        const current = this.store.tickets.get(ticketId)
        if (!current?.design) return
        let permissions = current.design.skillPermissions ?? []
        if (shadowed && !permissions.some(item => sameDesignSkillOrigin(item, shadowed.origin))) {
          const permission: DesignSkillPermission = { ...shadowed.origin, askedAt, phrase: designSkillPhrase(shadowed.name) }
          permissions = [...permissions, permission]
        }
        const skillLoads = (current.design.skillLoads ?? []).filter(load => load.phase !== phase || !names.has(load.name))
        current.design = { ...current.design, skillPermissions: permissions, skillLoads }
        this.store.tickets.save(current)
      })
      throw error
    }
    const permissionFor = (skill: (typeof loaded)[number]): DesignSkillPermission | undefined =>
      [...granted, ...(ticket.design?.skillPermissions ?? [])].find(item => sameDesignSkillOrigin(item, {
        name: skill.name, provider: skill.provider, source: skill.source, ...skill.path === undefined ? {} : { path: skill.path } }))
    for (const skill of loaded) if (skill.personal) {
      const permission = permissionFor(skill)
      skill.allowedBy = permission?.by
      skill.allowedVia = permission?.via
    }
    this.store.atomic(() => {
      const current = this.store.tickets.get(ticketId)
      if (!current?.design) return
      let permissions = current.design.skillPermissions ?? []
      for (const permission of granted) permissions = [...permissions.filter(item => !sameDesignSkillOrigin(item, permission)), permission]
      const names = new Set(loaded.map(skill => skill.name))
      const kept = (current.design.skillLoads ?? []).filter(load => load.phase !== phase || !names.has(load.name))
      current.design = { ...current.design, skillPermissions: permissions, skillLoads: [...kept, ...designSkillRecords(loaded, at)] }
      this.store.tickets.save(current)
    })
    return { phase, skills: loaded.map(skill => ({ name: skill.name, phase: skill.phase, provider: skill.provider,
      source: skill.source, ...skill.upstream === undefined ? {} : { upstream: skill.upstream },
      ...skill.path === undefined ? {} : { path: skill.path }, ...skill.personal ? { personal: true } : {},
      ...skill.allowedBy === undefined ? {} : { allowed_by: skill.allowedBy },
      ...skill.allowedVia === undefined ? {} : { allowed_via: skill.allowedVia }, content: skill.content })) }
  }
  /**
   * The requester's exact answer that allows one shadowing copy: a person-originated Input after the host asked, from the
   * actor who opened this design Ticket, whose text carries the permission phrase. A local relay is accepted as the
   * documented unverified exemption and recorded as `local-relay`, never as a verified human answer.
   */
  private designSkillAnswer(ticket: Ticket, permission: DesignSkillPermission): { triggerId: string; by: ActorRef;
    via: 'requester-channel' | 'local-relay' } | undefined {
    const requester = this.store.triggers.get(ticket.origin.triggerId)?.actor
    if (!requester) return undefined
    for (const input of ticket.inputs) {
      if (input.kind !== 'trigger' || input.at < permission.askedAt) continue
      // A message that reached this Ticket only for context grants no authority, including a copy permission.
      if (input.context) continue
      if (!input.human && !input.unverified) continue
      const trigger = this.store.triggers.get(input.triggerId)
      if (!trigger) continue
      // A relay persisted before the `unverified` marker carries `meta.mainSession`; it is the same unverified exemption.
      const relayed = input.unverified === true || trigger.unverified === true || trigger.meta.mainSession === true
      if (!trigger.human && !relayed) continue
      if (trigger.actor.source !== requester.source || trigger.actor.id !== requester.id) continue
      // The exact reply to the Source's text after its mentions; a negation or a quoted question is not the reply.
      const reply = typeof trigger.meta.textAfterMentions === 'string' ? trigger.meta.textAfterMentions : trigger.text
      if (designSkillReply(reply) !== permission.phrase) continue
      return { triggerId: trigger.id, by: trigger.actor, via: relayed ? 'local-relay' : 'requester-channel' }
    }
    return undefined
  }
  /** Checks and normalises the kebab-case feature slug a design submission names. */
  private designFeature(value: string): string {
    const feature = value.trim()
    if (!KEBAB.test(feature)) throw new DesignSubmissionError(`"${feature}" is not a kebab-case feature slug`)
    return feature
  }
  /**
   * Writes one structured design submission on the Ticket branch and records it on the Ticket. The design session supplies
   * content only: the host validates the complete artifact, chooses its fixed path and commits exactly those files, so an
   * incomplete or invalid submission writes nothing.
   * @param id - The design Ticket, by id or display number.
   * @param input - The structured content, by kind.
   * @returns What the host wrote, its commit and the facts the record carries.
   * @throws DesignSubmissionError when the content is incomplete or the Ticket already settled that artifact.
   */
  async submitDesignArtifact(id: string, input: DesignSubmission): Promise<Record<string, unknown>> {
    const ticketId = this.ticketReference(id) ?? id
    const ticket = this.store.tickets.get(ticketId)
    if (!ticket) throw new Error('Unknown ticket')
    if (!ticket.design) throw new Error('Design documents belong to a design Ticket')
    if (!liveTicket(ticket)) throw new Error('Ticket ended; do not resume it')
    requireDesignSkills(ticket, submissionPhases(input.kind))
    if (ticket.design.manifest) {
      throw new DesignSubmissionError('This design Ticket already submitted its handoff manifest; open a new design for more work')
    }
    const directory = ticket.execution?.directory
    if (!directory) throw new DesignSubmissionError('The design Ticket has no workspace, so the host cannot write its documents')
    const at = now()
    if (input.kind === 'spec') {
      const feature = this.designFeature(input.feature)
      if (ticket.design.feature && ticket.design.feature !== feature) {
        throw new DesignSubmissionError(`This design Ticket already settled feature "${ticket.design.feature}"; the spec cannot move to "${feature}"`)
      }
      const path = specPath(feature)
      const files = [{ path, content: renderSpec(input.title, input.sections) }]
      const message = ticket.design.spec ? `docs: update the ${feature} spec` : `docs: specify ${feature}`
      const { commit } = await commitDesignFiles(this.ctx.subprocess, directory, files, message, this.stopped.signal)
      this.store.atomic(() => {
        const current = this.store.tickets.get(ticketId)
        if (!current?.design) return
        current.design = { ...current.design, feature, spec: { path, at, ...(commit ? { commit } : {}) } }
        this.store.tickets.save(current)
      })
      return { kind: 'spec', feature, files: [path], ...(commit ? { commit } : {}) }
    }
    if (input.kind === 'glossary') {
      const existing = await readFile(join(directory, GLOSSARY_PATH), 'utf8').catch(() => {
        throw new DesignSubmissionError(`${GLOSSARY_PATH} does not exist in this Ticket worktree, so there is no glossary to add terms to`)
      })
      const { content, terms } = appendGlossary(existing, input.entries)
      const files = [{ path: GLOSSARY_PATH, content }]
      const { commit } = await commitDesignFiles(this.ctx.subprocess, directory, files,
        `docs: add design glossary terms (${terms.join(', ')})`, this.stopped.signal)
      this.store.atomic(() => {
        const current = this.store.tickets.get(ticketId)
        if (!current?.design) return
        const record = { path: GLOSSARY_PATH, at, terms, ...(commit ? { commit } : {}) }
        current.design = { ...current.design, glossary: [...(current.design.glossary ?? []), record] }
        this.store.tickets.save(current)
      })
      return { kind: 'glossary', terms, files: [GLOSSARY_PATH], ...(commit ? { commit } : {}) }
    }
    if (input.kind === 'adr') {
      const slug = adrSlug(input.adr.title)
      if (!slug) throw new DesignSubmissionError('The ADR title has no letters or digits to name its file with')
      const date = at.slice(0, 10)
      if (await designFileExists(directory, `.agents/notes/implemented/process/${date}-${slug}.md`)) {
        throw new DesignSubmissionError(`An Agent Note for "${input.adr.title}" already exists at .agents/notes/implemented/process/${date}-${slug}.md`)
      }
      const rendered = renderAdr(input.adr, slug, date)
      const { commit } = await commitDesignFiles(this.ctx.subprocess, directory, rendered.files,
        `docs: record ${input.adr.title.trim()}`, this.stopped.signal)
      this.store.atomic(() => {
        const current = this.store.tickets.get(ticketId)
        if (!current?.design) return
        const record = { path: rendered.source, at, slug, ...(commit ? { commit } : {}) }
        current.design = { ...current.design, adrs: [...(current.design.adrs ?? []), record] }
        this.store.tickets.save(current)
      })
      return { kind: 'adr', slug, files: rendered.files.map(file => file.path), ...(commit ? { commit } : {}) }
    }
    const feature = this.designFeature(input.feature)
    if (!ticket.design.spec) throw new DesignSubmissionError('Submit the confirmed spec before the handoff manifest')
    if (ticket.design.feature !== feature) {
      throw new DesignSubmissionError(`The handoff manifest must carry the settled feature "${ticket.design.feature}", not "${feature}"`)
    }
    if (!input.tickets.length) throw new DesignSubmissionError('The handoff manifest must list at least one slice')
    for (const [index, entry] of input.tickets.entries()) {
      if (!entry.acceptance.length) {
        throw new DesignSubmissionError(`manifest.tickets[${index}].acceptance must list at least one verifiable outcome`)
      }
    }
    const source = renderManifest(feature, input.tickets)
    // The same parser the import uses refuses a malformed entry, a duplicate key or worktree name, an unknown dependency or
    // a cycle here, so the host never writes a manifest that cannot be imported.
    const plan = parseHandoffManifest(source)
    if (plan.feature !== feature || plan.spec !== specPath(feature)) {
      throw new DesignSubmissionError('The handoff manifest must name this feature and its spec path')
    }
    const tickets: DesignManifestTicket[] = plan.tickets.map(entry => ({ key: entry.key, title: entry.title,
      worktreeName: entry.worktreeName, dependsOn: [...entry.dependsOn], acceptance: [...entry.acceptance] }))
    const path = manifestPath(feature)
    const { commit } = await commitDesignFiles(this.ctx.subprocess, directory, [{ path, content: source }],
      `docs: hand off ${feature}`, this.stopped.signal)
    this.store.atomic(() => {
      const current = this.store.tickets.get(ticketId)
      if (!current?.design) return
      current.design = { ...current.design, manifest: { path, feature, at, tickets, ...(commit ? { commit } : {}) } }
      this.store.tickets.save(current)
    })
    return { kind: 'manifest', feature, tickets: tickets.map(entry => entry.key), files: [path], ...(commit ? { commit } : {}) }
  }
  /**
   * Reads the handoff facts of the manifest the host wrote, which a ready design report must carry before the Ticket ends.
   * @param id - The design Ticket, by id or display number.
   * @returns The slice count, frontier and conclusion the person is given.
   * @throws when the Ticket is not a design one or the host has written no confirmed manifest for it.
   */
  async designHandoff(id: string): Promise<DesignHandoff> {
    const ticketId = this.ticketReference(id) ?? id
    const ticket = this.store.tickets.get(ticketId)
    if (!ticket?.design) throw new Error('A design handoff belongs to a design Ticket')
    const manifest = ticket.design.manifest
    if (!manifest) {
      throw new DesignSubmissionError('A design Ticket completes only after the host wrote the confirmed handoff manifest; '
        + 'submit it with orchestrator_design_submit kind=manifest')
    }
    return designHandoffFacts(manifest, ticket.design.question, now())
  }
  /**
   * Reads the workspace review of an ending implementation Ticket, so its result relay can carry the changed files and
   * diff summary the host captures when the Ticket ends.
   * @param id - The Ticket, by id or display number.
   * @returns The captured review, or undefined when the Ticket has no workspace or the capture fails; a failure is logged.
   */
  async implementationReview(id: string): Promise<TicketReview | undefined> {
    const ticketId = this.ticketReference(id) ?? id
    const ticket = this.store.tickets.get(ticketId)
    if (!ticket?.execution?.directory) return undefined
    try { return await captureReview(this.ctx.subprocess, ticket, this.stopped.signal) }
    catch (error) { this.ctx.logger.warn('dsh-superagent: capturing the review for the result relay failed: %s', String(error)); return undefined }
  }
  /** Whether two identities name the same person on the same Source. */
  private sameActor(left: ActorRef, right: ActorRef): boolean {
    return left.source === right.source && left.id === right.id
  }
  /**
   * Merges a completed design Ticket's documents into the target branch on the requester's exact `合并`. The host wrote every
   * file on the branch at a fixed path, so the merge needs no review gate and no artifact-scope check. The person and the
   * files are recorded on the Ticket.
   * @param id - The design Ticket.
   * @param actor - The person whose reply asked for the merge; it must be the design request's requester.
   * @param origin - The interface that asked.
   * @returns The branch, the target, the commit the target holds, and the files merged.
   * @throws when the Ticket is not a completed design Ticket with a handoff, its worktree has uncommitted changes, or git
   *   refuses the merge.
   */
  async mergeDesignArtifacts(id: string, actor: ActorRef, origin: ActionOrigin = 'chat'):
    Promise<{ branch: string; target: string; head?: string; files: string[]; cleaned?: true; kept?: string }> {
    const ticketId = this.ticketReference(id) ?? id
    const ticket = this.store.tickets.get(ticketId)
    if (!ticket) throw new Error('Unknown ticket')
    if (!ticket.design) {
      throw new Error('A design-artifact merge is only for a design Ticket; an implementation Ticket needs an approved review of its changes')
    }
    // A main-Session turn may be trying the ordinary merge path on the same exact reply; that path refuses a design
    // Ticket, but its short-lived guard can overlap this one. Wait for it instead of failing the person's command.
    for (let attempts = 0; this.merging.has(ticketId); attempts += 1) {
      if (attempts >= 150) throw new Error('A merge of this ticket is already running')
      await new Promise(resolve => setTimeout(resolve, 200))
    }
    this.merging.add(ticketId)
    try {
      return await this.serialized(() => this.mergeDesignOnce(ticketId, actor, origin))
    } catch (error) {
      this.recordMergeError(ticketId, error instanceof Error ? error.message : String(error), origin)
      throw error
    } finally { this.merging.delete(ticketId) }
  }
  /** Merges the design artifacts with the per-ticket guard already held. */
  private async mergeDesignOnce(id: string, actor: ActorRef, origin: ActionOrigin):
    Promise<{ branch: string; target: string; head?: string; files: string[]; cleaned?: true; kept?: string }> {
    // The ending's review and PR body may still be captured; the branch head is read after they settle.
    await this.finishing.get(id)
    const ticket = this.store.tickets.get(id)
    if (!ticket) throw new Error('Unknown ticket')
    if (!ticket.design) throw new Error('A design-artifact merge is only for a design Ticket')
    if (!ticket.design.handoff) throw new Error('This design Ticket has no completed handoff manifest to merge')
    if (ticket.design.abandoned || !ticket.ended || ticket.ended.outcome !== 'completed') {
      throw new Error('Only a design Ticket that completed its design work can merge its artifacts')
    }
    if (!this.sameActor(ticket.mandate.actor, actor)) throw new Error('Only the person who asked for the design may merge its artifacts')
    const existing = ticket.design.handoff.merged
    if (existing) return { branch: existing.branch, target: existing.target, ...existing.head ? { head: existing.head } : {}, files: [...existing.files] }
    if (ticket.merged) throw new Error('The design Ticket branch was already merged')
    if (ticket.discarded || ticket.cleaned) throw new Error('The design Ticket workspace was removed')
    const directory = ticket.execution?.directory
    if (!directory) throw new Error('This design Ticket has no workspace')
    let current = ticket
    // A target branch that moved on gets the design documents rebased first, as an ordinary merge does.
    if (await targetContained(this.ctx.subprocess, directory, this.stopped.signal) === false) {
      await this.rebaseTicket(id, origin)
      current = this.store.tickets.get(id) ?? current
      if (!current.design?.handoff) throw new Error('This design Ticket has no completed handoff manifest to merge')
      const merged = current.design.handoff.merged
      if (merged) return { branch: merged.branch, target: merged.target, ...merged.head ? { head: merged.head } : {}, files: [...merged.files] }
    }
    const review = await captureReview(this.ctx.subprocess, current, this.stopped.signal)
    const head = await workspaceHead(this.ctx.subprocess, directory, this.stopped.signal)
    if (!review?.head || !head) throw new Error('The design Ticket branch head cannot be read, so its artifacts cannot be merged')
    if (review.dirty.length) {
      throw new Error(`The design workspace has uncommitted changes (${review.dirty.map(file => file.path).join(', ')}); `
        + 'commit the design documents on the Ticket branch first')
    }
    // The record names every changed file; the host wrote them, so this list is a record, not a gate.
    const base = current.execution?.base ?? review.base
    const changes = base ? await committedChanges(this.ctx.subprocess, directory, base, review.head, this.stopped.signal) : []
    const files = [...new Set(changes.flatMap(change => change.oldPath ? [change.oldPath, change.path] : [change.path]))].sort()
    const handoff = current.design?.handoff
    if (!handoff) throw new Error('This design Ticket has no completed handoff manifest to merge')
    if (!files.includes(handoff.manifest)) {
      throw new Error(`The design branch does not carry the handoff manifest ${handoff.manifest}`)
    }
    const target = current.execution?.target
    const number = this.store.tickets.number(id)
    const message = ['Design artifacts', `Ticket ${number ? `${number}` : id}`].filter(Boolean).join('\n\n').slice(0, 4_000)
    const result = await mergeWorkspace(this.ctx.subprocess, directory, this.stopped.signal, 'ff', target, message, review.head)
    const at = now()
    const merged: DesignArtifactMerge = { at, by: actor, branch: result.branch, target: result.target,
      ...result.head ? { head: result.head } : {}, files }
    this.store.atomic(() => {
      const latest = this.store.tickets.get(id)
      if (!latest?.design?.handoff) return
      latest.merged = { at, ...result, via: origin }
      latest.review = review
      latest.design = { ...latest.design, handoff: { ...latest.design.handoff, merged } }
      delete latest.mergeError
      this.store.tickets.save(latest)
    })
    const decided = this.store.tickets.get(id) ?? current
    try { await recordMerge(decided, { at, ...result, via: origin }) }
    catch (error) { this.ctx.logger.warn('dsh-superagent: recording a design merge in the archive failed: %s', String(error)) }
    this.queueTicketSession(decided)
    this.ticketNotice(decided, 'merged', `Merged the design artifacts of ${this.ticketLabel(decided)} into ${result.target}`
      + `${result.head ? ` at ${result.head}` : ''}: ${files.length} file${files.length === 1 ? '' : 's'}`)
    // The documents are on the target branch, so the design Ticket's checkout goes with its merge as an implementation
    // Ticket's does; a checkout still holding uncommitted documents stays and says why.
    const removal = await this.cleanupAfterMerge(id, origin)
    return { branch: result.branch, target: result.target, ...result.head ? { head: result.head } : {}, files,
      ...removal.cleaned ? { cleaned: true as const } : {}, ...removal.kept ? { kept: removal.kept } : {} }
  }
  /**
   * Imports the handoff manifest of a completed design Ticket after its artifacts landed, which creates the Tickets and
   * starts the frontier. Only the requester's exact `按清单做` reaches here; an artifact branch that is not merged is
   * refused with the reply that lands it first.
   * @param id - The design Ticket.
   * @param actor - The person whose reply asked for the import; it must be the design request's requester.
   * @returns The import view and the record kept on the Ticket.
   * @throws when the artifacts are not merged, the landed manifest differs from the conclusion, or the import conflicts.
   */
  async importDesignHandoff(id: string, actor: ActorRef):
    Promise<{ view: HandoffImportView; imported: DesignArtifactImport; already: boolean }> {
    const ticketId = this.ticketReference(id) ?? id
    const ticket = this.store.tickets.get(ticketId)
    if (!ticket?.design?.handoff) throw new Error('This design Ticket has no completed handoff manifest to import')
    if (!this.sameActor(ticket.mandate.actor, actor)) throw new Error('Only the person who asked for the design may import its manifest')
    const handoff = ticket.design.handoff
    if (!handoff.merged) {
      throw new Error('The design artifacts are not in main yet; reply 合并 to merge them first, then 按清单做')
    }
    // The landed manifest must still be the one the person was told about, or the import would create different work.
    const settings = this.store.settings()
    const repository = settings.executor.repository.trim() || this.machine.repository
    const root = repository ? await gitToplevel(this.ctx.subprocess, repository, this.stopped.signal) ?? repository : undefined
    if (!root) throw new Error('No ticket repository is configured to read the landed handoff manifest')
    const source = await readFile(join(root, handoff.manifest), 'utf8').catch((error: unknown) => {
      throw new Error(`The landed handoff manifest ${handoff.manifest} cannot be read: ${error instanceof Error ? error.message : String(error)}`)
    })
    const plan = parseHandoffManifest(source)
    const landed = designHandoffFacts({ path: handoff.manifest, feature: plan.feature, at: now(),
      tickets: plan.tickets.map(entry => ({ key: entry.key, title: entry.title, worktreeName: entry.worktreeName,
        dependsOn: [...entry.dependsOn], acceptance: [...entry.acceptance] })) }, ticket.design.question, now())
    if (landed.feature !== handoff.feature || landed.slices.join() !== handoff.slices.join() || landed.frontier !== handoff.frontier) {
      throw new Error('The landed handoff manifest differs from its conclusion; reopen the design so the person sees the facts of the manifest that will import')
    }
    if (handoff.imported) {
      const view = await this.importHandoff({ path: handoff.manifest, actor, design: ticketId })
      return { view, imported: handoff.imported, already: true }
    }
    const view = await this.importHandoff({ path: handoff.manifest, actor, design: ticketId })
    const imported: DesignArtifactImport = { at: now(), by: actor, feature: view.feature, manifest: handoff.manifest,
      tickets: view.tickets.map(entry => ({ key: entry.key, ticket_id: entry.ticket_id })), created: view.created, reused: view.reused }
    this.store.atomic(() => {
      const latest = this.store.tickets.get(ticketId)
      if (!latest?.design?.handoff) return
      latest.design = { ...latest.design, handoff: { ...latest.design.handoff, imported } }
      this.store.tickets.save(latest)
    })
    return { view, imported, already: false }
  }
  /**
   * Handles a person's exact design-handoff reply for the Thread it was written in: `合并` merges the design artifacts,
   * and `按清单做` imports the landed manifest. It applies to the design Ticket the same person asked for in that Thread,
   * and only while that step waits; any other wording, Thread or person leaves the message ordinary.
   * @param action - The step the exact reply asked for.
   * @param actor - The person who wrote it.
   * @param scope - The Feishu Thread, when the reply came from one.
   * @returns The Ticket and the one-line answer, or undefined when no design handoff waits for this person and step.
   */
  async designHandoffCommand(action: DesignHandoffAction, actor: ActorRef,
    scope: { threadKey?: string } = {}): Promise<DesignHandoffOutcome | undefined> {
    const ticket = waitingDesignHandoffs(this.store.tickets.list(), action, scope, candidate => {
      // The design Ticket's Thread is its originating Trigger's first Thread, where its design conversation took place.
      const origin = this.store.triggers.get(candidate.origin.triggerId)?.threads[0]
      return origin ? threadKey(origin) : undefined
    }).find(candidate => this.sameActor(candidate.mandate.actor, actor))
    if (!ticket?.design?.handoff) return undefined
    const zh = /[\u3400-\u9fff]/u.test(ticket.design.question)
    try {
      if (action === 'merge') {
        const merged = await this.mergeDesignArtifacts(ticket.id, actor)
        const text = zh
          ? `已把设计产物并入 ${merged.target}（${merged.files.length} 个文件）；现在回复「按清单做」开始。`
          : `Merged ${merged.files.length} design file${merged.files.length === 1 ? '' : 's'} into ${merged.target}; `
            + 'reply "按清单做" to import the manifest.'
        return { ticket_id: ticket.id, action, text, files: merged.files }
      }
      if (!ticket.design.handoff.merged) {
        return { ticket_id: ticket.id, action, error: true, text: zh
          ? '设计产物还没进 main：先说「合并」把它们并进去，再说「按清单做」。'
          : 'The design artifacts are not in main yet: say "合并" first, then "按清单做".' }
      }
      const result = await this.importDesignHandoff(ticket.id, actor)
      const first = result.view.dispatch?.frontier[0]
      const text = zh
        ? `已按清单创建 ${result.view.created} 个工单、复用 ${result.view.reused} 个；现在能做的是 `
          + `\`${first?.title ?? ticket.design.handoff.frontier}\`。`
        : `Imported ${result.view.created} new Ticket${result.view.created === 1 ? '' : 's'}, reused ${result.view.reused}; `
          + `start with "${first?.title ?? ticket.design.handoff.frontier}".`
      return { ticket_id: ticket.id, action, text }
    } catch (error) {
      return { ticket_id: ticket.id, action, error: true, text: error instanceof Error ? error.message : String(error) }
    }
  }
  /**
   * Handles the local orchestration session's exact design-handoff reply: applies it to the requester's newest design
   * handoff and tells the main Session in one line what happened, so the person hears the outcome in the chat.
   * @param action - The step the person asked for.
   */
  async designHandoffFromMain(action: DesignHandoffAction): Promise<void> {
    const actor = { source: 'local', id: OPERATOR }
    const outcome = await this.designHandoffCommand(action, actor)
    if (!outcome) return
    const ticket = this.store.tickets.get(outcome.ticket_id)
    const channel = ticket?.channels.find(item => item.source === 'local')
    // The archive keeps the Ticket's own record of the command; the main Session tells the person in the chat.
    if (ticket && channel) {
      try {
        this.outbox.send({ id: key('design-handoff', ticket.id, action, now()), channel, text: outcome.text,
          kind: 'reply', ticketId: ticket.id })
      } catch (error) { this.ctx.logger.warn('dsh-superagent: recording a design handoff answer failed: %s', String(error)) }
    }
    this.sessions.notify(...receiptNotice({ design_handoff: { ticket_id: outcome.ticket_id, action,
      ...outcome.error ? { error: true } : {}, message: outcome.text } },
    `Design handoff ${action}: ${outcome.text}`))
  }
  /**
   * Handles a Feishu message that is exactly a design-handoff reply. It applies only in the Thread that asked for the
   * design, from the person who asked, and while that handoff waits for the step, so any other message stays ordinary.
   * @param trigger - The person's Feishu message.
   * @param action - The step its exact text asked for.
   * @returns The one-line answer the Source posts on the same Thread, or undefined when it is not this Ticket's command.
   */
  async designHandoffOnThread(trigger: Trigger, action: DesignHandoffAction): Promise<{ text: string } | undefined> {
    const scope = trigger.threads[0] ? { threadKey: threadKey(trigger.threads[0]) } : {}
    const outcome = await this.designHandoffCommand(action, trigger.actor, scope)
    return outcome ? { text: outcome.text } : undefined
  }
  /** Tells the main Session why a handoff dispatch stopped and what the person must do to continue it. */
  private announceDispatchStop(feature: string, stop: DispatchStop): void {
    const named = stop.ticketId ? this.ticketLabel({ id: stop.ticketId }) : 'an entry'
    const why = stop.reason === 'attention'
      ? `${named} asked a question; answer it, then authorize the feature again to continue`
      : stop.reason === 'failed'
        ? `${named} reported failed twice in a row; fix it, then authorize the feature again to continue`
        : `a person revoked it; authorize the feature again to continue`
    this.sessions.notify(...receiptNotice({ handoff_dispatch: { feature, stop } },
      `Handoff dispatch for "${feature}" stopped: ${why}`))
  }
  /**
   * Starts the next frontier Ticket of every running handoff dispatch: the authorization takes one entry at a time, and a
   * pass, a merge or an explicit authorization calls this so the next one begins as soon as its dependencies landed.
   */
  advanceDispatches(): void {
    // Pausing processing holds dispatch like every other automatic start; the first pass after it resumes starts the next entry.
    if (this.paused() || this.closing()) return
    for (const run of listHandoffDispatches(this.store)) {
      if (run.state !== 'running') continue
      // Selecting the entry and queuing its launch commit together, so a restart never leaves a selected entry without a launch.
      this.store.atomic(() => {
        const ticket = advanceHandoffDispatch(this.store, run.feature)
        if (ticket) {
          const assignment = latestAssignment(ticket)
          if (assignment?.state === 'pending') this.executor.start(ticket, assignment)
          return
        }
        // A selected entry whose launch was held by a revocation, or lost with a crash, starts once the authorization runs again.
        const current = handoffDispatch(this.store, run.feature)?.current
        const selected = current ? this.store.tickets.get(current) : undefined
        if (!selected || !liveTicket(selected) || selected.assignments.some(item => item.startedAt)) return
        const assignment = latestAssignment(selected)
        if (assignment?.state !== 'pending' || assignment.report || this.effects.pending('launch', assignment.id)) return
        this.executor.start(selected, assignment)
      })
      // A stop hands the feature back: tell the main Session which entry stopped it and how to continue.
      const stopped = handoffDispatch(this.store, run.feature)
      if (stopped?.state === 'stopped' && stopped.stop) this.announceDispatchStop(run.feature, stopped.stop)
    }
  }
  /**
   * The handoff dispatch authorizations, or one feature's, with their scope, who authorized them, and why they stopped.
   * @param feature - One manifest feature slug; every dispatch when omitted.
   * @returns One view per dispatch, oldest first.
   */
  handoffDispatches(feature?: string): HandoffDispatchView[] { return handoffDispatchViews(this.store, feature) }
  /**
   * Revokes a feature's handoff authorization on a person's explicit request: Tickets already running are not interrupted,
   * and the dispatch starts none of the remaining entries.
   * @param feature - The manifest feature slug.
   * @returns The dispatch after the revocation.
   */
  revokeHandoffDispatch(feature: string): HandoffDispatchView {
    revokeDispatch(this.store, feature, { source: 'local', id: OPERATOR })
    return handoffDispatchViews(this.store, feature)[0]!
  }
  /**
   * Authorizes a feature's handoff dispatch again on a person's explicit request, after a stop, a revocation, or a manifest
   * that grew: the next frontier Ticket starts, while a running Ticket keeps running.
   * @param feature - The manifest feature slug.
   * @returns The dispatch after the authorization.
   */
  authorizeHandoffDispatch(feature: string): HandoffDispatchView {
    authorizeDispatch(this.store, feature, { source: 'local', id: OPERATOR })
    this.startWaiting()
    this.advanceDispatches()
    this.passes.request()
    return handoffDispatchViews(this.store, feature)[0]!
  }
  /**
   * Creates a local ticket request from the main Session's conversation, seeding the local Source's Policy part first so an
   * installation that never opened the panel still admits the operator.
   * @returns The request, Thread, Trigger and archive file the local Source recorded.
   * @throws when setup is pending, the local Source is off, or its Policy allows nobody.
   */
  private async localRequest(input: LocalRequest, options: { design?: LocalDesignRequest } = {}): Promise<LocalRequestResult> {
    if (!this.configured()) throw new Error('dsh-superagent is waiting for the setup check')
    if (!this.sources.instance('local')?.enabled) throw new Error('The local Source is off; turn it on in Settings → Sources')
    // The tool is the caller, so its Policy seed must not notify the main Session of its own change.
    await seedPolicy(this, 'tool')
    if (!this.store.settings().policy.sources.local?.allowed.some(entry => entry.id === OPERATOR)) {
      throw new Error('The local Source allows nobody; add the operator under Policy → On each Source')
    }
    return createLocalRequest(this, input, options)
  }
  /** Links the checkouts of Tickets recorded before their sidebar presentation existed. */
  async adoptWorktrees(): Promise<number> {
    return await adoptWorktrees(this.ctx, this.store.tickets.list(), async (ticket) => {
      const directory = ticket.execution?.directory
      if (directory === undefined) return undefined
      const facts = await workspaceFacts(this.ctx.subprocess, directory, this.lifetime).catch(() => undefined)
      return facts?.root
    })
  }
  /**
   * Clears push failures whose merge already reached the upstream, so a merged Ticket does not also read as needing a push.
   * A later merge or a history rewrite can carry the same change to the remote after this Ticket's own push was rejected;
   * the repository's remote-tracking ref is the evidence, and an unanswered git question leaves the record alone.
   * @returns The number of push failures resolved.
   */
  async reconcilePushes(): Promise<number> {
    let resolved = 0
    for (const ticket of this.store.tickets.list()) {
      const merge = ticket.merged
      if (merge?.push?.ok !== false || !merge.head || !merge.target) continue
      const directory = merge.root ?? ticket.execution?.directory
      if (!directory) continue
      try {
        const landed = await pushLanded(this.ctx.subprocess, directory, merge.head, merge.target, merge.at, this.stopped.signal)
        if (!landed) continue
        const at = now()
        this.store.atomic(() => {
          const current = this.store.tickets.get(ticket.id)
          if (current?.merged?.at !== merge.at || current.merged.push?.ok !== false) return
          current.merged.push = { at, ok: true, via: 'auto' }
          this.store.tickets.save(current)
        })
        if (this.store.tickets.get(ticket.id)?.merged?.push?.at !== at) continue
        try { await recordPush(ticket, { at, ok: true, via: 'auto' }) }
        catch (error) { this.ctx.logger.warn('dsh-superagent: recording a reconciled push in the archive failed: %s', String(error)) }
        resolved++
      } catch (error) { this.ctx.logger.warn('dsh-superagent: checking whether a push reached the upstream failed: %s', String(error)) }
    }
    return resolved
  }
  /**
   * Completes archive records a crash may have left half-written: the close section of ended local tickets, and the merge or
   * discard section of tickets that already recorded one. It also finishes a PR body that a ready Report never committed and
   * recaptures the review when that commit moved the branch after a review an interrupted merge or adoption had captured,
   * dropping the approval the earlier head no longer covers. Runs once after startup; each write is idempotent.
   * @returns The number of close sections added.
   */
  async reconcileArchives(): Promise<number> {
    let repaired = 0
    for (const ticket of this.store.tickets.list()) {
      if (!ticketArchive(ticket)) continue
      try {
        if (ticket.approved) await recordApproval(ticket, ticket.approved.at)
        if (ticket.renamed) await recordRename(ticket, ticket.renamed.at, ticket.renamed.title)
        if (ticket.tagged) await recordTags(ticket, ticket.tagged.at, ticket.tags ?? [])
        if (ticket.reviewed) await recordReview(ticket, ticket.reviewed)
        if (ticket.request) await recordRequestEdit(ticket, ticket.request)
        if (!ticket.ended) continue
        // A crash between a ready report and its body commit leaves the body in the report only; finish that step first.
        if (ticket.pr && !ticket.pr.commit && !ticket.pr.error) await this.recordPrBody(ticket, this.ctx)
        // A merge adopt or a changed-branch capture may have reviewed the branch before this repair committed the body.
        // Re-capture that review at the commit the branch now holds, and drop an approval of the earlier head, so the
        // repaired body cannot sit outside the review a merge gate checks.
        const bodyTicket = this.store.tickets.get(ticket.id)
        const bodyHead = bodyTicket?.pr?.commit
        const bodyDirectory = bodyTicket?.execution?.directory
        if (bodyDirectory && bodyTicket?.review?.head && bodyHead && bodyTicket.review.head !== bodyHead) {
          const head = await workspaceHead(this.ctx.subprocess, bodyDirectory, this.stopped.signal)
          // A false answer means the Ticket changed again while the review was captured; its next ending owns the newer
          // review. A real capture or store failure is not concurrent repair state and reaches the caller's log.
          if (head && head !== bodyTicket.review.head) await this.recaptureReview(ticket.id, head)
        }
        if (await archiveNeedsClose(ticket)) {
          // Read the review the repair above may have recaptured, not the snapshot taken before it ran.
          let review = this.store.tickets.get(ticket.id)?.review
          if (!review) {
            review = await captureReview(this.ctx.subprocess, ticket, this.stopped.signal)
            if (review) this.store.atomic(() => {
              const current = this.store.tickets.get(ticket.id)
              if (!current?.ended || current.ended.at !== ticket.ended?.at) return
              current.review = review
              this.store.tickets.save(current)
            })
          }
          // A follow-up may have resumed the ticket while the review was captured.
          const current = this.store.tickets.get(ticket.id)
          if (!current?.ended || current.ended.at !== ticket.ended?.at) continue
          const checks = current.checks && (!current.ended || current.checks.at >= current.ended.at) ? current.checks : undefined
          await closeArchive(current, review, this.store.tickets.number(ticket.id), checks)
          repaired++
        }
        if (ticket.rebased) await recordRebase(ticket, ticket.rebased)
        if (ticket.merged) await recordMerge(ticket, ticket.merged)
        if (ticket.cleaned) await recordCleanup(ticket, ticket.cleaned.at, ticket.cleaned.via)
        if (ticket.discarded) await recordDiscard(ticket, ticket.discarded.at)
      } catch (error) { this.ctx.logger.warn('dsh-superagent: completing the archive of ticket %s failed: %s', ticket.id, String(error)) }
    }
    return repaired
  }
  /**
   * Merges an ended ticket's branch into the repository's checked-out branch, fast-forwarding, squashing, or making a merge
   * commit, then records the merge on the ticket and in its local archive. A branch the repository moved past is rebased
   * first, and a configured check that has not passed since the ending runs again, so a person who asked to merge needs no
   * other step. The merged worktree and its branch are then removed, which leaves the commits on the target branch, so a
   * merged Ticket leaves no checkout behind; `cleanup: false` keeps them, and a workspace whose removal would discard
   * uncommitted work or a checked-out branch is kept and reported instead. With `push`, the merged branch first goes to the
   * upstream its repository names. A branch that gained commits after its review was captured is captured again and its
   * approval cleared, and the merge refuses until a person approves the new changes.
   * @throws when the ticket is unknown or open, has no workspace, was discarded, has no approved review of its ending's
   * changes, an open review note remains, the configured check fails, a rebase conflicts and the worker cannot take it, or
   * git cannot fast-forward. `origin` is the interface that asked, recorded on the merge.
   */
  async mergeTicket(id: string, strategy: MergeStrategy = 'ff', options: { cleanup?: boolean; push?: boolean } = {},
    origin: ActionOrigin = 'panel'):
    Promise<{ branch: string; target: string; head?: string; rebased?: true; cleaned?: true; kept?: string; pushed?: true;
      pushError?: string; targetCheck?: TicketCheck }> {
    // The person and the main Session may name a ticket by its display number, such as T-0001.
    const ticketId = this.ticketReference(id) ?? id
    // One merge at a time for a ticket, so a person's request and a standing one cannot run git on its worktree at once.
    // A design merge of the same reply may hold the guard; wait for it, then the design guard below refuses this path.
    for (let attempts = 0; this.merging.has(ticketId); attempts += 1) {
      if (attempts >= 150) throw new Error('A merge of this ticket is already running')
      await new Promise(resolve => setTimeout(resolve, 200))
    }
    this.merging.add(ticketId)
    try { return await this.serialized(() => this.mergeOnce(ticketId, strategy, options, origin)) }
    catch (error) {
      // The report reaches whoever asked. A design Ticket keeps its design-artifact merge record instead: this path
      // refuses it, and that refusal must not read as the design handoff's own failure.
      if (!this.store.tickets.get(ticketId)?.design) {
        this.recordMergeError(ticketId, error instanceof Error ? error.message : String(error), origin)
      }
      throw error
    } finally { this.merging.delete(ticketId) }
  }
  /** Records why the latest merge attempt did not land, which the ticket page shows until a merge succeeds. */
  private recordMergeError(ticketId: string, error: string, origin: ActionOrigin): void {
    this.store.atomic(() => {
      const current = this.store.tickets.get(ticketId)
      if (!current) return
      current.mergeError = { at: now(), error: error.slice(0, 2000), via: origin }
      this.store.tickets.save(current)
    })
  }
  /**
   * Records the workspace facts and review of an ended Ticket that has none, such as one whose directory was empty when it
   * ran. A workspace that is not a linked worktree on a branch is left for the merge gates to describe.
   */
  private async adoptWorkspace(id: string): Promise<void> {
    const ticket = this.store.tickets.get(id)
    const directory = ticket?.execution?.directory
    if (!ticket?.execution || !directory || !ticket.ended) return
    const facts = await workspaceFacts(this.ctx.subprocess, directory, this.stopped.signal).catch(() => undefined)
    if (!facts) return
    this.store.atomic(() => {
      const current = this.store.tickets.get(id)
      if (!current?.execution) return
      current.execution.base ??= facts.base ?? facts.head
      current.execution.target ??= facts.target
      this.store.tickets.save(current)
    })
    if (ticket.review?.head) return
    const review = await captureReview(this.ctx.subprocess, this.store.tickets.get(id) ?? ticket, this.stopped.signal)
    if (!review) return
    this.store.atomic(() => {
      const current = this.store.tickets.get(id)
      // A Ticket that ended again meanwhile owns a newer review, which this capture must not overwrite.
      if (!current || current.merged || current.ended?.at !== ticket.ended?.at) return
      current.review = review
      this.store.tickets.save(current)
    })
  }
  /** Runs one repository operation after the others, so two merges or reverts never move one checkout together. */
  private serialized<T>(run: () => Promise<T>): Promise<T> {
    const task = this.repoLock.then(run, run)
    this.repoLock = task.then(() => undefined, () => undefined)
    return task
  }
  /** Merges with the per-ticket guard already held; `mergeTicket` is the public entry point. */
  private async mergeOnce(id: string, strategy: MergeStrategy, options: { cleanup?: boolean; push?: boolean }, origin: ActionOrigin):
    Promise<{ branch: string; target: string; head?: string; rebased?: true; cleaned?: true; kept?: string; pushed?: true;
      pushError?: string; targetCheck?: TicketCheck }> {
    const ticket = this.store.tickets.get(id)
    if (!ticket) throw new Error('Unknown ticket')
    // A design Ticket lands only on the requester's exact `合并`, through the host's design-artifact merge; the ordinary
    // path would consult an implementation review that design work does not have.
    if (ticket.design) throw new Error('A design Ticket merges only on the requester\'s exact 合并 reply')
    this.mergeEnding(ticket)
    if (ticket.discarded) throw new Error('The ticket worktree was discarded')
    if (ticket.merged) throw new Error('The ticket branch was already merged')
    // A person's stop withdraws standing and queued merges; only an explicit request merges the work afterwards.
    if (origin === 'auto' && ticket.ended?.by === 'human') {
      throw new Error('A person stopped this ticket; merge it explicitly if you still want its work')
    }
    // A ticket that waits on another branch merges only once that branch has landed, so order is a recorded fact rather
    // than something the person has to remember.
    const waiting = (ticket.blockedBy ?? []).filter(value => !this.store.tickets.get(value)?.merged)
    if (waiting.length) {
      const names = waiting.map(value => {
        const other = this.store.tickets.get(value)
        return other ? `${value} (${other.title}${other.discarded ? ', discarded' : ''})` : value
      })
      // A discarded blocker never merges, so naming it as a step to take would send the person in a circle.
      const discarded = waiting.some(value => this.store.tickets.get(value)?.discarded)
      throw new Error(discarded
        ? `Blocked by ${names.join(', ')}; a discarded Ticket never merges, so remove that dependency first`
        : `Blocked by ${names.join(', ')}; merge ${waiting.length === 1 ? 'it' : 'them'} first`)
    }
    const directory = ticket.execution?.directory
    if (!directory) throw new Error('This ticket has no workspace')
    // A Ticket that ended before its workspace held a checkout records neither a base, a target, nor a review. A worktree
    // restored for it, such as the branch of a commit made outside one, gets those facts now so it can still be reviewed
    // and merged; an unprepared workspace is left for the merge gates to explain.
    if (!ticket.execution?.base || !ticket.execution?.target || !ticket.review?.head) await this.adoptWorkspace(id)
    // A commit made after the ending leaves the review and check describing an older tree. Capture the review again and
    // clear the approval it no longer covers, so unreviewed commits cannot ride in on an approval of earlier ones.
    let current = this.store.tickets.get(id) ?? ticket
    const head = await workspaceHead(this.ctx.subprocess, directory, this.stopped.signal)
    if (head && current.review?.head && current.review.head !== head) throw await this.refuseChangedBranch(id, head)
    const reviewProblem = this.reviewGate(current)
    if (reviewProblem) throw new Error(reviewProblem)
    const noteProblem = this.openNoteProblem(current)
    if (noteProblem) throw new Error(noteProblem)
    // The repository may have moved on since the ticket ended; rebasing here keeps a person's "merge it" from needing a
    // second instruction. An approval survives when the rebase moves the approved patch unchanged; when it changes, the
    // approval no longer covers the merged work, so this refuses and asks for a fresh review.
    let rebased: true | undefined
    if (await targetContained(this.ctx.subprocess, directory, this.stopped.signal) === false) {
      const before = this.store.tickets.get(id)
      const rebase = await this.rebaseTicket(id, origin)
      rebased = true
      const after = this.store.tickets.get(id)
      if (after) {
        const afterProblem = this.reviewGate(after)
        if (afterProblem) {
          throw new Error(before?.reviewed && !after.reviewed
            ? `Rebasing the Ticket branch onto ${rebase.target} changed the approved changes; `
              + 'review them and approve again before merging'
            : afterProblem)
        }
        current = after
      }
    }
    const endedAt = this.mergeEnding(current)
    const checkSetting = this.store.settings().executor.check
    const checkCommands = parseChecks(checkSetting).map(check => check.command)
    const checkTicket = this.store.tickets.get(id)
    const previousRuns = checkTicket?.checkRuns?.map(run => run.command) ?? [checkTicket?.checks?.command ?? '']
    const sameChecks = checkCommands.length === previousRuns.length
      && checkCommands.every((command, index) => command === previousRuns[index])
    const blocked = mergeBlockedByCheck(checkCommands.join(' && '), sameChecks ? checkTicket?.checks : undefined, endedAt)
    if (blocked) {
      // An automatic attempt that already saw this ending's check fail waits for the code to change instead of running the
      // same minutes again on every retry; a person asking themselves gets a fresh run.
      const recorded = this.store.tickets.get(id)?.checks
      const recent = origin === 'auto' && sameChecks && recorded && !recorded.ok && recorded.at >= endedAt
        && Date.parse(recorded.at) > Date.now() - CHECK_REUSE_MS
      if (recent) {
        throw new Error(`The configured workspace check failed (exit ${recorded.exitCode ?? 'unknown'}) at ${recorded.at}; `
          + 'it is not run again until the Ticket changes')
      }
      // A rebase clears the check, and a ticket may have ended before the command was configured; run it here rather than
      // sending the person to the ticket page for another step.
      const check = await this.checkTicket(id)
      if (!check.ok) {
        const output = check.output.length > 800 ? `…${check.output.slice(-800)}` : check.output
        throw new Error(`The configured workspace check failed (exit ${check.exitCode ?? 'unknown'}); fix it before merging.${output ? `\n${output}` : ''}`)
      }
    }
    // The configured check can run for minutes, and a person or the worker Session may change the branch meanwhile. Re-read
    // the ending, the branch head and every gate immediately before merging, so a commit that landed during the check
    // cannot ride on the approval of the earlier head.
    const latest = this.store.tickets.get(id)
    if (!latest) throw new Error('Unknown ticket')
    if (this.mergeEnding(latest) !== endedAt) throw new Error('The Ticket ended again while the merge gates ran; merge it again')
    const lateHead = await workspaceHead(this.ctx.subprocess, directory, this.stopped.signal)
    if (this.store.settings().executor.check !== checkSetting) throw new Error('The configured checks changed during merge; merge again')
    // The commit gate checked and the merge lands must be the same one: a ref that moves again cannot be followed, and an
    // unreadable head cannot prove which commit was reviewed.
    if (!lateHead) throw new Error('The Ticket branch head cannot be read, so the merge cannot verify the reviewed commit; '
      + 'review the ticket branch and merge again')
    if (latest.review?.head && lateHead !== latest.review.head) throw await this.refuseChangedBranch(id, lateHead)
    const lateGate = this.mergeGate(latest)
    if (lateGate.code !== 'merge') throw new Error(lateGate.message)
    current = latest
    // A squash or merge commit carries what the Ticket says it did, as a commit message would.
    const number = this.store.tickets.number(current.id)
    const message = [current.title, latestReport(current)?.summary.trim(),
      `${number ? `Ticket ${number}` : `Ticket ${current.id}`}`].filter(Boolean).join('\n\n').slice(0, 4_000)
    const result = await mergeWorkspace(this.ctx.subprocess, directory, this.stopped.signal, strategy, current.execution?.target, message, lateHead)
    const at = now()
    this.store.atomic(() => {
      const latest = this.store.tickets.get(id)
      if (!latest) return
      latest.merged = { at, ...result, via: origin, ...strategy === 'ff' ? {} : { strategy } }
      delete latest.mergeError
      this.store.tickets.save(latest)
    })
    try { await recordMerge(current, { at, ...result, via: origin, ...strategy === 'ff' ? {} : { strategy } }) }
    catch (error) { this.ctx.logger.warn('dsh-superagent: recording a merge in the archive failed: %s', String(error)) }
    // The push is the person's request too, but the remote's answer is not this runtime's: a rejected or missing upstream
    // leaves the merge recorded and says why, so one report carries both facts.
    let pushed: true | undefined
    let pushError: string | undefined
    if (options.push) {
      const pushedAt = now()
      let outcome: { at: string; ok: boolean; error?: string; via: ActionOrigin }
      try {
        await pushWorkspace(this.ctx.subprocess, directory, this.stopped.signal, result.target)
        pushed = true
        outcome = { at: pushedAt, ok: true, via: origin }
      } catch (error) {
        pushError = error instanceof Error ? error.message : String(error)
        outcome = { at: pushedAt, ok: false, error: pushError, via: origin }
      }
      // The merge stands either way, so the remote's answer is recorded where the panel and the archive both keep it.
      this.savePush(id, outcome, { merge: at })
      try { await recordPush(this.store.tickets.get(id) ?? current, outcome) }
      catch (error) { this.ctx.logger.warn('dsh-superagent: recording a push in the archive failed: %s', String(error)) }
    }
    // A person may be away from the chat that asked; the panel and a local Source's webhook keep the outcome too.
    const decided = this.store.tickets.get(id) ?? current
    // A merged Ticket's Session keeps its repository group and now reads as merged.
    this.queueTicketSession(decided)
    this.ticketNotice(decided, 'merged', `Merged ${this.ticketLabel(decided)} into ${result.target}`
      + `${result.head ? ` at ${result.head}` : ''}${pushError ? `; the push failed: ${pushError}` : pushed ? ', pushed to the upstream' : ''}`,
      { merge: { target: result.target, ...result.head ? { head: result.head } : {} } })
    // A push of this merge carried earlier merges on the same branch with it, which may clear their failed pushes.
    if (pushed) void this.reconcilePushes().catch((error: unknown) => {
      this.ctx.logger.warn('dsh-superagent: reconciling recorded pushes failed: %s', String(error))
    })
    // The merge moved the target branch, so the configured check now says whether the merged tree passes; a failure is the
    // person's to see, and the merge can be undone.
    let targetCheck: TicketCheck | undefined
    const configured = parseChecks(this.store.settings().executor.check)
    // A fast-forward merge leaves the target with exactly the tree the Ticket branch was checked on, so the gate's check
    // already answered for it; running the same command again would only cost the same minutes twice.
    const sameTree = strategy === 'ff' && !!result.head && result.head === this.store.tickets.get(id)?.review?.head
    if (configured.length && result.root && !sameTree) {
      let targetRuns: TicketCheckRun[] | undefined
      try {
        const runs = await workspaceChecks(this.ctx.subprocess, result.root, configured, this.stopped.signal,
          this.workspaceCheckEnvironment(decided, result.base, result.head))
        targetCheck = runs.aggregate
        targetRuns = runs.runs
      } catch (error) { this.ctx.logger.warn('dsh-superagent: checking the merged target failed: %s', String(error)) }
      if (targetCheck) {
        const run = targetCheck
        this.store.atomic(() => {
          const latest = this.store.tickets.get(id)
          if (!latest?.merged) return
          latest.targetCheck = run
          this.store.tickets.save(latest)
        })
        // A check command that writes into the checkout it runs in leaves the next merge a dirty repository.
        const dirty = await workspaceRepo(this.ctx.subprocess, result.root, this.stopped.signal)
          .then(repo => repo?.dirty === true).catch(() => false)
        if (dirty) {
          this.ticketNotice(decided, 'check', `The configured check left tracked changes in ${result.root}; `
            + 'commit or discard them before the next merge')
        }
        if (!targetCheck.ok) {
          // A red target branch is no place to merge the next Ticket from a queue.
          const queued = queuedMerges(this.store).length > 0
          if (queued) setMergeQueuePaused(this.store, true)
          const failing = targetRuns?.filter(run => !run.ok).map(run => run.name).join(', ')
          this.ticketNotice(decided, 'check', `The configured check${failing ? ` ${failing}` : ''} failed on `
            + `${result.target} after merging ${this.ticketLabel(decided)} (exit ${targetCheck.exitCode ?? 'unknown'}); `
            + 'the merge can be undone' + (queued ? ', and the merge queue is paused' : ''))
        }
      }
    }
    // The merge that lands the last blocker starts the Tickets that were waiting to begin on it, and a handoff
    // dispatch starts the next entry whose dependencies have now all landed.
    this.startWaiting()
    this.advanceDispatches()
    // The worktree's commits are on the target branch now, so the checkout and its branch go with the merge; a checkout that
    // still holds work the merge did not cover keeps its files instead, and says so.
    const removal = options.cleanup === false ? {} : await this.cleanupAfterMerge(id, origin)
    if (removal.kept) {
      // The record says why the checkout stayed, so the page and the conversation keep saying it after the merge report.
      this.store.atomic(() => {
        const latest = this.store.tickets.get(id)
        if (!latest?.merged) return
        latest.merged = { ...latest.merged, kept: removal.kept }
        this.store.tickets.save(latest)
      })
      this.ticketNotice(decided, 'merged', `Kept the worktree of ${this.ticketLabel(decided)}, which was merged into `
        + `${result.target}: ${removal.kept}`, { merge: { target: result.target, ...result.head ? { head: result.head } : {} } })
    }
    return { branch: result.branch, target: result.target, ...result.head ? { head: result.head } : {},
      ...rebased ? { rebased } : {}, ...removal,
      ...pushed ? { pushed } : {}, ...pushError ? { pushError } : {}, ...targetCheck ? { targetCheck } : {} }
  }
  /**
   * Undoes a merged ticket's merge with a reverting commit on the branch it landed, recorded on the ticket and in its archive.
   * The revert runs where the merge did, so it works after the worktree was cleaned up. With `push`, the reverting commit goes
   * to the upstream its repository names, and a failed push leaves the revert in place with its reason recorded.
   * @returns The branch reverted, its commit after the revert, that commit, and the push outcome when one was asked for.
   * @throws when the ticket was not merged or was already reverted, the merge recorded no commit or repository, the
   * repository is on another branch or has tracked changes, the merge commit is gone, or the revert conflicts.
   */
  async revertTicket(id: string, origin: ActionOrigin = 'panel', options: { push?: boolean } = {}):
    Promise<{ ticket_id: string; branch: string; target: string; commit: string; pushed?: true; pushError?: string }> {
    const ticketId = this.ticketReference(id) ?? id
    const ticket = this.store.tickets.get(ticketId)
    if (!ticket) throw new Error('Unknown ticket')
    const merged = ticket.merged
    if (!merged) throw new Error('Only a merged ticket can be reverted')
    // A record from before a revert cleared `merged` still holds both; its merge is already undone.
    if (ticket.reverted && ticket.reverted.at > merged.at) throw new Error('The merge of this ticket was already reverted')
    const commit = merged.head
    if (!commit) throw new Error('The merge recorded no commit to revert; undo it with git in the repository')
    const directory = merged.root ?? ticket.execution?.directory
    if (!directory) throw new Error('The merged repository is unknown; undo the merge with git in the repository')
    if (this.reverting.has(ticketId)) throw new Error('A revert of this ticket is already running')
    this.reverting.add(ticketId)
    try {
      // A fast-forward merge moved the target through the Ticket's commits, so undoing it undoes each of them.
      const from = merged.strategy === undefined ? merged.base : undefined
      const result = await this.serialized(() => revertWorkspace(this.ctx.subprocess, directory, this.stopped.signal, commit,
        merged.target, from))
        .catch((error: unknown) => {
          if (!(error instanceof RevertConflictError)) throw error
          throw new Error(`Reverting the merge of ${merged.branch} into ${merged.target} conflicts in ${error.files.join(', ')}; `
            + 'resolve it with git in the repository, which keeps its commits')
        })
      const at = now()
      this.store.atomic(() => {
        const current = this.store.tickets.get(ticketId)
        if (!current?.merged) return
        // The merge is undone, so the Ticket may merge again; the revert keeps which commit it undid and where, so the
        // reverting commit can still be pushed after the worktree is gone.
        current.reverted = { at, commit: result.head, target: result.target, merge: commit, root: directory, via: origin }
        delete current.merged
        this.store.tickets.save(current)
      })
      try { await recordRevert(ticket, { at, target: result.target, commit: result.head, merge: commit, via: origin }) }
      catch (error) { this.ctx.logger.warn('dsh-superagent: recording a revert in the archive failed: %s', String(error)) }
      const current = this.store.tickets.get(ticketId) ?? ticket
      // The Ticket is mergeable again, so its Session stops reading as merged.
      this.queueTicketSession(current)
      this.ticketNotice(current, 'reverted', `Reverted the merge of ${merged.branch} into ${merged.target} with ${result.head}`)
      const pushed = options.push ? await this.pushAfterRevert(current, directory, result.target, result.head, origin) : undefined
      return { ticket_id: ticketId, branch: merged.branch, target: result.target, commit: result.head,
        ...pushed?.pushed ? { pushed: true as const } : {}, ...pushed?.pushError ? { pushError: pushed.pushError } : {} }
    } finally { this.reverting.delete(ticketId) }
  }
  /**
   * Pushes the branch a revert moved, recording the remote's answer on the revert; a failure leaves the revert in place and
   * tells the person, since undoing the revert would need the merge again.
   */
  private async pushAfterRevert(ticket: Ticket, directory: string, target: string, commit: string, origin: ActionOrigin):
    Promise<{ pushed?: true; pushError?: string }> {
    const at = now()
    const label = this.ticketLabel(ticket)
    try {
      await this.serialized(() => pushWorkspace(this.ctx.subprocess, directory, this.stopped.signal, target))
      this.savePush(ticket.id, { at, ok: true, via: origin }, { revert: commit })
      try { await recordPush(ticket, { at, ok: true, via: origin }) }
      catch (error) { this.ctx.logger.warn('dsh-superagent: recording a push in the archive failed: %s', String(error)) }
      this.ticketNotice(ticket, 'push', `Pushed the revert of ${label} to the upstream its repository names`)
      return { pushed: true }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.savePush(ticket.id, { at, ok: false, error: message, via: origin }, { revert: commit })
      try { await recordPush(ticket, { at, ok: false, error: message, via: origin }) }
      catch (failure) { this.ctx.logger.warn('dsh-superagent: recording a push in the archive failed: %s', String(failure)) }
      this.ticketNotice(ticket, 'push', `Pushing the revert of ${label} failed: ${message}`)
      return { pushError: message }
    }
  }
  /**
   * Records a person's request to merge a ticket as soon as its gates pass, which the passes carry out when it is due.
   * @returns The ticket with the recorded request.
   * @throws when the ticket is unknown, still open, or already merged, discarded, or cleaned.
   */
  autoMergeTicket(id: string, options: { strategy?: MergeStrategy; cleanup?: boolean; push?: boolean }): Ticket {
    const ticketId = this.ticketReference(id) ?? id
    if (this.store.tickets.get(ticketId)?.ended?.by === 'human') {
      throw new Error('A person stopped this ticket; merge it explicitly')
    }
    const ticket = this.engine.autoMerge(ticketId, options)
    this.passes.request()
    return ticket
  }
  /**
   * Clears a person's standing merge request.
   * @returns The ticket without the request.
   */
  cancelAutoMerge(id: string): Ticket { return this.engine.cancelAutoMerge(id) }
  /**
   * Queues Tickets to merge one after another, which a pass drains, so a batch the person asked for survives a restart and
   * reports each Ticket on its own.
   * @returns The Tickets queued with their places, and the queue afterwards.
   * @throws when a Ticket is unknown, or not an ended one that was neither merged, discarded, nor cleaned.
   */
  queueMerges(ids: readonly string[], options: { strategy?: MergeStrategy; cleanup?: boolean; push?: boolean }):
    { queued: { ticket_id: string; position: number }[]; queue: { ticket_id: string; position: number }[] } {
    const entries: QueuedMerge[] = []
    const at = now()
    for (const id of ids) {
      const ticketId = this.ticketReference(id) ?? id
      const ticket = this.store.tickets.get(ticketId)
      if (!ticket) throw new Error(`Unknown ticket: ${id}`)
      if (!ticket.ended || ticket.merged || ticket.discarded || ticket.cleaned) {
        throw new Error(`${id} cannot be queued: only an ended Ticket that is not merged, discarded or cleaned merges`)
      }
      if (ticket.ended.by === 'human') throw new Error(`${id} cannot be queued: a person stopped it; merge it explicitly`)
      entries.push({ ticketId, at, ...options })
    }
    const queue = enqueueMerges(this.store, entries)
    const line = (ticketId: string): { ticket_id: string; position: number } => ({
      ticket_id: this.ticketLabel({ id: ticketId }), position: queue.findIndex(item => item.ticketId === ticketId) + 1 })
    return { queued: entries.map(entry => line(entry.ticketId)), queue: queue.map(item => line(item.ticketId)) }
  }
  /**
   * Clears the recorded failure of queued Tickets, so the next pass tries them again.
   * @returns How many entries were waiting on a retry, and the queue afterwards.
   */
  retryMerges(ids: readonly string[]): { retried: number; queue: { ticket_id: string; position: number }[] } {
    const ticketIds = ids.map(id => this.ticketReference(id) ?? id)
    const retried = retryMerges(this.store, ticketIds)
    return { retried, queue: queuedMerges(this.store).map((item, index) => ({ ticket_id: this.ticketLabel({ id: item.ticketId }),
      position: index + 1 })) }
  }
  /**
   * Takes Tickets out of the merge queue, which a pass drains; one already merging finishes.
   * @returns How many entries were removed, and the queue afterwards.
   */
  dequeueMerges(ids: readonly string[]): { removed: number; queue: { ticket_id: string; position: number }[] } {
    const ticketIds = ids.map(id => this.ticketReference(id) ?? id)
    const { removed, queue } = dequeueMerges(this.store, ticketIds)
    return { removed, queue: queue.map((item, index) => ({ ticket_id: this.ticketLabel({ id: item.ticketId }), position: index + 1 })) }
  }
  /**
   * Merges the next queued Ticket and reports how it went to the main Session. A pass calls this without waiting, so a slow
   * check or merge cannot hold up the pass.
   */
  async runMergeQueue(): Promise<void> {
    if (this.queueMerging) return this.queueMerging
    if (this.paused() || this.closing() || !this.setup.configured() || mergeQueuePaused(this.store)) return
    this.pruneMergeQueue()
    this.recoverMergeQueue()
    if (!nextQueuedMerge(this.store)) return
    const task = this.drainMergeQueue()
      .catch((error: unknown) => { this.ctx.logger.warn('dsh-superagent: a queued merge failed: %s', String(error)) })
      .finally(() => { this.queueMerging = undefined; this.passes.request() })
    this.queueMerging = task
    return task
  }
  /**
   * Retries failed entries whose gate opened since, such as a dependency that merged or a review that was approved, so a
   * person does not have to ask again. A failure that needs new work keeps waiting for `retryMerges`.
   */
  private recoverMergeQueue(): void {
    const retried = recoverableMerges(this.store)
    if (retried.length) retryMerges(this.store, retried)
  }
  /**
   * Drops failed entries whose Ticket moved on, such as one a person merged from the chat while it waited: a retry could
   * never merge it, and the entry would otherwise keep its stale reason forever.
   */
  private pruneMergeQueue(): void {
    const stale = queuedMerges(this.store).filter(item => {
      if (!item.error) return false
      const ticket = this.store.tickets.get(item.ticketId)
      // An open Ticket may end again, such as one resumed to resolve a conflict, so its entry keeps waiting.
      return !ticket || !!ticket.merged || !!ticket.discarded || !!ticket.cleaned
    })
    if (stale.length) dequeueMerges(this.store, stale.map(item => item.ticketId))
  }
  /** Merges the whole queue in order, one Ticket at a time, until it is empty or the deployment stops taking work. */
  private async drainMergeQueue(): Promise<void> {
    let previous: string | undefined
    for (;;) {
      if (this.paused() || this.closing() || mergeQueuePaused(this.store)) return
      // An entry whose last attempt failed waits for a retry rather than running again on its own.
      const entry = nextQueuedMerge(this.store)
      if (!entry) return
      // A drain that cannot make progress on the same entry stops instead of spinning on it.
      if (entry.ticketId === previous) return
      previous = entry.ticketId
      await this.drainQueuedMerge(entry)
    }
  }
  /** Merges one queued Ticket, reports that one result, and takes it off the queue either way. */
  private async drainQueuedMerge(entry: QueuedMerge): Promise<void> {
    const ticket = this.store.tickets.get(entry.ticketId)
    const label = ticket ? this.ticketLabel(ticket) : entry.ticketId
    // How many wait after this one, counted once it left the queue.
    const rest = (): number => queuedMerges(this.store).length
    // A person may have taken it out, or the Ticket may have moved on, since the pass read the queue.
    if (!queuedMerges(this.store).some(item => item.ticketId === entry.ticketId)) return
    if (!ticket?.ended || ticket.merged || ticket.discarded || ticket.cleaned) {
      dequeueMerges(this.store, [entry.ticketId])
      this.sessions.notify(...receiptNotice({ merge_queue: { ticket_id: entry.ticketId, skipped: 'not an ended Ticket that can merge' } },
        `Skipped ${label} in the merge queue: it is no longer an ended Ticket that can merge`))
      return
    }
    try {
      // A queued entry keeps the worktree only when the person asked for that entry, so the merge cleans up by default.
      const result = await this.mergeTicket(entry.ticketId, entry.strategy ?? 'ff',
        { ...entry.cleanup === false ? { cleanup: false } : {}, ...entry.push === undefined ? {} : { push: entry.push } }, 'auto')
      dequeueMerges(this.store, [entry.ticketId])
      const left = rest()
      this.sessions.notify(...receiptNotice({ merge_queue: { ticket_id: entry.ticketId, ...result, remaining: left } },
        `Merged ${label} from the merge queue${left ? `; ${left} left` : ''}`))
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      // The entry stays at its place with the reason, so a person can retry it or take it out; the gate it names lets a
      // later pass retry it on its own once that gate opens.
      const after = this.store.tickets.get(entry.ticketId)
      markMergeFailed(this.store, entry.ticketId, message, after ? this.mergeFailureCode(after) : 'other')
      const left = rest()
      this.sessions.notify(...receiptNotice({ merge_queue: { ticket_id: entry.ticketId, error: message, remaining: left,
        retryable: true } },
        `Did not merge ${label} from the merge queue: ${message}${left ? `; ${left} left` : ''}. Retry it with orchestrator_merge_queue.`))
    }
  }
  /** The merge queue as the panel shows it. */
  mergeQueue(): MergeQueueView { return mergeQueueView(this.store) }
  /**
   * The queue and the ended Tickets that are not queued but still wait for a merge or a person's decision, so the main
   * Session can answer what is left instead of the person opening the panel.
   * @returns The queue in order and up to twenty waiting Tickets, newest first, each with its ending outcome and the gate it waits on.
   */
  pendingMerges(): { queue: MergeQueueView; waiting: { ticket_id: string; title: string; outcome: string; needs: string; reason?: string;
    blocked_by?: string[] }[] } {
    const queued = new Set(queuedMerges(this.store).map(entry => entry.ticketId))
    const waiting = this.store.tickets.list()
      // A design Ticket expects no merge: it ends as design work, and its documents land only on an explicit request.
      .filter(ticket => ticket.ended && !ticket.design && !ticket.merged && !ticket.discarded && !ticket.cleaned && !queued.has(ticket.id))
      .sort(newestFirst)
      .slice(0, 20)
      .map(ticket => {
        const gate = this.mergeGate(ticket)
        return { ticket_id: this.ticketLabel(ticket), title: ticket.title, outcome: ticket.ended!.outcome, needs: gate.code,
          ...gate.code === 'merge' ? {} : { reason: gate.message },
          ...ticket.blockedBy?.length ? { blocked_by: ticket.blockedBy.map(id => this.ticketLabel({ id })) } : {} }
      })
    return { queue: this.mergeQueue(), waiting }
  }
  /**
   * Holds or releases the merge queue, which keeps its order while paused.
   * @returns The state afterwards.
   */
  pauseMergeQueue(paused: boolean): boolean { return setMergeQueuePaused(this.store, paused) }
  /**
   * Pushes the branch a merge or a revert moved to its upstream again, for one whose push failed or that was never pushed.
   * @returns The Ticket pushed.
   * @throws when the Ticket was neither merged nor reverted, the repository is unknown, or git cannot push; the failure is
   * recorded on the merge or the revert.
   */
  async pushTicket(id: string, origin: ActionOrigin = 'panel'): Promise<{ ticket_id: string; pushed: true }> {
    const ticketId = this.ticketReference(id) ?? id
    const ticket = this.store.tickets.get(ticketId)
    // A revert removes `merged`, so the reverting commit keeps its own target and repository for this push; a record that
    // still holds both, written before that change, pushes the revert that is its current state.
    const reverted = ticket?.reverted && (!ticket.merged || ticket.reverted.at > ticket.merged.at) ? ticket.reverted : undefined
    const merged = reverted ? undefined : ticket?.merged
    const target = merged?.target ?? reverted?.target
    const record: PushTarget | undefined = merged ? { merge: merged.at } : reverted ? { revert: reverted.commit } : undefined
    const directory = merged?.root ?? reverted?.root ?? ticket?.execution?.directory
    if (!ticket || !target || !record) throw new Error('Only a merged or reverted ticket can be pushed')
    // A merged ticket normally records the repository its merge moved; an old record without one needs git by hand.
    if (!directory) throw new Error('The repository the merge or revert moved is unknown; push it with git in the repository')
    const at = now()
    const label = this.ticketLabel(ticket)
    try {
      await this.serialized(() => pushWorkspace(this.ctx.subprocess, directory, this.stopped.signal, target))
      this.savePush(ticketId, { at, ok: true, via: origin }, record)
      try { await recordPush(ticket, { at, ok: true, via: origin }) }
      catch (error) { this.ctx.logger.warn('dsh-superagent: recording a push in the archive failed: %s', String(error)) }
      this.ticketNotice(ticket, 'push', `Pushed ${label} to the upstream its repository names`)
      void this.reconcilePushes().catch((error: unknown) => {
        this.ctx.logger.warn('dsh-superagent: reconciling recorded pushes failed: %s', String(error))
      })
      return { ticket_id: ticketId, pushed: true }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.savePush(ticketId, { at, ok: false, error: message, via: origin }, record)
      try { await recordPush(ticket, { at, ok: false, error: message, via: origin }) }
      catch (failure) { this.ctx.logger.warn('dsh-superagent: recording a push in the archive failed: %s', String(failure)) }
      this.ticketNotice(ticket, 'push', `Pushing ${label} failed again: ${message}`)
      throw error
    }
  }
  /** Records the remote's answer on the merge or revert the push acted on, which a later retry replaces. */
  private savePush(ticketId: string, outcome: { at: string; ok: boolean; error?: string; via?: ActionOrigin },
    target: PushTarget): void {
    this.store.atomic(() => {
      const current = this.store.tickets.get(ticketId)
      if (!current) return
      if ('merge' in target) {
        if (current.merged?.at !== target.merge) return
        current.merged.push = outcome
      } else {
        if (current.reverted?.commit !== target.revert) return
        current.reverted.push = outcome
      }
      this.store.tickets.save(current)
    })
  }
  /**
   * What keeps an ended Ticket from merging, for a standing request that must not use up its attempts on a gate the person
   * or another Ticket opens, and for the status the main Session reports.
   */
  /** The ending a merge acts on, refusing a Ticket that ended and was resumed before the merge reached it. */
  private mergeEnding(ticket: Ticket): string {
    if (!ticket.ended) throw new Error('Only an ended ticket can be merged')
    return ticket.ended.at
  }
  private mergeGate(ticket: Ticket): MergeGate {
    const waiting = (ticket.blockedBy ?? []).filter(value => !this.store.tickets.get(value)?.merged)
    if (waiting.length) {
      const names = waiting.map(value => {
        const other = this.store.tickets.get(value)
        return other ? `${this.ticketLabel(other)} (${other.title}${other.discarded ? ', discarded' : ''})` : value
      })
      const discarded = waiting.some(value => this.store.tickets.get(value)?.discarded)
      return { code: 'dependency', counts: discarded, message: discarded
        ? `Blocked by ${names.join(', ')}; a discarded Ticket never merges, so remove that dependency first`
        : `Blocked by ${names.join(', ')}; merge ${waiting.length === 1 ? 'it' : 'them'} first` }
    }
    const reviewProblem = this.reviewGate(ticket)
    if (reviewProblem) return { code: 'review', counts: false, message: reviewProblem }
    const noteProblem = this.openNoteProblem(ticket)
    if (noteProblem) return { code: 'notes', counts: false, message: noteProblem }
    return { code: 'merge' }
  }
  /**
   * Captures the review at a branch head that changed after the reviewed one and clears the approval that no longer covers
   * it, so the merge refuses with the reason a person can act on. The returned error is the refusal to throw.
   * @param id - The Ticket whose branch moved.
   * @param head - The branch head the review must now cover.
   * @returns The error naming the new head and, when one stands, the changes request a person must still address.
   */
  private async refuseChangedBranch(id: string, head: string): Promise<Error> {
    const current = this.store.tickets.get(id)
    if (!current) throw new Error('Unknown ticket')
    const pending = current.reviewed?.decision === 'changes-requested' ? this.reviewGate(current) : undefined
    if (!await this.recaptureReview(id, head)) {
      throw new Error('The ticket changed while its review was captured; merge it again')
    }
    return new Error(`The Ticket branch changed after its review (now ${head.slice(0, 8)}). `
      + (pending ?? 'Review the new changes and approve them before merging'))
  }
  /**
   * Captures the review at `head` and clears the approval and check that no longer cover it, unless the Ticket ended again
   * or merged meanwhile and therefore owns a newer state.
   * @param id - The Ticket whose branch moved.
   * @param head - The branch head the review must now cover.
   * @returns Whether this capture was saved; `false` is the expected concurrent-change outcome, while a capture or store
   *   failure throws.
   */
  private async recaptureReview(id: string, head: string): Promise<boolean> {
    const current = this.store.tickets.get(id)
    if (!current) throw new Error('Unknown ticket')
    const endedAt = this.mergeEnding(current)
    const review = await captureReview(this.ctx.subprocess, current, this.stopped.signal)
    const anchors = await this.noteFreshness(current, review)
    return this.store.atomic(() => {
      const latest = this.store.tickets.get(id)
      // A Ticket that ended again meanwhile owns a newer review, which this capture must not overwrite.
      if (!latest?.ended || latest.merged || latest.ended.at !== endedAt) return false
      if (review) {
        latest.review = review
        this.applyNoteFreshness(latest, review, anchors)
      }
      // An approval of the old head is gone with it; a request for changes stays the decision a person must address.
      if (latest.reviewed?.decision === 'approved') delete latest.reviewed
      // The check ran on the same old tree, so it waits for a fresh run.
      delete latest.checks
      this.store.tickets.save(latest)
      return true
    })
  }
  /**
   * Why an ended Ticket's review keeps it from merging, in the words a person reads on the page and in the chat; undefined
   * only when an approval covers the captured review head. An absent review or approval is never treated as a pass, and a
   * changes-requested review names the reviewer and what they asked for.
   */
  private reviewGate(ticket: Ticket): string | undefined {
    // One approval rule serves the merge, the queue's retry and the review worklist; the messages below only explain it.
    if (reviewApproved(ticket)) return undefined
    const decided = ticket.reviewed
    // The latest decision is the specific thing a person must resolve, so it names its reviewer before a re-captured review.
    if (decided?.decision === 'changes-requested') {
      const by = decided.by ? ` by ${decided.by}` : ''
      const note = decided.note ? `: "${textPreview(decided.note)}"` : ''
      return `A review${by} requested changes${note}; address them and approve the review before merging`
    }
    const review = ticket.review
    if (!review?.head) {
      return 'The changes have no captured review; reopen the Ticket and let it end again before merging'
    }
    if (!decided) return 'The changes have no review yet; review them and approve them before merging'
    return `The approved review covers the earlier commit ${decided.head?.slice(0, 8) ?? '(unknown)'}; review `
      + `the current changes at ${review.head.slice(0, 8)} and approve them before merging`
  }
  /**
   * Why an ended Ticket's open review notes keep it from merging, naming the first note, where it is, and who raised it.
   * Undefined when every note is resolved.
   */
  private openNoteProblem(ticket: Ticket): string | undefined {
    const open = (ticket.notes ?? []).filter(note => !note.resolved)
    const first = open[0]
    if (!first) return undefined
    const where = `${first.file}${first.line === undefined ? '' : `:${first.line}${first.endLine ? `-${first.endLine}` : ''}`}`
    const by = first.by ? ` by ${first.by}` : ''
    const text = textPreview(first.text)
    return `${open.length} review note${open.length === 1 ? '' : 's'} still open (${where}${by}: "${text}"); `
      + `resolve ${open.length === 1 ? 'it' : 'them'} before merging`
  }
  /** The gate a failed merge left closed, so a queued entry can be retried once that gate opens. */
  private mergeFailureCode(ticket: Ticket): MergeFailureCode {
    const gate = this.mergeGate(ticket)
    return gate.code === 'merge' ? 'other' : gate.code
  }
  /** Ends a standing request that ran out of attempts, telling both the conversation and the panel. */
  private autoMergeGaveUp(ticket: Ticket, label: string, message: string): void {
    this.engine.autoMergeDone(ticket.id)
    this.sessions.notify(...receiptNotice({ auto_merge_gave_up: { ticket_id: ticket.id, error: message } },
      `Gave up merging ${label} after ${AUTO_MERGE_ATTEMPTS} attempts: ${message}`))
    this.ticketNotice(ticket, 'automerge', `Gave up merging ${label} after ${AUTO_MERGE_ATTEMPTS} attempts: ${message}`)
  }
  /**
   * Runs one due standing merge request and waits for it. A pass calls this without waiting, so the check or merge it runs
   * cannot hold up the pass, while a test or a restart can run one directly.
   */
  async runAutoMerge(): Promise<void> {
    if (this.autoMerging) return this.autoMerging
    if (this.paused() || this.closing() || !this.setup.configured()) return
    const ticket = this.engine.dueAutoMerge()[0]
    if (!ticket) return
    const attempt = this.attemptAutoMerge(ticket.id)
      .catch((error: unknown) => { this.ctx.logger.warn('dsh-superagent: an auto-merge attempt failed: %s', String(error)) })
      .finally(() => { this.autoMerging = undefined; this.passes.request() })
    this.autoMerging = attempt
    return attempt
  }
  /** Attempts one standing merge request, recording why it did not merge and telling the main Session once per gate. */
  private async attemptAutoMerge(id: string): Promise<void> {
    // The request may have been cancelled, or the Ticket merged, between the pass choosing it and this attempt.
    const current = this.store.tickets.get(id)
    const request = current?.autoMerge
    if (!current || !request || current.merged || current.discarded || current.cleaned) return
    const ticket = current
    const number = this.store.tickets.number(ticket.id)
    const label = number ? `T-${String(number).padStart(4, '0')}` : ticket.id
    // A gate that another Ticket or the person opens waits without using up the request, so a long dependency does not
    // cancel a merge the person asked for.
    const gate = this.mergeGate(ticket)
    if (gate.code !== 'merge') {
      this.engine.autoMergeBlocked(ticket.id, gate.message, gate.counts)
      const pending = this.store.tickets.get(ticket.id)?.autoMerge
      // A gate that counts still ends the request when its attempts run out, such as a dependency that was discarded and
      // can never open.
      if (gate.counts && pending && pending.attempts >= AUTO_MERGE_ATTEMPTS) {
        this.autoMergeGaveUp(ticket, label, gate.message)
        return
      }
      // The person hears each gate the first time it stops the request; later passes retry quietly.
      if (!request.last || request.last.error !== gate.message) {
        this.sessions.notify(...receiptNotice({ auto_merge_blocked: { ticket_id: ticket.id, error: gate.message } },
          `Did not merge ${label} yet: ${gate.message}`))
      }
      return
    }
    try {
      const result = await this.mergeTicket(ticket.id, request.strategy ?? 'ff',
        { ...request.cleanup === false ? { cleanup: false } : {}, ...request.push === undefined ? {} : { push: request.push } },
        'auto')
      this.engine.autoMergeDone(ticket.id)
      const merged = this.store.tickets.get(ticket.id)
      this.sessions.notify(...receiptNotice({ auto_merged: merged ? ticketCard(merged) : ticket.id, ...result },
        `Merged ${label} on the person's standing request, as its gates passed`))
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.engine.autoMergeBlocked(ticket.id, message)
      const pending = this.store.tickets.get(ticket.id)?.autoMerge
      if (pending && pending.attempts >= AUTO_MERGE_ATTEMPTS) {
        this.autoMergeGaveUp(ticket, label, message)
      } else if (!request.last || request.last.error !== message) {
        // Each gate is the one the person needs to hear about once; later passes retry quietly.
        this.sessions.notify(...receiptNotice({ auto_merge_blocked: { ticket_id: ticket.id, error: message } },
          `Did not merge ${label} yet: ${message}`))
      }
    }
  }
  /**
   * Adds a person's note on a file and an optional line or range of a ticket's changes.
   * @returns The ticket's notes after the addition.
   */
  addNote(id: string, input: { file: string; line?: number; endLine?: number; text: string }): TicketNote[] {
    return this.engine.addNote(id, { ...input, by: OPERATOR }).notes ?? []
  }
  /**
   * Removes a person's note from a ticket.
   * @returns The ticket's notes after the removal.
   */
  removeNote(id: string, noteId: string): TicketNote[] {
    return this.engine.removeNote(id, noteId).notes ?? []
  }
  /**
   * Marks a review note resolved, or open again.
   * @returns The ticket's notes after the change.
   */
  resolveNote(id: string, noteId: string, resolved: boolean): TicketNote[] {
    return this.engine.resolveNote(id, noteId, resolved).notes ?? []
  }
  /**
   * Adds a reply to a review note's discussion.
   * @returns The ticket's notes after the reply.
   * @throws UserError when the ticket or note is unknown, or the reply is blank.
   */
  replyToNote(id: string, noteId: string, text: string): TicketNote[] {
    return this.engine.replyToNote(id, noteId, text).notes ?? []
  }
  /**
   * Marks every review note resolved, or opens every resolved one again.
   * @returns The ticket's notes after the change.
   */
  resolveAllNotes(id: string, resolved: boolean): TicketNote[] {
    return this.engine.resolveAllNotes(id, resolved).notes ?? []
  }
  /**
   * Hands a ticket back to its worker with a person's text, its unsent review notes, or its failing check, resuming an
   * ended ticket so the worker can act on it.
   * @param input - The text to send, whether to send the unsent notes, and whether to send the failing check.
   * @returns The ticket after the hand-back, whether it resumed, and how many notes were sent.
   * @throws When the ticket is unknown, the selected source has nothing to send, or an ended ticket cannot resume.
   */
  handbackTicket(id: string, input: { text?: string; notes?: boolean; check?: boolean }, origin: ActionOrigin = 'panel'):
    { ticket: Ticket; resumed: boolean; sent: number } {
    const ticket = this.store.tickets.get(id)
    if (!ticket) throw new Error('Unknown ticket')
    if (!input.text && !input.notes && !input.check) throw new Error('Name text, notes or check to hand back')
    if (input.check && !ticket.ended) throw new Error('The ticket is still open; a check runs when it ends')
    const notes = input.notes ? (ticket.notes ?? []).filter(note => !note.resolved && !note.sent) : []
    if (input.notes && !notes.length) throw new Error('No unsent review notes to hand back')
    const check = input.check ? this.failingCheck(ticket) : undefined
    if (input.check && !check) throw new Error('The ticket has no failing check to hand back')
    const parts: string[] = []
    if (input.text) parts.push(input.text)
    if (notes.length) parts.push(`Review notes on the changes:\n${notes.map(note => {
      const range = note.line ? `:${note.line}${note.endLine ? `-${note.endLine}` : ''}` : ''
      const replies = note.replies?.length ? `\n  ${note.replies.map(reply => reply.text).join('\n  ')}` : ''
      return `- ${note.file}${range}: ${note.text}${replies}`
    }).join('\n')}`)
    if (check) parts.push(`The configured check failed:\n${check.command}\n${check.output}`)
    const text = parts.join('\n\n').slice(0, 8_000)
    const live = liveTicket(ticket)
    if (live) this.engine.note(id, text)
    else if (!this.engine.resumeWithNote(id, text)) {
      throw new Error('The ticket cannot resume: it ended by a person, was merged, discarded, or cleaned, or processing is paused')
    }
    if (notes.length) this.engine.markNotesSent(id, notes.map(note => note.id))
    const updated = this.store.tickets.get(id)!
    void recordHandback(updated, { at: now(), text, via: origin }).catch((error: unknown) => {
      this.ctx.logger.warn('dsh-superagent: recording a hand-back in the archive failed: %s', String(error))
    })
    return { ticket: updated, resumed: !live, sent: notes.length }
  }
  /** The failing check of an ended ticket, when its result belongs to the current ending. */
  private failingCheck(ticket: Ticket): TicketCheck | undefined {
    const check = ticket.checks
    return check && !check.ok && (!ticket.ended || check.at >= ticket.ended.at) ? check : undefined
  }
  /** Moves each note's anchor to the current lines after a review capture, marking a note stale when its own lines changed. */
  private applyNoteFreshness(ticket: Ticket, review: TicketReview, anchors: Map<string, NoteAnchor> | undefined): void {
    if (!review.head) return
    for (const note of ticket.notes ?? []) {
      if (!note.commit) continue
      if (note.commit === review.head) {
        note.checkedHead = review.head
        delete note.stale
        continue
      }
      const anchor = anchors?.get(note.id)
      if (!anchor) continue
      note.checkedHead = review.head
      if (anchor.stale) {
        note.stale = { at: review.capturedAt, head: review.head }
        continue
      }
      delete note.stale
      note.commit = review.head
      if (anchor.line === undefined) delete note.line
      else note.line = anchor.line
      if (anchor.endLine === undefined) delete note.endLine
      else note.endLine = anchor.endLine
    }
  }
  /** Moves note anchors against a captured review, leaving notes unchecked when git cannot answer. */
  private async noteFreshness(ticket: Ticket, review: TicketReview | undefined): Promise<Map<string, NoteAnchor> | undefined> {
    if (!review) return undefined
    try { return await remapNoteAnchors(this.ctx.subprocess, ticket, review, this.stopped.signal) }
    catch (error) {
      this.ctx.logger.warn('dsh-superagent: moving review-note anchors failed: %s', String(error))
      return undefined
    }
  }
  /** The newest panel notifications and the unread count. */
  notifications(): ReturnType<typeof listNotifications> { return listNotifications(this.store) }
  /** Marks one notification read; false when its id is unknown. */
  readNotification(id: string): boolean { return readNotification(this.store, id) }
  /** Marks every notification read and returns how many were unread. */
  readAllNotifications(): number { return readAllNotifications(this.store) }
  /**
   * Records a person's review of an ended ticket's changes and appends it to the local archive.
   * @returns The ticket with the review.
   * @throws UserError when the ticket is unknown, still open, or its workspace is gone or merged.
   */
  reviewTicket(id: string, decision: 'approved' | 'changes-requested', note?: string, origin: ActionOrigin = 'panel'): Ticket {
    const ticket = this.engine.reviewTicket(id, decision, note, origin, OPERATOR)
    if (ticket.reviewed) void recordReview(ticket, ticket.reviewed).catch((error: unknown) => {
      this.ctx.logger.warn('dsh-superagent: recording a review in the archive failed: %s', String(error))
    })
    return ticket
  }
  /**
   * Replaces the request text the ticket shows and appends it to the local archive.
   * @returns The ticket with the replacement.
   * @throws UserError when the ticket is unknown or the text is blank.
   */
  editRequest(id: string, text: string): Ticket {
    const ticket = this.engine.editRequest(id, text)
    if (ticket.request) void recordRequestEdit(ticket, ticket.request).catch((error: unknown) => {
      this.ctx.logger.warn('dsh-superagent: recording a request edit in the archive failed: %s', String(error))
    })
    return ticket
  }
  /** Starts pending first Assignments whose start dependencies have all merged. */
  private startWaiting(): void {
    for (const ticket of this.store.tickets.open()) {
      if (!ticket.startAfter?.length) continue
      // A handoff dispatch starts only the entry it selected; the others wait for their frontier.
      if (!dispatchAllowsStart(this.store, ticket)) continue
      if (ticket.assignments.some(item => item.startedAt)) continue
      if (ticket.startAfter.some(id => !this.store.tickets.get(id)?.merged)) continue
      const assignment = latestAssignment(ticket)
      if (assignment?.state !== 'pending') continue
      this.executor.start(ticket, assignment)
    }
  }
  /**
   * Links or unlinks another ticket, named by its id or `T-000N`, on both tickets' pages.
   * @returns The changed ticket's related tickets with their numbers and titles.
   * @throws when the reference names no ticket, or either ticket link operation is refused.
   */
  linkTicket(id: string, reference: string, linked: boolean): { related: { id: string; number?: number; title: string }[] } {
    const target = this.ticketReference(reference)
    if (!target) throw new Error('Unknown ticket')
    const ticket = this.engine.linkTicket(id, target, linked)
    return { related: (ticket.related ?? []).flatMap(value => {
      const other = this.store.tickets.get(value)
      const number = this.store.tickets.number(value)
      return other ? [{ id: value, title: other.title, ...number ? { number } : {} }] : []
    }) }
  }
  /**
   * Deletes an idle Thread with its messages and Decisions. A Thread a Ticket follows, one whose Eval runs, or one with
   * messages still waiting for a Decision is refused, since deleting it would drop recorded work.
   * @param key - The Thread's key as the panel and URLs show it.
   * @throws UserError (`unknownThread`) when no Thread has that key, or (`threadBusy`) when it is not idle.
   */
  deleteThread(key: string): void {
    const thread = this.store.threads.get(key)
    if (!thread) throw new UserError('unknownThread', { thread: key })
    if (!canDeleteThread(thread)) throw new UserError('threadBusy', { thread: key })
    this.store.deleteThread(key)
  }
  /**
   * Records or clears that a ticket waits for another ticket's branch to merge first. Both may be named by id or by the
   * display number `T-0001`, as a person and the main Session quote them.
   * @returns The blocked ticket's blockers, with their titles and display numbers.
   * @throws when either ticket is unknown, they are the same, or the dependency would close a cycle.
   */
  blockTicket(id: string, reference: string, blocked: boolean, start = false):
    { ticket_id: string; blocked_by: { id: string; number?: number; title: string; merged: boolean; discarded: boolean; start: boolean }[] } {
    const ticketId = this.ticketReference(id), target = this.ticketReference(reference)
    if (!ticketId || !target) throw new Error('Unknown ticket')
    const current = this.store.tickets.get(ticketId)
    if (blocked && start) {
      if (current && !liveTicket(current)) throw new Error('Only an open Ticket can wait to start')
      if (current?.assignments.some(item => item.startedAt)) {
        throw new Error('The Ticket already started; a start dependency cannot hold it now')
      }
    }
    const ticket = this.engine.blockTicket(ticketId, target, blocked, start)
    // A dependency set after its blocker already merged does not hold the first Assignment back.
    this.startWaiting()
    return { ticket_id: ticket.id, blocked_by: (ticket.blockedBy ?? []).flatMap(value => {
      const other = this.store.tickets.get(value)
      const number = this.store.tickets.number(value)
      return other ? [{ id: value, title: other.title, merged: !!other.merged, discarded: !!other.discarded,
        start: (ticket.startAfter ?? []).includes(value), ...number ? { number } : {} }] : []
    }) }
  }
  /**
   * The id a person's ticket reference names, such as `T-0007`.
   * @param reference - The ticket id or display number.
   * @returns The ticket id, or the trimmed reference when no ticket has it.
   */
  ticketId(reference: string): string { return this.ticketReference(reference) ?? reference.trim() }
  /** Resolves a ticket id or display number (`T-0001`) to its id. */
  private ticketReference(reference: string): string | undefined {
    const value = reference.trim()
    if (this.store.tickets.get(value)) return value
    const match = /^T-?(\d+)$/i.exec(value)
    if (!match) return undefined
    const number = Number(match[1])
    for (const [id, seq] of this.store.tickets.numbering()) if (seq === number) return id
    return undefined
  }
  /**
   * Runs the executor's check command in an ended ticket's worktree and records its outcome on the ticket.
   * @throws when the ticket is unknown, still open, has no workspace, or no check command is configured.
   */
  async checkTicket(id: string): Promise<TicketCheck> {
    const ticket = this.store.tickets.get(id)
    if (!ticket) throw new Error('Unknown ticket')
    if (!ticket.ended) throw new Error('Only an ended ticket can run its check')
    if (ticket.merged) throw new Error('The ticket branch was already merged; its check no longer gates anything')
    if (ticket.discarded || ticket.cleaned) throw new Error('The ticket workspace was removed')
    const directory = ticket.execution?.directory
    if (!directory) throw new Error('This ticket has no workspace')
    const configured = parseChecks(this.store.settings().executor.check)
    if (!configured.length) throw new Error('No workspace check command is configured')
    const env = this.workspaceCheckEnvironment(ticket)
    const endedAt = ticket.ended.at
    const base = ticket.execution?.base
    const { aggregate, runs } = await workspaceChecks(this.ctx.subprocess, directory, configured, this.stopped.signal, env)
    const saved = this.store.atomic(() => {
      const current = this.store.tickets.get(id)
      if (!current?.ended || current.ended.at !== endedAt || current.merged || current.discarded || current.cleaned
        || current.execution?.base !== base || current.review?.head !== ticket.review?.head) return false
      this.recordCheck(current, aggregate, runs)
      return true
    })
    if (!saved) throw new Error('The ticket changed while its check ran; run the check again')
    return aggregate
  }
  /** Records a check run as the ticket's latest and appends it to the capped history. */
  private recordCheck(ticket: Ticket, check: TicketCheck, runs?: TicketCheckRun[]): void {
    ticket.checks = check
    ticket.checkHistory = [...(ticket.checkHistory ?? []), check].slice(-10)
    if (runs) ticket.checkRuns = runs
    this.store.tickets.save(ticket)
  }
  /**
   * Rebases an ended ticket's branch onto the repository's checked-out branch, so a later merge can fast-forward.
   * The recorded base moves to the target's commit, so the review and diff exclude upstream commits, and a prior check is
   * cleared because the branch now runs on a different tree. A rebase that conflicts resumes the ticket with the conflict,
   * which its worker resolves in its own worktree.
   * @throws when the ticket is not ended, was merged or discarded, has no workspace, the rebase cannot finish cleanly, or
   * the conflict could not be handed to the worker.
   */
  async rebaseTicket(id: string, origin: ActionOrigin = 'panel'): Promise<{ branch: string; target: string }> {
    const ticket = this.store.tickets.get(id)
    if (!ticket) throw new Error('Unknown ticket')
    if (!ticket.ended) throw new Error('Only an ended ticket can be rebased')
    if (ticket.merged) throw new Error('The ticket branch was already merged')
    if (ticket.discarded) throw new Error('The ticket worktree was discarded')
    const directory = ticket.execution?.directory
    if (!directory) throw new Error('This ticket has no workspace')
    // A rebase moves the Ticket's changes onto a newer commit without changing them; the fingerprint proves whether that
    // is what happened, so an approval of them can survive it. The branch head must still be the reviewed one: a commit
    // added after the approval is part of the before-patch, and the fingerprint alone would carry the old approval onto it.
    const headBefore = await workspaceHead(this.ctx.subprocess, directory, this.stopped.signal)
    const reviewedHead = ticket.review?.head
    const changesBefore = headBefore && ticket.execution?.base
      ? await patchFingerprint(this.ctx.subprocess, directory, ticket.execution.base, this.stopped.signal, headBefore)
      : undefined
    const result = await rebaseWorkspace(this.ctx.subprocess, directory, this.stopped.signal, ticket.execution?.target)
      .catch((error: unknown) => {
        if (error instanceof RebaseConflictError) throw this.handBackConflict(error, ticket)
        throw error
      })
    const rebased = { ...ticket, execution: ticket.execution ? { ...ticket.execution, base: result.base } : undefined }
    const review = await captureReview(this.ctx.subprocess, rebased, this.stopped.signal)
    const anchors = await this.noteFreshness(rebased, review)
    const prCommit = ticket.pr?.path ? await prBodyCommit(this.ctx.subprocess, directory, ticket.pr.path, this.stopped.signal) : undefined
    const changesAfter = await patchFingerprint(this.ctx.subprocess, directory, result.base, this.stopped.signal)
    const at = now()
    this.store.atomic(() => {
      const current = this.store.tickets.get(id)
      if (!current) return
      if (current.execution) current.execution = { ...current.execution, base: result.base }
      if (review) {
        current.review = review
        this.applyNoteFreshness(current, review, anchors)
      }
      current.rebased = { at, ...result, via: origin }
      if (current.pr && prCommit) current.pr = { ...current.pr, commit: prCommit }
      // Upstream commits changed the tree the check ran on, so it waits for a fresh pass.
      delete current.checks
      // The approval covers the changes, not the commit they sat on: keep it when the rebase moved the reviewed changes
      // unchanged. An approval of an earlier head, or of a branch that gained commits after the review, does not cover
      // what the rebase captured, so it is cleared instead of being moved onto that work.
      const coveredBefore = !!reviewedHead && headBefore === reviewedHead && current.reviewed?.head === reviewedHead
      if (changesBefore && changesBefore === changesAfter && review && current.reviewed && coveredBefore) {
        current.reviewed = { ...current.reviewed, ...review.head ? { head: review.head } : {} }
      } else delete current.reviewed
      this.store.tickets.save(current)
    })
    try { await recordRebase(ticket, { at, ...result, via: origin }) }
    catch (error) { this.ctx.logger.warn('dsh-superagent: recording a rebase in the archive failed: %s', String(error)) }
    return { branch: result.branch, target: result.target }
  }
  /**
   * Hands a rebase conflict to the ticket's worker, which resolves it in its own worktree, so the person who asked to merge
   * need not send the work back themselves. A ticket that cannot resume, such as a stopped or paused one, keeps the plain
   * conflict report.
   */
  private handBackConflict(error: RebaseConflictError, ticket: Ticket): Error {
    const files = error.files.join(', ')
    const note = `Rebasing the ticket branch onto ${error.target} to merge it conflicts in ${files}; the branch keeps its `
      + `commits. In your worktree, run "git rebase ${error.target}", resolve `
      + `${error.files.length === 1 ? 'that file' : 'those files'}, and continue with "git add" and "git rebase --continue"; `
      + 'report ready again once the branch is rebased.'
    if (!this.engine.resumeWithNote(ticket.id, note)) return error
    return new Error(`Rebasing onto ${error.target} conflicts in ${files}; the worker was told and is resolving it. `
      + 'Ask to merge again once it reports ready.')
  }
  /**
   * Removes the checkout a merge landed, keeping it when removal would destroy work the merge did not cover: files the
   * worktree still holds uncommitted or untracked, or a branch git refuses to delete. The merge already moved the branch,
   * so a removal that cannot run leaves the checkout and reports why; it never fails the merge.
   * @param id - The Ticket whose branch just merged.
   * @param origin - The interface that asked for the merge, recorded on the cleanup.
   * @returns `cleaned` when the worktree and branch were removed, or `kept` saying why they were left in place.
   */
  private async cleanupAfterMerge(id: string, origin: ActionOrigin): Promise<{ cleaned?: true; kept?: string }> {
    const ticket = this.store.tickets.get(id)
    const directory = ticket?.execution?.directory
    if (!ticket || !directory || ticket.discarded || ticket.cleaned) return {}
    const left = await uncommittedPaths(this.ctx.subprocess, directory, this.stopped.signal)
    // The merge committed the branch's own work; whatever git still lists is work a removal would destroy.
    if (left.length) {
      return { kept: `its worktree still holds uncommitted changes (${left.slice(0, 3).join(', ')}${left.length > 3 ? ', …' : ''})` }
    }
    try { await this.cleanupTicket(id, origin) }
    catch (error) {
      const why = `removing it failed: ${error instanceof Error ? error.message : String(error)}`
      this.ctx.logger.warn('dsh-superagent: merged ticket %s left its worktree because %s', id, why)
      return { kept: why }
    }
    return { cleaned: true }
  }
  /**
   * Removes a merged ticket's worktree and deletes its branch; a squash merge's branch is force-deleted because its
   * commits are represented by the squash commit rather than being ancestors of the target.
   * @throws when the ticket is not merged, its workspace was already removed, or git cannot remove it.
   */
  async cleanupTicket(id: string, origin: ActionOrigin = 'panel'): Promise<void> {
    const ticket = this.store.tickets.get(id)
    if (!ticket) throw new Error('Unknown ticket')
    if (!ticket.merged) throw new Error('Only a merged ticket can be cleaned up')
    if (ticket.discarded || ticket.cleaned) throw new Error('The ticket workspace was already removed')
    const directory = ticket.execution?.directory
    if (!directory) throw new Error('This ticket has no workspace')
    await discardWorkspace(this.ctx.subprocess, directory, this.stopped.signal,
      { merged: true, squash: ticket.merged.strategy === 'squash' })
    await removeWorktree(this.ctx, ticket).catch((error: unknown) => {
      this.ctx.logger.warn('dsh-superagent: removing ticket %s\'s worktree entry failed: %s', ticket.id, String(error))
    })
    const at = now()
    this.store.atomic(() => {
      const current = this.store.tickets.get(id)
      if (!current) return
      current.cleaned = { at, via: origin }
      this.store.tickets.save(current)
    })
    try { await recordCleanup(ticket, at, origin) }
    catch (error) { this.ctx.logger.warn('dsh-superagent: recording a workspace cleanup in the archive failed: %s', String(error)) }
  }
  /**
   * Stops a live ticket on the person's explicit instruction and withdraws its queued or standing merge, which a stop also
   * does for an ended ticket; with `discard` it removes the worktree and branch of a ticket that has ended.
   * @returns The ticket after the change, whether it stopped, and whether it discarded the worktree.
   * @throws when the ticket is unknown, merged, already discarded or cleaned, or its worktree cannot be removed.
   */
  async stopTicket(id: string, options: { discard?: boolean; reason?: string } = {}):
    Promise<{ ticket: Ticket; stopped: boolean; discarded: boolean }> {
    const ticketId = this.ticketReference(id) ?? id
    const ticket = this.store.tickets.get(ticketId)
    if (!ticket) throw new Error('Unknown ticket')
    if (ticket.merged) throw new Error('The ticket branch was already merged; its work is in the target branch')
    if (ticket.discarded) throw new Error('The ticket worktree was already discarded')
    if (ticket.cleaned) throw new Error('The ticket worktree was already cleaned')
    const stopped = !ticket.ended
    // `Tickets.stop` ends a live Ticket and clears a standing merge request; an ended Ticket keeps its ending and loses
    // only the request, so the same call withdraws both kinds of merge.
    this.engine.stopTicket(ticketId, options.reason)
    this.dequeueMerges([ticketId])
    if (options.discard) await this.discardTicket(ticketId)
    return { ticket: this.store.tickets.get(ticketId)!, stopped, discarded: !!options.discard }
  }
  /**
   * Stops the live tickets that follow a Trigger's Thread, when the Policy admits that Trigger as a person's message on
   * the Thread. A conversation's `/stop` reaches this instead of becoming assessment work.
   * @param trigger - The person's message, already mapped by its Source.
   * @returns The tickets it stopped, or `undefined` when the Policy does not admit the sender, which leaves the caller to
   * treat the message as ordinary.
   */
  async stopThreadWork(trigger: Trigger): Promise<Ticket[] | undefined> {
    const ref = trigger.threads[0]
    if (!ref) return undefined
    const key = threadKey(ref)
    const thread = this.store.threads.get(key)
    // A direct chat gives each message a Thread of its own, so its running Ticket is found by the conversation instead.
    const conversation = trigger.addressed === 'direct' ? trigger.channel?.thread : undefined
    // A Thread the store never saw holds no ticket, so a stop there has nothing to end and needs no admission decision.
    if (!thread && !conversation) return []
    const tickets = conversation
      ? this.store.tickets.open().filter(ticket => ticket.channels.some(channel =>
          channel.thread === conversation && channel.source === trigger.source))
      : thread!.subscriptions.flatMap(id => {
          const ticket = this.store.tickets.get(id)
          return ticket && !thread!.context?.includes(id) ? [ticket] : []
        })
    const gateThread = thread ?? { key, ref, createdAt: new Date().toISOString(), subscriptions: [], correlated: [],
      pending: [], meta: {} }
    if (!settingsPolicy(this.store.settings(), this.sources).gate(trigger, gateThread, tickets).admissible) return undefined
    const stopped: Ticket[] = []
    for (const ticket of tickets) {
      if (ticket.ended || ticket.merged || ticket.cleaned || ticket.discarded) continue
      try {
        const result = await this.stopTicket(ticket.id, { reason: 'a person asked in the conversation' })
        if (result.stopped) stopped.push(result.ticket)
      } catch (error) {
        // A merge or cleanup that moved this ticket between the read and the stop leaves nothing left to stop.
        this.ctx.logger.warn('dsh-superagent: stopping %s from the conversation failed: %s', ticket.id, String(error))
      }
    }
    return stopped
  }

  /**
   * Removes an ended ticket's linked worktree and branch, then records the discard on the ticket and in its archive.
   * @throws when the ticket is unknown or open, has no workspace, was merged or discarded, or either removal fails.
   */
  async discardTicket(id: string): Promise<void> {
    const ticketId = this.ticketReference(id) ?? id
    const ticket = this.store.tickets.get(ticketId)
    if (!ticket) throw new Error('Unknown ticket')
    if (!ticket.ended) throw new Error('Only an ended ticket can be discarded')
    if (ticket.merged) throw new Error('The ticket branch was merged; discarding it now would delete the merged branch')
    if (ticket.discarded) throw new Error('The ticket worktree was already discarded')
    if (this.merging.has(ticketId) || this.reverting.has(ticketId)) {
      throw new Error('A merge or revert of this ticket is running; discard it after that finishes')
    }
    const directory = ticket.execution?.directory
    if (!directory) throw new Error('This ticket has no workspace')
    // An ending capture reads the worktree; wait for it before removing what it reads.
    await this.finishing.get(ticketId)
    await discardWorkspace(this.ctx.subprocess, directory, this.stopped.signal)
    await removeWorktree(this.ctx, ticket).catch((error: unknown) => {
      this.ctx.logger.warn('dsh-superagent: removing ticket %s\'s worktree entry failed: %s', ticket.id, String(error))
    })
    const at = now()
    this.store.atomic(() => {
      const current = this.store.tickets.get(ticketId)
      if (!current) return
      // A discarded ticket has no branch left to merge, so a standing merge request goes with it.
      delete current.autoMerge
      current.discarded = { at }
      this.store.tickets.save(current)
    })
    try { await recordDiscard(ticket, at) }
    catch (error) { this.ctx.logger.warn('dsh-superagent: recording a discard in the archive failed: %s', String(error)) }
  }
  /**
   * Records the Ticket's PR body on its branch before the ending's review is captured, so the review and every merge gate
   * cover the body file. The body is the eng-pr text its ready report carried; a report that carried none gets one derived
   * from its summary that names every missing section instead of inventing it. A workspace that cannot hold a commit keeps
   * the body in the Ticket report and records why the branch does not have it.
   */
  private async recordPrBody(ticket: Ticket, ctx: Context): Promise<void> {
    // A person's stop, a merged branch and a removed worktree end the Ticket without delivering work to a branch.
    if (ticket.ended?.by === 'human' || ticket.merged || ticket.discarded || ticket.cleaned) return
    // A new Assignment's stale-body cleanup may still be committing the deletion on this branch; finish it first, so the
    // deletion cannot remove the body this ending is about to commit.
    await this.clearing.get(ticket.id)
    const report = latestReport(ticket)
    if (!ticket.pr && report?.state === 'ready') {
      const derived = { at: now(), ...derivedPrBody(report.summary), derived: true as const }
      this.store.atomic(() => {
        const current = this.store.tickets.get(ticket.id)
        if (!current?.ended || current.ended.at !== ticket.ended?.at || current.pr) return
        current.pr = derived
        this.store.tickets.save(current)
      })
    }
    const pr = this.store.tickets.get(ticket.id)?.pr
    if (!pr || pr.commit || pr.error) return
    const directory = ticket.execution?.directory
    if (!directory) {
      this.store.atomic(() => {
        const current = this.store.tickets.get(ticket.id)
        if (!current?.pr || current.pr.at !== pr.at || current.pr.commit) return
        current.pr = { ...current.pr, error: 'The Ticket has no workspace, so its branch cannot hold the PR body' }
        this.store.tickets.save(current)
      })
      return
    }
    const landed = await commitPrBody(ctx.subprocess, directory, prBodyPath(ticket.id), pr.body,
      `docs(superagent): record the PR body for ${ticket.title}`, this.stopped.signal)
    this.store.atomic(() => {
      const current = this.store.tickets.get(ticket.id)
      if (!current?.pr || current.pr.at !== pr.at) return
      current.pr = { ...current.pr, ...landed }
      this.store.tickets.save(current)
    })
  }
  /** Removes a stale body file from a branch whose Ticket started new work, once per Ticket at a time. */
  private clearPrBody(ticket: Ticket): Promise<void> {
    const running = this.clearing.get(ticket.id)
    if (running) return running
    const task = this.clearPrBodyOnce(ticket).finally(() => {
      if (this.clearing.get(ticket.id) === task) this.clearing.delete(ticket.id)
    })
    this.clearing.set(ticket.id, task)
    return task
  }
  private async clearPrBodyOnce(ticket: Ticket): Promise<void> {
    const directory = ticket.execution?.directory
    if (!directory) return
    const result = await removePrBody(this.ctx.subprocess, directory, prBodyPath(ticket.id),
      `docs(superagent): clear the PR body for ${ticket.title}`, this.stopped.signal)
    if (result.error) this.ctx.logger.warn('dsh-superagent: clearing ticket %s\'s PR body failed: %s', ticket.id, result.error)
  }
  /**
   * Captures an ended ticket's workspace facts into `ticket.review` for the panel, and appends the ending, summary, and
   * review to its local archive. Runs after the ending transaction, so a capture failure leaves the ending intact.
   */
  private async finishTicket(ticket: Ticket, ctx: Context): Promise<void> {
    // A worker may merge or rebase the repository's branch into its own before reporting, which leaves the recorded launch
    // base outside the branch; re-anchoring it at the fork point keeps the review to this ticket's own commits.
    const launchBase = ticket.execution?.base
    const base = await workingBase(ctx.subprocess, ticket, this.stopped.signal)
    if (base && launchBase && base !== launchBase) {
      const anchored = this.store.atomic(() => {
        const current = this.store.tickets.get(ticket.id)
        if (!current?.execution || current.execution.base !== launchBase) return false
        current.execution.base = base
        this.store.tickets.save(current)
        return true
      })
      if (!anchored) return
      ticket = { ...ticket, execution: ticket.execution ? { ...ticket.execution, base } : undefined }
    }
    // A follow-up may resume the ticket while the review is captured; its close then belongs to the next ending.
    const stillEnded = (): boolean => {
      const current = this.store.tickets.get(ticket.id)
      return !!current?.ended && current.ended.at === ticket.ended?.at
        && current.execution?.base === ticket.execution?.base
    }
    if (!stillEnded()) return
    await this.recordPrBody(ticket, ctx)
    if (!stillEnded()) return
    let review: TicketReview | undefined
    try { review = await captureReview(ctx.subprocess, ticket, this.stopped.signal) }
    catch (error) { ctx.logger.warn('dsh-superagent: capturing the workspace review failed: %s', String(error)) }
    if (!stillEnded()) return
    const anchors = await this.noteFreshness(ticket, review)
    if (!stillEnded()) return
    if (review) this.store.atomic(() => {
      const current = this.store.tickets.get(ticket.id)
      if (!current?.ended || current.ended.at !== ticket.ended?.at || current.merged || current.discarded
        || current.cleaned || current.execution?.base !== ticket.execution?.base) return
      current.review = review
      this.applyNoteFreshness(current, review, anchors)
      this.store.tickets.save(current)
    })
    // The configured checks run once per ending, so a merge can require their result instead of trusting the agent's report.
    const configured = parseChecks(this.store.settings().executor.check)
    let checks: TicketCheck | undefined
    let checkRuns: TicketCheckRun[] | undefined
    if (configured.length && ticket.execution?.directory) {
      try {
        const runs = await workspaceChecks(ctx.subprocess, ticket.execution.directory, configured, this.stopped.signal,
          this.workspaceCheckEnvironment(ticket, ticket.execution?.base, review?.head))
        checks = runs.aggregate
        checkRuns = runs.runs
      } catch (error) { ctx.logger.warn('dsh-superagent: running the workspace check failed: %s', String(error)) }
      if (checks && stillEnded()) {
        const run = checks, detail = checkRuns
        this.store.atomic(() => {
          const current = this.store.tickets.get(ticket.id)
          if (!current?.ended || current.ended.at !== ticket.ended?.at || current.merged || current.discarded
            || current.cleaned || current.execution?.base !== ticket.execution?.base
            || current.review?.head !== (review?.head ?? ticket.review?.head)) return
          this.recordCheck(current, run, detail)
        })
      }
    }
    if (!stillEnded()) return
    // The body commit updated the Ticket after the ending event captured it; the archive writes that post-commit record.
    const archived = this.store.tickets.get(ticket.id)
    if (!archived) return
    try { await closeArchive(archived, review, this.store.tickets.number(ticket.id), checks) }
    catch (error) { ctx.logger.warn('dsh-superagent: recording the ending in the archive failed: %s', String(error)) }
    // A check that failed at the ending is the person's to see too, since it keeps the merge from passing.
    const ended = this.store.tickets.get(ticket.id)
    if (ended?.ended?.outcome === 'completed' && checks && !checks.ok) {
      const failing = checkRuns?.filter(run => !run.ok).map(run => run.name).join(', ')
      this.ticketNotice(ended, 'check', `The configured check${failing ? ` ${failing}` : ''} failed at the ending of `
        + `${this.ticketLabel(ended)} (exit ${checks.exitCode ?? 'unknown'}); the merge waits for a passing run`)
    }
    // The review gate needs a person's approval, who hears of it without opening the panel.
    if (ended?.ended?.outcome === 'completed' && this.reviewGate(ended)) {
      this.ticketNotice(ended, 'review', `${this.ticketLabel(ended)} needs an approval of its changes before it can merge`)
    }
  }
  checkSetup(): void { this.setup.check() }
  receive(trigger: Trigger): ReceiveResult {
    const result = this.passes.receive(trigger)
    // A Feishu handoff proves dsh-im is active, which is also when its bot's Workspace is resolvable.
    if (trigger.source === 'feishu') {
      this.queueOrchestratorGroup()
      this.bindOrchestratorMirror(trigger)
    }
    return result
  }
  /**
   * Point dsh-im's opt-in Session sync at the chat of the most recent Feishu
   * trigger. The orchestrator Session is not bound by any chat itself, so
   * without this binding its Web turns have nowhere to be mirrored. A failure
   * is logged and ignored: mirroring is optional and must never disturb intake.
   */
  private bindOrchestratorMirror(trigger: Trigger): void {
    const im = dshImOf(this.ctx) ?? dshIm()
    if (typeof im?.bindExternalSessionConversation !== 'function' || !trigger.channel) return
    const address = trigger.channel.address
    const botId = address.botId
    const chatId = address.chatId ?? address.conversationId
    if (!botId || !chatId) return
    const direct = address.direct === 'true'
    const conversationKey = direct
      ? `p2p:${address.actorId ?? ''}`
      : `group:${chatId}`
    if (conversationKey.endsWith(':')) return
    try {
      im.bindExternalSessionConversation(this.masterId, { channel: 'feishu', botId, conversationKey, chatId })
    } catch (error) {
      this.ctx.logger.warn('dsh-superagent: binding the orchestrator mirror failed: %s', String(error))
    }
  }
  idle(): Promise<void> {
    return (async () => {
      await Promise.allSettled([...this.groupWrites])
      await this.passes.idle()
    })()
  }
  pump(): Promise<void> { return this.passes.pump() }
  sendReplies(): Promise<void> { return this.outbox.sent() }
  private closing(): boolean { return this.closingFlag }
  /** Hold evaluation, dispatch, and outbound delivery while paused or awaiting setup; sources still record incoming triggers. */
  private paused(): boolean { return !this.setup.configured() || this.store.settings().paused }
  /** Run one durable sidebar-group write and record it for {@link idle} to await. */
  private queueOrchestratorGroup(): void {
    const task = this.assignOrchestratorGroup().catch((error: unknown) => {
      this.ctx.logger.warn('dsh-superagent: recording the orchestrator workspace group failed: %s', String(error))
    })
    this.groupWrites.add(task)
    void task.finally(() => { this.groupWrites.delete(task) })
  }
  /**
   * Durably group the orchestrator Session under the Workspace its IM bot works
   * in. The bot's Workspace is read from dsh-im; the group is recorded as a
   * session event so it survives a reload and applies to an existing Session
   * whose header cwd is the superagent state directory. A changed binding
   * appends a newer value, and an unchanged one writes nothing.
   */
  private async assignOrchestratorGroup(): Promise<void> {
    if (this.closing()) return
    const instance = this.sources.instance<Record<string, unknown>>('feishu')
    if (instance === undefined || !instance.enabled) return
    const botId = feishuImConfig(instance.config).botId
    if (!botId) return
    const im = dshImOf(this.ctx)
    if (typeof im?.botWorkspace !== 'function') return
    const bound = await im.botWorkspace(botId)
    if (bound === null || bound === '') return
    const agent = this.ctx.agents.get(this.masterId as SessionId)
    if (agent === undefined) return
    // Grouping is a display hint; read the registration without creating one so
    // a Workspace the operator deleted is not resurrected on startup or trigger.
    const registered = await this.ctx.workspaceRegistry.resolveByPath(bound)
    const path = registered === undefined
      ? await realpath(bound)
      : this.ctx.workspaceRegistry.environments.mainDirectory(registered.defaultEnvironmentId)
    const current = this.ctx.sessionController.workspaceGroupOf(agent.session)
    if (current?.path === path && current.role === 'orchestrator') return
    this.ctx.sessionController.appendWorkspaceGroup(agent.session, { path, role: 'orchestrator' })
  }
  /** Run one durable sidebar-group write for a Ticket's worker Session and record it for {@link idle} to await. */
  private queueTicketSession(ticket: Ticket): void {
    const task = this.presentTicketSession(ticket).catch((error: unknown) => {
      this.ctx.logger.warn('dsh-superagent: grouping ticket %s\'s Session failed: %s', ticket.id, String(error))
    })
    this.groupWrites.add(task)
    void task.finally(() => { this.groupWrites.delete(task) })
  }
  /**
   * Bring a Ticket worker Session's durable sidebar group up to date: the
   * repository Workspace, the ticket role marker, and the Ticket's merge
   * state. A loaded Session is written directly; an ended Ticket's cold
   * Session is resumed through DSH's Session controller, the same path the
   * panel uses to open it, because a record written before this presentation
   * existed must receive the hint too. The resumed Agent stays loaded, owned
   * by that controller.
   * @param ticket - Ticket whose worker Session is presented.
   * @returns whether a newer group was appended.
   */
  private async presentTicketSession(ticket: Ticket): Promise<boolean> {
    if (this.closing()) return false
    const sessionId = workerSessionId(ticket.id) as SessionId
    const live = this.ctx.agents.get(sessionId)
    if (live !== undefined) return await groupTicketSession(this.ctx, ticket, live.session)
    const resolved = await this.ctx.sessionController.resolveAgent(sessionId)
    if ('error' in resolved) return false
    return await groupTicketSession(this.ctx, ticket, resolved.agent.session)
  }
  /**
   * Group every recorded Ticket worker Session under its repository Workspace,
   * backfilling the Sessions recorded before this presentation existed. The
   * listing's projection values say which groups already match, so only stale
   * ones are rewritten, and only their cold Sessions resumed.
   * @returns how many Sessions received a newer group.
   */
  private async adoptTicketSessions(): Promise<number> {
    const listed = await this.ctx.sessionController.list({}, this.stopped.signal)
    const current = new Map<string, SessionWorkspaceGroup | null>()
    for (const item of listed.items) {
      const values = item.projections?.values
      if (values !== undefined && 'workspaceGroup' in values) current.set(item.sessionId, values.workspaceGroup ?? null)
    }
    let adopted = 0
    const registry = this.ctx.get('workspaceRegistry')
    if (registry === undefined) return 0
    for (const ticket of this.store.tickets.list()) {
      const workspace = await sessionGroupWorkspace(this.ctx, ticket, this.machine.repository)
      if (workspace === undefined) continue
      const desired = ticketSessionGroup(ticket, registry.environments.mainDirectory(workspace.defaultEnvironmentId))
      const existing = current.get(workerSessionId(ticket.id))
      if (existing?.path === desired.path && existing.role === desired.role && existing.merged === desired.merged
        && existing.outcome === desired.outcome) continue
      if (await this.presentTicketSession(ticket)) adopted++
    }
    return adopted
  }
  private async initialize(): Promise<void> {
    // Register management HTTP routes before setup completes so operators can fix setup problems in the UI.
    this.disposers.push(registerHttp(this.ctx, this.httpHost()))
    if (!await this.setup.run(this.store.settings())) {
      this.runtimeHealth.set({ ...health('paused', 'setupPending'), at: now() })
      return
    }
    this.sessions.install()
    this.executor.install()
    this.design.install()
    await this.sessions.ensure(this.masterId, this.master.cwd, this.master.title, 'orchestrator')
    // Backfill an existing orchestrator Session's durable sidebar group.
    this.queueOrchestratorGroup()
    await Promise.allSettled([...this.groupWrites])
    for (const id of this.settings.syncable()) await this.settings.sync(id).catch(() => { /* sync() records its failure in health. */ })
    // If stop() was called while awaiting setup, session creation, or policy sync, do not start background loops.
    if (this.closing()) return
    this.executor.resume()
    this.passes.start()
    this.effects.start()
    this.runtimeHealth.set({ state: 'ready', detail: 'Orchestrator is ready', at: now() })
    // A crash between an ending and its archive write leaves the archive behind; complete those records once at startup.
    void this.reconcileArchives().catch((error: unknown) => {
      this.ctx.logger.warn('dsh-superagent: completing archive records failed: %s', String(error))
    })
    // A push that failed earlier may have landed with a later merge or a history rewrite.
    void this.reconcilePushes().catch((error: unknown) => {
      this.ctx.logger.warn('dsh-superagent: reconciling recorded pushes failed: %s', String(error))
    })
    // Checkouts recorded before the sidebar presentation existed are linked now, without waiting for another launch.
    void this.adoptWorktrees().catch((error: unknown) => {
      this.ctx.logger.warn('dsh-superagent: presenting recorded ticket checkouts failed: %s', String(error))
    })
    // Worker Sessions recorded before the same presentation existed receive their durable sidebar group once.
    const adopted = this.adoptTicketSessions().catch((error: unknown) => {
      this.ctx.logger.warn('dsh-superagent: grouping recorded ticket Sessions failed: %s', String(error))
    })
    this.groupWrites.add(adopted)
    void adopted.finally(() => { this.groupWrites.delete(adopted) })
  }
  private httpHost(): HttpHost {
    const runtime = this
    const { store, sources, prompts, sessions, settings, engine, executor, health, machine, masterId, ready, sourceLinks, setup, passes } = this
    return { store, sources, prompts, sessions, settings, engine, executor, health, machine, masterId, ready, sourceLinks,
      revertTicket: id => runtime.revertTicket(id), pushTicket: id => runtime.pushTicket(id),
      dequeueMerges: ids => runtime.dequeueMerges(ids), retryMerges: ids => runtime.retryMerges(ids),
      mergeQueue: () => runtime.mergeQueue(),
      pauseMergeQueue: paused => runtime.pauseMergeQueue(paused),
      get deployment() { return setup.deployment },
      get setupProblem() { return setup.problem }, configured: () => setup.configured(), links: () => runtime.links(),
      orchestratorDirectory: () => runtime.orchestratorDirectory(),
      setOrchestratorDirectory: path => runtime.setOrchestratorDirectory(path),
      ticketEnvironment: ticket => runtime.ticketEnvironment(ticket),
      checkSetup: () => { setup.check() }, requestPass: () => { passes.request() }, models: () => this.ctx.modelController.catalog(),
      localRequest: input => createLocalRequest(runtime, input), localFollowup: input => createLocalFollowup(runtime, input),
      ticketDiff: id => runtime.ticketDiff(id), mergeTicket: (id, strategy) => runtime.mergeTicket(id, strategy),
      deleteThread: key => runtime.deleteThread(key),
      discardTicket: id => runtime.discardTicket(id), rebaseTicket: id => runtime.rebaseTicket(id), checkTicket: id => runtime.checkTicket(id),
      cancelAutoMerge: id => runtime.cancelAutoMerge(id),
      linkTicket: (id, reference, linked) => runtime.linkTicket(id, reference, linked),
      blockTicket: (id, reference, blocked, start) => runtime.blockTicket(id, reference, blocked, start),
      importHandoff: input => runtime.importHandoff(input),
      handoffDispatches: feature => runtime.handoffDispatches(feature),
      revokeHandoffDispatch: feature => runtime.revokeHandoffDispatch(feature),
      authorizeHandoffDispatch: feature => runtime.authorizeHandoffDispatch(feature),
      addNote: (id, input) => runtime.addNote(id, input), removeNote: (id, noteId) => runtime.removeNote(id, noteId),
      resolveNote: (id, noteId, resolved) => runtime.resolveNote(id, noteId, resolved),
      resolveAllNotes: (id, resolved) => runtime.resolveAllNotes(id, resolved),
      replyToNote: (id, noteId, text) => runtime.replyToNote(id, noteId, text),
      handbackTicket: (id, input) => runtime.handbackTicket(id, input),
      reviewTicket: (id, decision, note) => runtime.reviewTicket(id, decision, note),
      notifications: () => runtime.notifications(), readNotification: id => runtime.readNotification(id),
      readAllNotifications: () => runtime.readAllNotifications(),
      editRequest: (id, text) => runtime.editRequest(id, text),
      setTags: (id, tags) => runtime.setTags(id, tags),
      cleanupTicket: id => runtime.cleanupTicket(id), renameTicket: (id, title) => runtime.renameTicket(id, title),
      approveTicket: id => runtime.approveTicket(id) }
  }
  /** Idempotent stop; concurrent or repeated calls share the same shutdown promise. */
  stop(): Promise<void> { return this.stopping ??= this.shutdown() }
  private async shutdown(): Promise<void> {
    this.closingFlag = true; const passes = this.passes.stop(); this.stopped.abort()
    try {
      this.assessor.stop()
      const ids = [this.masterId, ...this.store.tickets.list().map(ticket => workerSessionId(ticket.id))]
      const agents = ids.map(id => this.ctx.agents.get(id as SessionId)).filter((agent): agent is Agent => agent !== undefined)
      for (const agent of agents) agent.cancel({ kind: 'user' }, { keepInbox: true })
      await Promise.allSettled([passes, this.effects.drain(), ...agents.map(agent => agent.whenIdle())])
      // The workers' jobs and subagents stop too: their ends would start worker turns without the tool limits released below.
      await this.executor.shutdown()
      this.executor.dispose()
      this.design.dispose()
      this.sessions.dispose()
      for (const dispose of this.disposers.reverse()) dispose()
      await this.ctx.sessionPersistence.flush()
    } finally {
      // Close the database before releasing the directory lock so another process cannot open the database mid-write; a compromised lock may already be released.
      this.setup.restore()
      try { this.store.close() } finally {
        const unreleased = (error: unknown) => { this.ctx.logger.warn('dsh-superagent could not release its state directory lock: %s',
          String(error)) }
        await this.releaseLock?.().catch(unreleased)
      }
    }
  }
}
