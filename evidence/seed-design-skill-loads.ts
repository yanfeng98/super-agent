// Seed an isolated Superagent state directory with one live design Ticket whose session loaded the four engineering
// skills, so the before/after panel captures show the same Ticket page with and without the "Loaded design skills"
// section. The worktree is real, so the page shows the ordinary worktree facts.
// Usage: pnpm exec tsx evidence/seed-design-skill-loads.ts <dshHome> <workspaceDir>
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Store } from '../apps/web/native/dsh-superagent/src/app/store.ts'
import { SettingsSchema, policyVersion } from '../apps/web/native/dsh-superagent/src/policy.ts'

const [home, workspace] = process.argv.slice(2)
if (!home || !workspace) throw new Error('usage: tsx evidence/seed-design-skill-loads.ts <dshHome> <workspaceDir>')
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
const directory = join(workspace, 'design-skills')
if (!existsSync(directory)) {
  git(repo, 'worktree', 'add', '-q', '-b', 'agent/design-skills', directory, base)
  mkdirSync(join(directory, 'docs', 'specs', 'offline-search'), { recursive: true })
  writeFileSync(join(directory, 'docs', 'specs', 'offline-search', 'spec.md'), '# Offline search\n\nConfirmed in the design interview.\n')
  git(directory, 'add', 'docs')
  git(directory, 'commit', '-q', '-m', '设计：把搜索做成离线可用')
}
const head = git(directory, 'rev-parse', 'HEAD')
const at = '2026-11-30T06:00:00.000Z'

const state = join(home, 'state', 'superagent')
mkdirSync(state, { recursive: true })
const store = new Store(join(state, 'orchestrator.sqlite'))
const settings = SettingsSchema.parse({
  sources: { local: { enabled: true, config: {} } },
  policy: { sources: { local: { allowed: [{ id: 'operator', name: 'Operator' }] } },
    rules: [{ id: 'local', name: 'Local work', enabled: true, instruction: 'Do local work' }] },
})
store.saveSettings(settings)
const mandate = { strength: 'explicit' as const, policyVersion: policyVersion(settings), basis: { via: 'design' as const },
  actor: { source: 'local', id: 'operator' }, scope: 'design' }
store.tickets.save({
  id: 'design-skills',
  title: '把搜索做成离线可用',
  decisionId: '',
  design: { question: '把搜索做成离线可用', at,
    skillLoads: [
      { phase: 'interview', name: 'eng-grilling', provider: 'dsh-engineering', source: 'bundled', upstream: 'mattpocock/skills', at },
      { phase: 'interview', name: 'eng-domain-modeling', provider: 'dsh-engineering', source: 'bundled', upstream: 'mattpocock/skills', at },
      { phase: 'spec', name: 'eng-to-spec', provider: 'dsh-engineering', source: 'bundled', upstream: 'mattpocock/skills', at },
      { phase: 'slicing', name: 'eng-to-tickets', provider: 'dsh-engineering', source: 'bundled', upstream: 'mattpocock/skills', at },
    ] },
  request: { text: '把搜索做成离线可用', at },
  mandate,
  channels: [], undelivered: [], createdAt: at, updatedAt: at,
  origin: { triggerId: '', triggerIds: [] },
  execution: { name: 'design-skills', directory, base, target: 'main', root: repo,
    assignment: 'This is a design Ticket: it produces design documents only and implements no product code.' },
  assignments: [{ id: 'design-assignment', state: 'running', createdAt: at, startedAt: at,
    report: { state: 'progress', summary: '访谈完成，规格已写入，正在提出切片建议。', at } }],
  inputs: [],
} as never)
store.close()
console.log(`seeded ${state} with ${directory} at ${head}`)
