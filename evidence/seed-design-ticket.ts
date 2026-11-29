// Seed a Superagent state directory with two design Tickets for the before/after panel captures: one live design
// Ticket whose design session reported failed and waits for a person, and one abandoned design Ticket whose documents
// stay in its worktree and branch. Both have real git worktrees, so the page shows the ordinary worktree facts.
// Usage: pnpm exec tsx evidence/seed-design-ticket.ts <dshHome> <workspaceDir>
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Store } from '../apps/web/native/dsh-superagent/src/app/store.ts'
import { SettingsSchema, policyVersion } from '../apps/web/native/dsh-superagent/src/policy.ts'

const [home, workspace] = process.argv.slice(2)
if (!home || !workspace) throw new Error('usage: tsx evidence/seed-design-ticket.ts <dshHome> <workspaceDir>')
const repo = join(workspace, 'repo')
const git = (cwd: string, ...args: string[]): string => execFileSync('git',
  ['-c', 'user.name=Design Seed', '-c', 'user.email=design@example.com', ...args], { cwd, encoding: 'utf8' }).trim()

mkdirSync(repo, { recursive: true })
if (!existsSync(join(repo, '.git'))) {
  git(repo, 'init', '-q', '-b', 'main')
  writeFileSync(join(repo, 'README.md'), '# Widgets\n')
  git(repo, 'add', 'README.md')
  git(repo, 'commit', '-q', '-m', 'base')
}
const base = git(repo, 'rev-parse', 'HEAD')

/** Creates one linked worktree with a design document committed on its branch. */
function worktree(name: string, feature: string, title: string): { directory: string; head: string } {
  const directory = join(workspace, name)
  if (!existsSync(directory)) {
    git(repo, 'worktree', 'add', '-q', '-b', `agent/${name}`, directory, base)
    mkdirSync(join(directory, 'docs', 'specs', feature), { recursive: true })
    writeFileSync(join(directory, 'docs', 'specs', feature, 'spec.md'), `# ${title}\n\nConfirmed in the design interview.\n`)
    git(directory, 'add', 'docs')
    git(directory, 'commit', '-q', '-m', `设计：${title}`)
  }
  return { directory, head: git(directory, 'rev-parse', 'HEAD') }
}

const at = new Date().toISOString()
const live = worktree('design-live', 'offline-search', '离线搜索')
const abandoned = worktree('design-abandoned', 'offline-export', '离线导出')

const state = join(home, 'state', 'superagent')
mkdirSync(state, { recursive: true })
const store = new Store(join(state, 'orchestrator.sqlite'))
const settings = SettingsSchema.parse({
  sources: { local: { enabled: true, config: {} } },
  policy: { sources: { local: { allowed: [{ id: 'operator', name: 'Operator' }] } },
    rules: [{ id: 'local', name: 'Local work', enabled: true, instruction: 'Do local work' }] },
})
store.saveSettings(settings)
const version = policyVersion(settings)
const mandate = (scope: string) => ({ strength: 'explicit' as const, policyVersion: version, basis: { via: 'design' as const },
  actor: { source: 'local', id: 'operator' }, scope })

store.tickets.save({
  id: 'design-live',
  title: '把搜索做成离线可用',
  decisionId: '',
  design: { question: '把搜索做成离线可用', at },
  request: { text: '把搜索做成离线可用', at },
  mandate: mandate('design'),
  channels: [], undelivered: [], createdAt: at, updatedAt: at,
  origin: { triggerId: '', triggerIds: [] },
  execution: { name: 'design-live', directory: live.directory, base, target: 'main', root: repo,
    assignment: 'This is a design Ticket: it produces design documents only and implements no product code.' },
  assignments: [{ id: 'live-assignment', state: 'ended', createdAt: at, startedAt: at, endedAt: at,
    report: { state: 'failed', summary: '设计会话需要你回答：离线索引要覆盖多少个文档？', at } }],
  inputs: [],
} as never)

store.tickets.save({
  id: 'design-abandoned',
  title: '把导出做成离线可用',
  decisionId: '',
  design: { question: '把导出做成离线可用', at, abandoned: { at, reason: '算了，方向不对' } },
  request: { text: '把导出做成离线可用', at },
  mandate: mandate('design'),
  channels: [], undelivered: [], createdAt: at, updatedAt: at,
  origin: { triggerId: '', triggerIds: [] },
  execution: { name: 'design-abandoned', directory: abandoned.directory, base, target: 'main', root: repo,
    assignment: 'This is a design Ticket: it produces design documents only and implements no product code.' },
  assignments: [{ id: 'abandoned-assignment', state: 'ended', createdAt: at, startedAt: at, endedAt: at }],
  inputs: [], ended: { at, by: 'human', outcome: 'stopped', reason: '算了，方向不对' },
} as never)
store.close()
console.log(`seeded ${state} with ${live.directory} and ${abandoned.directory}`)
