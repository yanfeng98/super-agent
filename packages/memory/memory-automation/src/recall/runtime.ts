/**
 * Read-only recall sidecar runtime: bounded session-event capture, lexical
 * candidate gating for the current workspace and up to three recently touched
 * read-only projects, wake leases and cooldown, internal model judgement, gate
 * revalidation, safe delivery, and bounded local wake records.
 *
 * @module @deepseek-ai/dsh-memory-automation/recall/runtime
 */

import { isAbsolute, relative, resolve as resolvePath } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent'
import { resolveModelChoiceSelection } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { RequestMessage, UserMessage } from '@deepseek-ai/dsh-llm'
import type { MemoryIdentity, ResolvedConfig } from '@deepseek-ai/dsh-memory'
import type { MemoryReminderSource } from '@deepseek-ai/dsh-memory-session'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import type { PostToolDecision, ToolExecution, ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import type { ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import type {} from '@deepseek-ai/dsh-working-directory'
import type {} from '@deepseek-ai/dsh-compaction'
import type {} from '@deepseek-ai/dsh-fs'
import type {} from '@deepseek-ai/dsh-session-projection'
import { planRecallQuery, rankRecallCandidates } from './candidates.ts'
import type { RecallCandidate } from './candidates.ts'
import { RecallEventStream } from './events.ts'
import { validateRecallObservation } from './gate.ts'
import {
  RECALL_JUDGE_SYSTEM_PROMPT,
  RecallJudgeError,
  runRecallJudge,
} from './judge.ts'
import type { RecallJudgeEnvelope, RecallJudgeModel } from './judge.ts'
import {
  memoryRecallLedgerProjectionDefinition,
  recallDeliveredTimes,
  recallLedgerKey,
  recallShownKeys,
} from './ledger.ts'
import type { MemoryRecallLedgerState } from './ledger.ts'
import { appendRecallWakeRecord } from './records.ts'
import type { RecallWakeRecordInput, RecallWakeStatus, RecallWakeUsage } from './records.ts'
import { formatRecallNotePath, splitRecallLedgerKey } from './paths.ts'
import type { RecallNoteRef } from './paths.ts'
import { renderRecallReminder } from './render.ts'
import { decideRecallWake } from './policy.ts'
import { RecallWakeSlots } from './slots.ts'
import type { RecallWakeLease } from './slots.ts'

/** Maximum recently touched other projects contributing read-only recall candidates. */
const MAX_TOUCHED_PROJECTS = 3

/** Model-facing tool names whose successful calls can touch another project. */
const FIRST_PARTY_FILE_TOOLS: ReadonlySet<string> = new Set(['read', 'edit', 'write'])

/** One accepted reminder waiting for a safe delivery boundary. */
interface PendingReminder {
  readonly identity: string
  readonly path: string
  readonly key: string
  readonly observation: string
  readonly acceptedAt: number
}

/** Reason an in-flight wake was aborted by its owner. */
type RecallAbortKind = 'timeout' | 'closed' | 'compaction'

interface RecallAbortReason {
  readonly kind: RecallAbortKind
}

interface TouchedProject {
  readonly identity: MemoryIdentity
  readonly seq: number
}

interface InFlightWake {
  readonly controller: AbortController
  promise: Promise<void>
  readonly startedAt: number
  lease?: RecallWakeLease | undefined
  abortKind?: RecallAbortKind | undefined
}

interface RecallSidecar {
  readonly sessionId: string
  readonly session: Session
  cwd: string
  identity?: MemoryIdentity
  readonly stream: RecallEventStream
  readonly candidates: Map<string, RecallCandidate>
  readonly judged: Set<string>
  readonly rejected: Map<string, RecallNoteRef>
  readonly touchedProjects: Map<string, TouchedProject>
  touchSeq: number
  pendingReminders: PendingReminder[]
  judgeMessages: RequestMessage[]
  judgeCursor: number
  taskSummary: string
  lastUserPrompt: string
  localShown: Set<string>
  failureStreak: number
  backoffAttempt: number
  backoffUntil: number
  backoffTimer?: ReturnType<typeof setTimeout> | undefined
  inFlight?: InFlightWake | undefined
  pendingEvaluation: boolean
  chain: Promise<void>
  closed: boolean
}

/** User-visible recall notice kinds issued through the automation state. */
export type RecallNoticeKind = 'inherited-cost' | 'recall-config' | 'recall-gate'

/** Callback issuing one deduplicated user-visible notice. */
export interface RecallNoticeInput {
  readonly cwd: string
  readonly sessionId: string
  readonly kind: RecallNoticeKind
  readonly text: string
}

/** Runtime collaborators owned by the automation service. */
export interface RecallRuntimeOptions {
  /** Credential-masking callback. */
  readonly mask: (text: string) => string
  /** Whether a repository path is reserved under system/. */
  readonly isSystemPath: (path: string) => boolean
  /** Issue one one-time user-visible notice; never throws into recall. */
  readonly issueNotice: (input: RecallNoticeInput) => Promise<void>
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function codePointSlice(text: string, max: number): string {
  const points = Array.from(text)
  return points.length <= max ? text : points.slice(0, max).join('')
}

function textFromContent(content: readonly { readonly type: string; readonly text?: string }[]): string {
  const parts: string[] = []
  for (const block of content) {
    if (block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
  }
  return parts.join('\n').trim()
}

function isTopLevelSession(session: Pick<Session, 'header'>): boolean {
  const { origin, delegationDepth } = session.header
  if (origin === 'subagent' || origin === 'side' || origin === 'rewind') return false
  return delegationDepth === undefined || delegationDepth === 0
}

function deterministicJitter(seed: string): number {
  let hash = 0x811c9dc5
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return (hash % 1001) / 1001 * 0.25
}

function messageChars(messages: readonly RequestMessage[]): number {
  let chars = 0
  for (const message of messages) {
    const blocks = message.content
    for (const block of blocks) {
      if (block.type === 'text') chars += block.text.length
      else if (block.type === 'tool-call') chars += block.name.length + block.arguments.length
      else {
        try {
          chars += JSON.stringify(block).length
        } catch (_serializeError) {
          chars += 0
        }
      }
    }
  }
  return chars
}

/** Per-session read-only recall sidecars attached to one automation runtime. */
export class RecallRuntime {
  private readonly sidecars = new Map<string, RecallSidecar>()
  private readonly disposers: Array<() => void> = []
  private readonly wakeSlotsByIdentity = new Map<string, RecallWakeSlots>()
  private ledgerHandle: ProjectionHandle<MemoryRecallLedgerState> | undefined
  private disposed = false

  /**
   * @param ctx - plugin context carrying the memory service and optional session services.
   * @param options - masking, system-path, and notice collaborators.
   */
  constructor(
    private readonly ctx: Context,
    private readonly options: RecallRuntimeOptions,
  ) {}

  private get config(): ResolvedConfig {
    return this.ctx.memory.config
  }

  private wakeSlotsFor(identity: MemoryIdentity): RecallWakeSlots {
    const existing = this.wakeSlotsByIdentity.get(identity.id)
    if (existing !== undefined) return existing
    const slots = new RecallWakeSlots(
      identity.runtimePath,
      this.config.recallWakeConcurrency,
      this.config.recallWakeHardCapMs,
    )
    this.wakeSlotsByIdentity.set(identity.id, slots)
    return slots
  }

  /**
   * Register the shown-ledger projection and install session/agent listeners.
   * Recall stays inactive when session projections are unavailable.
   */
  async start(): Promise<void> {
    const projections = this.ctx.get('sessionProjections')
    if (projections === undefined) return
    this.ledgerHandle = await projections.register(memoryRecallLedgerProjectionDefinition)
    this.disposers.push(this.ctx.on('session/event', (session, event) => {
      this.onSessionEvent(session, event)
    }))
    this.disposers.push(this.ctx.on('session/disposed', (session) => {
      this.closeSidecar(String(session.id))
    }))
    this.disposers.push(this.ctx.on('agent/disposed', ({ agent }) => {
      this.closeSidecar(String(agent.session.id))
    }))
    this.disposers.push(this.ctx.on('agent/pre-step', async ({ agent, messages, step }, next) => {
      return this.onPreStep(agent, messages, step, next)
    }))
    this.disposers.push(this.ctx.on('tools/post-execute', async (exec, result, next) => {
      return this.onPostToolExecute(exec, result, next)
    }))
  }

  /** Abort in-flight judges, release wake leases, clear timers, and drop all process-local sidecars. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const dispose of this.disposers.splice(0)) {
      try {
        dispose()
      } catch (_disposeError) {
        // Cordis fiber disposal may have already detached this listener.
      }
    }
    for (const sidecar of this.sidecars.values()) this.closeSidecar(sidecar.sessionId, false)
    this.sidecars.clear()
  }

  private maskText(text: string): string {
    try {
      return this.options.mask(text)
    } catch (_inactiveContext) {
      return text
    }
  }

  private isClosed(sidecar: RecallSidecar): boolean {
    return sidecar.closed
  }

  private isStopped(sidecar: RecallSidecar): boolean {
    return sidecar.closed || this.disposed
  }

  private warn(message: string): void {
    const redacted = this.maskText(message)
    try {
      this.ctx.logger.warn(`memory recall: ${redacted}`)
    } catch (_inactiveContext) {
      // The runtime may log a teardown diagnostic after its context became inactive.
    }
  }

  private cwdOf(session: Session): string | undefined {
    try {
      return this.ctx.get('workingDirectory')?.get(session)
    } catch (error) {
      this.warn(`session directory unavailable: ${errorMessage(error)}`)
      return undefined
    }
  }

  private agentOf(session: Session): Agent | undefined {
    return this.ctx.get('agents')?.get(session.id)
  }

  private isActive(session: Session): boolean {
    const agent = this.agentOf(session)
    return agent !== undefined && agent.status === 'running'
  }

  private ledgerState(sidecar: RecallSidecar): MemoryRecallLedgerState {
    if (this.ledgerHandle === undefined) return { entries: [] }
    return this.ledgerHandle.stateOf(sidecar.session)
  }

  private shownKeySet(sidecar: RecallSidecar): Set<string> {
    const shown = recallShownKeys(this.ledgerState(sidecar))
    for (const key of sidecar.localShown) shown.add(key)
    return shown
  }

  private ensureSidecar(session: Session, cwd: string): RecallSidecar {
    const sessionId = String(session.id)
    const existing = this.sidecars.get(sessionId)
    if (existing !== undefined) {
      existing.cwd = cwd
      return existing
    }
    const sidecar: RecallSidecar = {
      sessionId,
      session,
      cwd,
      stream: new RecallEventStream({
        userPromptChars: this.config.recallUserPromptChars,
        assistantTextChars: this.config.recallAssistantTextChars,
        toolArgsChars: this.config.recallToolArgsChars,
        toolResultChars: this.config.recallToolResultChars,
        retainedEvents: this.config.recallRetainedEvents,
        summaryChars: this.config.recallSummaryChars,
      }),
      candidates: new Map(),
      judged: new Set(),
      rejected: new Map(),
      touchedProjects: new Map(),
      touchSeq: 0,
      pendingReminders: [],
      judgeMessages: [],
      judgeCursor: -1,
      taskSummary: '',
      lastUserPrompt: '',
      localShown: new Set(),
      failureStreak: 0,
      backoffAttempt: 0,
      backoffUntil: 0,
      pendingEvaluation: false,
      chain: Promise.resolve(),
      closed: false,
    }
    this.sidecars.set(sessionId, sidecar)
    return sidecar
  }

  private closeSidecar(sessionId: string, remove = true): void {
    const sidecar = this.sidecars.get(sessionId)
    if (sidecar === undefined) return
    sidecar.closed = true
    sidecar.pendingReminders = []
    sidecar.candidates.clear()
    sidecar.touchedProjects.clear()
    sidecar.failureStreak = 0
    if (sidecar.backoffTimer !== undefined) {
      clearTimeout(sidecar.backoffTimer)
      sidecar.backoffTimer = undefined
    }
    const inFlight = sidecar.inFlight
    if (inFlight !== undefined) {
      inFlight.abortKind = 'closed'
      inFlight.controller.abort({ kind: 'closed' } satisfies RecallAbortReason)
      const lease = inFlight.lease
      if (lease !== undefined) void lease.release().catch(() => undefined)
    }
    if (remove) this.sidecars.delete(sessionId)
  }

  private enqueue(sidecar: RecallSidecar, task: () => void | Promise<void>): Promise<void> {
    const run = sidecar.chain.then(async () => {
      if (sidecar.closed || this.disposed) return
      try {
        await task()
      } catch (error) {
        this.warn(`sidecar task failed: ${errorMessage(error)}`)
      }
    })
    sidecar.chain = run.then(() => undefined, () => undefined)
    return run
  }

  private onSessionEvent(session: Session, event: SessionEvent): void {
    if (this.disposed || !isTopLevelSession(session)) return
    if (event.type === 'compaction/end') {
      if (event.data.error === undefined) this.handleCompaction(session)
      return
    }
    if (event.type === 'user/message') {
      if (event.data.source.kind !== 'user') return
      const cwd = this.cwdOf(session)
      if (cwd === undefined) return
      const sidecar = this.ensureSidecar(session, cwd)
      const text = textFromContent(event.data.content)
      const pushed = sidecar.stream.push(event.seq, 'user', text, value => this.maskText(value))
      sidecar.lastUserPrompt = codePointSlice(this.maskText(text), this.config.recallUserPromptChars)
      sidecar.taskSummary = codePointSlice(sidecar.lastUserPrompt, 1_000)
      void this.enqueue(sidecar, async () => {
        await this.onArrival(sidecar, { kind: 'prompt', userText: pushed.text })
      })
      return
    }
    if (event.type === 'assistant/message') {
      const sidecar = this.sidecars.get(String(session.id))
      if (sidecar === undefined) return
      const text = textFromContent(event.data.message.content)
      sidecar.stream.push(event.seq, 'assistant', text, value => this.maskText(value))
      return
    }
    if (event.type === 'tool/call') {
      const cwd = this.cwdOf(session)
      if (cwd === undefined) return
      const sidecar = this.ensureSidecar(session, cwd)
      const text = `${event.data.name} ${event.data.arguments}`
      const pushed = sidecar.stream.push(event.seq, 'tool_call', text, value => this.maskText(value))
      const userText = sidecar.lastUserPrompt
      void this.enqueue(sidecar, async () => {
        await this.onArrival(sidecar, { kind: 'tool-call', userText, toolText: pushed.text })
      })
      return
    }
    if (event.type === 'tool/result') {
      const sidecar = this.sidecars.get(String(session.id))
      if (sidecar === undefined) return
      const text = textFromContent(event.data.message.content)
      sidecar.stream.push(event.seq, 'tool_result', text, value => this.maskText(value))
      void this.enqueue(sidecar, () => {
        this.evaluateWake(sidecar)
      })
    }
  }

  private handleCompaction(session: Session): void {
    const sidecar = this.sidecars.get(String(session.id))
    if (sidecar === undefined) return
    sidecar.pendingReminders = []
    // Only committed reminders belong to the shown ledger; dropped pending ones must be recallable again.
    sidecar.localShown = new Set(recallShownKeys(this.ledgerState(sidecar)))
    const inFlight = sidecar.inFlight
    if (inFlight !== undefined) {
      inFlight.abortKind = 'compaction'
      inFlight.controller.abort({ kind: 'compaction' } satisfies RecallAbortReason)
    }
  }

  private async onArrival(
    sidecar: RecallSidecar,
    input: { readonly kind: 'prompt' | 'tool-call'; readonly userText: string; readonly toolText?: string },
  ): Promise<void> {
    if (sidecar.closed) return
    if (sidecar.inFlight !== undefined) sidecar.pendingEvaluation = true
    await this.collectCandidates(sidecar, input)
  }

  private pathInsideRoot(root: string, path: string): boolean {
    const rel = relative(resolvePath(root), resolvePath(path))
    return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
  }

  private async recordTouchedProject(sidecar: RecallSidecar, touchedPath: string): Promise<boolean> {
    if (this.isStopped(sidecar)) return false
    let currentIdentity = sidecar.identity
    try {
      currentIdentity = currentIdentity ?? await this.ctx.memory.resolveIdentity(sidecar.cwd)
      sidecar.identity = currentIdentity
      if (this.pathInsideRoot(currentIdentity.id, touchedPath)
        || this.pathInsideRoot(sidecar.cwd, touchedPath)) return false
      const identity = await this.ctx.memory.resolveTouchedProject(touchedPath)
      if (identity === null || identity.id === currentIdentity.id || this.isStopped(sidecar)) return false
      this.noteTouchedProject(sidecar, identity)
      return true
    } catch (error) {
      this.warn(`touched project detection skipped: ${errorMessage(error)}`)
      return false
    }
  }

  private noteTouchedProject(sidecar: RecallSidecar, identity: MemoryIdentity): void {
    sidecar.touchSeq += 1
    sidecar.touchedProjects.delete(identity.id)
    sidecar.touchedProjects.set(identity.id, { identity, seq: sidecar.touchSeq })
    while (sidecar.touchedProjects.size > MAX_TOUCHED_PROJECTS) {
      const oldest = sidecar.touchedProjects.keys().next().value
      if (oldest === undefined) break
      sidecar.touchedProjects.delete(oldest)
      const prefix = `${oldest}\0`
      for (const key of [...sidecar.candidates.keys()]) {
        if (key.startsWith(prefix)) sidecar.candidates.delete(key)
      }
    }
  }

  private recentTouchedProjects(sidecar: RecallSidecar): TouchedProject[] {
    return [...sidecar.touchedProjects.values()].reverse().slice(0, MAX_TOUCHED_PROJECTS)
  }

  private maskedNotes(notes: readonly { readonly path: string; readonly description: string; readonly body: string }[]) {
    return notes.map(note => ({
      path: this.maskText(note.path),
      description: this.maskText(note.description),
      body: this.maskText(note.body),
    }))
  }

  private async collectCandidates(
    sidecar: RecallSidecar,
    input: { readonly kind: 'prompt' | 'tool-call'; readonly userText: string; readonly toolText?: string },
  ): Promise<void> {
    if (this.isStopped(sidecar)) return
    const cwd = sidecar.cwd
    let snapshot
    try {
      snapshot = await this.ctx.memory.snapshot(cwd)
    } catch (error) {
      // Candidate retrieval fails open: log and skip recall for this arrival.
      this.warn(`candidate retrieval skipped: ${errorMessage(error)}`)
      return
    }
    if (this.isClosed(sidecar)) return
    sidecar.identity = snapshot.identity
    const plan = planRecallQuery({
      ...input.kind === 'prompt'
        ? { userText: input.userText }
        : { userText: input.userText, toolText: input.toolText ?? '' },
    }, {
      maxUserTerms: this.config.recallMaxUserTerms,
      maxToolTerms: this.config.recallMaxToolTerms,
    })
    const shown = this.shownKeySet(sidecar)
    const excludeKeys = new Set<string>([...shown, ...sidecar.judged])
    for (const reminder of sidecar.pendingReminders) excludeKeys.add(reminder.key)
    const transcriptText = sidecar.stream.transcriptText()
    const addCandidates = (
      identityId: string,
      notes: readonly { readonly path: string; readonly description: string; readonly body: string }[],
    ): void => {
      const ranked = rankRecallCandidates({
        notes: this.maskedNotes(notes),
        plan,
        identity: identityId,
        excludeKeys,
        transcriptText,
        isSystemPath: this.options.isSystemPath,
      })
      for (const candidate of ranked) {
        const key = recallLedgerKey(identityId, candidate.path)
        if (excludeKeys.has(key)) continue
        sidecar.candidates.set(key, candidate)
      }
    }
    addCandidates(snapshot.identity.id, snapshot.notes)
    for (const touched of this.recentTouchedProjects(sidecar)) {
      if (this.isStopped(sidecar)) return
      if (!sidecar.touchedProjects.has(touched.identity.id)) continue
      let externalSnapshot
      try {
        externalSnapshot = await this.ctx.memory.snapshotByIdentity(touched.identity.id)
      } catch (error) {
        // One unreadable external repository must not block current-workspace recall.
        this.warn(`touched project candidate retrieval skipped: ${errorMessage(error)}`)
        continue
      }
      if (this.isStopped(sidecar)) return
      if (!sidecar.touchedProjects.has(touched.identity.id)) continue
      addCandidates(touched.identity.id, externalSnapshot.notes)
    }
    this.evaluateWake(sidecar)
  }

  private sortedCandidates(sidecar: RecallSidecar, identity: string): Array<{
    key: string
    path: string
    external: boolean
    candidate: RecallCandidate
  }> {
    const entries: Array<{ key: string; candidate: RecallCandidate }> = []
    for (const [key, candidate] of sidecar.candidates) entries.push({ key, candidate })
    entries.sort((left, right) => right.candidate.score - left.candidate.score
      || left.candidate.path.localeCompare(right.candidate.path)
      || left.candidate.identity.localeCompare(right.candidate.identity))
    return entries.map(entry => ({
      key: entry.key,
      path: entry.candidate.path,
      external: entry.candidate.identity !== identity,
      candidate: entry.candidate,
    }))
  }

  private evaluateWake(sidecar: RecallSidecar): void {
    if (sidecar.closed || this.disposed) return
    if (sidecar.inFlight !== undefined) {
      sidecar.pendingEvaluation = true
      return
    }
    if (this.ledgerHandle === undefined) return
    const identity = sidecar.identity
    if (identity === undefined) return
    if (this.config.recallMaxCandidates <= 0) return
    const now = Date.now()
    if (sidecar.backoffUntil > now) {
      this.scheduleBackoffTimer(sidecar, sidecar.backoffUntil - now)
      return
    }
    const candidates = this.sortedCandidates(sidecar, identity.id)
    if (candidates.length === 0) return
    const ledger = this.ledgerState(sidecar)
    const shown = recallShownKeys(ledger)
    for (const key of sidecar.localShown) shown.add(key)
    const pendingKeys = new Set(sidecar.pendingReminders.map(reminder => reminder.key))
    const decision = decideRecallWake({
      now,
      candidates: candidates.map(entry => ({ key: entry.key, path: entry.path, external: entry.external })),
      judged: sidecar.judged,
      shown,
      pendingReminderKeys: pendingKeys,
      deliveredTimes: recallDeliveredTimes(ledger),
      pendingAcceptedTimes: sidecar.pendingReminders.map(reminder => reminder.acceptedAt),
      cooldownMs: this.config.recallCooldownMs,
      wakesPerWindow: this.config.recallWakesPerWindow,
      maxCandidates: this.config.recallMaxCandidates,
      maxExternalCandidates: Math.floor(this.config.recallMaxCandidates / 2),
    })
    if (decision.kind !== 'wake') return
    const chosen = decision.candidates.map((item) => {
      const candidate = sidecar.candidates.get(item.key)
      if (candidate === undefined) throw new Error(`recall candidate "${item.path}" disappeared`)
      return candidate
    })
    this.startWake(sidecar, identity, chosen)
  }

  private startWake(sidecar: RecallSidecar, identity: MemoryIdentity, chosen: readonly RecallCandidate[]): void {
    const controller = new AbortController()
    const startedAt = Date.now()
    const inFlight: InFlightWake = { controller, promise: Promise.resolve(), startedAt }
    sidecar.inFlight = inFlight
    inFlight.promise = this.runWake(sidecar, identity, chosen, controller, startedAt, inFlight)
    void inFlight.promise.catch((error: unknown) => {
      this.warn(`wake failed: ${errorMessage(error)}`)
    }).finally(() => {
      if (sidecar.inFlight === inFlight) sidecar.inFlight = undefined
      if (!sidecar.closed && !this.disposed && sidecar.pendingEvaluation) {
        sidecar.pendingEvaluation = false
        // A wake finishing after the session became idle must not start another judge call;
        // its pending candidates wait for the next active arrival.
        if (this.isActive(sidecar.session)) {
          void this.enqueue(sidecar, () => {
            this.evaluateWake(sidecar)
          })
        }
      }
    })
  }

  private backoffDelay(attempts: number, seed: string): number {
    const exponent = Math.max(0, attempts - 1)
    const base = Math.min(this.config.recallBackoffMaxMs, this.config.recallBackoffBaseMs * 2 ** exponent)
    const delay = Math.round(base * (1 + deterministicJitter(`${seed}:${attempts}`)))
    return Math.min(this.config.recallBackoffMaxMs, Math.max(this.config.recallBackoffBaseMs, delay))
  }

  private scheduleBackoffTimer(sidecar: RecallSidecar, delayMs: number): void {
    if (sidecar.closed || this.disposed) return
    if (sidecar.backoffTimer !== undefined) return
    const timer = setTimeout(() => {
      sidecar.backoffTimer = undefined
      if (sidecar.closed || this.disposed) return
      if (!this.isActive(sidecar.session)) return
      void this.enqueue(sidecar, () => {
        this.evaluateWake(sidecar)
      })
    }, Math.max(1, delayMs))
    timer.unref()
    sidecar.backoffTimer = timer
  }

  private scheduleBackoff(sidecar: RecallSidecar): void {
    sidecar.backoffAttempt += 1
    const delay = this.backoffDelay(sidecar.backoffAttempt, sidecar.sessionId)
    sidecar.backoffUntil = Date.now() + delay
    this.scheduleBackoffTimer(sidecar, delay)
  }

  private async issueNotice(sidecar: RecallSidecar, kind: RecallNoticeKind, text: string): Promise<void> {
    try {
      await this.options.issueNotice({
        cwd: sidecar.cwd,
        sessionId: sidecar.sessionId,
        kind,
        text,
      })
    } catch (error) {
      this.warn(`notice could not be recorded: ${errorMessage(error)}`)
    }
  }

  private async captureModel(sidecar: RecallSidecar): Promise<RecallJudgeModel> {
    const dedicated = this.config.memoryModel
    if (dedicated !== undefined) {
      return {
        source: 'dedicated',
        provider: dedicated.provider,
        model: dedicated.model,
        ...dedicated.reasoningEffort === undefined ? {} : { reasoningEffort: dedicated.reasoningEffort },
      }
    }
    const agent = this.agentOf(sidecar.session)
    const current = agent?.model.current()
    const selection = current === undefined
      ? undefined
      : resolveModelChoiceSelection(current, id => this.ctx.get('llm')?.getFallbackChain(id))
    if (selection !== undefined) {
      return {
        source: 'inherited',
        provider: selection.provider,
        model: selection.model,
        ...selection.reasoningEffort === undefined ? {} : { reasoningEffort: String(selection.reasoningEffort) },
      }
    }
    const header = sidecar.session.requestHeader()?.config
    if (header !== undefined && header.provider !== '' && header.model !== '') {
      return {
        source: 'inherited',
        provider: header.provider,
        model: header.model,
        ...header.reasoningEffort === undefined ? {} : { reasoningEffort: String(header.reasoningEffort) },
      }
    }
    const events = await sidecar.session.readEvents()
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const event = events[index]
      if (event === undefined) continue
      if (event.type === 'model/selection') {
        return {
          source: 'inherited',
          provider: event.data.provider,
          model: event.data.model,
          ...event.data.reasoningEffort === undefined ? {} : { reasoningEffort: String(event.data.reasoningEffort) },
        }
      }
      if (event.type === 'request/header') {
        const config = event.data.header.config
        if (config.provider !== '' && config.model !== '') {
          return {
            source: 'inherited',
            provider: config.provider,
            model: config.model,
            ...config.reasoningEffort === undefined ? {} : { reasoningEffort: String(config.reasoningEffort) },
          }
        }
      }
    }
    return { source: 'inherited' }
  }

  private buildEnvelope(
    sidecar: RecallSidecar,
    chosen: readonly RecallCandidate[],
    kind: 'seed' | 'wake' | 'reseed',
    currentIdentity: string,
  ): { envelope: RecallJudgeEnvelope; cursor: number } {
    const cursor = sidecar.stream.cursor()
    const shownLabels: string[] = []
    const seenShown = new Set<string>()
    const addShown = (ref: RecallNoteRef): void => {
      const label = formatRecallNotePath(ref, currentIdentity)
      if (seenShown.has(label)) return
      seenShown.add(label)
      shownLabels.push(label)
    }
    for (const entry of this.ledgerState(sidecar).entries) {
      addShown({ identity: entry.identity, path: entry.path })
    }
    for (const key of sidecar.localShown) {
      const ref = splitRecallLedgerKey(key)
      if (ref !== null) addShown(ref)
    }
    const rejectedLabels: string[] = []
    const seenRejected = new Set<string>()
    for (const ref of sidecar.rejected.values()) {
      const label = formatRecallNotePath(ref, currentIdentity)
      if (seenRejected.has(label)) continue
      seenRejected.add(label)
      rejectedLabels.push(label)
    }
    const shownPaths = shownLabels.slice(0, 50)
    const rejectedPaths = rejectedLabels.slice(0, 50)
    const boundedChosen = chosen.map(candidate => ({
      ...candidate,
      description: codePointSlice(candidate.description, 400),
    }))
    const envelope: RecallJudgeEnvelope = kind === 'wake'
      ? {
        kind,
        events: sidecar.stream.eventsSince(sidecar.judgeCursor),
        candidates: boundedChosen,
        shownPaths,
        rejectedPaths: [],
        taskSummary: sidecar.taskSummary,
        lastCursor: sidecar.judgeCursor,
      }
      : {
        kind,
        summary: sidecar.stream.summary(),
        events: sidecar.stream.recent(),
        candidates: boundedChosen,
        shownPaths,
        rejectedPaths,
        taskSummary: sidecar.taskSummary,
        lastCursor: cursor,
      }
    return { envelope, cursor }
  }

  private estimateTokens(messages: readonly RequestMessage[]): number {
    return Math.ceil((RECALL_JUDGE_SYSTEM_PROMPT.length + messageChars(messages)) / 4)
  }

  private async recordWake(
    sidecar: RecallSidecar,
    identity: MemoryIdentity,
    input: Pick<RecallWakeRecordInput, 'status' | 'reason' | 'provider' | 'model' | 'cursorFrom' | 'cursorTo'
      | 'toolCalls' | 'elapsedMs' | 'waitMs' | 'usage' | 'paths' | 'candidateCount'>,
  ): Promise<void> {
    try {
      const workspacePaths = [
        sidecar.cwd,
        identity.id,
        identity.repositoryPath,
        identity.runtimePath,
        ...[...sidecar.touchedProjects.values()].flatMap(touched => [
          touched.identity.id,
          touched.identity.repositoryPath,
          touched.identity.runtimePath,
        ]),
      ]
      await appendRecallWakeRecord(identity.runtimePath, input, value => this.maskText(value), workspacePaths)
    } catch (error) {
      this.warn(`wake record could not be appended: ${errorMessage(error)}`)
    }
  }

  private async runWake(
    sidecar: RecallSidecar,
    identity: MemoryIdentity,
    chosen: readonly RecallCandidate[],
    controller: AbortController,
    startedAt: number,
    inFlight: InFlightWake,
  ): Promise<void> {
    const signal = controller.signal
    const cursorFrom = sidecar.judgeCursor
    const cursorTo = sidecar.stream.cursor()
    const candidateCount = chosen.length
    let waitMs = 0
    let lease: RecallWakeLease | undefined
    let model: RecallJudgeModel | undefined
    let usage: RecallWakeUsage = {}
    let toolCalls = 0
    const metrics: { toolCalls: number; usage: RecallWakeUsage } = { toolCalls: 0, usage: {} }
    let timeoutTimer: ReturnType<typeof setTimeout> | undefined
    const paths = chosen.map(candidate => candidate.path)
    const record = async (
      status: RecallWakeStatus,
      reason: string | undefined,
      extra: Partial<Pick<RecallWakeRecordInput, 'usage' | 'paths' | 'toolCalls'>> = {},
    ): Promise<void> => {
      await this.recordWake(sidecar, identity, {
        status,
        ...reason === undefined ? {} : { reason },
        ...model?.provider === undefined ? {} : { provider: model.provider },
        ...model?.model === undefined ? {} : { model: model.model },
        cursorFrom: Math.max(-1, cursorFrom),
        cursorTo: Math.max(-1, cursorTo),
        toolCalls: extra.toolCalls ?? toolCalls,
        elapsedMs: Date.now() - startedAt,
        waitMs,
        ...extra.usage === undefined ? {} : { usage: extra.usage },
        paths: extra.paths ?? paths,
        candidateCount,
      })
    }
    try {
      const admissionStarted = Date.now()
      const acquired = await this.wakeSlotsFor(identity).acquire(this.config.recallSlotWaitMs, signal)
      if (acquired === null) {
        waitMs = Date.now() - admissionStarted
        await record('slot_busy', `no recall wake slot became free within ${this.config.recallSlotWaitMs}ms`)
        return
      }
      lease = acquired
      inFlight.lease = acquired
      waitMs = acquired.waitMs
      const deadline = Math.min(
        Date.now() + this.config.recallWakeDeadlineMs,
        admissionStarted + this.config.recallWakeHardCapMs,
      )
      timeoutTimer = setTimeout(() => {
        inFlight.abortKind = 'timeout'
        controller.abort({ kind: 'timeout' } satisfies RecallAbortReason)
      }, Math.max(1, deadline - Date.now()))
      timeoutTimer.unref()

      model = await this.captureModel(sidecar)
      signal.throwIfAborted()
      if (model.provider === undefined || model.model === undefined) {
        const reason = model.source === 'inherited'
          ? 'no session model selection is available for memory recall'
          : 'dedicated memory model configuration is incomplete for memory recall'
        await this.issueNotice(sidecar, 'recall-config',
          `Memory recall is unavailable: ${reason} Configure a working memory model or session provider; recall recovers on the next prompt.`)
        await record('model_unavailable', reason)
        this.scheduleBackoff(sidecar)
        return
      }
      const degradation = await this.ctx.memory.checkModelAvailable(
        model.provider,
        model.model,
        model.reasoningEffort,
        signal,
      )
      signal.throwIfAborted()
      if (degradation !== null) {
        await this.issueNotice(sidecar, 'recall-config',
          `Memory recall is unavailable: ${degradation} Update the memory model configuration or provider; recall recovers on the next prompt.`)
        await record('model_unavailable', degradation)
        this.scheduleBackoff(sidecar)
        return
      }
      if (model.source === 'inherited') {
        await this.issueNotice(sidecar, 'inherited-cost',
          `Background memory work is using the inherited session model ${model.provider}/${model.model}. These background calls may add model usage.`)
      }
      signal.throwIfAborted()

      const contextThreshold = this.config.recallContextBudgetTokens * this.config.recallReseedFraction
      const summary = sidecar.stream.summary()
      const foldedMissed = summary !== null && summary.toSeq > sidecar.judgeCursor
      const overBudget = sidecar.judgeMessages.length > 0
        && this.estimateTokens(sidecar.judgeMessages) >= contextThreshold
      let messages = sidecar.judgeMessages
      let kind: 'seed' | 'wake' | 'reseed'
      if (messages.length === 0) kind = 'seed'
      else if (overBudget || foldedMissed) {
        kind = 'reseed'
        messages = []
      } else kind = 'wake'
      let built = this.buildEnvelope(sidecar, chosen, kind, identity.id)
      if (kind !== 'reseed' && messages.length > 0
        && this.estimateTokens(messages) + Math.ceil(JSON.stringify(built.envelope).length / 4) >= contextThreshold) {
        kind = 'reseed'
        messages = []
        built = this.buildEnvelope(sidecar, chosen, kind, identity.id)
      }
      const { envelope, cursor } = built

      const blockedKeys = this.shownKeySet(sidecar)
      for (const reminder of sidecar.pendingReminders) blockedKeys.add(reminder.key)

      const allowedIdentityIds = [
        identity.id,
        ...this.recentTouchedProjects(sidecar)
          .map(touched => touched.identity.id)
          .filter(id => id !== identity.id),
      ]
      const result = await runRecallJudge({
        ctx: this.ctx,
        cwd: sidecar.cwd,
        session: sidecar.session,
        identity: identity.id,
        allowedIdentityIds,
        model,
        envelope,
        messages,
        maxReminders: this.config.recallMaxCandidates,
        maxToolCalls: this.config.recallMaxToolCalls,
        maxTokens: this.config.workerMaxTokens,
        signal,
        mask: value => this.maskText(value),
        isSystemPath: this.options.isSystemPath,
        blockedKeys,
        metrics,
      })
      signal.throwIfAborted()
      usage = result.usage
      toolCalls = result.toolCalls
      sidecar.failureStreak = 0
      sidecar.backoffAttempt = 0
      sidecar.backoffUntil = 0
      if (sidecar.backoffTimer !== undefined) {
        clearTimeout(sidecar.backoffTimer)
        sidecar.backoffTimer = undefined
      }

      const accepted: PendingReminder[] = []
      const acceptedInWake = new Set<string>()
      const currentShown = this.shownKeySet(sidecar)
      for (const reminder of result.reminders) {
        const gate = validateRecallObservation(reminder.observation, { mask: value => this.maskText(value) })
        const key = recallLedgerKey(reminder.identity, reminder.path)
        if (!gate.ok) continue
        if (!result.allowedPaths.some(ref => ref.identity === reminder.identity && ref.path === reminder.path)) continue
        if (this.options.isSystemPath(reminder.path)) continue
        if (currentShown.has(key) || acceptedInWake.has(key)) continue
        if (sidecar.pendingReminders.length + accepted.length >= this.config.recallMaxCandidates) break
        acceptedInWake.add(key)
        currentShown.add(key)
        accepted.push({
          identity: reminder.identity,
          path: reminder.path,
          key,
          observation: gate.text,
          acceptedAt: Date.now(),
        })
      }
      if (accepted.length > 0) {
        sidecar.pendingReminders.push(...accepted)
        for (const reminder of accepted) sidecar.localShown.add(reminder.key)
      }
      for (const candidate of chosen) {
        const key = recallLedgerKey(candidate.identity, candidate.path)
        sidecar.judged.add(key)
        sidecar.candidates.delete(key)
        if (!acceptedInWake.has(key)) {
          sidecar.rejected.set(key, { identity: candidate.identity, path: candidate.path })
        }
      }
      if (accepted.length > 0) {
        for (const reminder of accepted) sidecar.rejected.delete(reminder.key)
      }
      sidecar.judgeMessages = [...result.messages]
      sidecar.judgeCursor = cursor
      if (result.status === 'gate_rejected') {
        await record('gate_rejected', result.reason ?? 'reminder rejected by the observation gate', {
          usage,
          toolCalls,
          paths: accepted.map(reminder => reminder.path),
        })
      } else if (result.status === 'budget_exhausted') {
        await record('budget_exhausted', result.reason ?? 'tool call budget exhausted', { usage, toolCalls })
      } else if (accepted.length > 0) {
        await record('delivered', undefined, {
          usage,
          toolCalls,
          paths: accepted.map(reminder => reminder.path),
        })
      } else {
        await record('silent', undefined, { usage, toolCalls })
      }
    } catch (error) {
      if (signal.aborted) {
        const abortReason = signal.reason as RecallAbortReason | undefined
        const kind = inFlight.abortKind ?? abortReason?.kind ?? 'closed'
        if (kind === 'compaction') {
          await record('cancelled', 'accepted compaction replaced the observed transcript', {
            usage: metrics.usage,
            toolCalls: metrics.toolCalls,
          })
        } else if (kind === 'closed') {
          await record('closed', 'session closed during recall wake', {
            usage: metrics.usage,
            toolCalls: metrics.toolCalls,
          })
        } else {
          sidecar.failureStreak += 1
          await this.handleDiagnosticFailure(sidecar, `recall wake timed out after ${this.config.recallWakeDeadlineMs}ms`)
          await record('timeout', `wake deadline exceeded (${this.config.recallWakeDeadlineMs}ms)`, {
            usage: metrics.usage,
            toolCalls: metrics.toolCalls,
          })
          this.scheduleBackoff(sidecar)
        }
        return
      }
      if (error instanceof RecallJudgeError && error.classification === 'config') {
        await this.issueNotice(sidecar, 'recall-config',
          `Memory recall is unavailable: ${error.message} Update the memory model configuration or provider; recall recovers on the next prompt.`)
        await record('model_unavailable', error.message, {
          usage: metrics.usage,
          toolCalls: metrics.toolCalls,
        })
        this.scheduleBackoff(sidecar)
        return
      }
      sidecar.failureStreak += 1
      const reason = codePointSlice(this.maskText(errorMessage(error)), 300)
      await this.handleDiagnosticFailure(sidecar, reason)
      await record('error', reason, { usage: metrics.usage, toolCalls: metrics.toolCalls })
      this.scheduleBackoff(sidecar)
    } finally {
      if (timeoutTimer !== undefined) clearTimeout(timeoutTimer)
      if (lease !== undefined) {
        try {
          await lease.release()
        } catch (error) {
          this.warn(`wake lease release failed: ${errorMessage(error)}`)
        }
      }
    }
  }

  private async handleDiagnosticFailure(sidecar: RecallSidecar, reason: string): Promise<void> {
    if (sidecar.failureStreak < 3) return
    await this.issueNotice(sidecar, 'recall-gate',
      `Memory recall failed 3 consecutive times and is degraded: ${reason}. Your current task is unaffected; check the memory model configuration or provider diagnostics.`)
  }

  private pendingReminderMessages(sidecar: RecallSidecar): UserMessage[] {
    const reminders = sidecar.pendingReminders
    if (reminders.length === 0) return []
    sidecar.pendingReminders = []
    const messages: UserMessage[] = []
    for (const reminder of reminders) {
      const source: MemoryReminderSource = {
        kind: 'memory',
        form: 'recall',
        phase: 'reminder',
        identity: reminder.identity,
        path: reminder.path,
      }
      const displayPath = formatRecallNotePath(
        { identity: reminder.identity, path: reminder.path },
        sidecar.identity?.id ?? reminder.identity,
      )
      messages.push(createUserMessage({
        content: [{ type: 'text', text: renderRecallReminder({ path: displayPath, observation: reminder.observation }) }],
        source,
      }))
    }
    return messages
  }

  private async onPreStep(
    agent: Agent,
    messages: UserMessage[],
    step: number,
    next: () => Promise<PreStepDecision>,
  ): Promise<PreStepDecision> {
    const decision = await next()
    if (decision.kind === 'reject') return decision
    if (step === 1 && decision.messages.length === 0) return decision
    if (this.disposed || !isTopLevelSession(agent.session)) return decision
    const sidecar = this.sidecars.get(String(agent.session.id))
    if (sidecar === undefined || sidecar.closed || sidecar.pendingReminders.length === 0) return decision
    try {
      const additions = this.pendingReminderMessages(sidecar)
      if (additions.length === 0) return decision
      const lastClaimedIndex = decision.messages.findLastIndex(candidate => messages.includes(candidate))
      return {
        ...decision,
        messages: decision.messages.toSpliced(Math.max(0, lastClaimedIndex + 1), 0, ...additions),
      }
    } catch (error) {
      this.warn(`reminder delivery skipped: ${errorMessage(error)}`)
      return decision
    }
  }

  private touchedPathFrom(exec: ToolExecution, result: Readonly<ToolExecutionResult>, cwd: string): string | undefined {
    const value = result.value
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      const path = (value as Record<string, unknown>)['path']
      if (typeof path === 'string' && path !== '') return path
    }
    const args = exec.arguments
    if (typeof args === 'object' && args !== null && !Array.isArray(args)) {
      const filePath = (args as Record<string, unknown>)['file_path']
      if (typeof filePath === 'string' && filePath.trim() !== '') return resolvePath(cwd, filePath)
    }
    return undefined
  }

  private observeSuccessfulFileTool(exec: ToolExecution, result: Readonly<ToolExecutionResult>): void {
    if (!FIRST_PARTY_FILE_TOOLS.has(exec.name)) return
    if (exec.host !== undefined) return
    if (exec.agent === undefined) return
    const session = exec.agent.session
    if (!isTopLevelSession(session)) return
    const cwd = this.cwdOf(session)
    if (cwd === undefined) return
    const touchedPath = this.touchedPathFrom(exec, result, cwd)
    if (touchedPath === undefined) return
    const sidecar = this.ensureSidecar(session, cwd)
    const userText = sidecar.lastUserPrompt
    const toolText = codePointSlice(
      this.maskText(`${exec.name} ${JSON.stringify(exec.arguments ?? null)}`),
      this.config.recallToolArgsChars,
    )
    void this.enqueue(sidecar, async () => {
      if (!await this.recordTouchedProject(sidecar, touchedPath)) return
      await this.collectCandidates(sidecar, { kind: 'tool-call', userText, toolText })
    })
  }

  private async onPostToolExecute(
    exec: ToolExecution,
    result: Readonly<ToolExecutionResult>,
    next: () => Promise<PostToolDecision>,
  ): Promise<PostToolDecision> {
    const downstream = await next()
    if (this.disposed || exec.agent === undefined) return downstream
    if (!isTopLevelSession(exec.agent.session)) return downstream
    if (!result.isError && downstream.kind === 'accept') this.observeSuccessfulFileTool(exec, result)
    if (exec.parent !== undefined) return downstream
    const sidecar = this.sidecars.get(String(exec.agent.session.id))
    if (sidecar === undefined || sidecar.closed || sidecar.pendingReminders.length === 0) return downstream
    try {
      const additions = this.pendingReminderMessages(sidecar)
      if (additions.length === 0) return downstream
      return {
        ...downstream,
        additionalContexts: [...additions, ...downstream.additionalContexts ?? []],
      }
    } catch (error) {
      this.warn(`reminder delivery skipped: ${errorMessage(error)}`)
      return downstream
    }
  }
}
