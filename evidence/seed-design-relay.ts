// Seed an isolated DSH home for the design-session Q&A evidence run: the local Source on with the operator allowed, and
// a throwaway git repository and work root so the design Ticket gets its own worktree away from this checkout.
// Usage: tsx evidence/seed-design-relay.ts <dshHome> <repository> <workRoot>
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { Store } from '../apps/web/native/dsh-superagent/src/app/store.ts'
import { SettingsSchema } from '../apps/web/native/dsh-superagent/src/policy.ts'

const [home, repo, work] = process.argv.slice(2)
if (!home || !repo || !work) throw new Error('usage: tsx evidence/seed-design-relay.ts <dshHome> <repository> <workRoot>')
const directory = join(home, 'state', 'superagent')
mkdirSync(directory, { recursive: true })
const store = new Store(join(directory, 'orchestrator.sqlite'))
store.saveSettings(SettingsSchema.parse({
  sources: { local: { enabled: true, config: {} } },
  policy: { sources: { local: { allowed: [{ id: 'operator', name: 'Operator' }] } } },
  executor: { repository: repo, directory: work },
}))
store.close()
console.log(`seeded ${directory}`)
