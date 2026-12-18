/**
 * Workspace memory service: per-identity user-private Markdown-plus-Git
 * repositories, committed-HEAD note operations, projection compilation, and
 * credential-safe rendering.
 *
 * @module @deepseek-ai/dsh-memory
 */

import { resolve } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { MemoryAutomationFace, MemoryAutomationStatus } from './automation-contract.ts'
import { credentialCategories, maskCredentials } from './credentials.ts'
import { Config, resolveConfig, type ResolvedConfig } from './config.ts'
import type {} from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-subprocess'
import { MemoryError } from './error.ts'
import { GitRunner } from './git.ts'
import {
  assertValidNotePath,
  isSystemNotePath,
  parseNote,
  screenNotePath,
  type MemoryNote,
} from './note.ts'
import {
  renderBaselineProjection,
  renderUpdateProjection,
  type MemoryUpdateChange,
  type ProjectionBudgets,
} from './projection.ts'
import {
  MemoryRepository,
  type MemoryChange,
  type MemoryCommittedChange,
  type MemoryCommitResult,
  type MemoryIdentity,
  type MemorySessionCommit,
  type MemorySnapshot,
  type MemoryWriter,
} from './repository.ts'
import type {
  MemoryJobView,
  MemoryModelStatus,
  MemoryReflectionTrigger,
  MemoryWorkspaceDreamRequest,
  MemoryWorkspaceNote,
  MemoryWorkspaceNoteDeleteRequest,
  MemoryWorkspaceNoteDeleteValue,
  MemoryWorkspaceNoticeAcknowledgeRequest,
  MemoryWorkspaceNoticeAcknowledgeValue,
  MemoryWorkspaceNoteReadRequest,
  MemoryWorkspaceNoteWriteRequest,
  MemoryWorkspaceNoteWriteValue,
  MemoryWorkspaceReflectRequest,
  MemoryWorkspaceRetryRequest,
  MemoryWorkspaceSnapshot,
  MemoryWorkspaceSnapshotRequest,
} from './types.ts'

/** Maximum characters of a search excerpt returned by the memory service. */
const SEARCH_EXCERPT_CHARS = 240

declare module '@deepseek-ai/cordis' {
  interface Context {
    memory: MemoryService
  }
}

/** Model-facing summary of one committed memory note. */
export interface MemoryNoteSummary {
  /** Repository-relative note path, credential-masked for model output. */
  readonly path: string
  /** Credential-masked note description. */
  readonly description: string
}

/** Result of listing committed memory notes. */
export interface MemoryListResult {
  /** Committed `HEAD` revision, or null before the first commit. */
  readonly revision: string | null
  /** Committed notes sorted by path. */
  readonly notes: readonly MemoryNoteSummary[]
}

/** One lexical search result over committed memory. */
export interface MemorySearchMatch extends MemoryNoteSummary {
  /** Credential-masked excerpt around the first matching term. */
  readonly excerpt: string
}

/** Result of searching committed memory notes. */
export interface MemorySearchResult {
  /** Committed `HEAD` revision, or null before the first commit. */
  readonly revision: string | null
  /** Matching notes sorted by path. */
  readonly matches: readonly MemorySearchMatch[]
}

/** Result of reading one committed memory note. */
export interface MemoryReadResult extends MemoryNoteSummary {
  /** Committed `HEAD` revision containing the note. */
  readonly revision: string
  /** Complete note text with recognized credentials masked. */
  readonly content: string
}

/** Result of writing one committed memory note. */
export interface MemoryWriteResult {
  /** New committed `HEAD` revision. */
  readonly revision: string
  /** Validated note path. */
  readonly path: string
  /** Whether the note was created or updated. */
  readonly action: 'created' | 'updated'
}

/** Result of deleting one committed memory note. */
export interface MemoryDeleteResult {
  /** New committed `HEAD` revision. */
  readonly revision: string
  /** Validated note path. */
  readonly path: string
  /** Always `deleted` when the operation succeeds. */
  readonly action: 'deleted'
}

/** Revision expected by an optimistic memory commit. */
export interface MemoryCommitOptions {
  /** Expected `HEAD` revision (`null` requires an empty repository); omitted skips the check. */
  readonly expectedRevision?: string | null
  /** Caller cancellation. */
  readonly signal?: AbortSignal
}

/** Pinned projection state recorded by earlier session context. */
export interface MemoryPinnedRevision {
  /** Memory identity the pin belongs to. */
  readonly identity: string
  /** Committed revision the pin represents. */
  readonly revision: string
}

/** Reason a baseline projection was emitted. */
export type MemoryBaselineReason = 'initial' | 'compaction' | 'reset' | 'identity'

/** Input to one projection plan compilation. */
export interface CompileProjectionOptions {
  /** Recorded baseline/update pin from the session log, or null when none exists. */
  readonly pinned?: MemoryPinnedRevision | null
  /** Emit a fresh baseline even when the pin still exists (for example after compaction). */
  readonly forceBaseline?: boolean
  /** Reason attached when {@link CompileProjectionOptions.forceBaseline} produces a baseline. */
  readonly forceBaselineReason?: 'compaction'
  /** Caller cancellation. */
  readonly signal?: AbortSignal
}

/** Projection decision for one model step. */
export type MemoryProjectionPlan =
  | { readonly kind: 'none' }
  | {
    readonly kind: 'baseline'
    readonly identity: MemoryIdentity
    readonly revision: string
    readonly reset: boolean
    readonly reason: MemoryBaselineReason
    readonly text: string
  }
  | {
    readonly kind: 'update'
    readonly identity: MemoryIdentity
    readonly fromRevision: string
    readonly revision: string
    readonly text: string
  }

function credentialError(where: 'path' | 'content', categories: readonly string[]): MemoryError {
  return new MemoryError(
    `memory note ${where} contains a recognized credential pattern (${categories.join(', ')})`,
    'MEMORY_CREDENTIAL_REJECTED',
    { categories },
  )
}

function validateNoteContent(content: unknown, maxNoteBytes: number): string {
  if (typeof content !== 'string') {
    throw new MemoryError('memory note content must be a string', 'MEMORY_INVALID_NOTE')
  }
  const categories = credentialCategories(content)
  if (categories.length > 0) throw credentialError('content', categories)
  if (Buffer.byteLength(content, 'utf8') > maxNoteBytes) {
    throw new MemoryError(
      `memory note exceeds the configured ${maxNoteBytes}-byte limit`,
      'MEMORY_NOTE_TOO_LARGE',
    )
  }
  parseNote(content)
  return content
}

function invalidRemoteRequest(field: string, message: string): never {
  throw new RemoteError('memory/invalid-request', message, { field })
}

function requireWorkspacePath(request: { readonly workspacePath?: unknown }): string {
  if (typeof request.workspacePath !== 'string' || request.workspacePath === '') {
    invalidRemoteRequest('workspacePath', 'memory workspacePath must be a non-empty string')
  }
  return request.workspacePath
}

function requireNotePath(request: { readonly path?: unknown }): string {
  if (typeof request.path !== 'string' || request.path === '') {
    invalidRemoteRequest('path', 'memory note path must be a non-empty string')
  }
  return request.path
}

function requireExpectedRevision(value: unknown): string | null {
  if (value === null) return null
  if (typeof value !== 'string' || value === '') {
    invalidRemoteRequest('expectedRevision', 'memory expectedRevision must be a non-empty revision or null')
  }
  return value
}

function remoteMemoryError(
  error: MemoryError,
  limits: { readonly maxNoteBytes: number; readonly lockTimeoutMs: number },
  request: { readonly workspacePath: string; readonly path?: string },
): RemoteError {
  const message = maskCredentials(error.message)
  switch (error.code) {
    case 'MEMORY_IDENTITY_UNAVAILABLE':
      return new RemoteError('memory/workspace-unavailable', message, {
        workspacePath: request.workspacePath,
      }, { cause: error })
    case 'MEMORY_INVALID_PATH':
      return new RemoteError('memory/invalid-path', message, { path: request.path ?? '' }, { cause: error })
    case 'MEMORY_INVALID_NOTE':
      return new RemoteError('memory/invalid-note', message, { path: request.path ?? '' }, { cause: error })
    case 'MEMORY_NOTE_TOO_LARGE':
      return new RemoteError('memory/note-too-large', message, { maxBytes: limits.maxNoteBytes }, { cause: error })
    case 'MEMORY_CREDENTIAL_REJECTED':
      return new RemoteError('memory/credential-rejected', message, {
        categories: [...(error.categories ?? [])],
      }, { cause: error })
    case 'MEMORY_NOTE_NOT_FOUND':
      return new RemoteError('memory/note-not-found', message, { path: request.path ?? '' }, { cause: error })
    case 'MEMORY_CONFLICT':
      return new RemoteError('memory/conflict', message, {
        currentRevision: error.currentRevision ?? null,
        expectedRevision: error.expectedRevision ?? null,
      }, { cause: error })
    case 'MEMORY_LOCK_TIMEOUT':
      return new RemoteError('memory/lock-timeout', message, { timeoutMs: limits.lockTimeoutMs }, { cause: error })
    case 'MEMORY_INVALID_REQUEST':
      return new RemoteError('memory/invalid-request', message, { field: 'request' }, { cause: error })
    case 'MEMORY_AUTOMATION_UNAVAILABLE':
      return new RemoteError('memory/automation-unavailable', message, {
        operation: typeof error.details?.['operation'] === 'string' ? error.details['operation'] : 'memory',
      }, { cause: error })
    case 'MEMORY_SESSION_UNAVAILABLE':
      return new RemoteError('memory/session-unavailable', message, {
        sessionId: typeof error.details?.['sessionId'] === 'string' ? error.details['sessionId'] : '',
      }, { cause: error })
    case 'MEMORY_JOB_NOT_FOUND':
      return new RemoteError('memory/job-not-found', message, {
        jobId: typeof error.details?.['jobId'] === 'string' ? error.details['jobId'] : null,
      }, { cause: error })
    case 'MEMORY_JOB_NOT_RETRYABLE':
      return new RemoteError('memory/job-not-retryable', message, {
        state: typeof error.details?.['state'] === 'string' ? error.details['state'] : 'unknown',
      }, { cause: error })
    case 'MEMORY_QUEUE_FULL':
      return new RemoteError('memory/queue-full', message, {
        scope: error.details?.['scope'] === 'session' ? 'session' : 'workspace',
        maxQueuedTotal: typeof error.details?.['maxQueuedTotal'] === 'number' ? error.details['maxQueuedTotal'] : 0,
        ...typeof error.details?.['maxQueuedPerSession'] === 'number'
          ? { maxQueuedPerSession: error.details['maxQueuedPerSession'] }
          : {},
      }, { cause: error })
    case 'MEMORY_MODEL_UNAVAILABLE':
      return new RemoteError('memory/model-unavailable', message, {
        source: typeof error.details?.['source'] === 'string' ? error.details['source'] : 'inherited',
        provider: typeof error.details?.['provider'] === 'string' ? error.details['provider'] : null,
        model: typeof error.details?.['model'] === 'string' ? error.details['model'] : null,
        reason: typeof error.details?.['reason'] === 'string' ? error.details['reason'] : message,
      }, { cause: error })
    default:
      return new RemoteError('memory/failed', message, { memoryCode: error.code }, { cause: error })
  }
}

function excerpt(body: string, terms: readonly string[]): string {
  const lower = body.toLowerCase()
  let index = -1
  for (const term of terms) {
    const found = lower.indexOf(term)
    if (found >= 0 && (index < 0 || found < index)) index = found
  }
  const characters = Array.from(body)
  if (characters.length <= SEARCH_EXCERPT_CHARS) return body
  if (index < 0) return characters.slice(0, SEARCH_EXCERPT_CHARS).join('')
  const before = Math.max(0, index - Math.floor(SEARCH_EXCERPT_CHARS / 3))
  const codePointOffset = Array.from(body.slice(0, before)).length
  return characters.slice(codePointOffset, codePointOffset + SEARCH_EXCERPT_CHARS).join('')
}

function pathOf(note: MemoryNote): string {
  return maskCredentials(note.path)
}

function descriptionOf(note: MemoryNote): string {
  return maskCredentials(note.description)
}

/**
 * Workspace memory service. It registers no prompt, tool, or model behavior;
 * the memory session integration consumes this service through `ctx.memory`.
 */
export class MemoryService extends TypertRemoteService {
  static inject = ['subprocess']
  static Config = Config

  /** Resolved, validated service configuration. */
  readonly config: ResolvedConfig

  private readonly git: GitRunner
  private readonly repository: MemoryRepository
  private readonly identities = new Map<string, Promise<MemoryIdentity>>()
  private readonly knownIdentities = new Map<string, MemoryIdentity>()
  private readonly sessionCommits = new Map<string, {
    readonly head: string | null
    readonly commit: Promise<MemorySessionCommit | null>
  }>()
  private automation: MemoryAutomationFace | undefined

  /**
   * @param ctx - plugin context carrying the subprocess seam.
   * @param config - deployment configuration; omitted fields use documented defaults.
   */
  constructor(ctx: Context, config: Config = {}) {
    super(ctx, 'memory')
    this.config = resolveConfig(config)
    this.git = new GitRunner(
      ctx.subprocess,
      this.config.gitTimeoutMs,
      signal => ctx.subprocess.resolveExecutable('git', undefined, signal),
    )
    this.repository = new MemoryRepository(
      this.config.memoryRoot,
      this.config.runtimeRoot,
      this.config.maxNoteBytes,
      this.config.lockTimeoutMs,
      this.git,
      (message) => { this.ctx.logger.warn(message) },
    )
  }

  private signalOf(signal: AbortSignal | undefined): AbortSignal {
    return signal ?? new AbortController().signal
  }

  /**
   * Resolve the workspace memory identity for a session working directory.
   * @param cwd - session working directory.
   * @param signal - optional cancellation.
   * @returns the canonical identity, repository path, and runtime path.
   */
  resolveIdentity(cwd: string, signal?: AbortSignal): Promise<MemoryIdentity> {
    const key = resolve(cwd)
    const cached = this.identities.get(key)
    if (cached !== undefined) return cached
    const pending = this.repository.resolveIdentity(cwd, this.signalOf(signal)).then((identity) => {
      this.knownIdentities.set(identity.id, identity)
      return identity
    }).catch((error: unknown) => {
      this.identities.delete(key)
      throw error
    })
    this.identities.set(key, pending)
    return pending
  }

  /**
   * Resolve the memory identity of another project that contains a successfully
   * touched local file path, without creating its memory repository. Only an
   * identity whose repository already exists is returned.
   * @param filePath - touched local file or directory path.
   * @param signal - optional cancellation.
   * @returns the containing project identity with an existing repository, or null.
   */
  async resolveTouchedProject(filePath: string, signal?: AbortSignal): Promise<MemoryIdentity | null> {
    const identity = await this.repository.resolveTouchedIdentity(filePath, this.signalOf(signal))
    if (identity !== null) this.knownIdentities.set(identity.id, identity)
    return identity
  }

  private requireKnownIdentity(identityId: string): MemoryIdentity {
    const identity = this.knownIdentities.get(identityId)
    if (identity === undefined) {
      throw new MemoryError(
        `memory: workspace identity ${JSON.stringify(identityId)} is not known`,
        'MEMORY_IDENTITY_UNAVAILABLE',
      )
    }
    return identity
  }

  /**
   * Mask recognized credential material in text before model-bound rendering.
   * @param text - text to mask.
   * @returns text with recognized credential spans replaced by `***`.
   */
  mask(text: string): string {
    return maskCredentials(text)
  }

  /**
   * Attach the optional automatic memory runtime that supplies model, job, and
   * reflection status. Only one runtime may be attached at a time.
   * @param face - automatic memory runtime implementation.
   * @returns disposer detaching this exact runtime.
   */
  attachAutomation(face: MemoryAutomationFace): () => void {
    if (this.automation !== undefined) {
      throw new MemoryError('memory: an automatic memory runtime is already attached', 'MEMORY_AUTOMATION_UNAVAILABLE', {
        details: { operation: 'attach' },
      })
    }
    this.automation = face
    return () => {
      if (this.automation === face) this.automation = undefined
    }
  }

  /**
   * Validate one complete note text against the configured format, byte limit,
   * and credential screening rules.
   * @param content - untrusted complete Markdown note text.
   * @returns the same validated content.
   */
  validateNoteContent(content: string): string {
    return validateNoteContent(content, this.config.maxNoteBytes)
  }

  /**
   * Validate one untrusted repository-relative note path, including credential
   * screening and traversal rules.
   * @param path - untrusted note path.
   * @returns the validated path.
   */
  validateNotePath(path: string): string {
    screenNotePath(path)
    return assertValidNotePath(path)
  }

  /**
   * Check whether a provider/model selection can currently be prepared.
   * @param provider - provider route.
   * @param model - model id.
   * @param reasoningEffort - optional explicit reasoning effort.
   * @param signal - cancellation.
   * @returns null when available, or a safe actionable reason.
   */
  async checkModelAvailable(
    provider: string,
    model: string,
    reasoningEffort: string | undefined,
    signal?: AbortSignal,
  ): Promise<string | null> {
    const llm = this.ctx.get('llm')
    if (llm === undefined) return 'Language model service is unavailable; mount an LLM provider plugin.'
    if (!llm.listProviders().some(entry => entry.id === provider)) {
      return `Provider "${provider}" is unavailable; configure or enable a provider plugin for it.`
    }
    try {
      const info = await llm.resolveModelInfo(provider, model, signal)
      if (reasoningEffort !== undefined) {
        if (info.reasoning === undefined || !info.reasoning.efforts.some(effort => effort.id === reasoningEffort)) {
          return `Model "${provider}/${model}" does not support reasoning effort "${reasoningEffort}".`
        }
      }
      return null
    } catch (error) {
      return `Model "${provider}/${model}" is unavailable: ${maskCredentials(error instanceof Error ? error.message : String(error))}`
    }
  }

  /**
   * Read the effective background memory model for one workspace/session.
   * @param sessionId - current top-level session, when known.
   * @param signal - cancellation.
   * @returns effective source, provider/model selection, and availability.
   */
  async modelStatus(sessionId?: string, signal?: AbortSignal): Promise<MemoryModelStatus> {
    if (this.config.memoryModel !== undefined) {
      const selected = this.config.memoryModel
      const degradation = await this.checkModelAvailable(
        selected.provider,
        selected.model,
        selected.reasoningEffort,
        signal,
      )
      return {
        source: 'dedicated',
        provider: selected.provider,
        model: selected.model,
        ...selected.reasoningEffort === undefined ? {} : { reasoningEffort: selected.reasoningEffort },
        available: degradation === null,
        ...degradation === null ? {} : { degradation },
      }
    }
    return {
      source: 'inherited',
      available: false,
      degradation: sessionId === undefined
        ? 'No session is selected; background memory work inherits the triggering session model.'
        : 'No automatic memory runtime is mounted to resolve the inherited session model.',
    }
  }

  /**
   * Read automation status for one workspace: effective model, jobs, notice, and
   * durable-state health.
   * @param cwd - workspace working directory.
   * @param sessionId - current top-level session, when known.
   * @param signal - cancellation.
   * @returns automation status; empty jobs and base model status without a runtime.
   */
  async automationStatus(
    cwd: string,
    sessionId: string | undefined,
    signal?: AbortSignal,
  ): Promise<MemoryAutomationStatus> {
    if (this.automation !== undefined) {
      return this.automation.status(cwd, sessionId, this.signalOf(signal))
    }
    const model = await this.modelStatus(sessionId, signal)
    return { model, jobs: [] }
  }

  /**
   * Notify the automatic runtime that a top-level session accepted a user prompt.
   * @param input - workspace directory and session identity.
   */
  async notifyPromptAccepted(input: { readonly cwd: string; readonly sessionId: string }): Promise<void> {
    if (this.automation === undefined) return
    try {
      await this.automation.notifyPromptAccepted(input)
    } catch (error) {
      this.ctx.logger.warn(`memory automation prompt notification skipped: ${maskCredentials(error instanceof Error ? error.message : String(error))}`)
    }
  }

  /**
   * Evaluate automatic reflection triggers at a session settle boundary.
   * @param input - workspace directory, session identity, trigger, and turn.
   */
  async evaluateReflection(input: {
    readonly cwd: string
    readonly sessionId: string
    readonly trigger: Exclude<MemoryReflectionTrigger, 'manual'>
    readonly turnId?: string
  }): Promise<void> {
    if (this.automation === undefined) return
    try {
      await this.automation.evaluateReflection(input)
    } catch (error) {
      this.ctx.logger.warn(`memory reflection evaluation skipped: ${maskCredentials(error instanceof Error ? error.message : String(error))}`)
    }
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
    if (this.automation === undefined) return
    try {
      await this.automation.evaluateFacts(input)
    } catch (error) {
      this.ctx.logger.warn(`memory facts evaluation skipped: ${maskCredentials(error instanceof Error ? error.message : String(error))}`)
    }
  }

  /**
   * Enqueue one manual reflection for a workspace session.
   * @param cwd - workspace working directory.
   * @param sessionId - top-level workspace session to reflect on, live or stored.
   * @param turnId - originating turn, when the request came from a turn.
   * @returns the created or coalesced job view.
   */
  async requestReflection(cwd: string, sessionId: string, turnId?: string): Promise<MemoryJobView> {
    if (this.automation === undefined) {
      throw new MemoryError(
        'memory automation is unavailable; mount @deepseek-ai/dsh-memory-automation',
        'MEMORY_AUTOMATION_UNAVAILABLE',
        { details: { operation: 'reflect' } },
      )
    }
    return this.automation.reflect({ cwd, sessionId, ...turnId === undefined ? {} : { turnId } })
  }

  /**
   * Enqueue one manual dream consolidation for a workspace.
   * @param cwd - workspace working directory.
   * @param sessionId - current top-level session used for inherited model selection, when available.
   * @returns the created or coalesced job view.
   */
  async requestDream(cwd: string, sessionId?: string): Promise<MemoryJobView> {
    if (this.automation === undefined) {
      throw new MemoryError(
        'memory automation is unavailable; mount @deepseek-ai/dsh-memory-automation',
        'MEMORY_AUTOMATION_UNAVAILABLE',
        { details: { operation: 'dream' } },
      )
    }
    return this.automation.dream({ cwd, ...sessionId === undefined ? {} : { sessionId } })
  }

  /**
   * Schedule the idle dream check for one top-level workspace session.
   * @param input - workspace directory and session identity.
   */
  async scheduleIdleDream(input: { readonly cwd: string; readonly sessionId: string }): Promise<void> {
    if (this.automation === undefined) return
    try {
      await this.automation.scheduleIdleDream(input)
    } catch (error) {
      this.ctx.logger.warn(`memory dream idle schedule skipped: ${maskCredentials(error instanceof Error ? error.message : String(error))}`)
    }
  }

  /**
   * Cancel a pending idle dream check for one session.
   * @param sessionId - top-level session identity.
   */
  cancelIdleDream(sessionId: string): void {
    this.automation?.cancelIdleDream(sessionId)
  }

  /**
   * Notify the automatic runtime that one top-level session closed.
   * @param input - workspace directory and session identity.
   */
  async notifySessionClosed(input: { readonly cwd: string; readonly sessionId: string }): Promise<void> {
    if (this.automation === undefined) return
    try {
      await this.automation.notifySessionClosed(input)
    } catch (error) {
      this.ctx.logger.warn(`memory dream close trigger skipped: ${maskCredentials(error instanceof Error ? error.message : String(error))}`)
    }
  }

  /**
   * Retry a parked or backed-off memory job.
   * @param cwd - workspace working directory.
   * @param jobId - exact job identity, or omitted for the latest parked job.
   * @returns the retried job view.
   */
  async retryMemoryJob(cwd: string, jobId?: string): Promise<MemoryJobView> {
    if (this.automation === undefined) {
      throw new MemoryError(
        'memory automation is unavailable; mount @deepseek-ai/dsh-memory-automation',
        'MEMORY_AUTOMATION_UNAVAILABLE',
        { details: { operation: 'retry' } },
      )
    }
    return this.automation.retry({ cwd, ...jobId === undefined ? {} : { jobId } })
  }

  /**
   * Acknowledge one pending one-time memory notice for a session.
   * @param cwd - workspace working directory.
   * @param sessionId - session that received the notice.
   * @param noticeId - notice identity from the snapshot.
   */
  async acknowledgeMemoryNotice(cwd: string, sessionId: string, noticeId: string): Promise<void> {
    if (this.automation === undefined) {
      throw new MemoryError(
        'memory automation is unavailable; mount @deepseek-ai/dsh-memory-automation',
        'MEMORY_AUTOMATION_UNAVAILABLE',
        { details: { operation: 'acknowledge-notice' } },
      )
    }
    await this.automation.acknowledgeNotice({ cwd, sessionId, noticeId })
  }

  /**
   * Read the latest commit attributed to one session through its commit trailers.
   * @param cwd - session working directory.
   * @param sessionId - originating top-level session identity.
   * @param signal - optional cancellation.
   * @returns the latest attributed revision and time, or null when none exists.
   */
  async lastCommitForSession(
    cwd: string,
    sessionId: string,
    signal?: AbortSignal,
  ): Promise<MemorySessionCommit | null> {
    const effective = this.signalOf(signal)
    const identity = await this.resolveIdentity(cwd, effective)
    const head = await this.repository.headRevision(identity, effective)
    const key = `${identity.id}\0${sessionId}`
    const cached = this.sessionCommits.get(key)
    if (cached !== undefined && cached.head === head) return cached.commit
    const pending = this.repository.lastSessionCommit(identity, sessionId, effective).catch((error: unknown) => {
      if (this.sessionCommits.get(key)?.commit === pending) this.sessionCommits.delete(key)
      throw error
    })
    this.sessionCommits.set(key, { head, commit: pending })
    return pending
  }

  private projectionBudgets(): ProjectionBudgets {
    return {
      systemBudgetChars: this.config.systemBudgetChars,
      externalBudgetChars: this.config.externalBudgetChars,
      updateBudgetChars: this.config.updateBudgetChars,
    }
  }

  /**
   * Read the committed snapshot at `HEAD` without creating a repository.
   * Returned notes contain raw stored text; callers rendering toward a model
   * must use the masked list/search/read/compile methods.
   * @param cwd - session working directory.
   * @param signal - optional cancellation.
   * @returns the committed revision and valid notes.
   */
  async snapshot(cwd: string, signal?: AbortSignal): Promise<MemorySnapshot> {
    const effective = this.signalOf(signal)
    const identity = await this.resolveIdentity(cwd, effective)
    return this.repository.snapshot(identity, effective)
  }

  /**
   * Read the committed snapshot at `HEAD` for a previously resolved known
   * identity without creating or writing anything. Used for read-only
   * cross-project recall.
   * @param identityId - known workspace memory identity id.
   * @param signal - optional cancellation.
   * @returns the committed revision and valid notes.
   */
  async snapshotByIdentity(identityId: string, signal?: AbortSignal): Promise<MemorySnapshot> {
    const identity = this.requireKnownIdentity(identityId)
    return this.repository.snapshot(identity, this.signalOf(signal))
  }

  /**
   * List committed memory notes with credential-masked paths and descriptions.
   * @param cwd - session working directory.
   * @param signal - optional cancellation.
   * @returns the committed revision and note summaries.
   */
  async list(cwd: string, signal?: AbortSignal): Promise<MemoryListResult> {
    const snapshot = await this.snapshot(cwd, signal)
    return {
      revision: snapshot.revision,
      notes: snapshot.notes.map(note => ({ path: pathOf(note), description: descriptionOf(note) })),
    }
  }

  /**
   * Search committed memory notes lexically. All query terms must occur in the
   * note's path, description, or body, ignoring case.
   * @param cwd - session working directory.
   * @param query - non-empty search query.
   * @param signal - optional cancellation.
   * @returns matching note summaries with masked excerpts.
   */
  async search(cwd: string, query: string, signal?: AbortSignal): Promise<MemorySearchResult> {
    const terms = this.searchTerms(query)
    const snapshot = await this.snapshot(cwd, signal)
    return this.searchSnapshot(snapshot, terms)
  }

  /**
   * Search committed notes of a previously resolved known identity without
   * creating or writing anything. Used by read-only cross-project recall.
   * @param identityId - known workspace memory identity id.
   * @param query - non-empty search query.
   * @param signal - optional cancellation.
   * @returns matching note summaries with masked excerpts.
   */
  async searchByIdentity(identityId: string, query: string, signal?: AbortSignal): Promise<MemorySearchResult> {
    const terms = this.searchTerms(query)
    const identity = this.requireKnownIdentity(identityId)
    const snapshot = await this.repository.snapshot(identity, this.signalOf(signal))
    return this.searchSnapshot(snapshot, terms)
  }

  private searchTerms(query: string): string[] {
    if (typeof query !== 'string' || query.trim() === '') {
      throw new MemoryError('memory search query must be a non-empty string', 'MEMORY_INVALID_REQUEST')
    }
    return query.trim().toLowerCase().split(/\s+/u).filter(term => term !== '')
  }

  private searchSnapshot(snapshot: MemorySnapshot, terms: readonly string[]): MemorySearchResult {
    const matches: MemorySearchMatch[] = []
    for (const note of snapshot.notes) {
      const haystack = `${note.path}\n${note.description}\n${note.body}`.toLowerCase()
      if (!terms.every(term => haystack.includes(term))) continue
      const maskedBody = maskCredentials(note.body)
      matches.push({
        path: pathOf(note),
        description: descriptionOf(note),
        excerpt: maskCredentials(excerpt(maskedBody, terms)),
      })
    }
    return { revision: snapshot.revision, matches }
  }

  /**
   * Read one committed note's stored text without masking for a user-facing
   * editor. Model-bound callers must use {@link MemoryService.read}.
   * @param cwd - session working directory.
   * @param path - repository-relative note path.
   * @param signal - optional cancellation.
   * @returns the stored note and its committed revision, or null when no committed note exists.
   */
  async readStored(
    cwd: string,
    path: string,
    signal?: AbortSignal,
  ): Promise<{ readonly revision: string; readonly note: MemoryNote } | null> {
    screenNotePath(path)
    assertValidNotePath(path)
    const effective = this.signalOf(signal)
    const identity = await this.resolveIdentity(cwd, effective)
    return this.repository.readNote(identity, path, effective)
  }

  /**
   * Read one committed memory note with recognized credential material masked.
   * @param cwd - session working directory.
   * @param path - repository-relative note path.
   * @param signal - optional cancellation.
   * @returns the masked note and its committed revision.
   */
  async read(cwd: string, path: string, signal?: AbortSignal): Promise<MemoryReadResult> {
    const found = await this.readStored(cwd, path, signal)
    if (found === null) {
      throw new MemoryError('memory note was not found at committed HEAD', 'MEMORY_NOTE_NOT_FOUND')
    }
    return {
      revision: found.revision,
      path: maskCredentials(found.note.path),
      description: maskCredentials(found.note.description),
      content: maskCredentials(found.note.raw),
    }
  }

  /**
   * Read one committed note of a previously resolved known identity with
   * recognized credential material masked. Read-only and never writes or
   * creates the repository; used by cross-project recall.
   * @param identityId - known workspace memory identity id.
   * @param path - repository-relative note path inside that identity.
   * @param signal - optional cancellation.
   * @returns the masked note and its committed revision.
   */
  async readByIdentity(identityId: string, path: string, signal?: AbortSignal): Promise<MemoryReadResult> {
    screenNotePath(path)
    assertValidNotePath(path)
    const identity = this.requireKnownIdentity(identityId)
    const found = await this.repository.readNote(identity, path, this.signalOf(signal))
    if (found === null) {
      throw new MemoryError('memory note was not found at committed HEAD', 'MEMORY_NOTE_NOT_FOUND')
    }
    return {
      revision: found.revision,
      path: maskCredentials(found.note.path),
      description: maskCredentials(found.note.description),
      content: maskCredentials(found.note.raw),
    }
  }

  /**
   * Commit one or more validated note changes atomically under the repository
   * write lock.
   * @param cwd - session working directory.
   * @param changes - note writes and deletes.
   * @param writer - writer kind, session id, and turn id recorded in trailers.
   * @param options - optimistic revision check and cancellation.
   * @returns the new revision and per-change outcomes.
   */
  async commit(
    cwd: string,
    changes: readonly MemoryChange[],
    writer: MemoryWriter,
    options: MemoryCommitOptions = {},
  ): Promise<MemoryCommitResult> {
    if (changes.length === 0) {
      throw new MemoryError('memory commit requires at least one note change', 'MEMORY_INVALID_REQUEST')
    }
    const seen = new Set<string>()
    const normalized: MemoryChange[] = []
    for (const change of changes) {
      screenNotePath(change.path)
      const path = assertValidNotePath(change.path)
      if (seen.has(path)) {
        throw new MemoryError('memory commit contains duplicate note paths', 'MEMORY_INVALID_REQUEST')
      }
      seen.add(path)
      if (change.kind === 'write') {
        const content = validateNoteContent(change.content, this.config.maxNoteBytes)
        normalized.push({ kind: 'write', path, content })
      } else {
        normalized.push({ kind: 'delete', path })
      }
    }
    const effective = this.signalOf(options.signal)
    const identity = await this.resolveIdentity(cwd, effective)
    const result = await this.repository.commit(identity, normalized, {
      writer,
      ...options.expectedRevision === undefined ? {} : { expectedRevision: options.expectedRevision },
      signal: effective,
    })
    if (writer.sessionId !== undefined) {
      this.sessionCommits.set(`${identity.id}\0${writer.sessionId}`, {
        head: result.revision,
        commit: Promise.resolve({
          revision: result.revision,
          committedAt: result.committedAt,
        }),
      })
    }
    return result
  }

  /**
   * Write one validated note, creating or updating it at committed `HEAD`.
   * @param cwd - session working directory.
   * @param input - note path and complete Markdown content with frontmatter.
   * @param writer - writer kind, session id, and turn id recorded in trailers.
   * @param options - optimistic revision check and cancellation.
   * @returns the new revision and change outcome.
   */
  async write(
    cwd: string,
    input: { readonly path: string; readonly content: string },
    writer: MemoryWriter,
    options: MemoryCommitOptions = {},
  ): Promise<MemoryWriteResult> {
    const result = await this.commit(cwd, [{ kind: 'write', path: input.path, content: input.content }], writer, options)
    const change = result.changes[0] as MemoryCommittedChange
    return {
      revision: result.revision,
      path: change.path,
      action: change.action === 'created' ? 'created' : 'updated',
    }
  }

  /**
   * Delete one committed note.
   * @param cwd - session working directory.
   * @param path - repository-relative note path.
   * @param writer - writer kind, session id, and turn id recorded in trailers.
   * @param options - optimistic revision check and cancellation.
   * @returns the new revision and deletion outcome.
   */
  async delete(
    cwd: string,
    path: string,
    writer: MemoryWriter,
    options: MemoryCommitOptions = {},
  ): Promise<MemoryDeleteResult> {
    const result = await this.commit(cwd, [{ kind: 'delete', path }], writer, options)
    return { revision: result.revision, path, action: 'deleted' }
  }

  /**
   * Run one Remote operation, translating expected memory failures into typed
   * Remote failures with masked diagnostics.
   * @param request - workspace path and optional note path for error details.
   * @param operation - operation receiving the call cancellation signal.
   * @param signal - Remote call cancellation signal.
   * @returns the operation result.
   */
  private async remoteOperation<T>(
    request: { readonly workspacePath: string; readonly path?: string },
    operation: (signal: AbortSignal) => Promise<T>,
    signal: AbortSignal,
  ): Promise<T> {
    try {
      return await operation(signal)
    } catch (error) {
      if (error instanceof MemoryError) {
        throw remoteMemoryError(error, this.config, request)
      }
      throw error
    }
  }

  /**
   * Read the committed snapshot of one workspace's memory for the Web page.
   * @param request - workspace directory path.
   * @param signal - Remote call cancellation signal.
   * @returns identity, repository location, revision, and note summaries.
   */
  @Remote('workspaceSnapshot')
  async workspaceSnapshot(
    request: MemoryWorkspaceSnapshotRequest,
    signal: AbortSignal,
  ): Promise<MemoryWorkspaceSnapshot> {
    const workspacePath = requireWorkspacePath(request)
    const sessionId = request.sessionId
    if (sessionId !== undefined && (typeof sessionId !== 'string' || sessionId === '')) {
      invalidRemoteRequest('sessionId', 'memory snapshot sessionId must be a non-empty string when supplied')
    }
    return this.remoteOperation({ workspacePath }, async (effective) => {
      const snapshot = await this.snapshot(workspacePath, effective)
      const automation = await this.automationStatus(workspacePath, sessionId, effective)
      return {
        identity: snapshot.identity.id,
        repositoryPath: snapshot.identity.repositoryPath,
        runtimePath: snapshot.identity.runtimePath,
        revision: snapshot.revision,
        notes: snapshot.notes.map(note => ({
          path: note.path,
          description: note.description,
          system: isSystemNotePath(note.path),
        })),
        model: automation.model,
        jobs: automation.jobs,
        ...automation.notice === undefined ? {} : { notice: automation.notice },
        ...automation.degraded === undefined ? {} : { degraded: automation.degraded },
      }
    }, signal)
  }

  /**
   * Enqueue a manual reflection for one workspace session from the Web page.
   * @param request - workspace path and top-level session identity.
   * @param signal - Remote call cancellation signal.
   * @returns the created or coalesced reflection job view.
   */
  @Remote('workspaceReflect')
  async workspaceReflect(
    request: MemoryWorkspaceReflectRequest,
    signal: AbortSignal,
  ): Promise<MemoryJobView> {
    const workspacePath = requireWorkspacePath(request)
    if (typeof request.sessionId !== 'string' || request.sessionId === '') {
      invalidRemoteRequest('sessionId', 'memory reflect sessionId must be a non-empty string')
    }
    return this.remoteOperation({ workspacePath }, async (effective) => {
      effective.throwIfAborted()
      const view = await this.requestReflection(workspacePath, request.sessionId)
      effective.throwIfAborted()
      return view
    }, signal)
  }

  /**
   * Enqueue a manual dream consolidation for one workspace from the Web page.
   * @param request - workspace path and optional current session identity.
   * @param signal - Remote call cancellation signal.
   * @returns the created or coalesced dream job view.
   */
  @Remote('workspaceDream')
  async workspaceDream(
    request: MemoryWorkspaceDreamRequest,
    signal: AbortSignal,
  ): Promise<MemoryJobView> {
    const workspacePath = requireWorkspacePath(request)
    if (request.sessionId !== undefined && (typeof request.sessionId !== 'string' || request.sessionId === '')) {
      invalidRemoteRequest('sessionId', 'memory dream sessionId must be a non-empty string when supplied')
    }
    return this.remoteOperation({ workspacePath }, async (effective) => {
      effective.throwIfAborted()
      const view = await this.requestDream(workspacePath, request.sessionId)
      effective.throwIfAborted()
      return view
    }, signal)
  }

  /**
   * Retry a parked or backed-off memory job from the Web page.
   * @param request - workspace path and optional exact job identity.
   * @param signal - Remote call cancellation signal.
   * @returns the retried job view.
   */
  @Remote('workspaceRetry')
  async workspaceRetry(
    request: MemoryWorkspaceRetryRequest,
    signal: AbortSignal,
  ): Promise<MemoryJobView> {
    const workspacePath = requireWorkspacePath(request)
    if (request.jobId !== undefined && (typeof request.jobId !== 'string' || request.jobId === '')) {
      invalidRemoteRequest('jobId', 'memory retry jobId must be a non-empty string when supplied')
    }
    return this.remoteOperation({ workspacePath }, async (effective) => {
      effective.throwIfAborted()
      const view = await this.retryMemoryJob(workspacePath, request.jobId)
      effective.throwIfAborted()
      return view
    }, signal)
  }

  /**
   * Acknowledge one one-time memory notice for a session from the Web page.
   * @param request - workspace path, session identity, and notice identity.
   * @param signal - Remote call cancellation signal.
   * @returns acknowledgement result.
   */
  @Remote('workspaceAcknowledgeNotice')
  async workspaceAcknowledgeNotice(
    request: MemoryWorkspaceNoticeAcknowledgeRequest,
    signal: AbortSignal,
  ): Promise<MemoryWorkspaceNoticeAcknowledgeValue> {
    const workspacePath = requireWorkspacePath(request)
    if (typeof request.sessionId !== 'string' || request.sessionId === '') {
      invalidRemoteRequest('sessionId', 'memory notice sessionId must be a non-empty string')
    }
    if (typeof request.noticeId !== 'string' || request.noticeId === '') {
      invalidRemoteRequest('noticeId', 'memory noticeId must be a non-empty string')
    }
    return this.remoteOperation({ workspacePath }, async (effective) => {
      effective.throwIfAborted()
      await this.acknowledgeMemoryNotice(workspacePath, request.sessionId, request.noticeId)
      effective.throwIfAborted()
      return { acknowledged: true }
    }, signal)
  }

  /**
   * Read one committed note's complete stored text for the Web editor.
   * @param request - workspace directory path and note path.
   * @param signal - Remote call cancellation signal.
   * @returns the stored note and committed revision.
   */
  @Remote('workspaceRead')
  async workspaceRead(
    request: MemoryWorkspaceNoteReadRequest,
    signal: AbortSignal,
  ): Promise<MemoryWorkspaceNote> {
    const workspacePath = requireWorkspacePath(request)
    const path = requireNotePath(request)
    return this.remoteOperation({ workspacePath, path }, async (effective) => {
      const found = await this.readStored(workspacePath, path, effective)
      if (found === null) {
        throw new MemoryError('memory note was not found at committed HEAD', 'MEMORY_NOTE_NOT_FOUND')
      }
      return {
        revision: found.revision,
        path: found.note.path,
        description: found.note.description,
        content: found.note.raw,
      }
    }, signal)
  }

  /**
   * Create or replace one committed note from the Web page as a user change,
   * rejecting a moved `HEAD` against the editor's loaded revision.
   * @param request - workspace path, note path, complete Markdown content, and expected revision.
   * @param signal - Remote call cancellation signal.
   * @returns the new committed revision and change action.
   */
  @Remote('workspaceWrite')
  async workspaceWrite(
    request: MemoryWorkspaceNoteWriteRequest,
    signal: AbortSignal,
  ): Promise<MemoryWorkspaceNoteWriteValue> {
    const workspacePath = requireWorkspacePath(request)
    const path = requireNotePath(request)
    if (typeof request.content !== 'string') {
      invalidRemoteRequest('content', 'memory note content must be a string')
    }
    const expectedRevision = requireExpectedRevision(request.expectedRevision)
    return this.remoteOperation({ workspacePath, path }, async (effective) => {
      const result = await this.write(
        workspacePath,
        { path, content: request.content },
        { kind: 'user' },
        { expectedRevision, signal: effective },
      )
      return { revision: result.revision, path: result.path, action: result.action }
    }, signal)
  }

  /**
   * Delete one committed note from the Web page as a user change, rejecting a
   * moved `HEAD` against the editor's loaded revision.
   * @param request - workspace path, note path, and expected revision.
   * @param signal - Remote call cancellation signal.
   * @returns the new committed revision.
   */
  @Remote('workspaceDelete')
  async workspaceDelete(
    request: MemoryWorkspaceNoteDeleteRequest,
    signal: AbortSignal,
  ): Promise<MemoryWorkspaceNoteDeleteValue> {
    const workspacePath = requireWorkspacePath(request)
    const path = requireNotePath(request)
    const expectedRevision = requireExpectedRevision(request.expectedRevision)
    return this.remoteOperation({ workspacePath, path }, async (effective) => {
      const result = await this.delete(
        workspacePath,
        path,
        { kind: 'user' },
        { expectedRevision, signal: effective },
      )
      return { revision: result.revision, path: result.path, action: result.action }
    }, signal)
  }

  /**
   * Compile the baseline or update projection for one model step from the
   * committed `HEAD` and the session's pinned revision.
   * @param cwd - session working directory.
   * @param options - pinned revision, forced baseline, and cancellation.
   * @returns the projection plan; `none` when no message should be injected.
   */
  async compileProjection(
    cwd: string,
    options: CompileProjectionOptions = {},
  ): Promise<MemoryProjectionPlan> {
    const signal = this.signalOf(options.signal)
    const identity = await this.resolveIdentity(cwd, signal)
    const snapshot = await this.repository.snapshot(identity, signal)
    const budgets = this.projectionBudgets()
    const pinned = options.pinned ?? null

    const baseline = (reset: boolean, reason: MemoryBaselineReason): MemoryProjectionPlan => {
      if (snapshot.revision === null || snapshot.notes.length === 0) return { kind: 'none' }
      return {
        kind: 'baseline',
        identity,
        revision: snapshot.revision,
        reset,
        reason,
        text: renderBaselineProjection({
          revision: snapshot.revision,
          notes: snapshot.notes,
          reset,
        }, budgets),
      }
    }

    if (pinned !== null && pinned.identity !== identity.id) {
      return baseline(true, 'identity')
    }
    if (pinned !== null) {
      const exists = await this.repository.revisionExists(identity, pinned.revision, signal)
      if (!exists) return baseline(true, 'reset')
    }
    if (options.forceBaseline === true) {
      if (snapshot.revision === null || snapshot.notes.length === 0) return { kind: 'none' }
      return baseline(false, pinned === null ? 'initial' : options.forceBaselineReason ?? 'compaction')
    }
    if (pinned === null) return baseline(false, 'initial')
    if (snapshot.revision === null || snapshot.revision === pinned.revision) return { kind: 'none' }
    const changes: MemoryUpdateChange[] = await this.repository.updateChanges(
      identity,
      pinned.revision,
      snapshot.revision,
      signal,
    )
    if (changes.length === 0) return { kind: 'none' }
    return {
      kind: 'update',
      identity,
      fromRevision: pinned.revision,
      revision: snapshot.revision,
      text: renderUpdateProjection({
        fromRevision: pinned.revision,
        toRevision: snapshot.revision,
        changes,
      }, budgets),
    }
  }
}

export default MemoryService

export type {
  Config,
  MemoryModelConfig,
  ResolvedConfig,
  ResolvedMemoryModelConfig,
} from './config.ts'
export type {
  MemoryAutomationFace,
  MemoryAutomationStatus,
  MemoryTriggerNotification,
} from './automation-contract.ts'
export { MemoryError, type MemoryErrorCode } from './error.ts'
export type { CredentialCategory } from './credentials.ts'
export { isSystemNotePath } from './note.ts'
export type { MemoryNote } from './note.ts'
export type {
  MemoryChange,
  MemoryCommittedChange,
  MemoryCommitResult,
  MemoryIdentity,
  MemorySessionCommit,
  MemorySnapshot,
  MemoryWriter,
  MemoryWriterKind,
} from './repository.ts'
export type {
  BaselineProjectionInput,
  MemoryUpdateChange,
  ProjectionBudgets,
  UpdateProjectionInput,
} from './projection.ts'
export type {
  MemoryDreamTrigger,
  MemoryJobError,
  MemoryJobKind,
  MemoryJobState,
  MemoryJobTrigger,
  MemoryJobView,
  MemoryModelSource,
  MemoryModelStatus,
  MemoryNoticeKind,
  MemoryNoticeView,
  MemoryReflectionTrigger,
  MemoryWorkspaceDreamRequest,
  MemoryWorkspaceNote,
  MemoryWorkspaceNoteDeleteRequest,
  MemoryWorkspaceNoteDeleteValue,
  MemoryWorkspaceNoticeAcknowledgeRequest,
  MemoryWorkspaceNoticeAcknowledgeValue,
  MemoryWorkspaceNoteReadRequest,
  MemoryWorkspaceNoteSummary,
  MemoryWorkspaceNoteWriteRequest,
  MemoryWorkspaceNoteWriteValue,
  MemoryWorkspaceReflectRequest,
  MemoryWorkspaceRetryRequest,
  MemoryWorkspaceSnapshot,
  MemoryWorkspaceSnapshotRequest,
} from './types.ts'
