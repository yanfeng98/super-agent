// Seeds a throwaway DSH home with one Superagent state directory holding an ended Ticket whose
// changes are reviewed and approved, so the ticket page offers its merge controls. The ticket's
// real git worktree is a linked worktree of a throwaway repository.
// Usage: pnpm exec tsx evidence/auto-cleanup/seed.ts <dshHome> <workspaceDir> [ended|merged]
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Store } from '../../apps/web/native/dsh-superagent/src/app/store.ts'
import { SettingsSchema } from '../../apps/web/native/dsh-superagent/src/policy.ts'

const [home, workspace, state_] = process.argv.slice(2)
if (!home || !workspace) throw new Error('usage: tsx evidence/auto-cleanup/seed.ts <dshHome> <workspaceDir> [ended|merged]')
const merged = state_ === 'merged'
const repo = join(workspace, 'repo')
const worktree = join(workspace, 'ticket')
const git = (cwd: string, ...args: string[]): string => execFileSync('git',
  ['-c', 'user.name=Merge Seed', '-c', 'user.email=merge@example.com', ...args], { cwd, encoding: 'utf8' }).trim()

mkdirSync(repo, { recursive: true })
if (!existsSync(join(repo, '.git'))) {
  git(repo, 'init', '-q', '-b', 'main')
  writeFileSync(join(repo, 'README.md'), '# Widgets\n')
  git(repo, 'add', 'README.md')
  git(repo, 'commit', '-q', '-m', 'base')
}
if (!existsSync(worktree)) {
  git(repo, 'worktree', 'add', '-q', '-b', 'agent/merge-cleanup', worktree)
  writeFileSync(join(worktree, 'README.md'), '# Widgets\n\nA merge removes the merged worktree and branch.\n')
  git(worktree, 'add', 'README.md')
  git(worktree, 'commit', '-q', '-m', '说明合并后清理')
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
// A blocker that has already merged keeps the Ticket in the Ended filter without merging it during the capture.
const thread = 'local:merge-cleanup-seed'
store.triggers.save({ id: 'merge-cleanup-trigger', source: 'local', threads: [{ source: 'local', id: thread }],
  actor: { source: 'local', id: 'operator' }, human: true, addressed: 'direct', at,
  text: '修复合并后不自动清理 worktree 和分支', meta: {} })
store.threads.save({ key: thread, ref: { source: 'local', id: thread }, createdAt: at, lastAt: at,
  subscriptions: ['merge-cleanup'], correlated: [], pending: [], meta: {} })
store.triggers.saveDisposition('merge-cleanup-trigger', { fanout: ['merge-cleanup'], at })
const ticket = {
  id: 'merge-cleanup',
  title: '合并后自动清理 worktree 与分支',
  decisionId: '',
  channels: [], undelivered: [], createdAt: at, updatedAt: at,
  mandate: { strength: 'explicit' as const, policyVersion: 'v', basis: { via: 'listed' as const },
    actor: { source: 'local', id: 'operator' }, scope: '合并收尾时清理工单工作区' },
  origin: { triggerId: 'merge-cleanup-trigger', triggerIds: ['merge-cleanup-trigger'] },
  assignments: [], inputs: [] as never[],
  request: { text: '修复合并后不自动清理 worktree 和分支：合并完成后自动移除该工单的 worktree 与本地分支。', at },
  tags: ['merge-cleanup'],
  execution: { name: 'merge-cleanup', directory: worktree, assignment: '', base, target: 'main', root: repo },
  review: { capturedAt: at, branch: 'agent/merge-cleanup', base, head,
    commits: [{ sha: head.slice(0, 7), subject: '说明合并后清理' }], files: [{ status: 'M', path: 'README.md' }], dirty: [] },
  // The changes are approved, so the page offers its merge controls; the standing merge request lists it under Ended.
  reviewed: { at, decision: 'approved' as const, head, by: 'Operator', via: 'panel' as const },
  // A real merge records the commit the target held before it, which is the range the Changes section reads afterwards.
  ...merged ? { merged: { at, branch: 'agent/merge-cleanup', target: 'main', base, head, root: repo, via: 'panel' },
    cleaned: { at, via: 'panel' } }
    // A standing merge request lists the Ticket under Ended; the blocker that never merges keeps the capture's state.
    : { autoMerge: { at, attempts: 0 }, blockedBy: ['example-blocker'] },
  ended: { at, by: 'executor', outcome: 'completed' },
}
store.tickets.save(ticket as never)
store.close()
console.log(`seeded ${state} with ${worktree} (${head.slice(0, 8)})`)
