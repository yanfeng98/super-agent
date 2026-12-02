/**
 * The design session's read-only repository clone: one shallow git clone through the host, cached outside the Ticket
 * worktree, reused until a refresh, and refused for a protocol or URL that could act beyond a read.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cloneDesignRepository, type DesignRepoHost } from '../src/app/design-repos.ts'
import { realSubprocess } from './fixtures/real-subprocess.ts'
import { gitEnv } from './fixtures/git.ts'
import { startRuntime, type Host } from './fixtures/host.ts'

let root = ''
let repository = ''
let host: Host | undefined

/** Runs git in `cwd` with an explicit identity and the test environment. */
const git = (cwd: string, ...args: string[]): string => execFileSync('git',
  ['-c', 'user.name=Design Reader', '-c', 'user.email=design@example.com', ...args],
  { cwd, encoding: 'utf8', env: gitEnv(), stdio: ['ignore', 'pipe', 'pipe'] }).trim()

/** A clone host over the test's real git, with no other command expected. */
const cloneHost = (): DesignRepoHost => ({
  stateDir: join(root, 'state'),
  subprocess: realSubprocess({ spawn: () => { throw new Error('the clone must run no command besides git') } }) as never,
  path: process.env.PATH ?? '',
  // An absent operator configuration clones a public or local repository with no credential, as the tests need.
  gitConfig: join(root, 'missing-gitconfig'),
})

/** Waits for a value a background listener records, then returns it. */
async function waitFor<T>(read: () => T | undefined, timeoutMs = 10_000): Promise<T> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = read()
    if (value !== undefined) return value
    if (Date.now() > deadline) throw new Error('timed out waiting for the design clone tool')
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'design-repos-'))
  repository = join(root, 'project')
  mkdirSync(repository)
  git(repository, 'init', '-q', '-b', 'main')
  writeFileSync(join(repository, 'README.md'), '# Base\n')
  git(repository, 'add', '.')
  git(repository, 'commit', '-q', '-m', 'base')
})

afterEach(async () => {
  await host?.stop()
  host = undefined
  rmSync(root, { recursive: true, force: true })
})

describe('design repository clone', () => {
  it('clones a repository read-only and reuses the checkout for the same repository', async () => {
    const source = pathToFileURL(repository).href
    const signal = new AbortController().signal
    const first = await cloneDesignRepository(cloneHost(), 'ticket-1', { repository: source }, signal)
    const head = git(repository, 'rev-parse', 'HEAD')
    expect(first).toMatchObject({ repository: source, ref: '', commit: head })
    expect(first.directory).toContain(join('design-repos', 'ticket-1'))
    expect(first.directory).not.toContain(repository)
    expect(readFileSync(join(first.directory, 'README.md'), 'utf8')).toBe('# Base\n')

    // A second call reuses the checkout instead of cloning a second copy.
    const again = await cloneDesignRepository(cloneHost(), 'ticket-1', { repository: source }, signal)
    expect(again.directory).toBe(first.directory)
    expect(again.commit).toBe(head)

    // A new commit on the remote is visible only after an explicit refresh.
    writeFileSync(join(repository, 'README.md'), '# Newer\n')
    git(repository, 'commit', '-q', '-am', 'newer')
    const newer = git(repository, 'rev-parse', 'HEAD')
    const cached = await cloneDesignRepository(cloneHost(), 'ticket-1', { repository: source }, signal)
    expect(cached.commit).toBe(head)
    const refreshed = await cloneDesignRepository(cloneHost(), 'ticket-1', { repository: source, refresh: true }, signal)
    expect(refreshed.commit).toBe(newer)
    expect(readFileSync(join(refreshed.directory, 'README.md'), 'utf8')).toBe('# Newer\n')
  }, 30_000)

  it('clones a named branch, and clones again when the cached checkout is corrupt', async () => {
    git(repository, 'checkout', '-q', '-b', 'design-input')
    writeFileSync(join(repository, 'BRANCH.md'), 'branch content\n')
    git(repository, 'add', '.')
    git(repository, 'commit', '-q', '-m', 'branch')
    const branch = git(repository, 'rev-parse', 'HEAD')
    git(repository, 'checkout', '-q', 'main')
    const signal = new AbortController().signal
    const source = pathToFileURL(repository).href
    const branchClone = await cloneDesignRepository(cloneHost(), 'ticket-2', { repository: source, ref: 'design-input' }, signal)
    expect(branchClone).toMatchObject({ ref: 'design-input', commit: branch })
    expect(readFileSync(join(branchClone.directory, 'BRANCH.md'), 'utf8')).toBe('branch content\n')

    // A checkout without its git directory is not reused; the next call clones it again.
    rmSync(join(branchClone.directory, '.git'), { recursive: true, force: true })
    writeFileSync(join(branchClone.directory, 'BROKEN.md'), 'not part of the repository\n')
    const repaired = await cloneDesignRepository(cloneHost(), 'ticket-2', { repository: source, ref: 'design-input' }, signal)
    expect(repaired.commit).toBe(branch)
    expect(readFileSync(join(repaired.directory, 'BRANCH.md'), 'utf8')).toBe('branch content\n')
    expect(() => readFileSync(join(repaired.directory, 'BROKEN.md'), 'utf8')).toThrow()
  }, 30_000)

  it('refuses a protocol, a credential in the URL and a repository that is no path', async () => {
    const signal = new AbortController().signal
    await expect(cloneDesignRepository(cloneHost(), 'ticket-3', { repository: 'ext::command' }, signal))
      .rejects.toThrow(/https:\/\/|protocol/u)
    await expect(cloneDesignRepository(cloneHost(), 'ticket-3', { repository: 'git://example.com/owner/repository.git' }, signal))
      .rejects.toThrow(/does not support the git: protocol|use https, ssh or a local repository/u)
    await expect(cloneDesignRepository(cloneHost(), 'ticket-3', { repository: 'https://user:secret@example.com/owner/repository.git' }, signal))
      .rejects.toThrow(/must not embed credentials/u)
    // A missing local repository fails through the clone's own diagnostic, without a credential in the message.
    await expect(cloneDesignRepository(cloneHost(), 'ticket-3', { repository: pathToFileURL(join(root, 'missing')).href }, signal))
      .rejects.toThrow(/Could not clone/u)
    await expect(cloneDesignRepository(cloneHost(), 'ticket-3', { repository: 'relative/repository' }, signal))
      .rejects.toThrow(/Give an https:\/\//u)
  }, 30_000)

  it('registers the clone tool on a design session and returns a readable checkout', async () => {
    host = await startRuntime(undefined, { local: true })
    // The runtime clones with the operator's git configuration; point it at the test's configuration file instead.
    host.subprocess.spawn = realSubprocess(host.subprocess as never).spawn as never
    host.userMessage('设计：读一下这个仓库的源码，再给我一个方案。')
    const ticket = await waitFor(() => host!.runtime.store.tickets.list().find(item => item.design !== undefined))
    const session = `worker-${ticket.id}`
    await waitFor(() => host!.tools.get(session)?.get('orchestrator_design_clone'))
    const cloned = await host.runTool(session, 'orchestrator_design_clone', { repository: pathToFileURL(repository).href }) as {
      directory: string; commit: string; ref: string }
    expect(cloned.commit).toBe(git(repository, 'rev-parse', 'HEAD'))
    expect(cloned.directory.startsWith(join(host.directory, 'design-repos', ticket.id))).toBe(true)
    expect(readFileSync(join(cloned.directory, 'README.md'), 'utf8')).toBe('# Base\n')
  }, 30_000)
})
