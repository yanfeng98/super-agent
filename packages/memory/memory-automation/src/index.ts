/**
 * Automatic workspace memory runtime: durable reflection, settled-turn facts
 * extraction, and dream consolidation jobs, session settle/idle/close
 * triggers, isolated draft workers, parent validation and auto-commit, failure
 * backoff and parking, and model inheritance with usage notices.
 *
 * @module @deepseek-ai/dsh-memory-automation
 */

import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { isAbsolute, join, relative } from 'node:path'
import { Context, Service } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent'
import { resolveModelChoiceSelection } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-session'
import type { Session, SessionEvent, SessionHeader } from '@deepseek-ai/dsh-session'
import { MemoryError, isSystemNotePath } from '@deepseek-ai/dsh-memory'
import type {
  MemoryAutomationFace,
  MemoryAutomationStatus,
  MemoryDreamTrigger,
  MemoryIdentity,
  MemoryJobKind,
  MemoryJobTrigger,
  MemoryJobView,
  MemoryModelStatus,
  MemoryNoticeKind,
  MemoryNoticeView,
  MemoryReflectionTrigger,
  MemoryWriter,
  ResolvedConfig,
} from '@deepseek-ai/dsh-memory'
import type {} from '@deepseek-ai/dsh-session-data'
import type {} from '@deepseek-ai/dsh-session-query'
import { materializeDraft, scanDraft } from './draft.ts'
import { RecallRuntime } from './recall/runtime.ts'
import { MAX_PERSISTED_TEXT_CHARS, emptyState, loadState, saveState } from './state.ts'
import type { JobModel, PersistedFactsDelta, PersistedJob, PersistedNotice, PersistedState, WorkerLimits } from './types.ts'
import { runMemoryWorker } from './worker.ts'

declare module '@deepseek-ai/dsh-llm/types' {
  interface LlmRequestPurposeMap {
    'memory-reflection': true
    'memory-facts': true
    'memory-dream': true
    'memory-recall': true
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    memoryAutomation: MemoryAutomation
  }
}

/** Maximum completed jobs retained per workspace identity. */
const MAX_COMPLETED_JOBS = 50
/** Maximum characters of a stored session snapshot. */
const MAX_SNAPSHOT_HEADER = '(earlier session content omitted)\n'

const TRIGGER_PRIORITY: Record<MemoryReflectionTrigger, number> = {
  steps: 1,
  compaction: 2,
  manual: 3,
}

const DREAM_PRIORITY: Record<MemoryDreamTrigger, number> = {
  idle: 1,
  close: 2,
  manual: 3,
}

interface IdentityRuntime {
  readonly key: string
  readonly cwd: string
  readonly identity: MemoryIdentity
  state: PersistedState
  health?: string | undefined
  gateOpen: boolean
  lock: Promise<void>
  pumping: boolean
  pendingPump: boolean
  readonly timers: Map<string, ReturnType<typeof setTimeout>>
  readonly running: Map<string, AbortController>
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined
  const value = (error as { code?: unknown }).code
  return typeof value === 'string' ? value : undefined
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function isTopLevelHeader(header: Pick<SessionHeader, 'origin' | 'delegationDepth'>): boolean {
  const { origin, delegationDepth } = header
  if (origin === 'subagent' || origin === 'side' || origin === 'rewind') return false
  return delegationDepth === undefined || delegationDepth === 0
}

function isTopLevelSession(session: Pick<Session, 'header'>): boolean {
  return isTopLevelHeader(session.header)
}

function writerKindFor(kind: MemoryJobKind): MemoryWriter['kind'] {
  if (kind === 'facts') return 'facts'
  if (kind === 'dream') return 'dream'
  return 'reflection'
}

function textFromContent(content: readonly { readonly type: string; readonly text?: string }[]): string {
  const parts: string[] = []
  for (const block of content) {
    if (block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
  }
  return parts.join('\n').trim()
}

/** Bound one facts delta or combined snapshot while keeping its most recent content. */
function boundFactsText(text: string, maxChars: number): string {
  const bound = Math.min(maxChars, MAX_PERSISTED_TEXT_CHARS)
  if (text.length <= bound) return text
  if (bound <= MAX_SNAPSHOT_HEADER.length) return text.slice(text.length - bound)
  const tailBudget = Math.max(0, bound - MAX_SNAPSHOT_HEADER.length)
  return `${MAX_SNAPSHOT_HEADER}${text.slice(text.length - tailBudget)}`
}

function deterministicJitter(seed: string): number {
  let hash = 0x811c9dc5
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return (hash % 1001) / 1001 * 0.25
}

function pruneCompleted(state: PersistedState): PersistedState {
  const terminal = state.jobs.filter(job => job.state === 'completed' || job.state === 'parked')
  if (terminal.length <= MAX_COMPLETED_JOBS) return state
  const keep = new Set(
    [...terminal].sort((left, right) => right.updatedAt - left.updatedAt)
      .slice(0, MAX_COMPLETED_JOBS)
      .map(job => job.id),
  )
  return {
    ...state,
    jobs: state.jobs.filter(job => (job.state !== 'completed' && job.state !== 'parked') || keep.has(job.id)),
  }
}

function viewOf(job: PersistedJob, mask?: (text: string) => string): MemoryJobView {
  return {
    id: job.id,
    kind: job.kind,
    state: job.state,
    trigger: job.trigger,
    ...job.sessionId === undefined ? {} : { sessionId: job.sessionId },
    ...job.turnId === undefined ? {} : { turnId: job.turnId },
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    attempts: job.attempts,
    maxAttempts: job.maxAttempts,
    ...job.nextAttemptAt === undefined ? {} : { nextAttemptAt: job.nextAttemptAt },
    ...job.baseRevision === undefined ? {} : { baseRevision: job.baseRevision },
    ...job.resultRevision === undefined ? {} : { resultRevision: job.resultRevision },
    ...job.changedNotes === undefined ? {} : { changedNotes: job.changedNotes },
    ...job.error === undefined ? {} : {
      error: {
        code: job.error.code,
        message: mask === undefined ? job.error.message : mask(job.error.message),
      },
    },
    modelSource: job.modelSource,
    ...job.provider === undefined ? {} : { provider: job.provider },
    ...job.model === undefined ? {} : { model: job.model },
  }
}

function noticeViewOf(notice: PersistedNotice, sessionId: string, mask?: (text: string) => string): MemoryNoticeView {
  return {
    id: notice.id,
    sessionId,
    kind: notice.kind,
    text: mask === undefined ? notice.text : mask(notice.text),
    createdAt: notice.createdAt,
  }
}

/**
 * Durable automatic memory runtime. It attaches itself to `ctx.memory` and
 * runs internal model workers only after a trigger or accepted prompt, never
 * as Agent sessions.
 */
export class MemoryAutomation extends Service implements MemoryAutomationFace {
  static inject = ['memory']

  private readonly runtimes = new Map<string, IdentityRuntime>()
  private readonly loading = new Map<string, Promise<IdentityRuntime>>()
  private readonly idleDreams = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly sessionModels = new Map<string, JobModel>()
  private readonly recall: RecallRuntime
  private disposed = false
  private detach: (() => void) | undefined

  /**
   * @param ctx - plugin context carrying the memory service and optional LLM runtime.
   */
  constructor(ctx: Context) {
    super(ctx, 'memoryAutomation')
    this.recall = new RecallRuntime(ctx, {
      mask: text => ctx.memory.mask(text),
      isSystemPath: path => isSystemNotePath(path),
      issueNotice: input => this.recordNotice(input.cwd, input.sessionId, input.kind, input.text),
    })
    ctx.effect(() => {
      this.detach = ctx.memory.attachAutomation(this)
      return () => {
        this.disposed = true
        this.recall.dispose()
        this.detach?.()
        this.detach = undefined
        for (const timer of this.idleDreams.values()) clearTimeout(timer)
        this.idleDreams.clear()
        this.sessionModels.clear()
        for (const runtime of this.runtimes.values()) this.shutdownRuntime(runtime)
        this.runtimes.clear()
        this.loading.clear()
      }
    }, 'memory-automation: attach to memory service')
  }

  protected async [Service.init](): Promise<void> {
    await this.recall.start()
  }

  private get config(): ResolvedConfig {
    return this.ctx.memory.config
  }

  private isDisposed(): boolean {
    return this.disposed
  }

  private shutdownRuntime(runtime: IdentityRuntime): void {
    for (const timer of runtime.timers.values()) clearTimeout(timer)
    runtime.timers.clear()
    for (const controller of runtime.running.values()) controller.abort(new Error('memory automation disposed'))
    runtime.running.clear()
  }

  private withLock<T>(runtime: IdentityRuntime, operation: () => Promise<T> | T): Promise<T> {
    const run = runtime.lock.then(async () => operation())
    runtime.lock = run.then(() => undefined, () => undefined)
    return run
  }

  private async persist(runtime: IdentityRuntime): Promise<void> {
    try {
      await saveState(runtime.identity.runtimePath, runtime.state)
      if (runtime.health?.startsWith('Memory automation state could not be saved:') === true) {
        runtime.health = undefined
      }
    } catch (error) {
      runtime.health = `Memory automation state could not be saved: ${this.ctx.memory.mask(errorMessage(error))}`
      this.ctx.logger.warn(runtime.health)
    }
  }

  private async loadRuntimeState(runtime: IdentityRuntime): Promise<void> {
    const loaded = await loadState(runtime.identity.runtimePath)
    if (loaded.kind === 'corrupt') {
      runtime.health = `Durable memory automation state was malformed and was discarded (${this.ctx.memory.mask(loaded.reason)}).`
      runtime.state = emptyState()
      this.ctx.logger.warn(`memory automation: ${runtime.health}`)
      return
    }
    let changed = false
    const now = Date.now()
    const jobs: PersistedJob[] = []
    for (const job of loaded.state.jobs) {
      if (job.state === 'running') {
        changed = true
        jobs.push({
          ...job,
          state: 'queued',
          requiresPrompt: true,
          updatedAt: now,
          error: { code: 'MEMORY_JOB_INTERRUPTED', message: 'The host restarted while this memory job was running.' },
        })
        continue
      }
      if ((job.state === 'queued' || job.state === 'backoff') && job.requiresPrompt !== true) {
        changed = true
        jobs.push({ ...job, requiresPrompt: true })
        continue
      }
      jobs.push(job)
    }
    runtime.state = { ...loaded.state, jobs }
    if (changed) await this.persist(runtime)
  }

  private async runtimeFor(cwd: string, signal?: AbortSignal): Promise<IdentityRuntime> {
    const identity = await this.ctx.memory.resolveIdentity(cwd, signal)
    const existing = this.runtimes.get(identity.id)
    if (existing !== undefined) return existing
    const loading = this.loading.get(identity.id)
    if (loading !== undefined) return loading
    const pending = (async () => {
      const runtime: IdentityRuntime = {
        key: identity.id,
        cwd,
        identity,
        state: emptyState(),
        gateOpen: false,
        lock: Promise.resolve(),
        pumping: false,
        pendingPump: false,
        timers: new Map(),
        running: new Map(),
      }
      await this.withLock(runtime, () => this.loadRuntimeState(runtime))
      this.runtimes.set(identity.id, runtime)
      return runtime
    })()
    this.loading.set(identity.id, pending)
    try {
      return await pending
    } finally {
      if (this.loading.get(identity.id) === pending) this.loading.delete(identity.id)
    }
  }

  private findSession(sessionId: string): Session | undefined {
    const agents = this.ctx.get('agents')
    if (agents !== undefined) {
      const agent = agents.get(sessionId as Session['id'])
      if (agent !== undefined) return agent.session
    }
    return this.ctx.get('sessions')?.get(sessionId as Session['id'])
  }

  private unavailableSession(sessionId: string, reason: string): MemoryError {
    return new MemoryError(
      `memory reflection session "${sessionId}" is unavailable: ${reason}`,
      'MEMORY_SESSION_UNAVAILABLE',
      { details: { sessionId, reason } },
    )
  }

  private sessionStepCountFrom(events: readonly SessionEvent[]): number {
    let count = 0
    for (const event of events) if (event.type === 'step/end') count += 1
    return count
  }

  private async sessionStepCount(session: Session): Promise<number> {
    return this.sessionStepCountFrom(await session.readEvents())
  }

  private async turnDelta(
    session: Session,
    turnId: string | undefined,
    maxChars: number,
  ): Promise<{ readonly turnId: string; readonly text: string } | undefined> {
    const events = await session.readEvents()
    let endIndex = -1
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const event = events[index]
      if (event?.type !== 'turn/end') continue
      if (turnId === undefined || String(event.data.turn) === turnId) {
        endIndex = index
        break
      }
    }
    if (endIndex < 0) return undefined
    const endEvent = events[endIndex]
    /* v8 ignore next -- the loop above selected a turn/end event */
    if (endEvent?.type !== 'turn/end') return undefined
    const resolvedTurnId = String(endEvent.data.turn)
    let startIndex = 0
    for (let index = endIndex - 1; index >= 0; index -= 1) {
      const event = events[index]
      if (event?.type === 'turn/start' && String(event.data.turn) === resolvedTurnId) {
        startIndex = index
        break
      }
    }
    const parts: string[] = []
    for (let index = startIndex; index < endIndex; index += 1) {
      const event = events[index]
      if (event === undefined) continue
      if (event.type === 'user/message') {
        if (event.data.source.kind === 'user') {
          const text = textFromContent(event.data.content)
          if (text !== '') parts.push(`[User]\n${text}`)
        }
      } else if (event.type === 'assistant/message') {
        const text = textFromContent(event.data.message.content)
        if (text !== '') parts.push(`[Assistant]\n${text}`)
      }
    }
    const masked = this.ctx.memory.mask(parts.join('\n\n')).trim()
    if (masked === '') return undefined
    return { turnId: resolvedTurnId, text: boundFactsText(masked, maxChars) }
  }

  private snapshotFromEvents(events: readonly SessionEvent[], maxChars: number): string {
    const parts: string[] = []
    for (const event of events) {
      if (event.type === 'user/message') {
        if (event.data.source.kind === 'user') {
          const text = textFromContent(event.data.content)
          if (text !== '') parts.push(`[User]\n${text}`)
        }
      } else if (event.type === 'assistant/message') {
        const text = textFromContent(event.data.message.content)
        if (text !== '') parts.push(`[Assistant]\n${text}`)
      }
    }
    const joined = this.ctx.memory.mask(parts.join('\n\n')).trim()
    return boundFactsText(joined, maxChars)
  }

  private async loadStoredSession(
    sessionId: string,
    signal: AbortSignal,
  ): Promise<{ readonly header: SessionHeader; readonly events: readonly SessionEvent[] } | undefined> {
    let lastError: unknown
    const query = this.ctx.get('sessionQuery')
    if (query !== undefined) {
      try {
        const snapshot = await query.readSession(sessionId as Session['id'])
        signal.throwIfAborted()
        return { header: snapshot.session, events: snapshot.events }
      } catch (error) {
        signal.throwIfAborted()
        lastError = error
      }
    }
    const dataService = this.ctx.get('sessionData')
    if (dataService !== undefined) {
      try {
        const data = await dataService.open(sessionId as Session['id'], {
          mode: 'read',
          signal,
        })
        const events = await data.readEvents()
        signal.throwIfAborted()
        return { header: data.header, events }
      } catch (error) {
        signal.throwIfAborted()
        lastError ??= error
      }
    }
    if (lastError !== undefined) {
      throw this.unavailableSession(
        sessionId,
        `stored session could not be read (${this.ctx.memory.mask(errorMessage(lastError))})`,
      )
    }
    return undefined
  }

  private async loadReflectionTarget(input: {
    readonly cwd: string
    readonly sessionId: string
    readonly signal?: AbortSignal
  }): Promise<{
    readonly header: SessionHeader
    readonly events: readonly SessionEvent[]
    readonly liveSession?: Session
  }> {
    const signal = input.signal ?? new AbortController().signal
    const workspaceIdentity = await this.ctx.memory.resolveIdentity(input.cwd, signal)
    const live = this.findSession(input.sessionId)
    let loaded: { readonly header: SessionHeader; readonly events: readonly SessionEvent[]; readonly liveSession?: Session }
    if (live !== undefined) {
      signal.throwIfAborted()
      loaded = { header: live.header, events: await live.readEvents(), liveSession: live }
    } else {
      const stored = await this.loadStoredSession(input.sessionId, signal)
      if (stored === undefined) {
        throw this.unavailableSession(input.sessionId, 'no live or stored session with this id exists')
      }
      loaded = stored
    }
    signal.throwIfAborted()
    if (!isTopLevelHeader(loaded.header)) {
      throw this.unavailableSession(input.sessionId, 'the session is not a top-level session')
    }
    const targetCwd = loaded.header.cwd
    if (targetCwd === undefined) {
      throw this.unavailableSession(input.sessionId, 'the session records no workspace directory')
    }
    let targetIdentity: MemoryIdentity
    try {
      targetIdentity = await this.ctx.memory.resolveIdentity(targetCwd, signal)
    } catch (error) {
      signal.throwIfAborted()
      throw this.unavailableSession(
        input.sessionId,
        `the session workspace is unavailable (${this.ctx.memory.mask(errorMessage(error))})`,
      )
    }
    if (targetIdentity.id !== workspaceIdentity.id) {
      throw this.unavailableSession(input.sessionId, 'the session belongs to another workspace')
    }
    return loaded
  }

  private modelFromEvents(events: readonly SessionEvent[]): JobModel | undefined {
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
    return undefined
  }

  private async captureModel(
    sessionId: string | undefined,
    session?: Session,
    events?: readonly SessionEvent[],
  ): Promise<JobModel> {
    const dedicated = this.config.memoryModel
    if (dedicated !== undefined) {
      return {
        source: 'dedicated',
        provider: dedicated.provider,
        model: dedicated.model,
        ...dedicated.reasoningEffort === undefined ? {} : { reasoningEffort: dedicated.reasoningEffort },
      }
    }
    if (sessionId !== undefined) {
      const agent = this.ctx.get('agents')?.get(sessionId as Session['id'])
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
      const target = session ?? this.findSession(sessionId)
      if (target !== undefined) {
        const header = target.requestHeader()?.config
        if (header !== undefined && header.provider !== '' && header.model !== '') {
          return {
            source: 'inherited',
            provider: header.provider,
            model: header.model,
            ...header.reasoningEffort === undefined ? {} : { reasoningEffort: String(header.reasoningEffort) },
          }
        }
      }
      const targetEvents = events ?? (target === undefined ? [] : await target.readEvents())
      const fromEvents = this.modelFromEvents(targetEvents)
      if (fromEvents !== undefined) return fromEvents
    }
    return { source: 'inherited' }
  }

  private async resolveModelStatus(sessionId: string | undefined, signal: AbortSignal): Promise<MemoryModelStatus> {
    const session = sessionId === undefined ? undefined : this.findSession(sessionId)
    const model = await this.captureModel(sessionId, session)
    if (model.provider === undefined || model.model === undefined) {
      return {
        source: model.source,
        available: false,
        degradation: model.source === 'dedicated'
          ? 'Dedicated memory model configuration is incomplete.'
          : 'No session model is available; background memory work inherits the triggering session model.',
      }
    }
    const degradation = await this.ctx.memory.checkModelAvailable(
      model.provider,
      model.model,
      model.reasoningEffort,
      signal,
    )
    return {
      source: model.source,
      provider: model.provider,
      model: model.model,
      ...model.reasoningEffort === undefined ? {} : { reasoningEffort: model.reasoningEffort },
      available: degradation === null,
      ...degradation === null ? {} : { degradation },
    }
  }

  private nextQueuedLimitReached(state: PersistedState): boolean {
    const queued = state.jobs.filter(job => job.state === 'queued' || job.state === 'running' || job.state === 'backoff')
    return queued.length >= this.config.maxQueuedTotal
  }

  private buildJob(input: {
    readonly kind: MemoryJobKind
    readonly trigger: MemoryJobTrigger
    readonly sessionId?: string
    readonly turnId?: string
    readonly model: JobModel
    readonly snapshot?: string
    readonly requiresPrompt: boolean
    readonly now: number
  }): PersistedJob {
    return {
      id: randomUUID(),
      kind: input.kind,
      state: 'queued',
      trigger: input.trigger,
      ...input.sessionId === undefined ? {} : { sessionId: input.sessionId },
      ...input.turnId === undefined ? {} : { turnId: input.turnId },
      createdAt: input.now,
      updatedAt: input.now,
      attempts: 0,
      maxAttempts: this.config.maxAttempts,
      modelSource: input.model.source,
      ...input.model.provider === undefined ? {} : { provider: input.model.provider },
      ...input.model.model === undefined ? {} : { model: input.model.model },
      ...input.model.reasoningEffort === undefined ? {} : { reasoningEffort: input.model.reasoningEffort },
      ...input.requiresPrompt ? { requiresPrompt: true as const } : {},
      ...input.snapshot === undefined ? {} : { input: input.snapshot },
    }
  }

  private updateJob(state: PersistedState, id: string, update: (job: PersistedJob) => PersistedJob): PersistedState {
    return { ...state, jobs: state.jobs.map(job => job.id === id ? update(job) : job) }
  }

  private queuedPerSessionReached(state: PersistedState, sessionId: string, kind: MemoryJobKind): boolean {
    return state.jobs.filter(job => job.sessionId === sessionId && job.kind === kind && job.state === 'queued').length
      >= this.config.maxQueuedPerSession
  }

  private buildFactsSnapshot(deltas: readonly PersistedFactsDelta[]): string {
    const text = this.ctx.memory.mask(deltas.map(delta => `Turn ${delta.turnId}:\n${delta.text}`).join('\n\n'))
    return boundFactsText(text, this.config.factsSnapshotChars)
  }

  private enqueueFactsLocked(runtime: IdentityRuntime, sessionId: string, model: JobModel): PersistedJob | undefined {
    const pending = runtime.state.pendingFacts[sessionId] ?? []
    if (pending.length < this.config.factsDebounceTurns) return undefined
    const snapshot = this.buildFactsSnapshot(pending)
    const turnId = pending[pending.length - 1]?.turnId
    const now = Date.now()
    const queued = runtime.state.jobs.find(
      job => job.kind === 'facts' && job.sessionId === sessionId && job.state === 'queued',
    )
    if (queued !== undefined) {
      const { requiresPrompt: previousGate, ...queuedRest } = queued
      const gateClosed = previousGate === true && !runtime.gateOpen
      const combined = queued.input === undefined || queued.input === ''
        ? snapshot
        : boundFactsText(`${queued.input}\n\n${snapshot}`, this.config.factsSnapshotChars)
      const updated: PersistedJob = {
        ...queuedRest,
        ...turnId === undefined ? {} : { turnId },
        updatedAt: now,
        ...gateClosed ? { requiresPrompt: true as const } : {},
        modelSource: model.source,
        ...model.provider === undefined ? {} : { provider: model.provider },
        ...model.model === undefined ? {} : { model: model.model },
        ...model.reasoningEffort === undefined ? {} : { reasoningEffort: model.reasoningEffort },
        input: combined,
      }
      const { [sessionId]: _consumed, ...pendingFacts } = runtime.state.pendingFacts
      runtime.state = pruneCompleted({
        ...runtime.state,
        pendingFacts,
        jobs: runtime.state.jobs.map(job => job.id === queued.id ? updated : job),
      })
      return updated
    }
    if (this.queuedPerSessionReached(runtime.state, sessionId, 'facts')) return undefined
    if (this.nextQueuedLimitReached(runtime.state)) return undefined
    const job = this.buildJob({
      kind: 'facts',
      trigger: 'turns',
      sessionId,
      ...turnId === undefined ? {} : { turnId },
      model,
      snapshot,
      requiresPrompt: !runtime.gateOpen,
      now,
    })
    const { [sessionId]: _consumed, ...pendingFacts } = runtime.state.pendingFacts
    runtime.state = pruneCompleted({
      ...runtime.state,
      pendingFacts,
      jobs: [...runtime.state.jobs, job],
    })
    return job
  }

  private async flushReadyFacts(runtime: IdentityRuntime): Promise<void> {
    if (this.isDisposed()) return
    const ready = Object.entries(runtime.state.pendingFacts)
      .filter(([, deltas]) => deltas.length >= this.config.factsDebounceTurns)
      .map(([sessionId]) => sessionId)
    for (const sessionId of ready) {
      const session = this.findSession(sessionId)
      if (session !== undefined && !isTopLevelSession(session)) continue
      let model: JobModel
      try {
        model = await this.captureModel(sessionId, session)
      } catch (error) {
        this.ctx.logger.warn(`memory facts model capture skipped: ${this.ctx.memory.mask(errorMessage(error))}`)
        continue
      }
      if (model.provider === undefined || model.model === undefined) continue
      if (this.isDisposed()) return
      await this.withLock(runtime, async () => {
        if (this.isDisposed()) return
        const job = this.enqueueFactsLocked(runtime, sessionId, model)
        if (job !== undefined) await this.persist(runtime)
      })
    }
  }

  private async enqueueOrCoalesce(
    runtime: IdentityRuntime,
    input: {
      readonly trigger: MemoryReflectionTrigger
      readonly sessionId: string
      readonly turnId?: string
      readonly model: JobModel
      readonly snapshot: string
      readonly stepCount: number
      readonly requiresPrompt: boolean
    },
  ): Promise<PersistedJob> {
    const now = Date.now()
    const sameSession = runtime.state.jobs.filter(job => job.sessionId === input.sessionId)
    const queued = sameSession.find(job => job.kind === 'reflection' && job.state === 'queued')
    if (queued !== undefined) {
      const queuedTrigger = queued.trigger as MemoryReflectionTrigger
      const trigger = TRIGGER_PRIORITY[input.trigger] > TRIGGER_PRIORITY[queuedTrigger] ? input.trigger : queuedTrigger
      const { requiresPrompt: previousGate, ...queuedRest } = queued
      const gateClosed = input.requiresPrompt || (previousGate === true && !runtime.gateOpen)
      const updated: PersistedJob = {
        ...queuedRest,
        trigger,
        ...input.turnId === undefined ? {} : { turnId: input.turnId },
        updatedAt: now,
        ...gateClosed ? { requiresPrompt: true as const } : {},
        modelSource: input.model.source,
        ...input.model.provider === undefined ? {} : { provider: input.model.provider },
        ...input.model.model === undefined ? {} : { model: input.model.model },
        ...input.model.reasoningEffort === undefined ? {} : { reasoningEffort: input.model.reasoningEffort },
        input: input.snapshot,
      }
      runtime.state = pruneCompleted({
        ...runtime.state,
        sessionSteps: { ...runtime.state.sessionSteps, [input.sessionId]: input.stepCount },
        jobs: runtime.state.jobs.map(job => job.id === queued.id ? updated : job),
      })
      await this.persist(runtime)
      return updated
    }
    if (this.queuedPerSessionReached(runtime.state, input.sessionId, 'reflection')) {
      throw new MemoryError(
        `memory automation per-session queue is full (limit ${this.config.maxQueuedPerSession})`,
        'MEMORY_QUEUE_FULL',
        {
          details: {
            scope: 'session',
            maxQueuedPerSession: this.config.maxQueuedPerSession,
            maxQueuedTotal: this.config.maxQueuedTotal,
          },
        },
      )
    }
    if (this.nextQueuedLimitReached(runtime.state)) {
      throw new MemoryError(
        `memory automation queue is full (limit ${this.config.maxQueuedTotal})`,
        'MEMORY_QUEUE_FULL',
        {
          details: {
            scope: 'workspace',
            maxQueuedTotal: this.config.maxQueuedTotal,
            maxQueuedPerSession: this.config.maxQueuedPerSession,
          },
        },
      )
    }
    const job = this.buildJob({
      kind: 'reflection',
      trigger: input.trigger,
      sessionId: input.sessionId,
      ...input.turnId === undefined ? {} : { turnId: input.turnId },
      model: input.model,
      snapshot: input.snapshot,
      requiresPrompt: input.requiresPrompt,
      now,
    })
    runtime.state = pruneCompleted({
      ...runtime.state,
      sessionSteps: { ...runtime.state.sessionSteps, [input.sessionId]: input.stepCount },
      jobs: [...runtime.state.jobs, job],
    })
    await this.persist(runtime)
    return job
  }

  private async enqueueDream(
    runtime: IdentityRuntime,
    input: {
      readonly trigger: MemoryDreamTrigger
      readonly sessionId?: string
      readonly model: JobModel
      readonly requiresPrompt: boolean
      readonly now: number
    },
  ): Promise<PersistedJob> {
    const existing = [...runtime.state.jobs]
      .filter(job => job.kind === 'dream' && (job.state === 'queued' || job.state === 'running'))
      .sort((left, right) => right.createdAt - left.createdAt)[0]
    if (existing !== undefined) {
      if (existing.state === 'running') return existing
      const existingDreamTrigger = existing.trigger as MemoryDreamTrigger
      const nextTrigger: MemoryDreamTrigger = DREAM_PRIORITY[input.trigger] > DREAM_PRIORITY[existingDreamTrigger]
        ? input.trigger
        : existingDreamTrigger
      const needsPrompt = input.requiresPrompt || (existing.requiresPrompt === true && !runtime.gateOpen)
      const { requiresPrompt: _previousGate, ...rest } = existing
      const updated: PersistedJob = {
        ...rest,
        trigger: nextTrigger,
        ...input.sessionId === undefined ? {} : { sessionId: input.sessionId },
        updatedAt: input.now,
        ...needsPrompt ? { requiresPrompt: true as const } : {},
        modelSource: input.model.source,
        ...input.model.provider === undefined ? {} : { provider: input.model.provider },
        ...input.model.model === undefined ? {} : { model: input.model.model },
        ...input.model.reasoningEffort === undefined ? {} : { reasoningEffort: input.model.reasoningEffort },
      }
      runtime.state = pruneCompleted({
        ...runtime.state,
        jobs: runtime.state.jobs.map(job => job.id === existing.id ? updated : job),
      })
      await this.persist(runtime)
      return updated
    }
    if (this.nextQueuedLimitReached(runtime.state)) {
      throw new MemoryError(
        `memory automation queue is full (limit ${this.config.maxQueuedTotal})`,
        'MEMORY_QUEUE_FULL',
        {
          details: {
            scope: 'workspace',
            maxQueuedTotal: this.config.maxQueuedTotal,
            maxQueuedPerSession: this.config.maxQueuedPerSession,
          },
        },
      )
    }
    const job = this.buildJob({
      kind: 'dream',
      trigger: input.trigger,
      ...input.sessionId === undefined ? {} : { sessionId: input.sessionId },
      model: input.model,
      requiresPrompt: input.requiresPrompt,
      now: input.now,
    })
    runtime.state = pruneCompleted({ ...runtime.state, jobs: [...runtime.state.jobs, job] })
    await this.persist(runtime)
    return job
  }

  /**
   * Read automation status for one workspace.
   * @param cwd - workspace working directory.
   * @param sessionId - current top-level session, when known.
   * @param signal - cancellation.
   * @returns effective model, jobs, notice, and health.
   */
  async status(cwd: string, sessionId: string | undefined, signal: AbortSignal): Promise<MemoryAutomationStatus> {
    const runtime = await this.runtimeFor(cwd, signal)
    const model = await this.resolveModelStatus(sessionId, signal)
    const mask = (text: string): string => this.ctx.memory.mask(text)
    const state = await this.withLock(runtime, () => {
      const jobs = [...runtime.state.jobs]
        .sort((left, right) => right.updatedAt - left.updatedAt || right.createdAt - left.createdAt)
        .map(job => viewOf(job, mask))
      const notices = sessionId === undefined ? [] : runtime.state.notices[sessionId] ?? []
      const pending = [...notices].reverse().find(notice => !notice.acknowledged)
      return {
        jobs,
        pending,
        health: runtime.health,
      }
    })
    return {
      model,
      jobs: state.jobs,
      ...state.pending === undefined || sessionId === undefined
        ? {}
        : { notice: noticeViewOf(state.pending, sessionId, mask) },
      ...state.health === undefined ? {} : { degraded: state.health },
    }
  }

  /**
   * Acknowledge one pending one-time notice.
   * @param input - workspace directory, session identity, and notice identity.
   */
  async acknowledgeNotice(input: {
    readonly cwd: string
    readonly sessionId: string
    readonly noticeId: string
  }): Promise<void> {
    const runtime = await this.runtimeFor(input.cwd)
    await this.withLock(runtime, async () => {
      const current = runtime.state.notices[input.sessionId]
      if (current === undefined) return
      const next = current.map(notice => notice.id === input.noticeId ? { ...notice, acknowledged: true } : notice)
      runtime.state = { ...runtime.state, notices: { ...runtime.state.notices, [input.sessionId]: next } }
      await this.persist(runtime)
    })
  }

  private clearPromptGate(runtime: IdentityRuntime): void {
    runtime.gateOpen = true
    runtime.state = {
      ...runtime.state,
      jobs: runtime.state.jobs.map((job) => {
        if (job.requiresPrompt !== true) return job
        const { requiresPrompt: _dropped, ...rest } = job
        return rest
      }),
    }
  }

  private scheduleBackoffTimers(runtime: IdentityRuntime): void {
    if (this.isDisposed()) return
    for (const job of runtime.state.jobs) {
      if (job.state !== 'backoff' || job.requiresPrompt === true) continue
      const existing = runtime.timers.get(job.id)
      if (existing !== undefined) continue
      const delay = Math.max(0, (job.nextAttemptAt ?? 0) - Date.now())
      const timer = setTimeout(() => {
        runtime.timers.delete(job.id)
        void this.onBackoffTimer(runtime, job.id)
      }, delay)
      timer.unref()
      runtime.timers.set(job.id, timer)
    }
  }

  private async onBackoffTimer(runtime: IdentityRuntime, jobId: string): Promise<void> {
    if (this.isDisposed()) return
    const reschedule = await this.withLock(runtime, async () => {
      const job = runtime.state.jobs.find(candidate => candidate.id === jobId)
      if (job === undefined || job.state !== 'backoff' || job.requiresPrompt === true) return false
      if ((job.nextAttemptAt ?? 0) > Date.now()) return true
      runtime.state = this.updateJob(runtime.state, jobId, (current) => {
        const { nextAttemptAt: _dropped, ...rest } = current
        return { ...rest, state: 'queued', updatedAt: Date.now() }
      })
      await this.persist(runtime)
      return false
    })
    if (reschedule) {
      this.scheduleBackoffTimers(runtime)
      return
    }
    this.kick(runtime)
  }

  private kick(runtime: IdentityRuntime): void {
    if (this.isDisposed()) return
    if (runtime.pumping) {
      runtime.pendingPump = true
      return
    }
    runtime.pumping = true
    void (async () => {
      try {
        const starting = await this.withLock(runtime, async () => {
          if (this.isDisposed()) return []
          const running = runtime.state.jobs.filter(job => job.state === 'running').length
          let capacity = this.config.maxActiveWriters - running
          if (capacity <= 0) return []
          const claimed: PersistedJob[] = []
          const busySessions = new Set<string>()
          const candidates = [...runtime.state.jobs]
            .filter(job => job.state === 'queued')
            .sort((left, right) => left.createdAt - right.createdAt)
          for (const candidate of candidates) {
            if (capacity <= 0) break
            if (candidate.requiresPrompt === true && !runtime.gateOpen) continue
            if (candidate.kind !== 'dream' && candidate.sessionId !== undefined) {
              if (busySessions.has(candidate.sessionId)) continue
              const busy = runtime.state.jobs.some(other => other.id !== candidate.id
                && other.kind !== 'dream'
                && other.sessionId === candidate.sessionId
                && (other.state === 'running' || other.state === 'backoff' || claimed.some(job => job.id === other.id)))
              if (busy) continue
            }
            const { requiresPrompt: _gate, error: _previousError, ...candidateRest } = candidate
            const started: PersistedJob = {
              ...candidateRest,
              state: 'running',
              attempts: candidate.attempts + 1,
              updatedAt: Date.now(),
            }
            runtime.state = this.updateJob(runtime.state, candidate.id, () => started)
            if (candidate.kind !== 'dream' && candidate.sessionId !== undefined) busySessions.add(candidate.sessionId)
            claimed.push(started)
            capacity -= 1
          }
          if (claimed.length > 0) await this.persist(runtime)
          return claimed
        })
        for (const job of starting) void this.runJob(runtime, job)
      } catch (error) {
        this.ctx.logger.warn(`memory automation scheduler failed: ${this.ctx.memory.mask(errorMessage(error))}`)
      } finally {
        runtime.pumping = false
        if (runtime.pendingPump && !this.isDisposed()) {
          runtime.pendingPump = false
          this.kick(runtime)
        }
      }
    })()
  }

  private backoffDelay(attempts: number, jobId: string): number {
    const exponent = Math.max(0, attempts - 1)
    const base = Math.min(this.config.backoffMaxMs, this.config.backoffBaseMs * 2 ** exponent)
    const delay = Math.round(base * (1 + deterministicJitter(`${jobId}:${attempts}`)))
    return Math.min(this.config.backoffMaxMs, Math.max(this.config.backoffBaseMs, delay))
  }

  private async failJob(runtime: IdentityRuntime, jobId: string, error: unknown): Promise<void> {
    if (this.isDisposed()) return
    let jobToSchedule: PersistedJob | undefined
    await this.withLock(runtime, async () => {
      const job = runtime.state.jobs.find(candidate => candidate.id === jobId)
      if (job === undefined || job.state !== 'running') return
      const now = Date.now()
      const code = errorCode(error) ?? 'MEMORY_WORKER_FAILED'
      const message = this.ctx.memory.mask(errorMessage(error)).slice(0, 1_000)
      if (job.attempts >= job.maxAttempts) {
        runtime.state = this.updateJob(runtime.state, jobId, current => ({
          ...current,
          state: 'parked',
          updatedAt: now,
          error: { code, message },
        }))
      } else {
        const delay = this.backoffDelay(job.attempts, job.id)
        jobToSchedule = {
          ...job,
          state: 'backoff',
          updatedAt: now,
          nextAttemptAt: now + delay,
          error: { code, message },
        }
        runtime.state = this.updateJob(runtime.state, jobId, () => jobToSchedule as PersistedJob)
      }
      await this.persist(runtime)
    })
    if (jobToSchedule !== undefined) this.scheduleBackoffTimers(runtime)
  }

  private async issueInheritedNotice(runtime: IdentityRuntime, job: PersistedJob): Promise<void> {
    const sessionId = job.sessionId
    if (sessionId === undefined || job.modelSource !== 'inherited') return
    await this.recordNoticeInRuntime(
      runtime,
      sessionId,
      'inherited-cost',
      `Background memory work is using the inherited session model ${job.provider ?? 'unknown'}/${job.model ?? 'unknown'}. These background calls may add model usage.`,
    )
  }

  private async recordNotice(
    cwd: string,
    sessionId: string,
    kind: MemoryNoticeKind,
    text: string,
  ): Promise<void> {
    const runtime = await this.runtimeFor(cwd)
    await this.recordNoticeInRuntime(runtime, sessionId, kind, text)
  }

  private async recordNoticeInRuntime(
    runtime: IdentityRuntime,
    sessionId: string,
    kind: MemoryNoticeKind,
    text: string,
  ): Promise<void> {
    await this.withLock(runtime, async () => {
      const existing = runtime.state.notices[sessionId] ?? []
      if (existing.some(entry => entry.kind === kind)) return
      const notice: PersistedNotice = {
        id: randomUUID(),
        kind,
        text: this.ctx.memory.mask(text).slice(0, 2_000),
        createdAt: Date.now(),
        acknowledged: false,
      }
      runtime.state = {
        ...runtime.state,
        notices: {
          ...runtime.state.notices,
          [sessionId]: [...existing, notice].slice(-20),
        },
      }
      await this.persist(runtime)
    })
  }

  private workerLimits(kind: MemoryJobKind): WorkerLimits {
    return {
      maxSteps: kind === 'facts' ? this.config.factsMaxSteps : this.config.reflectionMaxSteps,
      maxToolCalls: kind === 'facts' ? this.config.factsMaxToolCalls : this.config.reflectionMaxToolCalls,
      timeoutMs: kind === 'facts' ? this.config.factsTimeoutMs : this.config.reflectionTimeoutMs,
      maxTokens: this.config.workerMaxTokens,
      maxNoteBytes: this.config.maxNoteBytes,
    }
  }

  private async runJob(runtime: IdentityRuntime, job: PersistedJob): Promise<void> {
    if (this.isDisposed()) return
    const controller = new AbortController()
    runtime.running.set(job.id, controller)
    const timeoutController = new AbortController()
    const timeoutMs = job.kind === 'facts' ? this.config.factsTimeoutMs : this.config.reflectionTimeoutMs
    const timer = setTimeout(() => {
      timeoutController.abort(new Error(`memory ${job.kind} worker timed out after ${timeoutMs}ms`))
    }, timeoutMs)
    timer.unref()
    const signal = AbortSignal.any([controller.signal, timeoutController.signal])
    const draftRoot = join(runtime.identity.runtimePath, 'drafts')
    const draftDir = join(draftRoot, job.id)
    const draftRelative = relative(draftRoot, draftDir)
    const safeDraft = draftRelative !== '' && !draftRelative.startsWith('..') && !isAbsolute(draftRelative)
    try {
      if (!safeDraft) {
        throw new MemoryError('memory job id is not a safe draft directory name', 'MEMORY_WORKER_FAILED')
      }
      if (job.provider === undefined || job.model === undefined) {
        throw new MemoryError(
          job.modelSource === 'inherited'
            ? 'no session model selection is available for inherited memory work'
            : 'dedicated memory model configuration is incomplete',
          'MEMORY_MODEL_UNAVAILABLE',
          {
            details: {
              source: job.modelSource,
              provider: job.provider ?? null,
              model: job.model ?? null,
              reason: 'no usable provider/model selection was captured at trigger time',
            },
          },
        )
      }
      const degradation = await this.ctx.memory.checkModelAvailable(
        job.provider,
        job.model,
        job.reasoningEffort,
        signal,
      )
      if (degradation !== null) {
        throw new MemoryError(degradation, 'MEMORY_MODEL_UNAVAILABLE', {
          details: {
            source: job.modelSource,
            provider: job.provider,
            model: job.model,
            reason: degradation,
          },
        })
      }
      signal.throwIfAborted()
      await this.issueInheritedNotice(runtime, job)
      const snapshot = await this.ctx.memory.snapshot(runtime.cwd, signal)
      const baseRevision = snapshot.revision
      const baseFiles = new Map(snapshot.notes.map(note => [note.path, note.raw]))
      await materializeDraft(draftDir, snapshot.notes)
      const model: JobModel = {
        source: job.modelSource,
        provider: job.provider,
        model: job.model,
        ...job.reasoningEffort === undefined ? {} : { reasoningEffort: job.reasoningEffort },
      }
      await runMemoryWorker(this.ctx, {
        kind: job.kind,
        model,
        snapshot: this.ctx.memory.mask(job.input ?? ''),
        noteCount: snapshot.notes.length,
        trigger: job.trigger,
        draftDir,
        baseNotes: baseFiles,
        limits: this.workerLimits(job.kind),
        signal,
      })
      signal.throwIfAborted()
      const draftFiles = await scanDraft(this.ctx, draftDir, this.config.maxNoteBytes, baseFiles)
      const mutations: Array<{ kind: 'write'; path: string; content: string } | { kind: 'delete'; path: string }> = []
      for (const [path, content] of draftFiles) {
        const base = baseFiles.get(path)
        if (base === undefined || base !== content) mutations.push({ kind: 'write', path, content })
      }
      for (const path of baseFiles.keys()) {
        if (!draftFiles.has(path)) mutations.push({ kind: 'delete', path })
      }
      mutations.sort((left, right) => left.path.localeCompare(right.path))
      let resultRevision: string | undefined
      let changedNotes = 0
      if (mutations.length > 0) {
        const writer: MemoryWriter = {
          kind: writerKindFor(job.kind),
          ...job.sessionId === undefined ? {} : { sessionId: job.sessionId },
          ...job.turnId === undefined ? {} : { turnId: job.turnId },
        }
        const committed = await this.ctx.memory.commit(runtime.cwd, mutations, writer, {
          expectedRevision: baseRevision,
          signal,
        })
        resultRevision = committed.revision
        changedNotes = mutations.length
      }
      if (this.isDisposed()) return
      await this.withLock(runtime, async () => {
        if (this.isDisposed()) return
        const current = runtime.state.jobs.find(candidate => candidate.id === job.id)
        if (current === undefined || current.state !== 'running') return
        runtime.state = pruneCompleted(this.updateJob(runtime.state, job.id, (existing) => {
          const { error: _lastError, ...rest } = existing
          return {
            ...rest,
            state: 'completed',
            updatedAt: Date.now(),
            baseRevision,
            changedNotes,
            ...resultRevision === undefined ? {} : { resultRevision },
          }
        }))
        await this.persist(runtime)
      })
    } catch (error) {
      if (!this.isDisposed() && !controller.signal.aborted) await this.failJob(runtime, job.id, error)
    } finally {
      clearTimeout(timer)
      runtime.running.delete(job.id)
      if (safeDraft) {
        await rm(draftDir, { recursive: true, force: true }).catch((_cleanupError: unknown) => {
          // The draft is isolated runtime state; a leftover directory is never authoritative.
        })
      }
      if (!this.isDisposed()) {
        try {
          await this.flushReadyFacts(runtime)
        } catch (error) {
          this.ctx.logger.warn(`memory facts queue retry skipped: ${this.ctx.memory.mask(errorMessage(error))}`)
        }
        if (!this.isDisposed()) this.kick(runtime)
      }
    }
  }

  /**
   * Release startup-gated automatic work after an accepted top-level user prompt.
   * @param input - workspace directory and session identity.
   */
  async notifyPromptAccepted(input: { readonly cwd: string; readonly sessionId: string }): Promise<void> {
    const runtime = await this.runtimeFor(input.cwd)
    await this.withLock(runtime, async () => {
      if (runtime.gateOpen) return
      this.clearPromptGate(runtime)
      await this.persist(runtime)
    })
    await this.flushReadyFacts(runtime)
    this.scheduleBackoffTimers(runtime)
    this.kick(runtime)
  }

  /**
   * Evaluate automatic reflection triggers at a settle boundary.
   * @param input - workspace directory, session identity, trigger, and turn.
   */
  async evaluateReflection(input: {
    readonly cwd: string
    readonly sessionId: string
    readonly trigger: Exclude<MemoryReflectionTrigger, 'manual'>
    readonly turnId?: string
  }): Promise<void> {
    const runtime = await this.runtimeFor(input.cwd)
    const session = this.findSession(input.sessionId)
    if (session === undefined || !isTopLevelSession(session)) return
    const stepCount = await this.sessionStepCount(session)
    const lastStep = runtime.state.sessionSteps[input.sessionId] ?? 0
    if (input.trigger === 'steps' && stepCount - lastStep < this.config.reflectionSteps) return
    const model = await this.captureModel(input.sessionId, session)
    const snapshot = this.snapshotFromEvents(await session.readEvents(), this.config.reflectionSnapshotChars)
    await this.withLock(runtime, async () => {
      await this.enqueueOrCoalesce(runtime, {
        trigger: input.trigger,
        sessionId: input.sessionId,
        ...input.turnId === undefined ? {} : { turnId: input.turnId },
        model,
        snapshot,
        stepCount,
        requiresPrompt: !runtime.gateOpen,
      })
    })
    this.kick(runtime)
  }

  /**
   * Record one settled top-level turn delta and enqueue facts extraction once
   * the configured debounce count is reached.
   * @param input - workspace directory, session identity, and settled turn.
   */
  async evaluateFacts(input: {
    readonly cwd: string
    readonly sessionId: string
    readonly turnId?: string
  }): Promise<void> {
    const runtime = await this.runtimeFor(input.cwd)
    const session = this.findSession(input.sessionId)
    if (session === undefined || !isTopLevelSession(session)) return
    const perTurnChars = Math.max(1, Math.floor(this.config.factsSnapshotChars / this.config.factsDebounceTurns))
    const delta = await this.turnDelta(session, input.turnId, perTurnChars)
    if (delta === undefined) return
    const model = await this.captureModel(input.sessionId, session)
    await this.withLock(runtime, async () => {
      const existing = runtime.state.pendingFacts[input.sessionId] ?? []
      if (existing.some(entry => entry.turnId === delta.turnId)) return
      const next: PersistedFactsDelta[] = [
        ...existing,
        { turnId: delta.turnId, text: delta.text, createdAt: Date.now() },
      ].slice(-this.config.factsDebounceTurns)
      runtime.state = {
        ...runtime.state,
        pendingFacts: { ...runtime.state.pendingFacts, [input.sessionId]: next },
      }
      this.enqueueFactsLocked(runtime, input.sessionId, model)
      await this.persist(runtime)
    })
    this.kick(runtime)
  }

  /**
   * Enqueue a manual reflection for one workspace session, live or stored in
   * this workspace.
   * @param input - workspace directory, session identity, and optional turn.
   * @returns the created or coalesced job view.
   */
  async reflect(input: {
    readonly cwd: string
    readonly sessionId: string
    readonly turnId?: string
  }): Promise<MemoryJobView> {
    const runtime = await this.runtimeFor(input.cwd)
    const target = await this.loadReflectionTarget({
      cwd: input.cwd,
      sessionId: input.sessionId,
      signal: new AbortController().signal,
    })
    const stepCount = this.sessionStepCountFrom(target.events)
    const model = await this.captureModel(input.sessionId, target.liveSession, target.events)
    const snapshot = this.snapshotFromEvents(target.events, this.config.reflectionSnapshotChars)
    const job = await this.withLock(runtime, async () => {
      if (!runtime.gateOpen) {
        this.clearPromptGate(runtime)
      }
      return this.enqueueOrCoalesce(runtime, {
        trigger: 'manual',
        sessionId: input.sessionId,
        ...input.turnId === undefined ? {} : { turnId: input.turnId },
        model,
        snapshot,
        stepCount,
        requiresPrompt: false,
      })
    })
    this.scheduleBackoffTimers(runtime)
    await this.flushReadyFacts(runtime)
    this.kick(runtime)
    return viewOf(job, text => this.ctx.memory.mask(text))
  }

  private async evaluateAutomaticDream(
    runtime: IdentityRuntime,
    input: {
      readonly cwd: string
      readonly sessionId?: string
      readonly trigger: Exclude<MemoryDreamTrigger, 'manual'>
      readonly model?: JobModel
    },
  ): Promise<void> {
    if (this.isDisposed() || !runtime.gateOpen) return
    const captured = input.model
      ?? await this.captureModel(input.sessionId, input.sessionId === undefined ? undefined : this.findSession(input.sessionId))
    const snapshot = await this.ctx.memory.snapshot(input.cwd)
    if (snapshot.revision === null || snapshot.notes.length === 0) return
    await this.withLock(runtime, async () => {
      if (this.isDisposed() || !runtime.gateOpen) return
      const now = Date.now()
      if (runtime.state.lastDreamAt !== undefined
        && now - runtime.state.lastDreamAt < this.config.dreamMinIntervalMs) return
      if (runtime.state.jobs.some(job => job.kind === 'dream'
        && (job.state === 'queued' || job.state === 'running' || job.state === 'backoff'))) return
      await this.enqueueDream(runtime, {
        trigger: input.trigger,
        ...input.sessionId === undefined ? {} : { sessionId: input.sessionId },
        model: captured,
        requiresPrompt: false,
        now,
      })
      runtime.state = { ...runtime.state, lastDreamAt: now }
      await this.persist(runtime)
    })
    this.scheduleBackoffTimers(runtime)
    this.kick(runtime)
  }

  /**
   * Enqueue a manual dream consolidation for one workspace. Manual requests
   * bypass the automatic minimum interval and coalesce with active or queued
   * dream jobs.
   * @param input - workspace directory and optional current session identity.
   * @returns the created or coalesced job view.
   */
  async dream(input: { readonly cwd: string; readonly sessionId?: string }): Promise<MemoryJobView> {
    const runtime = await this.runtimeFor(input.cwd)
    let live: Session | undefined
    if (input.sessionId !== undefined) {
      const target = await this.loadReflectionTarget({
        cwd: input.cwd,
        sessionId: input.sessionId,
        signal: new AbortController().signal,
      })
      live = target.liveSession
    }
    const model = await this.captureModel(input.sessionId, live)
    const job = await this.withLock(runtime, async () => {
      if (!runtime.gateOpen) this.clearPromptGate(runtime)
      const now = Date.now()
      const enqueued = await this.enqueueDream(runtime, {
        trigger: 'manual',
        ...input.sessionId === undefined ? {} : { sessionId: input.sessionId },
        model,
        requiresPrompt: false,
        now,
      })
      runtime.state = { ...runtime.state, lastDreamAt: now }
      await this.persist(runtime)
      return enqueued
    })
    this.scheduleBackoffTimers(runtime)
    await this.flushReadyFacts(runtime)
    this.kick(runtime)
    return viewOf(job, text => this.ctx.memory.mask(text))
  }

  /**
   * Schedule the idle dream check for one top-level workspace session.
   * @param input - workspace directory and session identity.
   * @returns after the timer is scheduled.
   */
  scheduleIdleDream(input: { readonly cwd: string; readonly sessionId: string }): Promise<void> {
    if (this.isDisposed()) return Promise.resolve()
    const live = this.findSession(input.sessionId)
    if (live !== undefined) {
      void this.captureModel(input.sessionId, live).then((model) => {
        if (this.isDisposed()) return
        if (this.sessionModels.size >= 200 && !this.sessionModels.has(input.sessionId)) {
          const oldest = this.sessionModels.keys().next().value
          if (oldest !== undefined) this.sessionModels.delete(oldest)
        }
        this.sessionModels.set(input.sessionId, model)
      }).catch((_captureError: unknown) => {
        // Idle scheduling still proceeds; close-triggered runs fall back to live or dedicated capture.
      })
    }
    const existing = this.idleDreams.get(input.sessionId)
    if (existing !== undefined) clearTimeout(existing)
    const timer = setTimeout(() => {
      this.idleDreams.delete(input.sessionId)
      void this.onIdleDream(input)
    }, this.config.dreamIdleMs)
    timer.unref()
    this.idleDreams.set(input.sessionId, timer)
    return Promise.resolve()
  }

  /**
   * Cancel a pending idle dream check for one session.
   * @param sessionId - top-level session identity.
   */
  cancelIdleDream(sessionId: string): void {
    const timer = this.idleDreams.get(sessionId)
    if (timer === undefined) return
    clearTimeout(timer)
    this.idleDreams.delete(sessionId)
  }

  private async onIdleDream(input: { readonly cwd: string; readonly sessionId: string }): Promise<void> {
    if (this.isDisposed()) return
    try {
      const agent = this.ctx.get('agents')?.get(input.sessionId as Session['id'])
      if (agent !== undefined && agent.status === 'running') {
        // The session became active again while the idle timer was firing; recheck later.
        await this.scheduleIdleDream(input)
        return
      }
      const session = this.findSession(input.sessionId)
      if (session === undefined || !isTopLevelSession(session)) return
      const runtime = await this.runtimeFor(input.cwd)
      await this.evaluateAutomaticDream(runtime, {
        trigger: 'idle',
        cwd: input.cwd,
        sessionId: input.sessionId,
      })
    } catch (error) {
      if (this.isDisposed()) return
      this.ctx.logger.warn(`memory idle dream trigger skipped: ${this.ctx.memory.mask(errorMessage(error))}`)
    }
  }

  /**
   * Observe that a top-level workspace session closed and evaluate a close-triggered dream.
   * @param input - workspace directory and session identity.
   */
  async notifySessionClosed(input: { readonly cwd: string; readonly sessionId: string }): Promise<void> {
    this.cancelIdleDream(input.sessionId)
    if (this.isDisposed()) return
    try {
      const live = this.findSession(input.sessionId)
      const cached = this.sessionModels.get(input.sessionId)
      const model = live !== undefined
        ? await this.captureModel(input.sessionId, live)
        : cached
      this.sessionModels.delete(input.sessionId)
      const runtime = await this.runtimeFor(input.cwd)
      await this.evaluateAutomaticDream(runtime, {
        trigger: 'close',
        cwd: input.cwd,
        sessionId: input.sessionId,
        ...model === undefined ? {} : { model },
      })
    } catch (error) {
      if (this.isDisposed()) return
      this.ctx.logger.warn(`memory close dream trigger skipped: ${this.ctx.memory.mask(errorMessage(error))}`)
    }
  }

  /**
   * Retry a parked or backed-off job, preserving its captured input.
   * @param input - workspace directory and optional exact job identity.
   * @returns the retried job view.
   */
  async retry(input: { readonly cwd: string; readonly jobId?: string }): Promise<MemoryJobView> {
    const runtime = await this.runtimeFor(input.cwd)
    const selected = await this.withLock(runtime, async () => {
      const candidates = input.jobId === undefined
        ? runtime.state.jobs.filter(job => job.state === 'parked').sort((left, right) => right.updatedAt - left.updatedAt)
        : runtime.state.jobs.filter(job => job.id === input.jobId)
      const job = candidates[0]
      if (job === undefined) {
        throw new MemoryError(
          input.jobId === undefined ? 'no parked memory job exists to retry' : `memory job "${input.jobId}" was not found`,
          'MEMORY_JOB_NOT_FOUND',
          { details: { jobId: input.jobId ?? null } },
        )
      }
      if (job.state !== 'parked' && job.state !== 'backoff') {
        throw new MemoryError(
          `memory job "${job.id}" is in state "${job.state}" and cannot be retried`,
          'MEMORY_JOB_NOT_RETRYABLE',
          { details: { state: job.state } },
        )
      }
      let model: JobModel = {
        source: job.modelSource,
        ...job.provider === undefined ? {} : { provider: job.provider },
        ...job.model === undefined ? {} : { model: job.model },
        ...job.reasoningEffort === undefined ? {} : { reasoningEffort: job.reasoningEffort },
      }
      if (job.sessionId !== undefined) {
        const recaptured = await this.captureModel(job.sessionId)
        const routed = recaptured.provider !== undefined && recaptured.model !== undefined
        const dedicatedRemoved = recaptured.source === 'inherited' && model.source === 'dedicated'
        if (routed || dedicatedRemoved) model = recaptured
      }
      if (!runtime.gateOpen) this.clearPromptGate(runtime)
      const timer = job.nextAttemptAt === undefined ? undefined : runtime.timers.get(job.id)
      if (timer !== undefined) {
        clearTimeout(timer)
        runtime.timers.delete(job.id)
      }
      const {
        error: _previousError,
        nextAttemptAt: _previousAttemptAt,
        requiresPrompt: _previousGate,
        provider: _previousProvider,
        model: _previousModel,
        reasoningEffort: _previousEffort,
        ...jobRest
      } = job
      const retried: PersistedJob = {
        ...jobRest,
        state: 'queued',
        attempts: 0,
        updatedAt: Date.now(),
        modelSource: model.source,
        ...model.provider === undefined ? {} : { provider: model.provider },
        ...model.model === undefined ? {} : { model: model.model },
        ...model.reasoningEffort === undefined ? {} : { reasoningEffort: model.reasoningEffort },
      }
      runtime.state = this.updateJob(runtime.state, job.id, () => retried)
      await this.persist(runtime)
      return retried
    })
    this.scheduleBackoffTimers(runtime)
    await this.flushReadyFacts(runtime)
    this.kick(runtime)
    return viewOf(selected, text => this.ctx.memory.mask(text))
  }
}

export default MemoryAutomation
