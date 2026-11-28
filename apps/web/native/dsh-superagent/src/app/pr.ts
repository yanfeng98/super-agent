/** Builds, validates and commits the eng-pr body a ready Report carries on the Ticket branch. */
import { mkdir, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { SubprocessRuntime } from '@deepseek-ai/dsh-subprocess'
import type { TicketPrBody } from '../core/index.ts'
import { runAsWorker } from '../infra/environment.ts'

/** Where the bodies sit in a Ticket workspace, so the text travels with the branch instead of only the panel. */
const PR_BODY_DIR = '.dsh-superagent/pr'
/** One file per Ticket: two branches that both add the same path would conflict when the second merges. */
export const prBodyPath = (ticketId: string): string => `${PR_BODY_DIR}/${ticketId}.md`
const TIMEOUT_MS = 30_000
/** The longest body a Report may carry; a PR body is a summary, not a transcript. */
export const PR_BODY_LIMIT = 20_000
const SECTIONS: readonly [label: string, pattern: RegExp][] = [
  ['## Summary', /^## Summary\s*$/m], ['### Smallest view', /^### Smallest view\s*$/m],
  ['## Evidence', /^## Evidence\s*$/m], ['## Merge Danger', /^## Merge Danger\s*$/m],
]
/**
 * Refuses a body that does not answer what eng-pr asks, before it reaches the branch or the report: the four sections,
 * a door, and evidence that fits whether the Ticket changed UI.
 * @throws with the section or fact the body is missing, so the worker can fix it in the same report.
 */
export function checkPrBody(body: string, ui: boolean): void {
  for (const [label, pattern] of SECTIONS) if (!pattern.test(body)) throw new Error(`A PR body is missing the ${label} section`)
  // Each fact is read from its own section: a marker placed in Summary must not satisfy Evidence or Merge Danger.
  const section = (start: RegExp, end: RegExp) => body.split(start)[1]?.split(end)[0]?.trim() ?? ''
  const summary = section(/^## Summary\s*$/m, /^### Smallest view\s*$/m)
  const view = section(/^### Smallest view\s*$/m, /^## Evidence\s*$/m)
  const evidence = section(/^## Evidence\s*$/m, /^## Merge Danger\s*$/m)
  const danger = body.split(/^## Merge Danger\s*$/m)[1]?.trim() ?? ''
  if (!summary) throw new Error('A PR body needs Summary text')
  if (!view) throw new Error('A PR body needs a Smallest view')
  if (!/\*\*Door:\*\*\s+(?:one-way|two-way)\b/.test(danger)) throw new Error('A PR body needs **Door:** one-way or two-way')
  if (!/\*\*Blast Radius:\*\*\s+\S/.test(danger)) throw new Error('A PR body needs a **Blast Radius:** value')
  // The evidence section must fit the change: a UI change shows both captures, a no-UI change says the comparison does not apply.
  if (ui && !(/\*\*Before:\*\*\s+\S/.test(evidence) && /\*\*After:\*\*\s+\S/.test(evidence))) {
    throw new Error('A UI change needs both **Before:** and **After:** evidence pointers')
  }
  if (ui && /\*\*Not applicable:\*\*/.test(evidence)) {
    throw new Error('A UI change must not say the comparison does not apply')
  }
  if (!ui && !/\*\*Not applicable:\*\*\s+\S/.test(evidence)) {
    throw new Error('A Ticket with no UI change states **Not applicable:** in the evidence section')
  }
  if (!ui && /\*\*(?:Before|After):\*\*/.test(evidence)) {
    throw new Error('A Ticket with no UI change must not claim Before or After evidence')
  }
}
/**
 * Builds the body a Report that carried none leaves: the facts the Ticket has, with every missing eng-pr section named as
 * missing instead of invented. It is marked `derived` so the report and the panel can say the worker supplied no body.
 */
export function derivedPrBody(summary: string): TicketPrBody {
  const body = [
    '> Derived from the Ticket report: this Ticket ended without an eng-pr body.', '',
    '## Summary', '', summary.trim() || 'The Ticket recorded no summary.', '', '### Smallest view', '', 'Not recorded.', '',
    '## Evidence', '', '- **Not recorded:** this Ticket ended without an evidence section, so no before/after comparison is claimed.',
    '', '## Merge Danger', '', '**Door:** not recorded', '', '**Blast Radius:** not recorded',
  ].join('\n')
  return { body: body.slice(0, PR_BODY_LIMIT) }
}
/** Where the branch holds a committed body, or why it does not. */
export interface PrLanding { path?: string; commit?: string; error?: string }
/** The current commit that holds the body file on the Ticket branch, after a rebase moved the branch. */
export const prBodyCommit = async (subprocess: SubprocessRuntime, directory: string, path: string,
  signal: AbortSignal): Promise<string | undefined> =>
  runAsWorker(subprocess, ['git', 'log', '-1', '--format=%H', '--', path], directory,
    AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)])).then(output => output.trim() || undefined).catch(() => undefined)
/** Runs git in a workspace with the process timeout and worker environment. */
const git = (subprocess: SubprocessRuntime, directory: string, args: string[], signal: AbortSignal): Promise<string> =>
  runAsWorker(subprocess, ['git', ...args], directory, AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]))
/**
 * Writes `body` to `path` and commits exactly that file on the Ticket branch, so a reviewer reads the body from the
 * branch itself. A workspace that cannot hold a git commit records why instead of failing the ending.
 *
 * @param path - The Ticket's own file under {@link PR_BODY_DIR}.
 * @param message - The commit subject, naming the Ticket whose body this is.
 * @returns The file path and its commit, or the reason the branch does not hold it; the Ticket report keeps the body.
 */
export async function commitPrBody(subprocess: SubprocessRuntime, directory: string, path: string, body: string, message: string,
  signal: AbortSignal): Promise<PrLanding> {
  const file = join(directory, path)
  try {
    // A removed worktree must not be recreated just to hold the body; the report already has the text.
    if (!await stat(directory).then(entry => entry.isDirectory(), () => false)) {
      return { error: `The Ticket workspace ${directory} does not exist, so the branch cannot hold the PR body` }
    }
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, `${body.trimEnd()}\n`, 'utf8')
    // The body is product-owned even when the repository ignores a tool directory; the branch must carry it.
    await git(subprocess, directory, ['add', '--force', '--', path], signal)
    const pending = (await git(subprocess, directory, ['status', '--porcelain', '--', path], signal)).trim()
    if (pending) {
      // A missing identity would refuse the commit before it starts; a Ticket workspace may not configure one.
      const identity = await git(subprocess, directory, ['var', 'GIT_AUTHOR_IDENT'], signal)
        .then(() => [], () => ['-c', 'user.name=dsh-superagent', '-c', 'user.email=dsh-superagent@localhost'])
      await git(subprocess, directory, [...identity, 'commit', '-m', message.slice(0, 200), '--', path], signal)
    }
    const commit = (await git(subprocess, directory, ['log', '-1', '--format=%H', '--', path], signal)).trim()
    return { path, ...commit ? { commit } : {} }
  } catch (error) {
    // A body the branch cannot hold must not leave the worktree dirty for the review that follows.
    await git(subprocess, directory, ['reset', '--', path], signal).catch(() => undefined)
    await git(subprocess, directory, ['checkout', '--', path], signal).catch(() => rm(file, { force: true }))
    return { error: `The PR body could not be committed on the branch: ${error instanceof Error ? error.message : String(error)}`.slice(0, 2000) }
  }
}
/**
 * Removes the Ticket's committed body from the branch when new work resumes, so a stale body cannot be read as the new
 * work's description. A workspace that cannot hold a commit removes the file and records why the deletion was not committed.
 *
 * @param path - The Ticket's own file under {@link PR_BODY_DIR}.
 * @param message - The commit subject, naming the Ticket whose body this clears.
 * @returns The reason the branch still holds the file, when it does; absent when there was nothing to remove or it cleared.
 */
export async function removePrBody(subprocess: SubprocessRuntime, directory: string, path: string, message: string,
  signal: AbortSignal): Promise<{ error?: string }> {
  const file = join(directory, path)
  try {
    // A removed or unprepared worktree has no body to clear, and must not be recreated for one.
    if (!await stat(directory).then(entry => entry.isDirectory(), () => false)) return {}
    if (!await stat(file).then(entry => entry.isFile(), () => false)) return {}
    await rm(file, { force: true })
    // A body can be tracked even when the repository ignores its directory; force stages only that tracked deletion.
    const tracked = await git(subprocess, directory, ['ls-files', '--error-unmatch', '--', path], signal)
      .then(() => true, () => false)
    if (!tracked) return {}
    await git(subprocess, directory, ['add', '-A', '-f', '--', path], signal)
    const pending = (await git(subprocess, directory, ['status', '--porcelain', '--', path], signal)).trim()
    if (pending) {
      const identity = await git(subprocess, directory, ['var', 'GIT_AUTHOR_IDENT'], signal)
        .then(() => [], () => ['-c', 'user.name=dsh-superagent', '-c', 'user.email=dsh-superagent@localhost'])
      await git(subprocess, directory, [...identity, 'commit', '-m', message.slice(0, 200), '--', path], signal)
    }
    return {}
  } catch (error) {
    // A failed cleanup must not leave a half-staged deletion for the next ending's review.
    await git(subprocess, directory, ['reset', '--', path], signal).catch(() => undefined)
    await git(subprocess, directory, ['checkout', '--', path], signal).catch(() => undefined)
    return { error: `The PR body could not be cleared from the branch: ${error instanceof Error ? error.message : String(error)}`.slice(0, 2000) }
  }
}
