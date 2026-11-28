// Seed one finished Ticket with a PR body for the panel before/after evidence.
// Usage: pnpm exec tsx evidence/seed-pr-body.ts <stateDir>
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Store } from '../apps/web/native/dsh-superagent/src/app/store.ts'
import { SettingsSchema } from '../apps/web/native/dsh-superagent/src/policy.ts'

const dir = process.argv[2]
if (!dir) throw new Error('usage: tsx evidence/seed-pr-body.ts <stateDir>')
mkdirSync(join(dir, 'tickets'), { recursive: true })
const store = new Store(`${dir}/orchestrator.sqlite`)
const at = '2026-11-28T12:00:00.000Z'
const settings = SettingsSchema.parse({
  policy: { sources: { local: { allowed: [{ id: 'operator', name: 'Operator' }] } },
    rules: [{ id: 'local', name: 'Local work', enabled: true, instruction: 'Do local work' }] },
})
store.saveSettings(settings)
const body = `## Summary

The notes command now reads its file through one helper, \`readNote\`, so parsing has one owner.

### Smallest view

\`\`\`diff
 bin/notes.js
-  const text = readFileSync(file, 'utf8')
+  const note = readNote(file)
\`\`\`

## Evidence

- **Not applicable:** this Ticket changed no UI.

Checks: \`node --test test/*.test.js\` passed.

## Merge Danger

**Door:** two-way

**Blast Radius:** one module`
const archive = join(dir, 'tickets', 'seed-pr.md')
writeFileSync(archive, `---\nid: seed-pr\ntitle: "Read notes in one step"\n---\n\n# Read notes in one step\n\nAdd a readNote helper.\n`)
store.tickets.save({
  id: 'seed-pr', title: 'Read notes in one step', decisionId: 'seed', tags: ['notes'],
  channels: [{ source: 'local', thread: 'local:seed-pr', address: { request: 'seed-pr', file: archive } }],
  request: { text: 'Add a readNote helper and use it in the notes command.', at },
  undelivered: [], createdAt: at, updatedAt: at,
  mandate: { strength: 'explicit', policyVersion: 'v', basis: { via: 'listed' }, actor: { source: 'local', id: 'operator' }, scope: 'the notes command' },
  origin: { triggerId: 'seed', triggerIds: ['seed'] },
  assignments: [{ id: 'assignment-1', state: 'ended', createdAt: at, startedAt: at, endedAt: at,
    report: { state: 'ready', summary: 'readNote is implemented and the notes tests pass', at } }],
  inputs: [],
  ended: { at, by: 'executor', outcome: 'completed' },
  review: { capturedAt: at, branch: 'agent/read-notes', base: 'a'.repeat(40), head: 'b'.repeat(40),
    commits: [{ sha: 'b123456', subject: 'feat(notes): add readNote' }, { sha: 'c123456', subject: 'docs(superagent): record the PR body for Read notes in one step' }],
    files: [{ status: 'M', path: 'bin/notes.js' }, { status: 'A', path: 'src/read-note.js' }, { status: 'A', path: '.dsh-superagent/pr/seed-pr.md' }],
    dirty: [], stat: '3 files changed, 18 insertions(+), 4 deletions(-)' },
  pr: { at, body, ui: false, path: '.dsh-superagent/pr/seed-pr.md', commit: 'c'.repeat(40) },
  autoMerge: { at, attempts: 0 },
} as never)
store.close()
console.log(`seeded ${dir}`)
