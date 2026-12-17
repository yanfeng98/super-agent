/**
 * Workspace memory service: per-identity user-private Markdown-plus-Git
 * repositories, committed-HEAD note operations, projection compilation, and
 * credential-safe rendering.
 *
 * @module @deepseek-ai/dsh-memory
 */

import { resolve } from 'node:path'
import { Context, Service } from '@deepseek-ai/cordis'
import { credentialCategories, maskCredentials } from './credentials.ts'
import { Config, resolveConfig, type ResolvedConfig } from './config.ts'
import type {} from '@deepseek-ai/dsh-subprocess'
import { MemoryError } from './error.ts'
import { GitRunner } from './git.ts'
import { assertValidNotePath, parseNote, screenNotePath, type MemoryNote } from './note.ts'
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
  type MemorySnapshot,
  type MemoryWriter,
} from './repository.ts'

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
export class MemoryService extends Service {
  static inject = ['subprocess']
  static Config = Config

  /** Resolved, validated service configuration. */
  readonly config: ResolvedConfig

  private readonly git: GitRunner
  private readonly repository: MemoryRepository
  private readonly identities = new Map<string, Promise<MemoryIdentity>>()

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
    const pending = this.repository.resolveIdentity(cwd, this.signalOf(signal)).catch((error: unknown) => {
      this.identities.delete(key)
      throw error
    })
    this.identities.set(key, pending)
    return pending
  }

  /**
   * Mask recognized credential material in text before model-bound rendering.
   * @param text - text to mask.
   * @returns text with recognized credential spans replaced by `***`.
   */
  mask(text: string): string {
    return maskCredentials(text)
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
    if (typeof query !== 'string' || query.trim() === '') {
      throw new MemoryError('memory search query must be a non-empty string', 'MEMORY_INVALID_REQUEST')
    }
    const terms = query.trim().toLowerCase().split(/\s+/u).filter(term => term !== '')
    const snapshot = await this.snapshot(cwd, signal)
    const matches: MemorySearchMatch[] = []
    for (const note of snapshot.notes) {
      const haystack = `${note.path}\n${note.description}\n${note.body}`.toLowerCase()
      if (!terms.every(term => haystack.includes(term))) continue
      matches.push({
        path: pathOf(note),
        description: descriptionOf(note),
        excerpt: maskCredentials(excerpt(note.body, terms)),
      })
    }
    return { revision: snapshot.revision, matches }
  }

  /**
   * Read one committed memory note with recognized credential material masked.
   * @param cwd - session working directory.
   * @param path - repository-relative note path.
   * @param signal - optional cancellation.
   * @returns the masked note and its committed revision.
   */
  async read(cwd: string, path: string, signal?: AbortSignal): Promise<MemoryReadResult> {
    screenNotePath(path)
    assertValidNotePath(path)
    const effective = this.signalOf(signal)
    const identity = await this.resolveIdentity(cwd, effective)
    const found = await this.repository.readNote(identity, path, effective)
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
    return this.repository.commit(identity, normalized, {
      writer,
      ...options.expectedRevision === undefined ? {} : { expectedRevision: options.expectedRevision },
      signal: effective,
    })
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

export type { Config, ResolvedConfig } from './config.ts'
export { MemoryError, type MemoryErrorCode } from './error.ts'
export type { CredentialCategory } from './credentials.ts'
export type { MemoryNote } from './note.ts'
export type {
  MemoryChange,
  MemoryCommittedChange,
  MemoryCommitResult,
  MemoryIdentity,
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
