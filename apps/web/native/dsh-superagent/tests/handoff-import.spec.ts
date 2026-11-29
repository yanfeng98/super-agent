/** Importing a handoff manifest as real Tickets: one-to-one mapping, dependency gates, order, idempotency and refusals. */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Ticket, TicketHandoff } from '../src/core/index.ts'
import { HandoffImportError, handoffRequest, handoffTicketId, planHandoffImport } from '../src/app/handoff-import.ts'
import { parseHandoffManifest } from '../src/app/handoff.ts'
import { gitEnv } from './fixtures/git.ts'
import { startRuntime, type Host } from './fixtures/host.ts'

const sample = fileURLToPath(new URL('./fixtures/handoff/checkout.yml', import.meta.url))
const sampleText = (): string => readFileSync(sample, 'utf8')
const at = '2026-11-28T00:00:00.000Z'
const mandate = { strength: 'explicit' as const, policyVersion: 'test', basis: { via: 'import' as const },
  actor: { source: 'local', id: 'operator' }, scope: 'handoff test' }

/** One imported Ticket record, with the fields a planner reads. */
function imported(id: string, handoff: TicketHandoff): Ticket {
  return { id, title: handoff.title, decisionId: '', mandate, channels: [], assignments: [], inputs: [], undelivered: [],
    createdAt: at, updatedAt: at, origin: { triggerId: '', triggerIds: [] }, handoff }
}

/** The handoff marker of one sample entry. */
function marker(overrides: Partial<TicketHandoff> = {}): TicketHandoff {
  return { feature: 'checkout-redesign', key: 'schema', spec: 'docs/specs/checkout-redesign/spec.md', title: 'Add the checkout schema',
    worktreeName: 'checkout-schema', dependsOn: [], acceptance: ['The migration applies to an existing database.',
      'Saving and reloading an order preserves every field.'], importedAt: at, ...overrides }
}

describe('planHandoffImport', () => {
  /** A known repository whose spec exists, for plans that do not exercise the location rules. */
  const located = { repository: '/repo', exists: () => true }

  it('plans every entry of a valid manifest in dependency order', () => {
    const plan = parseHandoffManifest(sampleText())
    const planned = planHandoffImport(plan, [], located)
    expect(planned.conflicts).toEqual([])
    expect(planned.order.map(item => item.entry.key)).toEqual(['schema', 'api'])
    expect(planned.create.map(item => item.entry.key)).toEqual(['schema', 'api'])
    expect(planned.reuse).toEqual([])
    expect(planned.orderNotes).toEqual([])
    expect(planned.order.map(item => item.ticketId)).toEqual([handoffTicketId('checkout-redesign', 'schema'),
      handoffTicketId('checkout-redesign', 'api')])
  })

  it('reuses the Tickets a repeated import already mapped, creating nothing', () => {
    const plan = parseHandoffManifest(sampleText())
    const schemaId = handoffTicketId('checkout-redesign', 'schema'), apiId = handoffTicketId('checkout-redesign', 'api')
    const tickets = [imported(schemaId, marker()), imported(apiId, marker({ key: 'api', title: 'Expose checkout through the API',
      worktreeName: 'checkout-api', dependsOn: ['schema'], acceptance: ['A client can create and fetch an order.'] }))]
    const planned = planHandoffImport(plan, tickets, located)
    expect(planned.conflicts).toEqual([])
    expect(planned.create).toEqual([])
    expect(planned.reuse.map(item => item.ticketId)).toEqual([schemaId, apiId])
  })

  it('creates earlier blockers before a manifest that lists dependents first, and reports the correction', () => {
    const plan = parseHandoffManifest([
      'feature: checkout-redesign', 'spec: docs/specs/checkout-redesign/spec.md', 'tickets:',
      '  - key: api', '    title: Expose checkout through the API', '    worktree_name: checkout-api',
      '    depends_on: [schema]', '    acceptance: [A client can create an order.]',
      '  - key: schema', '    title: Add the checkout schema', '    worktree_name: checkout-schema',
      '    depends_on: []', '    acceptance: [The migration applies.]',
    ].join('\n'))
    const planned = planHandoffImport(plan, [], located)
    expect(planned.order.map(item => item.entry.key)).toEqual(['schema', 'api'])
    expect(planned.orderNotes).toHaveLength(1)
    expect(planned.orderNotes[0]).toContain('$.tickets[0] "api" is listed before "schema" (position 2)')
  })

  it('refuses a changed entry and names its manifest field', () => {
    const plan = parseHandoffManifest(sampleText())
    const tickets = [imported('t-schema', marker({ title: 'Old schema title' }))]
    const planned = planHandoffImport(plan, tickets, located)
    expect(planned.conflicts).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'entry-changed',
      path: '$.tickets[0].title', message: expect.stringContaining('"schema" was imported as "Old schema title"') })]))
  })

  it('refuses re-marking a feature already imported from a spec as a retrospective', () => {
    const plan = parseHandoffManifest(sampleText().replace('spec: docs/specs/checkout-redesign/spec.md',
      'spec: docs/specs/checkout-redesign/spec.md\nsource: retro'))
    const tickets = [imported(handoffTicketId('checkout-redesign', 'schema'), marker())]
    const planned = planHandoffImport(plan, tickets, located)
    expect(planned.conflicts).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'source-changed',
      path: '$.source', message: expect.stringContaining('imported from a feature spec') })]))
  })

  it('refuses a manifest that drops an entry already imported', () => {
    const plan = parseHandoffManifest([
      'feature: checkout-redesign', 'spec: docs/specs/checkout-redesign/spec.md', 'tickets:',
      '  - key: schema', '    title: Add the checkout schema', '    worktree_name: checkout-schema',
      '    depends_on: []', '    acceptance: [The migration applies to an existing database.]',
    ].join('\n'))
    const tickets = [imported('t-schema', marker()), imported('t-api', marker({ key: 'api', title: 'Expose checkout through the API',
      worktreeName: 'checkout-api', dependsOn: ['schema'], acceptance: ['A client can create and fetch an order.'] }))]
    const planned = planHandoffImport(plan, tickets, located)
    expect(planned.conflicts).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'entry-dropped',
      message: expect.stringContaining('"api" was imported') })]))
  })

  it('refuses an empty manifest', () => {
    const plan = parseHandoffManifest('feature: checkout-redesign\nspec: docs/specs/checkout-redesign/spec.md\ntickets: []\n')
    expect(planHandoffImport(plan, [], located).conflicts).toEqual([expect.objectContaining({ code: 'empty-manifest', path: '$.tickets' })])
  })

  it('refuses a manifest whose directory does not match its feature', () => {
    const plan = parseHandoffManifest(sampleText())
    const planned = planHandoffImport(plan, [], { path: 'docs/specs/another-feature/superagent.yml', repository: '/repo' })
    expect(planned.conflicts).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'feature-mismatch', path: '$.feature' })]))
  })

  it('refuses a missing repository-relative spec, and accepts a URL spec without checking the file system', () => {
    const plan = parseHandoffManifest(sampleText())
    const missing = planHandoffImport(plan, [], { path: 'docs/specs/checkout-redesign/superagent.yml', repository: '/repo',
      exists: () => false })
    expect(missing.conflicts).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'spec-missing', path: '$.spec' })]))
    const url = parseHandoffManifest(sampleText().replace('docs/specs/checkout-redesign/spec.md', 'https://tracker.example/issue/1'))
    expect(planHandoffImport(url, [], { path: 'docs/specs/checkout-redesign/superagent.yml', repository: '/repo', exists: () => false }).conflicts)
      .toEqual([])
  })

  it('requires the versioned manifest at docs/specs/<feature>/superagent.yml inside the ticket repository', () => {
    const plan = parseHandoffManifest(sampleText())
    const scratch = planHandoffImport(plan, [], { path: '.scratch/checkout-redesign/superagent.yml', repository: '/repo' })
    expect(scratch.conflicts).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'manifest-location',
      path: '$.feature', message: expect.stringContaining('.scratch/checkout-redesign/superagent.yml') })]))
    const notes = planHandoffImport(plan, [], { path: 'docs/specs/checkout-redesign/notes.yml', repository: '/repo' })
    expect(notes.conflicts).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'manifest-location',
      message: expect.stringContaining('docs/specs/checkout-redesign/superagent.yml') })]))
    const outside = planHandoffImport(plan, [], { path: '/tmp/elsewhere/checkout-redesign/superagent.yml', repository: '/repo' })
    expect(outside.conflicts).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'manifest-location',
      message: expect.stringContaining('is not inside the ticket repository') })]))
    const noRepository = planHandoffImport(plan, [], { path: 'docs/specs/checkout-redesign/superagent.yml' })
    expect(noRepository.conflicts).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'manifest-location',
      message: expect.stringContaining('configure Execution') })]))
  })

  it('refuses a repository-relative spec when no repository is known instead of skipping the check', () => {
    const plan = parseHandoffManifest(sampleText())
    // A text manifest has no file location, but a relative spec still needs the repository root to resolve and check it.
    expect(planHandoffImport(plan, []).conflicts).toEqual(expect.arrayContaining([expect.objectContaining({
      code: 'spec-location', path: '$.spec', message: expect.stringContaining('no ticket repository is configured') })]))
    // A URL spec names its own location and needs no repository.
    const url = parseHandoffManifest(sampleText().replace('docs/specs/checkout-redesign/spec.md', 'https://tracker.example/issue/1'))
    expect(planHandoffImport(url, []).conflicts).toEqual([])
  })

  it('requires the spec under the feature directory in the repository, or a URL', () => {
    const escape = parseHandoffManifest(sampleText().replace('docs/specs/checkout-redesign/spec.md', '../outside.md'))
    expect(planHandoffImport(escape, [], { path: 'docs/specs/checkout-redesign/superagent.yml', repository: '/repo',
      exists: () => true }).conflicts).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'spec-location',
      path: '$.spec' })]))
    const absolute = parseHandoffManifest(sampleText().replace('docs/specs/checkout-redesign/spec.md', '/repo/docs/specs/checkout-redesign/spec.md'))
    expect(planHandoffImport(absolute, [], { path: 'docs/specs/checkout-redesign/superagent.yml', repository: '/repo',
      exists: () => true }).conflicts).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'spec-location' })]))
    const otherFeature = parseHandoffManifest(sampleText().replace('docs/specs/checkout-redesign/spec.md', 'docs/specs/other/spec.md'))
    expect(planHandoffImport(otherFeature, [], { path: 'docs/specs/checkout-redesign/superagent.yml', repository: '/repo',
      exists: () => true }).conflicts).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'spec-location' })]))
    // A text manifest still checks its spec against the known repository.
    const text = planHandoffImport(parseHandoffManifest(sampleText().replace('docs/specs/checkout-redesign/spec.md', 'docs/specs/checkout-redesign/missing.md')),
      [], { repository: '/repo', exists: () => false })
    expect(text.conflicts).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'spec-missing' })]))
  })

  it('refuses a Ticket id another request already holds', () => {
    const plan = parseHandoffManifest(sampleText())
    const taken = imported(handoffTicketId('checkout-redesign', 'schema'), marker({ feature: 'other-feature' }))
    const planned = planHandoffImport(plan, [taken], located)
    expect(planned.conflicts).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'ticket-id-taken' })]))
  })
})

describe('handoffRequest', () => {
  it('restates the entry, its spec, acceptance and blocking Tickets', () => {
    const plan = parseHandoffManifest(sampleText())
    const api = plan.tickets[1]!
    const text = handoffRequest(plan.feature, plan.spec, api, [{ key: 'schema', ticketId: 't-schema' }])
    expect(text).toContain('Handoff feature "checkout-redesign", ticket "api".')
    expect(text).toContain('Spec: docs/specs/checkout-redesign/spec.md')
    expect(text).toContain('- A client can create and fetch an order.')
    expect(text).toContain('- "schema" (t-schema)')
  })
})

describe('handoff import in the runtime', () => {
  let h: Host
  let root: string
  beforeEach(async () => {
    h = await startRuntime()
    root = mkdtempSync(join(tmpdir(), 'handoff-import-'))
    mkdirSync(join(root, 'docs', 'specs', 'checkout-redesign'), { recursive: true })
    writeFileSync(join(root, 'docs', 'specs', 'checkout-redesign', 'spec.md'), '# Spec\n')
    const settings = h.runtime.store.settings()
    h.runtime.store.saveSettings({ ...settings, executor: { ...settings.executor, repository: root,
      prepare: 'git init "$DSH_SUPERAGENT_DIR"' } })
  })
  afterEach(async () => {
    await h.stop()
    rmSync(root, { recursive: true, force: true })
  })

  /** Writes a manifest and its spec under `docs/specs/<feature>/`, returning the manifest's absolute path. */
  function writeManifest(source: string, feature = 'checkout-redesign', spec = true): string {
    const directory = join(root, 'docs', 'specs', feature)
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'superagent.yml'), source)
    if (spec) writeFileSync(join(directory, 'spec.md'), '# Spec\n')
    return join(directory, 'superagent.yml')
  }
  const importManifest = async (path: string) => await h.runTool(h.runtime.masterId, 'orchestrator_handoff_import',
    { path }) as { feature: string; spec: string; created: number; reused: number; order_notes: string[];
      tickets: { key: string; ticket_id: string; number?: number; title: string; worktree_name: string; depends_on: string[]; existing: boolean }[] }

  it('creates one Ticket per entry, maps feature and key, and holds blocked work from starting', async () => {
    const path = writeManifest(sampleText())
    const result = await importManifest(path)
    expect(result).toMatchObject({ feature: 'checkout-redesign', spec: 'docs/specs/checkout-redesign/spec.md', created: 2, reused: 0 })
    expect(result.tickets.map(ticket => [ticket.key, ticket.number, ticket.existing]))
      .toEqual([['schema', 1, false], ['api', 2, false]])
    expect(result.tickets.map(ticket => ticket.ticket_id)).toEqual([handoffTicketId('checkout-redesign', 'schema'),
      handoffTicketId('checkout-redesign', 'api')])
    const schema = h.runtime.store.tickets.get(result.tickets[0]!.ticket_id)!
    const api = h.runtime.store.tickets.get(result.tickets[1]!.ticket_id)!
    expect(schema).toMatchObject({ title: 'Add the checkout schema', handoff: { feature: 'checkout-redesign', key: 'schema',
      spec: 'docs/specs/checkout-redesign/spec.md', path: 'docs/specs/checkout-redesign/superagent.yml' } })
    expect(schema.execution?.name).toMatch(/^checkout-schema-[0-9a-f]{12}$/u)
    expect(api.request?.text).toContain('Spec: docs/specs/checkout-redesign/spec.md')
    expect(api.request?.text).toContain('- A client can create and fetch an order.')
    expect(api.blockedBy).toEqual([schema.id])
    expect(api.startAfter).toEqual([schema.id])
    expect(api.decisionId).toBe('')
    expect(api.origin).toEqual({ triggerId: '', triggerIds: [] })
    expect(api.mandate.basis).toEqual({ via: 'import', authority: 'handoff manifest' })
    await h.runtime.idle()
    expect(h.runtime.store.tickets.get(schema.id)!.assignments[0]!.startedAt).toBeDefined()
    expect(h.runtime.store.tickets.get(api.id)!.assignments[0]!.startedAt).toBeUndefined()
    // The ticket resource carries the manifest-to-Ticket mapping.
    const page = await h.runTool(h.runtime.masterId, 'orchestrator_read',
      { resource: `ticket/${api.id}`, offset: 0, limit: 4000 }) as { handoff: { feature: string; key: string } }
    expect(page.handoff).toEqual(expect.objectContaining({ feature: 'checkout-redesign', key: 'api' }))
  })

  it('creates nothing on a repeated import and keeps the same Tickets', async () => {
    const path = writeManifest(sampleText())
    const first = await importManifest(path)
    const second = await importManifest(path)
    expect(second).toMatchObject({ created: 0, reused: 2 })
    expect(second.tickets.map(ticket => ticket.ticket_id)).toEqual(first.tickets.map(ticket => ticket.ticket_id))
    expect(h.runtime.store.tickets.list()).toHaveLength(2)
  })

  it('creates blockers first when the manifest lists a dependent before its dependency', async () => {
    const path = writeManifest([
      'feature: checkout-redesign', 'spec: docs/specs/checkout-redesign/spec.md', 'tickets:',
      '  - key: api', '    title: Expose checkout through the API', '    worktree_name: checkout-api',
      '    depends_on: [schema]', '    acceptance: [A client can create an order.]',
      '  - key: schema', '    title: Add the checkout schema', '    worktree_name: checkout-schema',
      '    depends_on: []', '    acceptance: [The migration applies.]',
    ].join('\n'))
    const result = await importManifest(path)
    expect(result.tickets.map(ticket => [ticket.key, ticket.number])).toEqual([['schema', 1], ['api', 2]])
    expect(result.order_notes).toHaveLength(1)
    expect(result.order_notes[0]).toContain('"api" is listed before "schema"')
  })

  it('refuses a conflicting manifest whole, naming the entries and creating nothing', async () => {
    const path = writeManifest(sampleText())
    await importManifest(path)
    writeManifest(sampleText().replace('Add the checkout schema', 'Add the checkout schema again').replace(
      '  - key: api', '  - key: reports\n    title: Add reports\n    worktree_name: checkout-reports\n    depends_on: []\n    acceptance: [Reports load.]\n  - key: api'))
    await expect(importManifest(path)).rejects.toThrow(HandoffImportError)
    await expect(importManifest(path)).rejects.toThrow(/\$\.tickets\[0\]\.title[\s\S]*"schema" was imported as "Add the checkout schema"/u)
    expect(h.runtime.store.tickets.list()).toHaveLength(2)
    expect(h.runtime.store.tickets.list().map(ticket => ticket.title)).not.toContain('Add reports')
  })

  it('refuses a manifest that drops an imported entry', async () => {
    const path = writeManifest(sampleText())
    await importManifest(path)
    writeManifest(sampleText().split('  - key: api')[0]!)
    await expect(importManifest(path)).rejects.toThrow(/"api" was imported for feature "checkout-redesign"/u)
    expect(h.runtime.store.tickets.list()).toHaveLength(2)
  })

  it('refuses a missing spec and a manifest whose directory does not name its feature', async () => {
    const settings = h.runtime.store.settings()
    h.runtime.store.saveSettings({ ...settings, executor: { ...settings.executor, repository: root,
      prepare: 'git init "$DSH_SUPERAGENT_DIR"' } })
    const path = writeManifest(sampleText().replace('docs/specs/checkout-redesign/spec.md', 'docs/specs/checkout-redesign/missing.md'))
    await expect(importManifest(path)).rejects.toThrow(/does not exist in the ticket repository/u)
    const wrong = writeManifest(sampleText(), 'another-feature')
    await expect(importManifest(wrong)).rejects.toThrow(/"checkout-redesign", but the manifest sits in "another-feature\/"/u)
  })

  it('imports a manifest at the working-tree root when the ticket repository is one subdirectory of it', async () => {
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: root, env: gitEnv() })
    mkdirSync(join(root, 'packages', 'pkg'), { recursive: true })
    writeManifest(sampleText())
    const settings = h.runtime.store.settings()
    h.runtime.store.saveSettings({ ...settings, executor: { ...settings.executor, repository: join(root, 'packages', 'pkg') } })
    // Run this one git command for real, so the test proves the working-tree root rather than restating it; the fixture
    // keeps answering the other subprocesses.
    const original = h.subprocess.spawn
    const reader = (text: string) => ({ readFrom: () => ({ text, nextOffset: text.length, lossy: false }) })
    h.subprocess.spawn = vi.fn((spec: { argv: readonly string[]; cwd: string }) => {
      if (spec.argv[0] === 'git' && spec.argv.includes('rev-parse') && spec.argv.includes('--show-toplevel')) {
        const output = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: spec.cwd, env: gitEnv(), encoding: 'utf8' })
        return { done: Promise.resolve({ exitCode: 0, signal: null }),
          collected: { stdout: reader(output), stderr: reader('') } }
      }
      return original(spec as never)
    }) as never
    // The documented path is working-tree relative, so a repository setting one directory deep must still find it.
    const result = await h.runtime.importHandoff({ path: 'docs/specs/checkout-redesign/superagent.yml' })
    expect(result).toMatchObject({ feature: 'checkout-redesign', created: 2, path: 'docs/specs/checkout-redesign/superagent.yml' })
  })

  it('refuses a manifest outside the versioned docs/specs location', async () => {
    mkdirSync(join(root, '.scratch', 'checkout-redesign'), { recursive: true })
    const path = join(root, '.scratch', 'checkout-redesign', 'superagent.yml')
    writeFileSync(path, sampleText())
    await expect(h.runtime.importHandoff({ path })).rejects.toThrow(/\.scratch\/checkout-redesign\/superagent\.yml/)
    expect(h.runtime.store.tickets.list()).toHaveLength(0)
  })

  it('imports equivalent manifest content through the management API and reports a conflict with 400', async () => {
    const created = await h.api('POST', 'handoff/import', { manifest: sampleText() })
    expect(created.status).toBe(200)
    expect(created.body).toMatchObject({ feature: 'checkout-redesign', created: 2, reused: 0 })
    const conflict = await h.api('POST', 'handoff/import', { manifest: sampleText().replace('Add the checkout schema', 'Renamed') })
    expect(conflict.status).toBe(400)
    expect(conflict.body).toMatchObject({ code: 'handoffImport', error: expect.stringContaining('"schema" was imported as') })
    const missing = await h.api('POST', 'handoff/import', {})
    expect(missing.status).toBe(400)
    const malformed = await h.api('POST', 'handoff/import', { manifest: 'feature: [' })
    expect(malformed.status).toBe(400)
    expect(malformed.body).toMatchObject({ code: 'handoffManifest', problems: expect.any(Array) })
  })
})
