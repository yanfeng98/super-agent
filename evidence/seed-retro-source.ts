// Seed a fresh Superagent state directory with one settled Ticket imported from the retrospective handoff, whose
// Ticket page carries the `retro` source marker, for the before/after panel captures.
// Usage: pnpm exec tsx evidence/seed-retro-source.ts <dshHome> <workspaceDir>
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Store } from '../apps/web/native/dsh-superagent/src/app/store.ts'
import { SettingsSchema } from '../apps/web/native/dsh-superagent/src/policy.ts'

const [home, workspace] = process.argv.slice(2)
if (!home || !workspace) throw new Error('usage: tsx evidence/seed-retro-source.ts <dshHome> <workspaceDir>')
const repo = join(workspace, 'repo')
const worktree = join(workspace, 'ticket')
const git = (cwd: string, ...args: string[]): string => execFileSync('git',
  ['-c', 'user.name=Retro Seed', '-c', 'user.email=retro@example.com', ...args], { cwd, encoding: 'utf8' }).trim()

mkdirSync(repo, { recursive: true })
if (!existsSync(join(repo, '.git'))) {
  git(repo, 'init', '-q', '-b', 'main')
  writeFileSync(join(repo, 'README.md'), '# Widgets\n')
  git(repo, 'add', 'README.md')
  git(repo, 'commit', '-q', '-m', 'base')
}
if (!existsSync(worktree)) {
  git(repo, 'worktree', 'add', '-q', '-b', 'agent/retro-source', worktree)
  writeFileSync(join(worktree, 'README.md'), '# Widgets\n\nThe shipped handoff example is parsed by a check.\n')
  git(worktree, 'add', 'README.md')
  git(worktree, 'commit', '-q', '-m', '检查随包交接示例')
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
store.tickets.save({
  id: 'retro-source',
  title: '复盘：检查随包发布的交接示例',
  decisionId: '',
  channels: [], undelivered: [], createdAt: at, updatedAt: at,
  mandate: { strength: 'explicit' as const, policyVersion: 'v',
    basis: { via: 'import' as const, authority: 'handoff manifest' },
    actor: { source: 'local', id: 'operator' }, scope: 'Handoff feature "retro-2026-11-28"' },
  origin: { triggerId: '', triggerIds: [] },
  assignments: [], inputs: [],
  request: { text: 'Handoff feature "retro-2026-11-28", ticket "skill-example-check".\n\nSpec: docs/specs/retro-2026-11-28/retro.md\n\nAcceptance:\n- The parser test parses the shipped skill example.', at },
  handoff: { feature: 'retro-2026-11-28', key: 'skill-example-check', source: 'retro',
    spec: 'docs/specs/retro-2026-11-28/retro.md', title: '复盘：检查随包发布的交接示例', worktreeName: 'retro-example-check',
    dependsOn: [], acceptance: ['The parser test parses the shipped skill example.'], importedAt: at },
  execution: { name: 'retro-example-check', directory: worktree, assignment: '', base, target: 'main', root: repo },
  review: { capturedAt: at, branch: 'agent/retro-source', base, head,
    commits: [{ sha: head.slice(0, 7), subject: '检查随包交接示例' }], files: [{ status: 'M', path: 'README.md' }], dirty: [] },
  ended: { at, by: 'executor', outcome: 'completed' },
} as never)
store.close()
console.log(`seeded ${state} with ${worktree} (${head.slice(0, 8)})`)
