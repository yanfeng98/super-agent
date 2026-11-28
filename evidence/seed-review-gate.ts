// Seed a fresh Superagent state directory with one ended Ticket whose real git worktree has unreviewed
// changes, for the review-gate before/after captures.
// Usage: pnpm exec tsx evidence/seed-review-gate.ts <dshHome> <workspaceDir>
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Store } from '../apps/web/native/dsh-superagent/src/app/store.ts'
import { SettingsSchema } from '../apps/web/native/dsh-superagent/src/policy.ts'

const [home, workspace] = process.argv.slice(2)
if (!home || !workspace) throw new Error('usage: tsx evidence/seed-review-gate.ts <dshHome> <workspaceDir>')
const repo = join(workspace, 'repo')
const worktree = join(workspace, 'ticket')
const git = (cwd: string, ...args: string[]): string => execFileSync('git',
  ['-c', 'user.name=Gate Seed', '-c', 'user.email=gate@example.com', ...args], { cwd, encoding: 'utf8' }).trim()

mkdirSync(repo, { recursive: true })
if (!existsSync(join(repo, '.git'))) {
  git(repo, 'init', '-q', '-b', 'main')
  writeFileSync(join(repo, 'README.md'), '# Gadgets\n')
  git(repo, 'add', 'README.md')
  git(repo, 'commit', '-q', '-m', 'base')
}
if (!existsSync(worktree)) {
  git(repo, 'worktree', 'add', '-q', '-b', 'agent/review-gate', worktree)
  writeFileSync(join(worktree, 'README.md'), '# Gadgets\n\nEvery merge needs an approved review.\n')
  git(worktree, 'add', 'README.md')
  git(worktree, 'commit', '-q', '-m', '说明评审门')
}
const base = git(repo, 'rev-parse', 'HEAD')
const head = git(worktree, 'rev-parse', 'HEAD')
const at = new Date().toISOString()

const state = join(home, 'state', 'superagent')
mkdirSync(state, { recursive: true })
const store = new Store(join(state, 'orchestrator.sqlite'))
store.saveSettings(SettingsSchema.parse({
  policy: { sources: { local: { allowed: [{ id: 'operator', name: 'Operator' }] } },
    rules: [{ id: 'local', name: 'Local work', enabled: true, instruction: 'Do local work' }] },
}))
const thread = 'local:review-gate-seed'
store.triggers.save({ id: 'review-gate-trigger', source: 'local', threads: [{ source: 'local', id: thread }],
  actor: { source: 'local', id: 'operator' }, human: true, addressed: 'direct', at, text: '评审门验收：未评审时合并应被拒', meta: {} })
store.threads.save({ key: thread, ref: { source: 'local', id: thread }, createdAt: at, lastAt: at, subscriptions: ['review-gate'],
  correlated: [], pending: [], meta: {} })
store.triggers.saveDisposition('review-gate-trigger', { fanout: ['review-gate'], at })
const ticket = {
  id: 'review-gate',
  title: '评审门验收工单',
  decisionId: '',
  channels: [], undelivered: [], createdAt: at, updatedAt: at,
  mandate: { strength: 'explicit' as const, policyVersion: 'v', basis: { via: 'listed' as const },
    actor: { source: 'local', id: 'operator' }, scope: '评审门验收' },
  origin: { triggerId: 'review-gate-trigger', triggerIds: ['review-gate-trigger'] },
  assignments: [], inputs: [] as never[],
  request: { text: '评审门验收：未评审时合并应被拒；评审通过后同一个工单可以正常合并。', at },
  tags: ['review-gate'],
  execution: { name: 'review-gate', directory: worktree, assignment: '', base, target: 'main', root: repo },
  review: { capturedAt: at, branch: 'agent/review-gate', base, head,
    commits: [{ sha: head.slice(0, 7), subject: '说明评审门' }], files: [{ status: 'M', path: 'README.md' }], dirty: [] },
  ended: { at, by: 'executor', outcome: 'completed' },
}
store.tickets.save(ticket as never)
store.close()
console.log(`seeded ${state} with ${worktree} (${head.slice(0, 8)})`)
