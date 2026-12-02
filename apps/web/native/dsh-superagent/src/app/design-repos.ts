/**
 * The read-only repository checkout a design session asks the host to clone. The session has no shell or file tool, so the
 * host runs one shallow `git clone` per repository and ref into its own cache and returns the checkout path for the
 * session's `read`, `glob` and `grep` calls. The cache is outside the Ticket worktree, so a clone never becomes part of the
 * Ticket's changes, and it is never handed a git command beyond the clone and the commit lookup.
 */
import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { SubprocessRuntime } from '@deepseek-ai/dsh-subprocess'
import { runAsWorker } from '../infra/environment.ts'

/** Longest one clone may take before the host stops it; a large repository needs the depth-1 clone this tool already makes. */
const CLONE_TIMEOUT_MS = 10 * 60_000
/** The protocols a design session may clone through; `ext` and the unauthenticated `git` protocol are refused. */
const ALLOWED_PROTOCOLS = 'https:http:ssh:file'

/** Host dependencies of the design session's read-only repository clone. */
export interface DesignRepoHost {
  /** dsh-superagent's state directory, under which each Ticket's clones are cached. */
  readonly stateDir: string
  /** The subprocess service that runs the host's git. */
  readonly subprocess: SubprocessRuntime
  /** PATH without the worker's command shims, so an operator credential helper such as `gh` resolves. */
  readonly path: string
  /** The operator's global git configuration for credentials, or undefined when none is configured. */
  readonly gitConfig: string | undefined
}

/** One clone call from the design session. */
export interface DesignRepoRequest {
  /** Repository URL, `git@host:path`, or a local path. */
  readonly repository: string
  /** Branch or tag to clone; the remote HEAD when omitted. */
  readonly ref?: string
  /** Clone again instead of reusing the cached checkout of the same repository and ref. */
  readonly refresh?: boolean
}

/** A shallow checkout the design session may read. */
export interface DesignRepoCheckout {
  /** The repository as asked for, without credentials. */
  readonly repository: string
  /** The branch or tag cloned, or empty when the remote HEAD was used. */
  readonly ref: string
  /** Absolute path of the cached checkout. */
  readonly directory: string
  /** The commit the checkout is at. */
  readonly commit: string
}

/** One clone per cache directory at a time, so two calls for one repository and ref do not clone into one path. */
const cloning = new Map<string, Promise<unknown>>()

/** Serializes work for one cache directory; a failed predecessor does not block its successor. */
async function serialized<T>(key: string, run: () => Promise<T>): Promise<T> {
  const previous = cloning.get(key) ?? Promise.resolve()
  const next = previous.catch(() => undefined).then(run)
  cloning.set(key, next)
  try { return await next }
  finally { if (cloning.get(key) === next) cloning.delete(key) }
}

/**
 * Checks a repository the model named. Only `https`, `http`, `ssh` and `file` URLs, the `git@host:path` form and a local path
 * are accepted; an embedded password or token is refused so no credential reaches the checkout's own configuration or an
 * error message.
 * @param repository - The repository text from the tool call.
 * @returns The trimmed repository.
 * @throws when the repository is empty, uses another protocol, carries credentials, or is neither a URL, the `git@host:path`
 * form nor a local path.
 */
function checkedRepository(repository: string): string {
  const value = repository.trim()
  if (value === '') throw new Error('The repository is empty')
  if (/[\u0000-\u001f\u007f\s]/u.test(value)) throw new Error('The repository must not contain whitespace or control characters')
  if (/^[a-z][a-z0-9+.-]*:\/\//iu.test(value)) {
    let parsed: URL
    try { parsed = new URL(value) }
    catch { throw new Error(`The repository URL is not valid: ${value}`) }
    if (!['https:', 'http:', 'ssh:', 'file:'].includes(parsed.protocol)) {
      throw new Error(`The design clone does not support the ${parsed.protocol} protocol; use https, ssh or a local repository`)
    }
    if (parsed.password !== '' || (parsed.username !== '' && parsed.protocol !== 'ssh:')) {
      throw new Error('The repository must not embed credentials; the host clones with the operator\'s own git credentials')
    }
    return value
  }
  // The scp-like form git also accepts, such as git@github.com:owner/repository.git; a colon before the first slash would
  // name a password, so only the form without one is accepted.
  if (/^[^/@:\s]+@[^/:\s]+:[^\s]+$/u.test(value)) return value
  if (value.startsWith('/') || /^[A-Za-z]:[\\/]/u.test(value)) return value
  throw new Error('Give an https://, http://, ssh:// or file:// URL, a git@host:path repository, or an absolute local path')
}

/**
 * The operator's global git configuration, which holds the credential helper or SSH configuration a private repository
 * needs. The running host has its own worker configuration in `GIT_CONFIG_GLOBAL`, so the clone names this file explicitly.
 * @returns The operator's global configuration, or undefined when the operator has not configured one.
 */
export function operatorGitConfig(): string | undefined {
  const home = homedir()
  const candidates = [join(home, '.gitconfig'), join(process.env.XDG_CONFIG_HOME ?? join(home, '.config'), 'git', 'config')]
  return candidates.find(path => existsSync(path))
}

/** The environment the clone runs with: the operator's git configuration and helper, no prompt, and only the allowed protocols. */
function cloneEnvironment(host: DesignRepoHost): Record<string, string> {
  return {
    // The operator's helper or SSH keys authenticate a private repository; the agent's own configuration has an empty helper.
    ...host.gitConfig === undefined ? {} : { GIT_CONFIG_GLOBAL: host.gitConfig },
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_ALLOW_PROTOCOL: ALLOWED_PROTOCOLS,
    GIT_TERMINAL_PROMPT: '0',
    GIT_ASKPASS: '',
    SSH_ASKPASS: '',
    // A credential helper such as `gh auth git-credential` must resolve to the operator's CLI, not the worker's shims.
    PATH: host.path,
  }
}

/** The cached checkout path of one repository and ref under the Ticket's clone directory. */
function checkoutPath(host: DesignRepoHost, ticketId: string, request: DesignRepoRequest): string {
  const hash = createHash('sha256').update(`${request.repository}\u0000${request.ref ?? ''}`).digest('hex').slice(0, 16)
  const name = request.repository.replace(/[^A-Za-z0-9._-]+/gu, '-').replace(/^[-.]+|[-.]+$/gu, '').slice(-40) || 'repository'
  return join(host.stateDir, 'design-repos', ticketId, `${name}-${hash}`)
}

/** Whether `directory` is a checkout whose HEAD resolves, so a partial or failed clone is cloned again. */
async function usableCheckout(directory: string, host: DesignRepoHost, signal: AbortSignal): Promise<boolean> {
  const info = await stat(directory).catch(() => undefined)
  if (info?.isDirectory() !== true) return false
  try {
    await runAsWorker(host.subprocess, ['git', 'rev-parse', '--verify', 'HEAD'], directory, signal, cloneEnvironment(host))
    return true
  } catch { return false }
}

/** The commit and path of a checkout. */
async function checkoutFacts(directory: string, host: DesignRepoHost, signal: AbortSignal): Promise<{ directory: string; commit: string }> {
  const commit = (await runAsWorker(host.subprocess, ['git', 'rev-parse', 'HEAD'], directory, signal, cloneEnvironment(host))).trim()
  if (!/^[0-9a-f]{40,64}$/u.test(commit)) throw new Error(`The checkout at ${directory} has no commit`)
  return { directory, commit }
}

/** Removes the credential text a remote or a helper may echo from a failure message. */
function withoutCredentials(text: string): string {
  return text.replace(/([a-z][a-z0-9+.-]*:\/\/)([^/@\s]+)@/giu, '$1***@')
}

/** One failed clone as the model reads it: the remote's own diagnostic, without any credential, with the private-repository hint. */
function cloneFailure(repository: string, error: unknown): Error {
  const detail = withoutCredentials(error instanceof Error ? error.message : String(error)).trim()
  return new Error(`Could not clone ${repository}${detail === '' ? '' : `: ${detail.slice(0, 800)}`}. A private repository needs `
    + 'credentials the host can use: configure a git credential helper or an SSH agent for the operator account; the design '
    + 'session is never given a credential.')
}

/**
 * Clones one repository, or reuses the cached shallow clone of the same repository and ref, and returns the checkout facts.
 * The clone is depth 1, single-branch, without tags or submodules, so a large repository downloads only the source at the
 * requested revision. An existing checkout is reused until the design session asks for a refresh.
 * @param host - State directory, subprocess service and host PATH.
 * @param ticketId - The design Ticket whose clone directory holds the checkout.
 * @param request - Repository, optional branch or tag, and whether to clone again.
 * @param signal - Cancels the clone with the tool call.
 * @returns The checkout path and commit.
 * @throws when the repository is invalid, the clone fails, or the clone does not finish in {@link CLONE_TIMEOUT_MS}.
 */
export async function cloneDesignRepository(host: DesignRepoHost, ticketId: string, request: DesignRepoRequest,
  signal: AbortSignal): Promise<DesignRepoCheckout> {
  const repository = checkedRepository(request.repository)
  const ref = request.ref?.trim() ?? ''
  if (/[\u0000-\u001f\u007f\s]/u.test(ref)) throw new Error('The ref must not contain whitespace or control characters')
  const target = checkoutPath(host, ticketId, { repository, ...(ref === '' ? {} : { ref }), ...(request.refresh ? { refresh: true } : {}) })
  const checkout = await serialized(target, async () => {
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(CLONE_TIMEOUT_MS)])
    if (!request.refresh && await usableCheckout(target, host, timeout)) return await checkoutFacts(target, host, timeout)
    // Clone beside the target and swap only a finished clone in, so a failed refresh leaves the earlier checkout readable.
    const staging = `${target}.${process.pid}.${randomUUID()}.partial`
    await rm(staging, { recursive: true, force: true })
    await mkdir(dirname(target), { recursive: true })
    try {
      await runAsWorker(host.subprocess, ['git', 'clone', '--depth', '1', '--single-branch', '--no-tags', '--no-recurse-submodules',
        '--quiet', ...(ref === '' ? [] : ['--branch', ref]), '--', repository, staging], dirname(target), timeout, cloneEnvironment(host))
    } catch (error) {
      await rm(staging, { recursive: true, force: true })
      throw cloneFailure(repository, error)
    }
    await rm(target, { recursive: true, force: true })
    try { await rename(staging, target) }
    catch (error) {
      await rm(staging, { recursive: true, force: true }).catch(() => undefined)
      if (!await usableCheckout(target, host, AbortSignal.timeout(CLONE_TIMEOUT_MS))) throw error
    }
    return await checkoutFacts(target, host, AbortSignal.timeout(CLONE_TIMEOUT_MS))
  })
  return { repository, ref, ...checkout }
}
