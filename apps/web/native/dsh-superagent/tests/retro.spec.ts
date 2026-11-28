/** A retrospective's environment entries: the real retro manifest imported as Tickets, marked retro, through the same gates. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { parseHandoffManifest } from '../src/app/handoff.ts'
import { mergeWorkspace, workspaceHead } from '../src/app/review.ts'
import { startRuntime, type Host } from './fixtures/host.ts'

vi.mock('../src/app/review.ts', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/app/review.ts')>()
  return { ...actual, mergeWorkspace: vi.fn(), workspaceHead: vi.fn() }
})

const HEAD = 'a'.repeat(40)
/** The ticket repository root, where the committed retrospective manifest and its report sit. */
const root = fileURLToPath(new URL('../../../../..', import.meta.url))
const manifest = join(root, 'docs', 'specs', 'retro-2026-11-28', 'superagent.yml')
/** The committed retrospective this test imports, read as its owner wrote it. */
const retroPlan = parseHandoffManifest(readFileSync(manifest, 'utf8'))
let h: Host
beforeEach(async () => {
  h = await startRuntime()
  const settings = h.runtime.store.settings()
  h.runtime.store.saveSettings({ ...settings, executor: { ...settings.executor, repository: root } })
  vi.mocked(mergeWorkspace).mockReset().mockResolvedValue({ branch: 'agent/retro', target: 'main', root })
  vi.mocked(workspaceHead).mockReset().mockResolvedValue(HEAD)
})
afterEach(async () => { await h.stop() })

/** The Ticket one retrospective entry mapped to. */
const ticketOf = (key: string) => h.runtime.store.tickets.list().find(ticket => ticket.handoff?.key === key)!

it('imports a real retrospective as environment Tickets marked retro, with the same dependency gates', async () => {
  const imported = await h.api('POST', 'handoff/import', { path: manifest })
  expect(imported.status).toBe(200)
  const result = imported.body as { feature: string; spec: string; source: string; created: number; reused: number;
    tickets: { key: string }[]; dispatch?: { feature: string; state: string; parallel: number; tickets: { key?: string }[] } }
  expect(retroPlan).toMatchObject({ feature: 'retro-2026-11-28', spec: 'docs/specs/retro-2026-11-28/retro.md',
    source: 'retro' })
  expect(result).toMatchObject({ feature: retroPlan.feature, spec: retroPlan.spec, source: 'retro',
    created: retroPlan.tickets.length, reused: 0 })
  expect(result.tickets.map(ticket => ticket.key)).toEqual(retroPlan.tickets.map(ticket => ticket.key))
  // The import is the same one authorization a feature handoff grants, covering every environment entry.
  expect(result.dispatch).toMatchObject({ feature: retroPlan.feature, state: 'running', parallel: 1 })
  expect(result.dispatch?.tickets.map(entry => entry.key)).toEqual(retroPlan.tickets.map(ticket => ticket.key))
  expect(h.runtime.store.tickets.list()).toHaveLength(retroPlan.tickets.length)
  for (const ticket of h.runtime.store.tickets.list()) {
    expect(ticket.handoff).toMatchObject({ source: 'retro', feature: 'retro-2026-11-28' })
    expect(ticket.mandate.basis).toEqual({ via: 'import', authority: 'handoff manifest' })
  }
  // An entry that waits for another waits exactly like a feature entry's depends_on.
  const dependent = retroPlan.tickets.find(entry => entry.dependsOn.length > 0)!
  const blocker = ticketOf(dependent.dependsOn[0]!)
  const pointer = ticketOf(dependent.key)
  expect(pointer.blockedBy).toEqual([blocker.id])
  expect(pointer.startAfter).toEqual([blocker.id])
  await h.runtime.idle()
  expect(ticketOf(dependent.key).assignments[0]!.startedAt).toBeUndefined()
})

it('reads the retro marker from the Ticket list filter, the Ticket page and the Ticket resource', async () => {
  await h.runtime.importHandoff({ path: manifest })
  const retroRows = (await h.api('GET', 'tickets?state=open&source=retro')).body as { items: { handoffSource?: string }[] }
  expect(retroRows.items).toHaveLength(retroPlan.tickets.length)
  expect(retroRows.items.every(row => row.handoffSource === 'retro')).toBe(true)
  // A feature handoff imported beside it is counted under its own source. Its spec is a URL, so a text manifest needs
  // no file on disk while the repository path still gets the same location checks.
  const feature = ['feature: checkout-redesign', 'spec: https://tracker.example/checkout', 'tickets:',
    '  - key: schema', '    title: Add the checkout schema', '    worktree_name: checkout-schema',
    '    depends_on: []', '    acceptance: [The migration applies.]',
    '  - key: api', '    title: Expose checkout through the API', '    worktree_name: checkout-api',
    '    depends_on: [schema]', '    acceptance: [A client can create an order.]'].join('\n')
  await h.api('POST', 'handoff/import', { manifest: feature })
  const spec = (await h.api('GET', 'tickets?state=open&source=spec')).body as { items: { handoffSource?: string }[] }
  expect(spec.items).toHaveLength(2)
  expect(spec.items.every(row => row.handoffSource === 'spec')).toBe(true)
  const entry = retroPlan.tickets.at(-1)!
  const ticketId = ticketOf(entry.key).id
  const page = (await h.api('GET', `tickets/${ticketId}`)).body as {
    handoff: { feature: string; key: string; source: string } }
  expect(page.handoff).toMatchObject({ feature: retroPlan.feature, key: entry.key, source: 'retro' })
  // The main Session reads the same marker from the Ticket resource.
  const resource = await h.runTool(h.runtime.masterId, 'orchestrator_read',
    { resource: `ticket/${ticketId}`, offset: 0, limit: 4000 }) as { handoff: { source: string } }
  expect(resource.handoff.source).toBe('retro')
})

it('reuses the retrospective Tickets on a repeated import without changing their source', async () => {
  await h.runtime.importHandoff({ path: manifest })
  const again = (await h.api('POST', 'handoff/import', { path: manifest })).body as { created: number; reused: number;
    source: string }
  expect(again).toMatchObject({ created: 0, reused: retroPlan.tickets.length, source: 'retro' })
  expect(h.runtime.store.tickets.list()).toHaveLength(retroPlan.tickets.length)
  for (const ticket of h.runtime.store.tickets.list()) expect(ticket.handoff?.source).toBe('retro')
})

it('holds a retrospective Ticket to the same review gate before it merges', async () => {
  await h.runtime.importHandoff({ path: manifest })
  const ticket = ticketOf(retroPlan.tickets[0]!.key)
  h.runtime.store.atomic(() => {
    const current = h.runtime.store.tickets.get(ticket.id)!
    current.ended = { at: '2026-11-28T00:00:00.000Z', by: 'executor', outcome: 'completed' }
    current.review = { capturedAt: '2026-11-28T00:00:30.000Z', head: HEAD,
      commits: [{ sha: HEAD.slice(0, 7), subject: '检查随包交接示例' }], files: [{ status: 'M', path: 'tests/handoff.spec.ts' }],
      dirty: [] }
    delete current.reviewed
    h.runtime.store.tickets.save(current)
  })
  const refused = await h.api('POST', `tickets/${ticket.id}/merge`)
  expect(refused.status).toBe(400)
  expect(refused.body.error).toBe('The changes have no review yet; review them and approve them before merging')
  expect(mergeWorkspace).not.toHaveBeenCalled()
  expect(await h.api('POST', `tickets/${ticket.id}/review`, { decision: 'approved' })).toMatchObject({ status: 200 })
  expect(await h.api('POST', `tickets/${ticket.id}/merge`)).toMatchObject({ status: 200, body: { merged: true } })
  expect(mergeWorkspace).toHaveBeenCalledTimes(1)
})
