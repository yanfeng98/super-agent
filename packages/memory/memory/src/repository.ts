/**
 * Lazy Markdown-plus-Git memory repositories: workspace identity resolution,
 * committed-HEAD reads, serialized commits, and working-tree synchronization.
 *
 * @module @deepseek-ai/dsh-memory/repository
 */

import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, realpath, rm, rmdir, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { lock } from 'proper-lockfile'
import { maskCredentials } from './credentials.ts'
import { MemoryError } from './error.ts'
import type { GitResult, GitRunner } from './git.ts'
import { isValidNotePath, parseStoredNote, type MemoryNote } from './note.ts'
import type { MemoryUpdateChange } from './projection.ts'

/** Writer kinds recorded in memory commit trailers. */
export type MemoryWriterKind = 'tool' | 'web' | 'command' | 'user' | 'reflection' | 'facts' | 'dream'

/** Writer kind, session id, and turn id recorded for one memory commit. */
export interface MemoryWriter {
  /** Which memory surface or background worker authored the change. */
  readonly kind: MemoryWriterKind
  /** Originating top-level session identity, when one exists. */
  readonly sessionId?: string
  /** Originating turn identity, when one exists. */
  readonly turnId?: string
}

/** One validated note mutation to commit atomically. */
export type MemoryChange =
  | { readonly kind: 'write'; readonly path: string; readonly content: string }
  | { readonly kind: 'delete'; readonly path: string }

/** One committed note mutation reported back to the caller. */
export interface MemoryCommittedChange {
  /** Validated note path. */
  readonly path: string
  /** Resulting note state. */
  readonly action: 'created' | 'updated' | 'deleted'
}

/** Result of one memory commit. */
export interface MemoryCommitResult {
  /** Resolved workspace identity. */
  readonly identity: MemoryIdentity
  /** New committed `HEAD` revision. */
  readonly revision: string
  /** Per-change outcomes in request order. */
  readonly changes: readonly MemoryCommittedChange[]
  /** Unix epoch milliseconds recorded in the commit timestamp trailer. */
  readonly committedAt: number
}

/** One attributed commit read from repository history. */
export interface MemorySessionCommit {
  /** Commit id. */
  readonly revision: string
  /** Unix epoch milliseconds recorded for the commit. */
  readonly committedAt: number
}

/** Resolved storage locations and canonical identity of one workspace. */
export interface MemoryIdentity {
  /** Canonical project checkout identity, shared by linked worktrees. */
  readonly id: string
  /** Absolute memory repository root. */
  readonly repositoryPath: string
  /** Absolute runtime state root beside the repository. */
  readonly runtimePath: string
}

/** Committed snapshot of one identity's memory at `HEAD`. */
export interface MemorySnapshot {
  /** Resolved workspace identity. */
  readonly identity: MemoryIdentity
  /** Committed `HEAD` revision, or null before the first commit. */
  readonly revision: string | null
  /** Valid committed notes sorted by path. */
  readonly notes: readonly MemoryNote[]
}

/** Options for one repository git mutation. */
export interface MemoryRepositoryCommitOptions {
  /** Writer kind, session id, and turn id recorded in commit trailers. */
  readonly writer: MemoryWriter
  /** Expected `HEAD` revision (`null` requires no commit yet); omitted skips the check. */
  readonly expectedRevision?: string | null
  /** Unix epoch milliseconds recorded in the commit timestamp trailer; defaults to now. */
  readonly committedAt?: number
  /** Caller cancellation. */
  readonly signal: AbortSignal
}

interface TreeEntry {
  readonly mode: string
  readonly type: string
  readonly oid: string
  readonly path: string
}

interface DiffEntry {
  readonly status: string
  readonly path: string
}

const GIT_AUTHOR_NAME = 'DeepSeek Harness Memory'
const GIT_AUTHOR_EMAIL = 'memory@dsh.local'
const LISTING_OUTPUT_MAX_BYTES = 16 * 1024 * 1024
const ZERO_OID = '0'.repeat(40)
const REVISION_PATTERN = /^[0-9a-f]{40}$/u
const WRITER_KINDS = new Set<string>(['tool', 'web', 'command', 'user', 'reflection', 'facts', 'dream'])

/** Hash one canonical identity string to a stable filesystem directory name. */
function identityDirectoryName(identityId: string): string {
  return createHash('sha256').update(identityId).digest('hex').slice(0, 32)
}

async function canonicalizeTouchedPath(path: string): Promise<string> {
  const absolute = resolve(path)
  try {
    return await realpath(absolute)
  } catch (error) {
    const code = errorCode(error)
    if (code !== 'ENOENT' && code !== 'ENOTDIR') throw error
    const parent = dirname(absolute)
    if (parent === absolute) throw error
    return join(await canonicalizeTouchedPath(parent), basename(absolute))
  }
}

async function nearestExistingDirectory(path: string): Promise<string> {
  try {
    const info = await stat(path)
    if (info.isDirectory()) return path
  } catch (error) {
    const code = errorCode(error)
    if (code !== 'ENOENT' && code !== 'ENOTDIR') throw error
  }
  const parent = dirname(path)
  if (parent === path) return path
  return nearestExistingDirectory(parent)
}

function isNotGitRepository(result: GitResult): boolean {
  return result.exitCode === 128
    && (/not a git repository/i.test(result.stderr) || /must be run in a work tree/i.test(result.stderr))
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' ? code : undefined
}

function gitFailure(what: string, result: GitResult): MemoryError {
  const detail = maskCredentials(result.stderr.trim())
  return new MemoryError(
    detail === '' ? `memory: ${what} failed (exit ${String(result.exitCode)})` : `memory: ${what} failed: ${detail}`,
    'MEMORY_GIT_FAILED',
  )
}

function expectSuccess(result: GitResult, what: string): GitResult {
  if (result.exitCode !== 0) throw gitFailure(what, result)
  return result
}

function invalidPath(): never {
  throw new MemoryError(
    'memory note path is unsafe for the memory repository',
    'MEMORY_INVALID_PATH',
  )
}

/** Validate single-line writer fields before writing them as trailers. */
function validateWriterValue(name: string, value: string | undefined): void {
  if (value === undefined) return
  if (typeof value !== 'string' || value.trim() === '' || /[\r\n\0]/u.test(value)) {
    throw new MemoryError(`memory writer ${name} must be a non-empty single-line string`, 'MEMORY_INVALID_WRITER')
  }
}

function validateWriter(writer: MemoryWriter): void {
  if (!WRITER_KINDS.has(writer.kind)) {
    throw new MemoryError(`memory writer kind ${JSON.stringify(writer.kind)} is not recognized`, 'MEMORY_INVALID_WRITER')
  }
  validateWriterValue('sessionId', writer.sessionId)
  validateWriterValue('turnId', writer.turnId)
}

/**
 * Resolve the workspace memory identity for a session working directory.
 * Inside a Git repository, the identity is the main checkout/common repository
 * root so linked worktrees share one memory; outside Git it is the canonical
 * working directory.
 * @param cwd - session working directory.
 * @param memoryRoot - root directory holding memory repositories.
 * @param runtimeRoot - root directory holding runtime state.
 * @param git - git command runner for repository discovery.
 * @param signal - caller cancellation.
 * @returns the canonical identity and its repository/runtime paths.
 * @throws {@link MemoryError} `MEMORY_IDENTITY_UNAVAILABLE` or `MEMORY_GIT_FAILED`.
 */
export async function resolveWorkspaceIdentity(
  cwd: string,
  memoryRoot: string,
  runtimeRoot: string,
  git: GitRunner,
  signal: AbortSignal,
): Promise<MemoryIdentity> {
  let canonicalCwd: string
  try {
    canonicalCwd = await realpath(cwd)
  } catch (error) {
    throw new MemoryError(
      `memory: workspace directory is unavailable: ${JSON.stringify(cwd)}`,
      'MEMORY_IDENTITY_UNAVAILABLE',
      { cause: error },
    )
  }
  let identityId = canonicalCwd
  const discovered = await git.run(['rev-parse', '--show-toplevel', '--git-common-dir'], {
    cwd: canonicalCwd,
    signal,
  })
  if (discovered.exitCode === 0) {
    const [topLine, commonLine] = discovered.stdout.trimEnd().split('\n')
    if (topLine === undefined || commonLine === undefined) {
      throw new MemoryError('memory: git repository discovery returned incomplete output', 'MEMORY_GIT_FAILED')
    }
    const worktreeRoot = await realpath(topLine)
    const commonDir = await realpath(resolve(canonicalCwd, commonLine))
    identityId = basename(commonDir) === '.git' ? dirname(commonDir) : worktreeRoot
  } else if (discovered.exitCode === 128
    && (/not a git repository/i.test(discovered.stderr) || /must be run in a work tree/i.test(discovered.stderr))) {
    identityId = canonicalCwd
  } else {
    throw gitFailure('git rev-parse', discovered)
  }
  const directory = identityDirectoryName(identityId)
  return {
    id: identityId,
    repositoryPath: join(memoryRoot, directory),
    runtimePath: join(runtimeRoot, directory),
  }
}

/**
 * Low-level Git-backed memory repository operations for one service instance.
 */
export class MemoryRepository {
  /**
   * @param memoryRoot - absolute root directory for memory repositories.
   * @param runtimeRoot - absolute root directory for runtime state beside them.
   * @param maxNoteBytes - maximum accepted note byte size.
   * @param lockTimeoutMs - maximum write-lock wait.
   * @param git - git command runner.
   * @param warn - safe warning sink for non-fatal cleanup issues.
   */
  constructor(
    private readonly memoryRoot: string,
    private readonly runtimeRoot: string,
    private readonly maxNoteBytes: number,
    private readonly lockTimeoutMs: number,
    private readonly git: GitRunner,
    private readonly warn: (message: string) => void = () => undefined,
  ) {}

  /**
   * Resolve one working directory to its identity.
   * @param cwd - session working directory.
   * @param signal - caller cancellation.
   * @returns the workspace identity.
   */
  resolveIdentity(cwd: string, signal: AbortSignal): Promise<MemoryIdentity> {
    return resolveWorkspaceIdentity(cwd, this.memoryRoot, this.runtimeRoot, this.git, signal)
  }

  /**
   * Resolve the memory identity of the existing workspace project that contains
   * a touched file path, without creating any repository. Inside Git the
   * identity is the main checkout/common root shared by linked worktrees; outside
   * Git it is the nearest canonical ancestor directory that already has a
   * memory repository.
   * @param filePath - touched local file or directory path.
   * @param signal - caller cancellation.
   * @returns the containing project identity with an existing memory repository, or null when none exists.
   * @throws {@link MemoryError} `MEMORY_GIT_FAILED` when path inspection or Git discovery fails.
   */
  async resolveTouchedIdentity(filePath: string, signal: AbortSignal): Promise<MemoryIdentity | null> {
    const canonical = await canonicalizeTouchedPath(filePath)
    const probeDir = await nearestExistingDirectory(canonical)
    const discovered = await this.git.run(['rev-parse', '--show-toplevel', '--git-common-dir'], {
      cwd: probeDir,
      signal,
    })
    if (discovered.exitCode === 0) {
      const [topLine, commonLine] = discovered.stdout.trimEnd().split('\n')
      if (topLine === undefined || commonLine === undefined) {
        throw new MemoryError('memory: git repository discovery returned incomplete output', 'MEMORY_GIT_FAILED')
      }
      const worktreeRoot = await realpath(topLine)
      const commonDir = await realpath(resolve(probeDir, commonLine))
      const identityId = basename(commonDir) === '.git' ? dirname(commonDir) : worktreeRoot
      const identity = this.identityFor(identityId)
      return await this.repositoryExists(identity) ? identity : null
    }
    if (!isNotGitRepository(discovered)) throw gitFailure('git rev-parse', discovered)
    let current = probeDir
    for (;;) {
      const identity = this.identityFor(current)
      if (await this.repositoryExists(identity)) return identity
      const parent = dirname(current)
      if (parent === current) return null
      current = parent
    }
  }

  private identityFor(identityId: string): MemoryIdentity {
    const directory = identityDirectoryName(identityId)
    return {
      id: identityId,
      repositoryPath: join(this.memoryRoot, directory),
      runtimePath: join(this.runtimeRoot, directory),
    }
  }

  private async repositoryExists(identity: MemoryIdentity): Promise<boolean> {
    try {
      const info = await lstat(join(identity.repositoryPath, '.git'))
      return info.isDirectory() || info.isFile()
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return false
      throw new MemoryError('memory: repository metadata is unreadable', 'MEMORY_GIT_FAILED', { cause: error })
    }
  }

  private async ensureEmptyFile(path: string): Promise<void> {
    try {
      await writeFile(path, '', { encoding: 'utf8', flag: 'wx' })
    } catch (error) {
      if (errorCode(error) !== 'EEXIST') throw error
    }
  }

  private writeEnv(identity: MemoryIdentity): Record<string, string> {
    return {
      GIT_CONFIG_GLOBAL: join(identity.runtimePath, 'gitconfig'),
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_AUTHOR_NAME,
      GIT_AUTHOR_EMAIL,
      GIT_COMMITTER_NAME: GIT_AUTHOR_NAME,
      GIT_COMMITTER_EMAIL: GIT_AUTHOR_EMAIL,
    }
  }

  private async ensureRuntime(identity: MemoryIdentity): Promise<void> {
    try {
      await mkdir(identity.runtimePath, { recursive: true })
      await this.ensureEmptyFile(join(identity.runtimePath, 'gitconfig'))
      await this.ensureEmptyFile(join(identity.runtimePath, 'write.lock'))
    } catch (error) {
      throw new MemoryError('memory: runtime state directory is unavailable', 'MEMORY_GIT_FAILED', { cause: error })
    }
  }

  private async ensureRepository(identity: MemoryIdentity, signal: AbortSignal): Promise<void> {
    await this.ensureRuntime(identity)
    if (await this.repositoryExists(identity)) return
    try {
      await mkdir(identity.repositoryPath, { recursive: true })
    } catch (error) {
      throw new MemoryError('memory: repository directory cannot be created', 'MEMORY_GIT_FAILED', { cause: error })
    }
    const env = this.writeEnv(identity)
    expectSuccess(await this.git.run(['init', '-q'], { cwd: identity.repositoryPath, env, signal }), 'git init')
    for (const [key, value] of [
      ['user.name', GIT_AUTHOR_NAME],
      ['user.email', GIT_AUTHOR_EMAIL],
      ['core.autocrlf', 'false'],
      ['commit.gpgsign', 'false'],
    ] as const) {
      expectSuccess(
        await this.git.run(['config', '--local', key, value], { cwd: identity.repositoryPath, env, signal }),
        'git config',
      )
    }
  }

  /**
   * Read the current committed `HEAD` revision without creating anything.
   * @param identity - resolved workspace identity.
   * @param signal - caller cancellation.
   * @returns the 40-character commit id, or null when no repository/commit exists.
   */
  async headRevision(identity: MemoryIdentity, signal: AbortSignal): Promise<string | null> {
    if (!(await this.repositoryExists(identity))) return null
    const result = await this.git.run(['rev-parse', '--verify', '--quiet', 'HEAD'], {
      cwd: identity.repositoryPath,
      signal,
    })
    if (result.exitCode === 0) {
      const revision = result.stdout.trim()
      if (!REVISION_PATTERN.test(revision)) {
        throw new MemoryError('memory: repository HEAD is not a commit id', 'MEMORY_GIT_FAILED')
      }
      return revision
    }
    if (result.exitCode === 1) return null
    throw gitFailure('git rev-parse HEAD', result)
  }

  /**
   * Whether one pinned commit revision exists in the repository.
   * @param identity - resolved workspace identity.
   * @param revision - pinned revision string.
   * @param signal - caller cancellation.
   * @returns true only when the repository contains that commit.
   */
  async revisionExists(identity: MemoryIdentity, revision: string, signal: AbortSignal): Promise<boolean> {
    if (!REVISION_PATTERN.test(revision) || !(await this.repositoryExists(identity))) return false
    const result = await this.git.run(['cat-file', '-e', `${revision}^{commit}`], {
      cwd: identity.repositoryPath,
      signal,
    })
    return result.exitCode === 0
  }

  private async listTree(identity: MemoryIdentity, revision: string, signal: AbortSignal): Promise<TreeEntry[]> {
    const result = await this.git.run(['ls-tree', '-r', '-z', revision], {
      cwd: identity.repositoryPath,
      maxBytes: LISTING_OUTPUT_MAX_BYTES,
      env: { GIT_LITERAL_PATHSPECS: '1' },
      signal,
    })
    expectSuccess(result, 'git ls-tree')
    if (result.truncated) {
      throw new MemoryError('memory: repository tree listing exceeds the supported bound', 'MEMORY_GIT_FAILED')
    }
    const entries: TreeEntry[] = []
    for (const record of result.stdout.split('\0')) {
      if (record === '') continue
      const tab = record.indexOf('\t')
      if (tab < 0) continue
      const [mode, type, oid] = record.slice(0, tab).split(' ')
      if (mode === undefined || type === undefined || oid === undefined) continue
      entries.push({ mode, type, oid, path: record.slice(tab + 1) })
    }
    return entries
  }

  private async readBlob(
    identity: MemoryIdentity,
    oid: string,
    maxBytes: number,
    signal: AbortSignal,
  ): Promise<string | null> {
    const result = await this.git.run(['cat-file', 'blob', oid], {
      cwd: identity.repositoryPath,
      maxBytes,
      signal,
    })
    expectSuccess(result, 'git cat-file')
    if (result.truncated || Buffer.byteLength(result.stdout, 'utf8') > this.maxNoteBytes) return null
    return result.stdout
  }

  private async readBlobUnbounded(identity: MemoryIdentity, oid: string, signal: AbortSignal): Promise<string> {
    const result = await this.git.run(['cat-file', 'blob', oid], {
      cwd: identity.repositoryPath,
      maxBytes: this.maxNoteBytes + 1,
      signal,
    })
    expectSuccess(result, 'git cat-file')
    if (result.truncated || Buffer.byteLength(result.stdout, 'utf8') > this.maxNoteBytes) {
      throw new MemoryError(
        `memory note exceeds the configured ${this.maxNoteBytes}-byte limit`,
        'MEMORY_NOTE_TOO_LARGE',
      )
    }
    return result.stdout
  }

  /**
   * Read the committed note snapshot at `HEAD` without initializing a repository.
   * @param identity - resolved workspace identity.
   * @param signal - caller cancellation.
   * @returns the current committed revision and valid notes.
   */
  async snapshot(identity: MemoryIdentity, signal: AbortSignal): Promise<MemorySnapshot> {
    const revision = await this.headRevision(identity, signal)
    if (revision === null) return { identity, revision: null, notes: [] }
    const entries = await this.listTree(identity, revision, signal)
    const notes: MemoryNote[] = []
    for (const entry of entries) {
      if (entry.type !== 'blob' || (entry.mode !== '100644' && entry.mode !== '100755')) continue
      if (!entry.path.endsWith('.md') || !isValidNotePath(entry.path)) continue
      const raw = await this.readBlob(identity, entry.oid, this.maxNoteBytes, signal)
      if (raw === null) continue
      try {
        notes.push(parseStoredNote(entry.path, raw))
      } catch (_invalidStoredNote) {
        // A malformed committed note is not model-visible; valid notes still project.
      }
    }
    notes.sort((left, right) => left.path.localeCompare(right.path))
    return { identity, revision, notes }
  }

  /**
   * Read one committed note by path without initializing a repository.
   * @param identity - resolved workspace identity.
   * @param path - validated repository-relative note path.
   * @param signal - caller cancellation.
   * @returns the committed note and revision, or null when no committed note exists.
   */
  async readNote(
    identity: MemoryIdentity,
    path: string,
    signal: AbortSignal,
  ): Promise<{ note: MemoryNote; revision: string } | null> {
    if (!isValidNotePath(path)) invalidPath()
    const revision = await this.headRevision(identity, signal)
    if (revision === null) return null
    const found = await this.git.run(['ls-tree', '-z', revision, '--', path], {
      cwd: identity.repositoryPath,
      env: { GIT_LITERAL_PATHSPECS: '1' },
      signal,
    })
    expectSuccess(found, 'git ls-tree')
    const record = found.stdout.split('\0').find(entry => entry.endsWith(`\t${path}`))
    if (record === undefined) return null
    const tab = record.indexOf('\t')
    const [mode, type, oid] = record.slice(0, tab).split(' ')
    if (mode !== '100644' && mode !== '100755' || type !== 'blob' || oid === undefined) invalidPath()
    const raw = await this.readBlobUnbounded(identity, oid, signal)
    return { note: parseStoredNote(path, raw), revision }
  }

  private async diffEntries(
    identity: MemoryIdentity,
    fromRevision: string,
    toRevision: string,
    signal: AbortSignal,
  ): Promise<DiffEntry[]> {
    const result = await this.git.run(['diff', '--name-status', '-z', '--no-renames', fromRevision, toRevision], {
      cwd: identity.repositoryPath,
      signal,
    })
    expectSuccess(result, 'git diff')
    const fields = result.stdout.split('\0')
    const entries: DiffEntry[] = []
    for (let index = 0; index + 1 < fields.length; index += 2) {
      const status = fields[index]
      const path = fields[index + 1]
      if (status === undefined || path === undefined || status === '' || path === '') continue
      entries.push({ status: status[0] as string, path })
    }
    return entries
  }

  /**
   * Read the latest commit attributed to one session through its
   * `Memory-Session-Id` trailer, scanning bounded committed history.
   * @param identity - resolved workspace identity.
   * @param sessionId - originating top-level session identity.
   * @param signal - caller cancellation.
   * @returns the latest attributed revision and committed time, or null when none exists.
   */
  async lastSessionCommit(
    identity: MemoryIdentity,
    sessionId: string,
    signal: AbortSignal,
  ): Promise<MemorySessionCommit | null> {
    if (!(await this.repositoryExists(identity))) return null
    const head = await this.headRevision(identity, signal)
    if (head === null) return null
    const result = await this.git.run(
      ['log', '-n', '1000', '--format=%H%x1f%ct%x1f%B%x1e'],
      { cwd: identity.repositoryPath, maxBytes: 4 * 1024 * 1024, signal },
    )
    expectSuccess(result, 'git log')
    let latest: MemorySessionCommit | null = null
    for (const record of result.stdout.split('\x1e')) {
      const trimmed = record.replace(/^\n+/u, '')
      if (trimmed === '') continue
      const first = trimmed.indexOf('\x1f')
      const second = trimmed.indexOf('\x1f', first + 1)
      if (first < 0 || second < 0) continue
      const revision = trimmed.slice(0, first).trim()
      if (!REVISION_PATTERN.test(revision)) continue
      const seconds = Number(trimmed.slice(first + 1, second).trim())
      const body = trimmed.slice(second + 1)
      const trailers = new Map<string, string>()
      for (const line of body.split(/\r?\n/u)) {
        const match = /^(Memory-[A-Za-z-]+):\s*(.*)$/u.exec(line.trim())
        if (match !== null && match[1] !== undefined && match[2] !== undefined) trailers.set(match[1], match[2].trim())
      }
      if (trailers.get('Memory-Session-Id') !== sessionId) continue
      const recorded = Number(trailers.get('Memory-Committed-At-Ms'))
      let committedAt = 0
      if (Number.isFinite(recorded) && recorded > 0) committedAt = recorded
      else if (Number.isFinite(seconds)) committedAt = seconds * 1000
      if (latest === null || committedAt > latest.committedAt) latest = { revision, committedAt }
    }
    return latest
  }

  /**
   * Compute net note changes between two existing committed revisions.
   * @param identity - resolved workspace identity.
   * @param fromRevision - previously pinned revision.
   * @param toRevision - current `HEAD`.
   * @param signal - caller cancellation.
   * @returns net note changes for valid regular `.md` notes.
   */
  async updateChanges(
    identity: MemoryIdentity,
    fromRevision: string,
    toRevision: string,
    signal: AbortSignal,
  ): Promise<MemoryUpdateChange[]> {
    const entries = await this.diffEntries(identity, fromRevision, toRevision, signal)
    const changes: MemoryUpdateChange[] = []
    for (const entry of entries) {
      if (!entry.path.endsWith('.md') || !isValidNotePath(entry.path)) continue
      if (entry.status === 'D') {
        changes.push({ path: entry.path, status: 'removed' })
        continue
      }
      if (entry.status !== 'A' && entry.status !== 'M' && entry.status !== 'T') continue
      const current = await this.readNote(identity, entry.path, signal).catch((error: unknown) => {
        if (error instanceof MemoryError && (error.code === 'MEMORY_INVALID_PATH'
          || error.code === 'MEMORY_NOTE_TOO_LARGE' || error.code === 'MEMORY_INVALID_NOTE')) return null
        throw error
      })
      if (current === null) continue
      changes.push({
        path: entry.path,
        status: entry.status === 'A' ? 'added' : 'updated',
        note: current.note,
      })
    }
    changes.sort((left, right) => left.path.localeCompare(right.path))
    return changes
  }

  private async assertWorktreePathSafe(identity: MemoryIdentity, path: string): Promise<void> {
    const segments = path.split('/')
    let current = identity.repositoryPath
    for (let index = 0; index < segments.length; index += 1) {
      const segment = segments[index] as string
      current = join(current, segment)
      let info
      try {
        info = await lstat(current)
      } catch (error) {
        if (errorCode(error) === 'ENOENT') return
        throw new MemoryError('memory: workspace path cannot be inspected', 'MEMORY_GIT_FAILED', { cause: error })
      }
      if (info.isSymbolicLink()) invalidPath()
      if (index < segments.length - 1 && !info.isDirectory()) invalidPath()
      if (index === segments.length - 1 && info.isDirectory()) invalidPath()
    }
  }

  private assertTreeWriteSafe(entries: ReadonlyMap<string, TreeEntry>, path: string): void {
    const existing = entries.get(path)
    if (existing !== undefined && (existing.type !== 'blob' || (existing.mode !== '100644' && existing.mode !== '100755'))) {
      invalidPath()
    }
    const segments = path.split('/')
    for (let index = 1; index < segments.length; index += 1) {
      if (entries.has(segments.slice(0, index).join('/'))) invalidPath()
    }
    for (const candidate of entries.keys()) {
      if (candidate.startsWith(`${path}/`)) invalidPath()
    }
  }

  private async acquireWriteLock(identity: MemoryIdentity, signal: AbortSignal): Promise<() => Promise<void>> {
    signal.throwIfAborted()
    await this.ensureRuntime(identity)
    const lockFile = join(identity.runtimePath, 'write.lock')
    let release: (() => Promise<void>) | undefined
    try {
      release = await lock(lockFile, {
        realpath: false,
        stale: Math.max(30_000, this.lockTimeoutMs * 2),
        update: Math.max(1_000, Math.floor(this.lockTimeoutMs)),
        retries: {
          retries: Math.max(1, Math.ceil(this.lockTimeoutMs / 20)),
          factor: 1,
          minTimeout: 20,
          maxTimeout: 20,
          randomize: false,
        },
      })
    } catch (error) {
      if (errorCode(error) === 'ELOCKED') {
        throw new MemoryError(
          `memory repository is busy; timed out waiting ${this.lockTimeoutMs}ms for the write lock`,
          'MEMORY_LOCK_TIMEOUT',
          { cause: error },
        )
      }
      throw new MemoryError('memory write lock could not be acquired', 'MEMORY_LOCK_TIMEOUT', { cause: error })
    }
    try {
      signal.throwIfAborted()
    } catch (error) {
      await release()
      throw error
    }
    return release
  }

  private commitMessage(changes: readonly MemoryChange[], writer: MemoryWriter, committedAt: number): string {
    let subject: string
    if (changes.length === 1) {
      const change = changes[0] as MemoryChange
      subject = `memory: ${change.kind} ${change.path}`
    } else {
      subject = `memory: update ${changes.length} notes`
    }
    const trailers = [`Memory-Writer-Kind: ${writer.kind}`]
    if (writer.sessionId !== undefined) trailers.push(`Memory-Session-Id: ${writer.sessionId}`)
    if (writer.turnId !== undefined) trailers.push(`Memory-Turn-Id: ${writer.turnId}`)
    trailers.push(`Memory-Committed-At-Ms: ${committedAt}`)
    return `${subject}\n\n${trailers.join('\n')}\n`
  }

  private async materialize(
    identity: MemoryIdentity,
    changes: readonly MemoryChange[],
  ): Promise<void> {
    for (const change of changes) {
      const target = join(identity.repositoryPath, ...change.path.split('/'))
      try {
        if (change.kind === 'delete') {
          await unlink(target)
          let directory = dirname(target)
          while (directory !== identity.repositoryPath && directory.startsWith(`${identity.repositoryPath}/`)) {
            try {
              await rmdir(directory)
            } catch (error) {
              if (errorCode(error) === 'ENOENT' || errorCode(error) === 'ENOTEMPTY') break
              throw error
            }
            directory = dirname(directory)
          }
        } else {
          await mkdir(dirname(target), { recursive: true })
          const info = await lstat(target).catch((error: unknown) => {
            if (errorCode(error) === 'ENOENT') return undefined
            throw error
          })
          if (info?.isSymbolicLink() === true) invalidPath()
          await writeFile(target, change.content, 'utf8')
        }
      } catch (error) {
        if (error instanceof MemoryError) throw error
        this.warn(`memory: committed change could not update the working tree: ${maskCredentials(error instanceof Error ? error.message : String(error))}`)
      }
    }
  }

  /**
   * Atomically validate and commit note changes under the cross-process write
   * lock. `HEAD` is updated only after blobs, index, tree, and commit object
   * construction succeed; the working tree is synchronized afterward.
   * @param identity - resolved workspace identity.
   * @param changes - validated changes with valid note paths and contents.
   * @param options - writer kind, session id, and turn id, expected revision, and cancellation.
   * @returns the new revision and per-change outcomes.
   */
  async commit(
    identity: MemoryIdentity,
    changes: readonly MemoryChange[],
    options: MemoryRepositoryCommitOptions,
  ): Promise<MemoryCommitResult> {
    validateWriter(options.writer)
    const { signal } = options
    const committedAt = options.committedAt ?? Date.now()
    const release = await this.acquireWriteLock(identity, signal)
    const indexFile = join(identity.runtimePath, `index-${randomUUID()}`)
    try {
      await this.ensureRepository(identity, signal)
      const head = await this.headRevision(identity, signal)
      if (options.expectedRevision !== undefined && options.expectedRevision !== head) {
        throw new MemoryError(
          `memory commit conflict: expected revision ${options.expectedRevision ?? 'none'}, but HEAD is ${head ?? 'none'}`,
          'MEMORY_CONFLICT',
          { currentRevision: head, expectedRevision: options.expectedRevision },
        )
      }
      const previousEntries = new Map<string, TreeEntry>()
      if (head !== null) {
        for (const entry of await this.listTree(identity, head, signal)) previousEntries.set(entry.path, entry)
      }
      const outcomes: MemoryCommittedChange[] = []
      for (const change of changes) {
        if (!isValidNotePath(change.path)) invalidPath()
        await this.assertWorktreePathSafe(identity, change.path)
        if (change.kind === 'write') {
          this.assertTreeWriteSafe(previousEntries, change.path)
          outcomes.push({
            path: change.path,
            action: previousEntries.has(change.path) ? 'updated' : 'created',
          })
        } else {
          const existing = previousEntries.get(change.path)
          if (existing === undefined) {
            throw new MemoryError(
              'memory note not found at committed HEAD',
              'MEMORY_NOTE_NOT_FOUND',
            )
          }
          if (existing.type !== 'blob' || (existing.mode !== '100644' && existing.mode !== '100755')) invalidPath()
          outcomes.push({ path: change.path, action: 'deleted' })
        }
      }
      const env = { ...this.writeEnv(identity), GIT_INDEX_FILE: indexFile }
      if (head === null) {
        expectSuccess(
          await this.git.run(['read-tree', '--empty'], { cwd: identity.repositoryPath, env, signal }),
          'git read-tree',
        )
      } else {
        expectSuccess(
          await this.git.run(['read-tree', head], { cwd: identity.repositoryPath, env, signal }),
          'git read-tree',
        )
      }
      for (const change of changes) {
        if (change.kind === 'write') {
          const blob = await this.git.run(['hash-object', '-w', '--stdin'], {
            cwd: identity.repositoryPath,
            env,
            stdin: change.content,
            signal,
          })
          const oid = expectSuccess(blob, 'git hash-object').stdout.trim()
          if (!REVISION_PATTERN.test(oid)) {
            throw new MemoryError('memory: git hash-object returned an invalid blob id', 'MEMORY_GIT_FAILED')
          }
          expectSuccess(
            await this.git.run(['update-index', '--add', '--cacheinfo', '100644', oid, change.path], {
              cwd: identity.repositoryPath,
              env,
              signal,
            }),
            'git update-index',
          )
        } else {
          expectSuccess(
            await this.git.run(['update-index', '--force-remove', '--', change.path], {
              cwd: identity.repositoryPath,
              env,
              signal,
            }),
            'git update-index',
          )
        }
      }
      const tree = expectSuccess(
        await this.git.run(['write-tree'], { cwd: identity.repositoryPath, env, signal }),
        'git write-tree',
      ).stdout.trim()
      if (!REVISION_PATTERN.test(tree)) {
        throw new MemoryError('memory: git write-tree returned an invalid tree id', 'MEMORY_GIT_FAILED')
      }
      const commitArgs = ['commit-tree', tree, ...head === null ? [] : ['-p', head]]
      const commit = expectSuccess(
        await this.git.run(commitArgs, {
          cwd: identity.repositoryPath,
          env,
          stdin: this.commitMessage(changes, options.writer, committedAt),
          signal,
        }),
        'git commit-tree',
      ).stdout.trim()
      if (!REVISION_PATTERN.test(commit)) {
        throw new MemoryError('memory: git commit-tree returned an invalid commit id', 'MEMORY_GIT_FAILED')
      }
      expectSuccess(
        await this.git.run(['update-ref', 'HEAD', commit, head ?? ZERO_OID], {
          cwd: identity.repositoryPath,
          env,
          signal,
        }),
        'git update-ref',
      )
      await this.materialize(identity, changes)
      return { identity, revision: commit, changes: outcomes, committedAt }
    } finally {
      await rm(indexFile, { force: true }).catch((_cleanupError: unknown) => {
        // The temporary index is outside the repository; a leftover file is ignored by all readers.
      })
      await release()
    }
  }
}
