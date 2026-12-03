/**
 * The PR body a Ticket ends with: the eng-pr text a ready report carries is committed on the Ticket branch and kept, as
 * the same text, in the Ticket report. The ending capture includes that commit, and the merge gate still waits for a
 * person's review.
 */
import { execFileSync, spawn as spawnChild } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkPrBody, commitPrBody, derivedPrBody, prBodyPath } from '../src/app/pr.ts'
import { ticketDetail } from '../src/app/views/tickets.ts'
import { latestReport } from '../src/core/index.ts'
import { gitEnv } from './fixtures/git.ts'
import { startRuntime, type Host } from './fixtures/host.ts'

/** Runs git in `cwd` with an explicit identity and the test environment, returning its trimmed stdout. */
const git = (cwd: string, ...args: string[]): string => execFileSync('git',
  ['-c', 'user.name=PR Body Worker', '-c', 'user.email=pr-body@example.com', ...args],
  { cwd, encoding: 'utf8', env: gitEnv() }).trim()
/** Real `git` and `sh` processes, so the ending creates and reads a real linked worktree. */
function realSubprocess(fake: { spawn: (spec: never) => unknown }) {
  return { ...fake, spawn: (spec: { argv: readonly string[]; cwd: string; env?: NodeJS.ProcessEnv }) => {
    const [program, ...args] = spec.argv
    if (program !== 'git' && program !== 'sh') return fake.spawn(spec as never)
    const child = spawnChild(program, args, { cwd: spec.cwd, env: { ...process.env, ...spec.env }, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = '', stderr = ''
    child.stdout?.on('data', chunk => { stdout += String(chunk) })
    child.stderr?.on('data', chunk => { stderr += String(chunk) })
    const done = new Promise<{ exitCode: number | null; signal: string | null }>((accept, reject) => {
      child.on('error', reject)
      child.on('close', (exitCode, signal) => accept({ exitCode, signal }))
    })
    const reader = (text: () => string) => ({ readFrom: (from: number) => ({ text: text().slice(from), nextOffset: text().length, lossy: false }) })
    return { stdin: undefined, stdout: undefined, stderr: undefined, control: undefined,
      collected: { stdout: reader(() => stdout), stderr: reader(() => stderr), }, done,
      terminate: () => { child.kill('SIGTERM') }, waitForExit: async () => true }
  } }
}
/** Waits until `check` answers a truthy value, polling the store while the ending's async capture runs. */
async function waitFor<T>(check: () => T | undefined, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = check()
    if (value) return value
    if (Date.now() > deadline) throw new Error('Waited for a state that did not arrive')
    await new Promise(resolve => setTimeout(resolve, 25))
  }
}
const PR_BODY = `## Summary

Adds a \`readNote\` helper and uses it in the notes command.

### Smallest view

\`\`\`diff
+export function readNote(file) { return parseNote(readFileSync(file, "utf8")) }
\`\`\`

## Evidence

- **Not applicable:** this Ticket changed no UI.

Checks: \`node --test test/*.test.js\` passed.

## Merge Danger

**Door:** two-way

**Blast Radius:** one module`

const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url))
/** Writes the reviewable record of one real run when `DSH_PR_BODY_OUT` names a repository-relative directory. */
function writeRecord(sections: string[]): void {
  const out = process.env.DSH_PR_BODY_OUT?.trim()
  if (!out) return
  const directory = join(REPO_ROOT, out)
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, 'pr-body.md'), `${sections.join('\n\n').trimEnd()}\n`)
}

describe('PR body artifact', () => {
  let h: Host
  let root: string
  let repo: string
  const roots: string[] = []

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'pr-body-'))
    roots.push(root)
    repo = join(root, 'notes')
    mkdirSync(repo)
    git(repo, 'init', '-q', '-b', 'main')
    writeFileSync(join(repo, 'README.md'), '# Notes\n')
    // The body is product-owned: it must reach the branch even when the repository ignores the tool directory.
    writeFileSync(join(repo, '.gitignore'), '.dsh-superagent/\n')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'base')
    h = await startRuntime(undefined, { local: true })
    h.subprocess.spawn = realSubprocess(h.subprocess as never).spawn as never
    const settings = h.runtime.store.settings()
    h.runtime.store.saveSettings({ ...settings, executor: { ...settings.executor, repository: repo } })
  })

  afterEach(async () => {
    await h.stop()
    for (const path of roots.splice(0)) rmSync(path, { recursive: true, force: true })
  })

  /** Creates a local ticket, works in its real worktree, and returns it with its worker Session id. */
  const ticketWithWork = async (): Promise<{ id: string; directory: string; sessionId: string }> => {
    const created = await h.api('POST', 'local/requests', { title: 'Read notes in one step', text: 'Add a readNote helper.' })
    expect(created.status).toBe(200)
    await h.runtime.idle()
    const accepted = await h.route({ kind: 'accept', trigger_id: (created.body as { trigger: string }).trigger,
      title: 'Read notes in one step', worktree_name: 'read-notes', acknowledgement: 'On it.' })
    const ticket = h.runtime.store.tickets.get((accepted.ticket as { ticket_id: string }).ticket_id)!
    const directory = await waitFor(() => h.runtime.store.tickets.get(ticket.id)?.execution?.directory)
    const sessionId = `worker-${ticket.id}`
    await waitFor(() => h.tools.get(sessionId)?.get('orchestrator_report'))
    mkdirSync(join(directory, 'src'), { recursive: true })
    writeFileSync(join(directory, 'src/note.js'), 'export const readNote = text => text.trim()\n')
    git(directory, 'add', '-A')
    git(directory, 'commit', '-q', '-m', 'feat(notes): add readNote')
    return { id: ticket.id, directory, sessionId }
  }

  it('commits the same eng-pr body on the branch and keeps it in the Ticket report, without approving the change', async () => {
    const { id, directory, sessionId } = await ticketWithWork()
    expect(() => checkPrBody(PR_BODY, false)).not.toThrow()
    expect(() => checkPrBody(PR_BODY, true)).toThrow('both **Before:** and **After:**')
    // A marker in Summary must not satisfy its own section.
    const evidenceBypass = PR_BODY.replace('- **Not applicable:** this Ticket changed no UI.', 'No evidence here.')
      .replace('## Summary\n', '## Summary\n\n- **Not applicable:** this Ticket changed no UI.\n')
    expect(() => checkPrBody(evidenceBypass, false)).toThrow('Not applicable')
    const doorBypass = PR_BODY.replace('**Door:** two-way\n', '')
      .replace('## Summary\n', '## Summary\n\n**Door:** two-way\n')
    expect(() => checkPrBody(doorBypass, false)).toThrow('Door')
    await h.runTool(sessionId, 'orchestrator_report', { state: 'ready', summary: 'readNote is implemented', pr: { body: PR_BODY, ui: false } })
    const ticket = await waitFor(() => {
      const current = h.runtime.store.tickets.get(id)
      return current?.pr?.commit ? current : undefined
    })
    const pr = ticket.pr!
    expect(pr).toMatchObject({ path: prBodyPath(id), ui: false, body: expect.stringContaining('## Summary') })
    expect(pr.derived).toBeUndefined()
    const onBranch = git(directory, 'show', `${pr.commit}:${prBodyPath(id)}`)
    expect(onBranch).toBe(pr.body)
    // The report, the branch and the resource carry one text.
    expect(latestReport(ticket)?.pr?.body).toBe(pr.body)
    expect((await h.runTool(sessionId, 'orchestrator_read', { resource: `ticket/${id}/pr` })).text).toBe(pr.body)
    expect((await h.runTool(sessionId, 'orchestrator_read', { resource: `ticket/${id}/result` })).text).toContain(pr.body)
    expect(ticketDetail({ store: h.runtime.store, sources: h.runtime.sources, links: h.runtime.links() }, id)?.pr?.body).toBe(pr.body)
    const archive = ticket.channels[0]!.address.file!
    await waitFor(() => readFileSync(archive, 'utf8').includes(pr.body) ? true : undefined)
    expect(readFileSync(archive, 'utf8')).toContain('### PR 正文 / PR body')
    // The archive names the committed path and commit, not the pre-commit snapshot that lacked them.
    expect(readFileSync(archive, 'utf8')).toContain(`- pr_body: ${prBodyPath(id)} @ ${pr.commit}`)
    // The ending's review covers the body commit, and the body is not an approval: merging still waits for a review.
    const reviewed = await waitFor(() => h.runtime.store.tickets.get(id)?.review?.head)
    expect(reviewed).toBe(git(directory, 'rev-parse', 'HEAD'))
    const current = h.runtime.store.tickets.get(id)!
    expect(current.review?.commits.some(commit => commit.subject.includes('record the PR body'))).toBe(true)
    expect(current.review?.files.some(file => file.path === prBodyPath(id))).toBe(true)
    // A crash between the report and the body commit leaves the body in the report; the startup repair commits it again.
    h.runtime.store.atomic(() => {
      const current = h.runtime.store.tickets.get(id)!
      current.pr = { ...current.pr!, commit: undefined, path: undefined }
      h.runtime.store.tickets.save(current)
    })
    await h.runtime.reconcileArchives()
    const repaired = h.runtime.store.tickets.get(id)!
    expect(repaired.pr?.commit).toBe(pr.commit)
    expect(repaired.pr?.path).toBe(prBodyPath(id))
    // The body is not an approval: the same merge refused a moment ago, with the PR body in its review, still needs one.
    let refusal = ''
    try { await h.runTool(h.runtime.masterId, 'orchestrator_ticket_merge', { ticket_id: id }) }
    catch (error) { refusal = (error as Error).message }
    expect(refusal).toContain('no review yet')
    writeRecord([
      '# PR body on a real Ticket', `Run at: ${new Date().toISOString()}`,
      'This run used the production runtime and the local Source in a temporary repository; the worker stand-in wrote one file and committed it before reporting ready.',
      `Ticket: ${current.title} (${id})`, `Branch: ${current.review?.branch}; head: ${current.review?.head}`,
      '## Branch file', `\`${prBodyPath(id)}\` at ${pr.commit}:`, '~~~markdown', onBranch.trimEnd(), '~~~',
      '## Ticket report (`ticket/<id>/pr`)', '~~~text',
      String((await h.runTool(sessionId, 'orchestrator_read', { resource: `ticket/${id}/pr` })).text), '~~~',
      '## Merge gate before review', '~~~text', refusal, '~~~',
    ])
  })

  it('keeps an approval through a rebase and merges the body commit into the target', async () => {
    const { id, directory, sessionId } = await ticketWithWork()
    await h.runTool(sessionId, 'orchestrator_report', { state: 'ready', summary: 'readNote is implemented', pr: { body: PR_BODY, ui: false } })
    const pr = await waitFor(() => h.runtime.store.tickets.get(id)?.pr?.commit ? h.runtime.store.tickets.get(id)!.pr! : undefined)
    // The ending review covers the body commit, which is what the person approves.
    await waitFor(() => h.runtime.store.tickets.get(id)?.review?.head === pr.commit)
    h.runtime.reviewTicket(id, 'approved')
    // The target moves after the approval; the merge rebases the reviewed patch, body included, and keeps the approval.
    writeFileSync(join(repo, 'README.md'), '# Notes\n\nmain moved\n')
    git(repo, 'add', 'README.md')
    git(repo, 'commit', '-q', '-m', 'main moved')
    const merged = await h.runtime.mergeTicket(id)
    expect(merged.rebased).toBe(true)
    expect(git(repo, 'show', `main:${prBodyPath(id)}`)).toBe(pr.body)
    // The rebased commit the approved review covered is what the target holds, and the merge removed the worktree.
    expect(git(repo, 'rev-parse', 'main')).toBe(merged.head)
    expect(merged.cleaned).toBe(true)
    expect(existsSync(directory)).toBe(false)
  })

  it('clears an approval when a commit landed after it, then merges after a fresh approval', async () => {
    const { id, directory, sessionId } = await ticketWithWork()
    await h.runTool(sessionId, 'orchestrator_report', { state: 'ready', summary: 'readNote is implemented', pr: { body: PR_BODY, ui: false } })
    await waitFor(() => h.runtime.store.tickets.get(id)?.pr?.commit)
    await waitFor(() => h.runtime.store.tickets.get(id)?.review?.head)
    h.runtime.reviewTicket(id, 'approved')
    // A commit nobody reviewed lands after the approval; a standalone rebase must not carry that approval onto it.
    writeFileSync(join(directory, 'src/late.js'), 'export const late = true\n')
    git(directory, 'add', '-A')
    git(directory, 'commit', '-q', '-m', 'feat(notes): late change')
    await h.runtime.rebaseTicket(id)
    expect(h.runtime.store.tickets.get(id)?.reviewed).toBeUndefined()
    await expect(h.runtime.mergeTicket(id)).rejects.toThrow(/have no review yet/)
    // A person reviews the recaptured head and approves it; the body and the late change both merge.
    h.runtime.reviewTicket(id, 'approved')
    await h.runtime.mergeTicket(id)
    expect(git(repo, 'show', `main:${prBodyPath(id)}`)).toBe(PR_BODY)
    expect(git(repo, 'show', 'main:src/late.js')).toBe('export const late = true')
  })

  it('recaptures a review a crash left before the body commit, so the approval covers the committed body', async () => {
    const { id, directory, sessionId } = await ticketWithWork()
    await h.runTool(sessionId, 'orchestrator_report', { state: 'ready', summary: 'readNote is implemented', pr: { body: PR_BODY, ui: false } })
    const pr = await waitFor(() => h.runtime.store.tickets.get(id)?.pr?.commit ? h.runtime.store.tickets.get(id)!.pr! : undefined)
    await waitFor(() => h.runtime.store.tickets.get(id)?.review?.head === pr.commit)
    const beforeBody = git(directory, 'rev-parse', `${pr.commit}^`)
    // A merge adopt captured the review at the worker's head before the crash interrupted the body commit.
    h.runtime.store.atomic(() => {
      const current = h.runtime.store.tickets.get(id)!
      current.pr = { ...current.pr!, commit: undefined, path: undefined }
      current.review = { ...current.review!, head: beforeBody }
      h.runtime.store.tickets.save(current)
    })
    h.runtime.reviewTicket(id, 'approved')
    await h.runtime.reconcileArchives()
    const repaired = h.runtime.store.tickets.get(id)!
    expect(repaired.pr?.commit).toBe(pr.commit)
    // The review now describes the body commit and the earlier approval no longer covers the branch.
    expect(repaired.review?.head).toBe(pr.commit)
    expect(repaired.reviewed).toBeUndefined()
    await expect(h.runtime.mergeTicket(id)).rejects.toThrow(/have no review yet/)
  })

  it('states explicitly that the comparison does not apply for a Ticket with no UI change', async () => {
    const { id, sessionId } = await ticketWithWork()
    // A UI change must supply both captures; a no-UI body must not pretend to have them.
    await expect(h.runTool(sessionId, 'orchestrator_report', {
      state: 'ready', summary: 'x', pr: { body: PR_BODY, ui: true },
    })).rejects.toThrow('both **Before:** and **After:**')
    await expect(h.runTool(sessionId, 'orchestrator_report', {
      state: 'ready', summary: 'x', pr: { body: PR_BODY.replace('this Ticket changed no UI.', '**Before:** a **After:** b'), ui: false },
    })).rejects.toThrow('must not claim Before or After evidence')
    await h.runTool(sessionId, 'orchestrator_report', { state: 'ready', summary: 'readNote is implemented', pr: { body: PR_BODY, ui: false } })
    const pr = await waitFor(() => h.runtime.store.tickets.get(id)?.pr)
    expect(pr?.body).toContain('## Evidence')
    expect(pr?.body).toContain('**Not applicable:** this Ticket changed no UI.')
    expect(pr?.body).not.toContain('**Before:**')
    expect(ticketDetail({ store: h.runtime.store, sources: h.runtime.sources, links: h.runtime.links() }, id)?.pr?.ui).toBe(false)
  })

  it('drops an earlier PR body when a later report, retry and dropped report supersede it', async () => {
    const { id } = await ticketWithWork()
    // A followed Thread keeps a ready report from ending the Ticket, so the next reports can supersede its body.
    h.runtime.store.atomic(() => {
      const ticket = h.runtime.store.tickets.get(id)!
      ticket.follows = [{ thread: 'pr-body-follow', own: false }]
      h.runtime.store.tickets.save(ticket)
    })
    h.runtime.engine.report(id, { state: 'ready', summary: 'ready', pr: { body: PR_BODY, ui: false } })
    expect(h.runtime.store.tickets.get(id)?.pr?.body).toBe(PR_BODY)
    h.runtime.engine.report(id, { state: 'blocked', summary: 'blocked' })
    expect(h.runtime.store.tickets.get(id)?.pr).toBeUndefined()
    h.runtime.engine.retryTicket(id)
    h.runtime.engine.report(id, { state: 'dropped', summary: 'nothing left to do' })
    expect(h.runtime.store.tickets.get(id)?.pr).toBeUndefined()
  })

  it('removes the committed body when a reopened Ticket starts new work', async () => {
    const { id, directory, sessionId } = await ticketWithWork()
    await h.runTool(sessionId, 'orchestrator_report', { state: 'ready', summary: 'readNote is implemented', pr: { body: PR_BODY, ui: false } })
    await waitFor(() => h.runtime.store.tickets.get(id)?.pr?.commit)
    expect(existsSync(join(directory, prBodyPath(id)))).toBe(true)
    h.runtime.engine.reopenTicket(id)
    await h.runtime.idle()
    // The cleanup removes the file and commits the deletion before the new work's review can see a stale body.
    await waitFor(() => !existsSync(join(directory, prBodyPath(id)))
      && git(directory, 'status', '--porcelain', '--', prBodyPath(id)).trim() === '' ? true : undefined)
    expect(existsSync(join(directory, prBodyPath(id)))).toBe(false)
    expect(h.runtime.store.tickets.get(id)?.pr).toBeUndefined()
  })

  it('does not recreate a removed worktree just to hold the body', async () => {
    const missing = join(root, 'removed-worktree')
    const landing = await commitPrBody(h.subprocess as never, missing, prBodyPath('removed'), PR_BODY, 'docs: body', new AbortController().signal)
    expect(landing.error).toContain('does not exist')
    expect(landing.commit).toBeUndefined()
    expect(existsSync(missing)).toBe(false)
  })

  it('derives a body that names its missing sections when a ready report carries none', async () => {
    const { id, sessionId } = await ticketWithWork()
    await h.runTool(sessionId, 'orchestrator_report', { state: 'ready', summary: 'readNote is implemented' })
    const pr = await waitFor(() => h.runtime.store.tickets.get(id)?.pr)
    expect(pr?.derived).toBe(true)
    expect(pr?.body).toBe(derivedPrBody('readNote is implemented').body)
    expect(pr?.body).toContain('this Ticket ended without an eng-pr body')
    expect(pr?.body).toContain('**Door:** not recorded')
  })
}, 60_000)
